import type { State } from "@devera/shared";
import type { ChangeKind, Plan, PlannedCheck, PlannedStep } from "./planner.js";
import type { Transport } from "./transport.js";

export type ApplyEvent =
  | { type: "change-start"; key: string; kind: ChangeKind; name: string }
  | { type: "step-start"; key: string; index: number; total: number; label: string }
  | { type: "step-done"; key: string; index: number; total: number; ok: boolean; exitCode?: number }
  | { type: "verify-start"; key: string; label: string }
  | { type: "verify-done"; key: string; ok: boolean }
  | { type: "change-done"; key: string; kind: ChangeKind; ok: boolean; message?: string }
  | { type: "apply-done"; ok: boolean; applied: number; failed?: string };

export interface ApplyOptions {
  plan: Plan;
  state: State;
  transport: Transport;
  /** Called after each successful change and at the end, to persist the state. */
  persist?: (state: State) => Promise<void>;
  onEvent?: (event: ApplyEvent) => void;
  onOutput?: (chunk: string, stream: "stdout" | "stderr") => void;
}

export interface ApplyResult {
  ok: boolean;
  applied: { key: string; kind: ChangeKind }[];
  failed?: { key: string; step?: string; message: string };
  state: State;
}

function stepLabel(step: PlannedStep): string {
  return step.type === "run" ? step.command : `render ${step.template} -> ${step.dest}`;
}

function checkLabel(check: PlannedCheck): string {
  return check.description
    ? `${check.description} (${check.type === "http" ? check.url : check.command})`
    : check.type === "http"
      ? `http ${check.url} -> ${check.expect}`
      : check.command;
}

/**
 * Execute a plan on a transport, updating the state as tools succeed.
 * Fail-fast: the first failed step or verify check stops the apply.
 */
export async function applyPlan(options: ApplyOptions): Promise<ApplyResult> {
  const { plan, transport } = options;
  const state = structuredClone(options.state);
  const emit = options.onEvent ?? (() => {});
  const applied: { key: string; kind: ChangeKind }[] = [];
  let failed: ApplyResult["failed"];

  if (plan.errors.length > 0) {
    const message = `Plan has errors: ${plan.errors.join("; ")}`;
    emit({ type: "apply-done", ok: false, applied: 0, failed: message });
    return { ok: false, applied, failed: { key: "-", message }, state };
  }

  for (const change of plan.changes) {
    emit({ type: "change-start", key: change.key, kind: change.kind, name: change.name });
    let failure: string | undefined;
    const rendered: Record<string, string> = {};

    for (let index = 0; index < change.steps.length; index++) {
      const step = change.steps[index]!;
      const label = stepLabel(step);
      emit({ type: "step-start", key: change.key, index, total: change.steps.length, label });
      try {
        if (step.type === "run") {
          const command = step.sudo ? `sudo ${step.command}` : step.command;
          const result = await transport.exec(command, {
            timeoutSec: step.timeoutSec,
            onOutput: options.onOutput,
          });
          if (result.exitCode !== 0) {
            const tail = result.stderr.trim().split("\n").slice(-3).join(" | ");
            failure = `command failed (exit ${result.exitCode}): ${step.command}${tail ? ` — ${tail}` : ""}`;
            emit({
              type: "step-done",
              key: change.key,
              index,
              total: change.steps.length,
              ok: false,
              exitCode: result.exitCode,
            });
            break;
          }
          emit({
            type: "step-done",
            key: change.key,
            index,
            total: change.steps.length,
            ok: true,
            exitCode: 0,
          });
        } else {
          await transport.writeFile(step.dest, step.content, step.mode);
          rendered[step.dest] = step.sha256;
          emit({ type: "step-done", key: change.key, index, total: change.steps.length, ok: true });
        }
      } catch (error) {
        failure = (error as Error).message;
        emit({ type: "step-done", key: change.key, index, total: change.steps.length, ok: false });
        break;
      }
    }

    if (!failure) {
      for (const check of change.verify) {
        const label = checkLabel(check);
        emit({ type: "verify-start", key: change.key, label });
        try {
          const result = await transport.exec(check.command, {
            timeoutSec: check.type === "http" ? check.timeoutSec : undefined,
          });
          let ok: boolean;
          if (check.type === "http") {
            ok = result.exitCode === 0 && Number.parseInt(result.stdout.trim(), 10) === check.expect;
          } else {
            ok = result.exitCode === check.expectExit;
          }
          if (!ok) {
            const detail =
              check.type === "http" ? `status ${result.stdout.trim() || "?"}` : `exit ${result.exitCode}`;
            failure = `verify failed: ${label} (${detail})`;
            emit({ type: "verify-done", key: change.key, ok: false });
            break;
          }
          emit({ type: "verify-done", key: change.key, ok: true });
        } catch (error) {
          failure = `verify error: ${label}: ${(error as Error).message}`;
          emit({ type: "verify-done", key: change.key, ok: false });
          break;
        }
      }
    }

    const now = new Date().toISOString();
    state.updatedAt = now;
    if (!failure) {
      if (change.kind === "remove") {
        delete state.tools[change.key];
      } else {
        const previous = state.tools[change.key];
        state.tools[change.key] = {
          module: change.module,
          tool: change.tool,
          options: change.options,
          files: { ...(previous?.files ?? {}), ...rendered },
          installedAt: previous?.installedAt ?? now,
          updatedAt: now,
          source: "apply",
        };
      }
      applied.push({ key: change.key, kind: change.kind });
      emit({ type: "change-done", key: change.key, kind: change.kind, ok: true });
      if (options.persist) await options.persist(state);
    } else {
      failed = { key: change.key, message: failure };
      emit({ type: "change-done", key: change.key, kind: change.kind, ok: false, message: failure });
      break;
    }
  }

  state.updatedAt = new Date().toISOString();
  state.target = plan.target ?? state.target;
  state.blueprintHash = plan.blueprintHash;
  if (options.persist) await options.persist(state);

  const ok = failed === undefined;
  emit({
    type: "apply-done",
    ok,
    applied: applied.length,
    failed: failed ? `${failed.key}: ${failed.message}` : undefined,
  });
  return { ok, applied, failed, state };
}
