import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Catalog } from "@devera/catalog";
import type { Blueprint, State, Target, ToolAction, ToolVerify } from "@devera/shared";
import { LabError } from "./errors.js";
import { deepEqual, sha256, stableStringify } from "./hash.js";
import type { TemplateContext } from "./render.js";
import { buildContext, renderTemplate } from "./render.js";
import type { Resolution, ResolvedTool, ResourceTotals } from "./resolver.js";

export type ChangeKind = "install" | "update" | "remove";

export type PlannedStep =
  | {
      type: "run";
      command: string;
      description?: string;
      timeoutSec?: number;
      sudo: boolean;
    }
  | {
      type: "render";
      template: string;
      dest: string;
      mode: string;
      description?: string;
      content: string;
      sha256: string;
    };

export type PlannedCheck =
  | {
      type: "http";
      url: string;
      expect: number;
      timeoutSec: number;
      description?: string;
      command: string;
    }
  | {
      type: "cmd";
      command: string;
      expectExit: number;
      description?: string;
    };

export interface PlannedChange {
  key: string;
  module: string;
  tool: string;
  name: string;
  kind: ChangeKind;
  options: Record<string, unknown>;
  steps: PlannedStep[];
  verify: PlannedCheck[];
}

export interface Plan {
  blueprintName: string;
  blueprintHash: string;
  target?: string;
  changes: PlannedChange[];
  unchanged: string[];
  errors: string[];
  warnings: string[];
  resources: ResourceTotals;
}

export interface MakePlanOptions {
  catalog: Catalog;
  resolution: Resolution;
  state: State;
  target?: Target;
  /** Re-apply every selected tool even when options are unchanged. */
  force?: boolean;
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

async function toSteps(
  catalog: Catalog,
  actions: ToolAction[],
  context: TemplateContext,
): Promise<PlannedStep[]> {
  const steps: PlannedStep[] = [];
  for (const action of actions) {
    if ("run" in action) {
      steps.push({
        type: "run",
        command: renderTemplate(action.run, context),
        description: action.description,
        timeoutSec: action.timeoutSec,
        sudo: action.sudo,
      });
    } else {
      const dest = renderTemplate(action.render.dest, context);
      const templatePath = path.join(catalog.assetsDir, action.render.template);
      let templateText: string;
      try {
        templateText = await readFile(templatePath, "utf8");
      } catch {
        throw new LabError("TEMPLATE_MISSING", `Render template not found: ${action.render.template}`);
      }
      const content = renderTemplate(templateText, context);
      steps.push({
        type: "render",
        template: action.render.template,
        dest,
        mode: action.render.mode,
        description: action.description,
        content,
        sha256: sha256(content),
      });
    }
  }
  return steps;
}

function toChecks(verify: ToolVerify[], context: TemplateContext): PlannedCheck[] {
  return verify.map((check) => {
    if ("http" in check) {
      const url = renderTemplate(check.http.url, context);
      return {
        type: "http",
        url,
        expect: check.http.expect,
        timeoutSec: check.http.timeoutSec,
        description: check.description,
        command: `curl -s -o /dev/null -w '%{http_code}' --max-time ${check.http.timeoutSec} ${shellQuote(url)}`,
      };
    }
    return {
      type: "cmd",
      command: renderTemplate(check.cmd, context),
      expectExit: check.expectExit,
      description: check.description,
    };
  });
}

function contextFor(
  blueprint: Blueprint,
  target: Target | undefined,
  moduleId: string,
  toolId: string,
  options: Record<string, unknown>,
): TemplateContext {
  return buildContext({ blueprint, options, moduleId, toolId, target });
}

function changeFrom(
  tool: ResolvedTool,
  kind: ChangeKind,
  name: string,
  steps: PlannedStep[],
  verify: PlannedCheck[],
): PlannedChange {
  return {
    key: `${tool.module}/${tool.id}`,
    module: tool.module,
    tool: tool.id,
    name,
    kind,
    options: tool.options,
    steps,
    verify,
  };
}

/**
 * Compute the plan (ordered changes) from the resolved blueprint and current state.
 * Install/update changes follow module priority order; removals come last.
 */
export async function makePlan(options: MakePlanOptions): Promise<Plan> {
  const { catalog, resolution, state, target, force } = options;
  const { blueprint } = resolution;
  const plan: Plan = {
    blueprintName: blueprint.name,
    blueprintHash: sha256(stableStringify(blueprint)),
    target: target?.id ?? blueprint.target,
    changes: [],
    unchanged: [],
    errors: [...resolution.errors],
    warnings: [...resolution.warnings],
    resources: resolution.resources,
  };

  const present = new Set<string>();
  for (const tool of resolution.tools) {
    const key = `${tool.module}/${tool.id}`;
    present.add(key);
    const context = contextFor(blueprint, target, tool.module, tool.id, tool.options);
    const entry = state.tools[key];
    try {
      if (!entry) {
        plan.changes.push(
          changeFrom(
            tool,
            "install",
            tool.manifest.name,
            await toSteps(catalog, tool.manifest.actions.install, context),
            toChecks(tool.manifest.actions.verify, context),
          ),
        );
      } else if (force || !deepEqual(entry.options ?? {}, tool.options)) {
        const actions =
          tool.manifest.actions.update.length > 0
            ? tool.manifest.actions.update
            : tool.manifest.actions.install;
        plan.changes.push(
          changeFrom(
            tool,
            "update",
            tool.manifest.name,
            await toSteps(catalog, actions, context),
            toChecks(tool.manifest.actions.verify, context),
          ),
        );
      } else {
        plan.unchanged.push(key);
      }
    } catch (error) {
      plan.errors.push(`${key}: ${(error as Error).message}`);
    }
  }

  // Removals for tools present in state but no longer selected
  const removals: PlannedChange[] = [];
  for (const [key, entry] of Object.entries(state.tools)) {
    if (present.has(key)) continue;
    const manifest = catalog.modules.get(entry.module)?.tools.get(entry.tool);
    if (!manifest) {
      plan.warnings.push(`State contains ${key} which is no longer in the catalog (skipped)`);
      continue;
    }
    const context = contextFor(blueprint, target, entry.module, entry.tool, entry.options ?? {});
    try {
      removals.push({
        key,
        module: entry.module,
        tool: entry.tool,
        name: manifest.name,
        kind: "remove",
        options: entry.options ?? {},
        steps: await toSteps(catalog, manifest.actions.remove, context),
        verify: [],
      });
    } catch (error) {
      plan.errors.push(`${key}: ${(error as Error).message}`);
    }
  }
  removals.sort((a, b) => {
    const pa = catalog.modules.get(a.module)?.priority ?? Number.MAX_SAFE_INTEGER;
    const pb = catalog.modules.get(b.module)?.priority ?? Number.MAX_SAFE_INTEGER;
    return pa - pb || a.key.localeCompare(b.key);
  });
  plan.changes.push(...removals);
  return plan;
}

/** Serializable view of a plan (drops rendered file bodies). */
export function planToJson(plan: Plan): Record<string, unknown> {
  return {
    blueprint: plan.blueprintName,
    blueprintHash: plan.blueprintHash,
    target: plan.target ?? null,
    errors: plan.errors,
    warnings: plan.warnings,
    resources: plan.resources,
    unchanged: plan.unchanged,
    changes: plan.changes.map((change) => ({
      key: change.key,
      module: change.module,
      tool: change.tool,
      name: change.name,
      kind: change.kind,
      options: change.options,
      steps: change.steps.map((step) =>
        step.type === "run"
          ? { type: "run", command: step.command, description: step.description ?? null }
          : {
              type: "render",
              template: step.template,
              dest: step.dest,
              mode: step.mode,
              sha256: step.sha256,
              description: step.description ?? null,
            },
      ),
      verify: change.verify.map((check) =>
        check.type === "http"
          ? { type: "http", url: check.url, expect: check.expect, description: check.description ?? null }
          : {
              type: "cmd",
              command: check.command,
              expectExit: check.expectExit,
              description: check.description ?? null,
            },
      ),
    })),
  };
}
