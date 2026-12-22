import type { Blueprint, Target } from "@devera/shared";
import { LabError } from "./errors.js";

export type TemplateContext = Record<string, unknown>;

const PLACEHOLDER = /\{\{\s*([A-Za-z_][A-Za-z0-9_.-]*)\s*\}\}/g;

export function lookupContext(context: TemplateContext, dotted: string): unknown {
  let current: unknown = context;
  for (const part of dotted.split(".")) {
    if (current === null || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

/**
 * Render `{{ variable }}` placeholders from a context object.
 * Dotted paths are supported (`{{ target.host }}`). Missing values throw.
 */
export function renderTemplate(text: string, context: TemplateContext): string {
  return text.replace(PLACEHOLDER, (_match, key: string) => {
    const value = lookupContext(context, key);
    if (value === undefined || value === null) {
      throw new LabError("TEMPLATE_VAR", `Missing template variable "${key}"`);
    }
    if (Array.isArray(value)) return value.map(String).join(",");
    if (typeof value === "object") return JSON.stringify(value);
    return String(value);
  });
}

export interface ContextInput {
  blueprint: Blueprint;
  options: Record<string, unknown>;
  moduleId: string;
  toolId: string;
  target?: Target;
}

/**
 * Build the template context for a tool: blueprint vars, resolved options
 * (flat and under `options`), module/tool ids and target coordinates.
 */
export function buildContext(input: ContextInput): TemplateContext {
  const { blueprint, options, moduleId, toolId, target } = input;
  const vars = blueprint.vars ?? {};
  const labRoot = String(options.lab_root ?? vars.lab_root ?? target?.workdir ?? "/opt/arch");
  const context: TemplateContext = {
    ...vars,
    options,
    ...options,
    lab_root: labRoot,
    workdir: labRoot,
    module: moduleId,
    tool: toolId,
    vars,
    target: {
      id: target?.id ?? "",
      name: target?.name ?? "",
      host: target?.host ?? "local",
      user: target?.user ?? "",
      port: target?.port ?? 0,
      workdir: target?.workdir ?? labRoot,
      mode: target?.mode ?? "local",
    },
  };
  if (context.project_path === undefined) {
    context.project_path = `${labRoot}/devel/workspace/myrepos/devera`;
  }
  return context;
}
