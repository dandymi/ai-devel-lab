import { existsSync } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { ModuleManifest, ToolManifest } from "@devera/shared";
import {
  formatZodIssues,
  ModuleManifestSchema,
  ToolManifestSchema,
  validateOptionDefault,
} from "@devera/shared";
import YAML from "yaml";
import type { ZodType } from "zod";

export class CatalogError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CatalogError";
  }
}

export interface CatalogModule extends ModuleManifest {
  tools: Map<string, ToolManifest>;
}

export interface Catalog {
  /** Catalog root directory (contains `modules/` and `assets/`). */
  rootDir: string;
  /** Directory holding template assets referenced by `render` actions. */
  assetsDir: string;
  modules: Map<string, CatalogModule>;
}

/** Default catalog shipped with this package (`packages/catalog`). */
export function defaultCatalogDir(): string {
  return fileURLToPath(new URL("../", import.meta.url));
}

async function exists(target: string): Promise<boolean> {
  try {
    await stat(target);
    return true;
  } catch {
    return false;
  }
}

function parseManifest<T>(schema: ZodType<T>, content: string, label: string): T {
  let raw: unknown;
  try {
    raw = YAML.parse(content);
  } catch (error) {
    throw new CatalogError(`Invalid YAML in ${label}: ${(error as Error).message}`);
  }
  const result = schema.safeParse(raw);
  if (!result.success) {
    throw new CatalogError(`Invalid ${label}: ${formatZodIssues(result.error)}`);
  }
  return result.data;
}

/**
 * Load and schema-validate the catalog from disk.
 * Use `validateCatalog()` for referential integrity checks.
 */
export async function loadCatalog(rootDir: string = defaultCatalogDir()): Promise<Catalog> {
  const modulesDir = path.join(rootDir, "modules");
  if (!existsSync(modulesDir)) {
    throw new CatalogError(`Catalog modules directory not found: ${modulesDir}`);
  }
  const modules = new Map<string, CatalogModule>();
  const entries = (await readdir(modulesDir, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .sort((a, b) => a.name.localeCompare(b.name));

  for (const entry of entries) {
    const moduleDir = path.join(modulesDir, entry.name);
    const moduleFile = path.join(moduleDir, "module.yaml");
    if (!(await exists(moduleFile))) {
      throw new CatalogError(`Missing module.yaml in module directory "${entry.name}"`);
    }
    const manifest = parseManifest(
      ModuleManifestSchema,
      await readFile(moduleFile, "utf8"),
      `module "${entry.name}" (${moduleFile})`,
    );
    if (manifest.id !== entry.name) {
      throw new CatalogError(`Module directory "${entry.name}" does not match module id "${manifest.id}"`);
    }
    if (modules.has(manifest.id)) {
      throw new CatalogError(`Duplicate module id "${manifest.id}"`);
    }

    const tools = new Map<string, ToolManifest>();
    const toolsDir = path.join(moduleDir, "tools");
    if (await exists(toolsDir)) {
      const files = (await readdir(toolsDir))
        .filter((name) => name.endsWith(".yaml") || name.endsWith(".yml"))
        .sort();
      for (const file of files) {
        const toolFile = path.join(toolsDir, file);
        const tool = parseManifest(
          ToolManifestSchema,
          await readFile(toolFile, "utf8"),
          `tool "${entry.name}/${file}" (${toolFile})`,
        );
        const base = file.replace(/\.ya?ml$/, "");
        if (tool.id !== base) {
          throw new CatalogError(
            `Tool file "${file}" does not match tool id "${tool.id}" (module "${manifest.id}")`,
          );
        }
        if (tool.module !== manifest.id) {
          throw new CatalogError(
            `Tool "${manifest.id}/${tool.id}" declares module "${tool.module}" but lives under "${manifest.id}"`,
          );
        }
        if (tools.has(tool.id)) {
          throw new CatalogError(`Duplicate tool id "${manifest.id}/${tool.id}"`);
        }
        tools.set(tool.id, tool);
      }
    }
    modules.set(manifest.id, { ...manifest, tools });
  }

  // Expose modules ordered by priority (then id) so listings and iterations are deterministic
  const orderedModules = new Map<string, CatalogModule>();
  for (const mod of [...modules.values()].sort(
    (a, b) => a.priority - b.priority || a.id.localeCompare(b.id),
  )) {
    orderedModules.set(mod.id, mod);
  }
  return { rootDir, assetsDir: path.join(rootDir, "assets"), modules: orderedModules };
}

/**
 * Check referential integrity of a catalog: dependencies, conflicts, options, template assets.
 * Returns a list of human-readable errors (empty list = valid catalog).
 */
export function validateCatalog(catalog: Catalog): string[] {
  const errors: string[] = [];
  const toolKey = (moduleId: string, toolId: string) => `${moduleId}/${toolId}`;

  for (const mod of catalog.modules.values()) {
    for (const dep of mod.requires) {
      if (!catalog.modules.has(dep)) {
        errors.push(`module "${mod.id}": requires unknown module "${dep}"`);
      }
    }
    if (mod.tools.size === 0) {
      errors.push(`module "${mod.id}": has no tools`);
    }
  }

  for (const mod of catalog.modules.values()) {
    for (const tool of mod.tools.values()) {
      const where = `tool "${toolKey(mod.id, tool.id)}"`;

      // requirements
      for (const req of tool.requires) {
        const reqMod = catalog.modules.get(req.module);
        if (!reqMod) {
          errors.push(`${where}: requires unknown module "${req.module}"`);
          continue;
        }
        const wanted = req.tool === undefined ? undefined : Array.isArray(req.tool) ? req.tool : [req.tool];
        if (wanted) {
          for (const wantedTool of wanted) {
            if (!reqMod.tools.has(wantedTool)) {
              errors.push(`${where}: requires unknown tool "${req.module}/${wantedTool}"`);
            }
          }
        }
        for (const capability of req.capabilities) {
          const provided = [...reqMod.tools.values()].some((candidate) =>
            candidate.provides.includes(capability),
          );
          if (!provided) {
            errors.push(
              `${where}: requires capability "${capability}" but no tool of module "${req.module}" provides it`,
            );
          }
        }
      }

      // conflicts
      for (const conflict of tool.conflicts) {
        const [confModule, confTool] = conflict.split("/");
        if (!confModule || !catalog.modules.has(confModule)) {
          errors.push(`${where}: conflict references unknown module "${conflict}"`);
          continue;
        }
        if (confTool && confTool !== "*" && !catalog.modules.get(confModule)?.tools.has(confTool)) {
          errors.push(`${where}: conflict references unknown tool "${conflict}"`);
        }
      }

      // options
      const optionKeys = new Set<string>();
      for (const option of tool.options) {
        if (optionKeys.has(option.key)) {
          errors.push(`${where}: duplicate option "${option.key}"`);
        }
        optionKeys.add(option.key);
        if (option.type === "enum" && (!option.values || option.values.length === 0)) {
          errors.push(`${where}: enum option "${option.key}" has no allowed values`);
        }
        const defaultError = validateOptionDefault(option);
        if (defaultError) {
          errors.push(`${where}: option "${option.key}": ${defaultError}`);
        }
        if (
          option.type === "enum" &&
          option.values &&
          option.default !== undefined &&
          !option.values.includes(String(option.default))
        ) {
          errors.push(`${where}: option "${option.key}" default is not an allowed value`);
        }
      }

      // template assets
      const templates = [...tool.actions.install, ...tool.actions.update, ...tool.actions.remove].flatMap(
        (action) => ("render" in action ? [action.render.template] : []),
      );
      for (const template of templates) {
        const templatePath = path.join(catalog.assetsDir, template);
        if (!existsSync(templatePath)) {
          errors.push(`${where}: render template not found: ${template}`);
        }
      }
    }
  }

  return errors;
}

export function findTool(catalog: Catalog, moduleId: string, toolId: string): ToolManifest | undefined {
  return catalog.modules.get(moduleId)?.tools.get(toolId);
}
