import type { Catalog } from "@devera/catalog";
import type { Blueprint, ModuleManifest, ToolManifest } from "@devera/shared";
import { coerceOptionValue } from "@devera/shared";

export interface ResolvedTool {
  module: string;
  modulePriority: number;
  id: string;
  manifest: ToolManifest;
  options: Record<string, unknown>;
}

export interface ResolvedModule {
  id: string;
  manifest: ModuleManifest;
  tools: ResolvedTool[];
}

export interface ResourceTotals {
  ramMb: number;
  diskGb: number;
  imageGb: number;
}

export interface Resolution {
  blueprint: Blueprint;
  /** Modules in execution order (priority, respecting module requirements). */
  modules: ResolvedModule[];
  /** All selected tools in execution order. */
  tools: ResolvedTool[];
  errors: string[];
  warnings: string[];
  resources: ResourceTotals;
}

function orderModules(modules: ResolvedModule[], selected: Set<string>, errors: string[]): ResolvedModule[] {
  const byId = new Map(modules.map((mod) => [mod.id, mod]));
  const pending = new Map<string, Set<string>>();
  for (const mod of modules) {
    const deps = new Set<string>();
    for (const dep of mod.manifest.requires) {
      if (selected.has(dep) && byId.has(dep)) deps.add(dep);
    }
    pending.set(mod.id, deps);
  }
  const ordered: ResolvedModule[] = [];
  while (pending.size > 0) {
    const ready = [...pending.entries()]
      .filter(([, deps]) => deps.size === 0)
      .map(([id]) => byId.get(id)!)
      .sort((a, b) => a.manifest.priority - b.manifest.priority || a.id.localeCompare(b.id));
    if (ready.length === 0) {
      errors.push(`Module dependency cycle detected among: ${[...pending.keys()].sort().join(", ")}`);
      const rest = [...pending.keys()]
        .map((id) => byId.get(id)!)
        .sort((a, b) => a.manifest.priority - b.manifest.priority || a.id.localeCompare(b.id));
      ordered.push(...rest);
      break;
    }
    const next = ready[0]!;
    ordered.push(next);
    pending.delete(next.id);
    for (const deps of pending.values()) deps.delete(next.id);
  }
  return ordered;
}

/**
 * Resolve a blueprint against the catalog: validates module/tool names, options,
 * required modules, tool requirements, conflicts and computes execution order.
 */
export function resolveBlueprint(catalog: Catalog, blueprint: Blueprint): Resolution {
  const errors: string[] = [];
  const warnings: string[] = [];
  const selectedKeys = new Set<string>();
  const modulesOut: ResolvedModule[] = [];
  const blueprintModules = blueprint.modules ?? {};

  for (const [moduleId, selection] of Object.entries(blueprintModules)) {
    const mod = catalog.modules.get(moduleId);
    if (!mod) {
      errors.push(`Unknown module "${moduleId}" in blueprint`);
      continue;
    }
    const toolIds = Array.isArray(selection.tool) ? selection.tool : [selection.tool];
    if (new Set(toolIds).size !== toolIds.length) {
      errors.push(`Module "${moduleId}": duplicate tool in selection`);
    }
    if (!mod.multiple && toolIds.length > 1) {
      errors.push(`Module "${moduleId}" allows a single tool (got: ${toolIds.join(", ")})`);
    }
    const selectionOptions = selection.options ?? {};
    const toolsResolved: ResolvedTool[] = [];

    for (const toolId of toolIds) {
      const tool = mod.tools.get(toolId);
      if (!tool) {
        errors.push(
          `Unknown tool "${toolId}" in module "${moduleId}" (available: ${[...mod.tools.keys()].sort().join(", ") || "none"})`,
        );
        continue;
      }
      const declared = new Map(tool.options.map((option) => [option.key, option]));
      const options: Record<string, unknown> = {};
      for (const option of tool.options) {
        if (option.default !== undefined) {
          const coerced = coerceOptionValue(option, option.default);
          options[option.key] = coerced.ok ? coerced.value : option.default;
        }
      }
      for (const [key, rawValue] of Object.entries(selectionOptions)) {
        const declaration = declared.get(key);
        if (!declaration) {
          warnings.push(`Option "${key}" is not declared by tool ${moduleId}/${toolId}`);
          options[key] = rawValue;
          continue;
        }
        const coerced = coerceOptionValue(declaration, rawValue);
        if (!coerced.ok) {
          errors.push(`Invalid option "${key}" for ${moduleId}/${toolId}: ${coerced.error}`);
        } else {
          options[key] = coerced.value;
        }
      }
      for (const option of tool.options) {
        if (option.required && options[option.key] === undefined) {
          errors.push(`Missing required option "${option.key}" for ${moduleId}/${toolId}`);
        }
      }
      toolsResolved.push({
        module: moduleId,
        modulePriority: mod.priority,
        id: toolId,
        manifest: tool,
        options,
      });
      selectedKeys.add(`${moduleId}/${toolId}`);
    }
    modulesOut.push({ id: moduleId, manifest: mod, tools: toolsResolved });
  }

  // Mandatory modules must be selected
  for (const mod of catalog.modules.values()) {
    if (!mod.optional && !blueprintModules[mod.id]) {
      errors.push(`Required module "${mod.id}" is missing from the blueprint`);
    }
  }

  // Module-level requires: ordering + soft dependency warning
  for (const mod of modulesOut) {
    for (const dep of mod.manifest.requires) {
      if (!blueprintModules[dep]) {
        warnings.push(`Module "${mod.id}" requires module "${dep}" which is not selected`);
      }
    }
  }

  const allTools = modulesOut.flatMap((mod) => mod.tools);

  // Tool requirements
  for (const tool of allTools) {
    for (const req of tool.manifest.requires) {
      const selectedInModule = modulesOut.find((mod) => mod.id === req.module)?.tools ?? [];
      let satisfied = true;
      let detail = "";
      if (req.tool !== undefined) {
        const wanted = Array.isArray(req.tool) ? req.tool : [req.tool];
        satisfied = selectedInModule.some((candidate) => wanted.includes(candidate.id));
        if (!satisfied) detail = `needs ${req.module}/${wanted.join(" | ")}`;
      }
      if (satisfied && req.capabilities.length > 0) {
        const provided = new Set(selectedInModule.flatMap((candidate) => candidate.manifest.provides));
        const missing = req.capabilities.filter((capability) => !provided.has(capability));
        if (missing.length > 0) {
          satisfied = false;
          detail = `needs capability ${missing.join(", ")} from module "${req.module}"`;
        }
      }
      if (!satisfied) {
        const message = `${tool.module}/${tool.id} requires ${detail}${req.reason ? ` (${req.reason})` : ""}`;
        if (req.optional) warnings.push(`${message} — not selected`);
        else errors.push(message);
      }
    }
  }

  // Conflicts
  for (const tool of allTools) {
    for (const conflict of tool.manifest.conflicts) {
      const [conflictModule, conflictTool] = conflict.split("/");
      if (!conflictModule) continue;
      const conflictSelected =
        conflictTool === undefined || conflictTool === "*"
          ? blueprintModules[conflictModule] !== undefined
          : selectedKeys.has(`${conflictModule}/${conflictTool}`);
      if (conflictSelected && `${tool.module}/${tool.id}` !== conflict) {
        errors.push(`${tool.module}/${tool.id} conflicts with ${conflict}`);
      }
    }
  }

  const ordered = orderModules(modulesOut, new Set(Object.keys(blueprintModules)), errors);
  const tools = ordered.flatMap((mod) => mod.tools);

  const resources: ResourceTotals = { ramMb: 0, diskGb: 0, imageGb: 0 };
  for (const tool of tools) {
    resources.ramMb += tool.manifest.resources.ramMb ?? 0;
    resources.diskGb += tool.manifest.resources.diskGb ?? 0;
    resources.imageGb += tool.manifest.resources.imageGb ?? 0;
  }

  return { blueprint, modules: ordered, tools, errors, warnings, resources };
}
