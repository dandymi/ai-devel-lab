#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import type { Catalog } from "@devera/catalog";
import { defaultCatalogDir, loadCatalog, validateCatalog } from "@devera/catalog";
import type { ApplyEvent, Plan } from "@devera/core";
import {
  applyPlan,
  createTransport,
  getBlueprint,
  getConfigPath,
  getConfigState,
  getTarget,
  importLegacy,
  LabError,
  listStateKeys,
  loadConfigFile,
  makePlan,
  parseEnv,
  planToJson,
  removeTarget,
  resolveBlueprint,
  saveConfigFile,
  setBlueprint,
  setConfigState,
  upsertTarget,
} from "@devera/core";
import type { Target, ToolManifest } from "@devera/shared";
import { emptyState, formatZodIssues, slugify, TargetSchema } from "@devera/shared";
import { Command } from "commander";

const VERSION = "2.0.0-dev";
const useColor = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;
const style = (code: number, text: string): string => (useColor ? `\x1b[${code}m${text}\x1b[0m` : text);
const bold = (text: string) => style(1, text);
const dim = (text: string) => style(2, text);
const green = (text: string) => style(32, text);
const yellow = (text: string) => style(33, text);
const red = (text: string) => style(31, text);
const cyan = (text: string) => style(36, text);

function handle<A extends unknown[]>(fn: (...args: A) => Promise<void>): (...args: A) => Promise<void> {
  return async (...args: A) => {
    try {
      await fn(...args);
    } catch (error) {
      if (error instanceof LabError) {
        console.error(red(`error [${error.code}]: ${error.message}`));
      } else if (error instanceof Error) {
        console.error(red(`error: ${error.message}`));
      } else {
        throw error;
      }
      process.exitCode = 1;
    }
  };
}

function optsOf(command: Command): { config?: string; catalog?: string } {
  return command.optsWithGlobals() as { config?: string; catalog?: string };
}

async function catalogFrom(command: Command): Promise<Catalog> {
  const globals = optsOf(command);
  return await loadCatalog(globals.catalog ? path.resolve(globals.catalog) : defaultCatalogDir());
}

function configPathFrom(command: Command): string {
  return getConfigPath(optsOf(command).config);
}

function printTool(tool: ToolManifest): void {
  console.log(`${bold(tool.id)}  ${dim(tool.name)}`);
  console.log(`  ${tool.description}`);
  if (tool.provides.length) console.log(`  provides: ${tool.provides.join(", ")}`);
  const reqs = tool.requires.map((req) => {
    const target = req.tool
      ? `${req.module}/${Array.isArray(req.tool) ? req.tool.join("|") : req.tool}`
      : req.module;
    const caps = req.capabilities.length ? ` [${req.capabilities.join(", ")}]` : "";
    return `${target}${caps}${req.optional ? " (optional)" : ""}`;
  });
  if (reqs.length) console.log(`  requires: ${reqs.join("; ")}`);
  if (tool.conflicts.length) console.log(`  conflicts: ${tool.conflicts.join(", ")}`);
  if (tool.services.length) console.log(`  services: ${tool.services.join(", ")}`);
  if (tool.options.length) {
    console.log("  options:");
    for (const option of tool.options) {
      const def = option.default !== undefined ? ` default=${JSON.stringify(option.default)}` : "";
      const values = option.values ? ` values=${option.values.join("|")}` : "";
      console.log(
        `    - ${option.key} (${option.type}${values}${def})${option.description ? `: ${option.description}` : ""}`,
      );
    }
  }
  const r = tool.resources;
  const res = [
    r.ramMb !== undefined ? `ram ${r.ramMb}MB` : "",
    r.diskGb !== undefined ? `disk ${r.diskGb}GB` : "",
    r.imageGb !== undefined ? `image ${r.imageGb}GB` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  if (res) console.log(`  resources: ${res}`);
  console.log(
    `  actions: install ${tool.actions.install.length} · update ${tool.actions.update.length} · verify ${tool.actions.verify.length} · remove ${tool.actions.remove.length}`,
  );
  if (tool.legacyStep) console.log(`  legacy step: ${tool.legacyStep}`);
}

function printPlan(plan: Plan): void {
  console.log(
    `${bold("Blueprint")} ${plan.blueprintName}  ${dim("→")}  ${bold("target")} ${plan.target ?? "(none)"}`,
  );
  console.log(
    `${dim("Estimated resources")} ~${plan.resources.ramMb} MB RAM · ~${plan.resources.diskGb} GB disk${plan.resources.imageGb ? ` · ~${plan.resources.imageGb} GB images` : ""}`,
  );
  for (const warning of plan.warnings) console.log(yellow(`warning: ${warning}`));
  for (const error of plan.errors) console.log(red(`error: ${error}`));
  if (plan.changes.length === 0) {
    console.log(green("No changes: the target state is up to date."));
  }
  for (const change of plan.changes) {
    const color = change.kind === "remove" ? red : change.kind === "update" ? yellow : green;
    console.log(`\n${color(`[${change.kind}]`)} ${bold(change.key)} ${dim(`— ${change.name}`)}`);
    change.steps.forEach((step, index) => {
      const label =
        step.type === "run"
          ? `run     ${step.command}`
          : `render  ${step.template} -> ${step.dest} (mode ${step.mode}, sha ${step.sha256.slice(0, 12)})`;
      console.log(`  ${index + 1}. ${label}${step.description ? dim(`  # ${step.description}`) : ""}`);
    });
    for (const check of change.verify) {
      const label = check.type === "http" ? `http ${check.url} -> ${check.expect}` : `cmd  ${check.command}`;
      console.log(`  ${dim("verify:")} ${label}`);
    }
  }
  if (plan.unchanged.length) {
    console.log(`\n${dim(`unchanged (${plan.unchanged.length}): ${plan.unchanged.join(", ")}`)}`);
  }
}

async function confirm(question: string): Promise<boolean> {
  if (!process.stdin.isTTY) {
    throw new LabError("NON_INTERACTIVE", "Confirmation required: pass --yes in non-interactive mode");
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = (await rl.question(question)).trim().toLowerCase();
    return answer === "y" || answer === "yes" || answer === "s" || answer === "si";
  } finally {
    rl.close();
  }
}

function printEvent(event: ApplyEvent): void {
  switch (event.type) {
    case "change-start":
      console.log(`\n${cyan(`[${event.kind}]`)} ${bold(event.key)} ${dim(`— ${event.name}`)}`);
      break;
    case "step-start":
      console.log(`  ${event.index + 1}/${event.total} → ${event.label}`);
      break;
    case "step-done":
      break;
    case "verify-start":
      console.log(`  verify: ${event.label}`);
      break;
    case "verify-done":
      if (!event.ok) console.log(red("  verify FAILED"));
      break;
    case "change-done":
      console.log(
        event.ok
          ? green(`  ✓ ${event.key} ${event.kind}ed`)
          : red(`  ✗ ${event.key}: ${event.message ?? "failed"}`),
      );
      break;
    default:
      break;
  }
}

const program = new Command();
program
  .name("devera")
  .description(
    "Devera — Development Remote AI: prepare one or more remote servers as AI-assisted development environments",
  )
  .version(VERSION)
  .option(
    "--config <file>",
    "TOML configuration file (default: ~/.config/devera/devera.toml or DEVERA_CONFIG)",
  )
  .option("--catalog <dir>", "catalog directory (default: the bundled catalog)");

// ---------------------------------------------------------------------------
// catalog
// ---------------------------------------------------------------------------
const catalogCmd = program.command("catalog").description("Inspect the module/tool catalog");

catalogCmd
  .command("list")
  .description("List modules and their tools")
  .option("--json", "print JSON")
  .action(
    handle(async (options: { json?: boolean }, command: Command) => {
      const catalog = await catalogFrom(command);
      const modules = [...catalog.modules.values()];
      if (options.json) {
        console.log(
          JSON.stringify(
            {
              modules: modules.map((mod) => ({
                id: mod.id,
                name: mod.name,
                description: mod.description,
                priority: mod.priority,
                lifecycle: mod.lifecycle,
                optional: mod.optional,
                multiple: mod.multiple,
                requires: mod.requires,
                tools: [...mod.tools.values()].map((tool) => ({
                  id: tool.id,
                  name: tool.name,
                  description: tool.description,
                  provides: tool.provides,
                })),
              })),
            },
            null,
            2,
          ),
        );
        return;
      }
      for (const mod of modules) {
        const flags = [
          mod.lifecycle ? "lifecycle" : "",
          mod.optional ? "" : "required",
          mod.multiple ? "multiple" : "single",
        ]
          .filter(Boolean)
          .join(", ");
        console.log(`\n${bold(mod.id)}  ${dim(`priority ${mod.priority} · ${flags}`)}  ${mod.name}`);
        console.log(`  ${dim(mod.description)}`);
        for (const tool of mod.tools.values()) {
          console.log(`  • ${green(tool.id)} ${dim(`— ${tool.name}`)}`);
        }
      }
    }),
  );

catalogCmd
  .command("show <ref>")
  .description("Show a module (id) or a tool (module/tool)")
  .action(
    handle(async (ref: string, _options: unknown, command: Command) => {
      const catalog = await catalogFrom(command);
      if (ref.includes("/")) {
        const [moduleId, toolId] = ref.split("/");
        const tool = moduleId && toolId ? catalog.modules.get(moduleId)?.tools.get(toolId) : undefined;
        if (!tool) throw new LabError("CATALOG_TOOL", `Tool "${ref}" not found`);
        printTool(tool);
        return;
      }
      const mod = catalog.modules.get(ref);
      if (!mod) throw new LabError("CATALOG_MODULE", `Module "${ref}" not found`);
      console.log(`${bold(mod.id)}  ${mod.name}  ${dim(`priority ${mod.priority}`)}`);
      console.log(`  ${mod.description}`);
      if (mod.requires.length) console.log(`  requires modules: ${mod.requires.join(", ")}`);
      console.log(`  lifecycle=${mod.lifecycle} optional=${mod.optional} multiple=${mod.multiple}`);
      for (const tool of mod.tools.values()) {
        console.log(`\n${dim("─".repeat(40))}`);
        printTool(tool);
      }
    }),
  );

catalogCmd
  .command("validate")
  .description("Validate the catalog (schema + references + templates)")
  .option("--json", "print JSON")
  .action(
    handle(async (options: { json?: boolean }, command: Command) => {
      const catalog = await catalogFrom(command);
      const errors = validateCatalog(catalog);
      if (options.json) {
        console.log(
          JSON.stringify(
            {
              modules: catalog.modules.size,
              tools: [...catalog.modules.values()].reduce((sum, mod) => sum + mod.tools.size, 0),
              errors,
            },
            null,
            2,
          ),
        );
      } else if (errors.length === 0) {
        const toolCount = [...catalog.modules.values()].reduce((sum, mod) => sum + mod.tools.size, 0);
        console.log(green(`catalog OK: ${catalog.modules.size} modules, ${toolCount} tools`));
      } else {
        for (const error of errors) console.log(red(`error: ${error}`));
      }
      if (errors.length > 0) process.exitCode = 1;
    }),
  );

// ---------------------------------------------------------------------------
// targets
// ---------------------------------------------------------------------------
const targetsCmd = program.command("targets").description("Manage the server inventory (in devera.toml)");

targetsCmd
  .command("add <id>")
  .description("Add or update a target")
  .option("--host <host>", "SSH host")
  .option("--port <port>", "SSH port", "22")
  .option("--user <user>", "SSH user")
  .option("--key <path>", "SSH private key path")
  .option("--workdir <dir>", "lab root on the target", "/opt/arch")
  .option("--name <name>", "display name")
  .option("--mode <mode>", "ssh | local", "ssh")
  .option("--tags <tags>", "comma-separated tags")
  .action(
    handle(
      async (
        id: string,
        options: {
          host?: string;
          port: string;
          user?: string;
          key?: string;
          workdir: string;
          name?: string;
          mode: string;
          tags?: string;
        },
        command: Command,
      ) => {
        const candidate: Record<string, unknown> = {
          id,
          mode: options.mode,
          port: Number.parseInt(options.port, 10),
          workdir: options.workdir,
          tags: options.tags
            ? options.tags
                .split(",")
                .map((tag) => tag.trim())
                .filter(Boolean)
            : [],
        };
        if (options.host) candidate.host = options.host;
        if (options.user) candidate.user = options.user;
        if (options.key) candidate.key = options.key;
        if (options.name) candidate.name = options.name;
        const parsed = TargetSchema.safeParse(candidate);
        if (!parsed.success) {
          throw new LabError("TARGET_INVALID", formatZodIssues(parsed.error));
        }
        const configPath = configPathFrom(command);
        const config = await loadConfigFile(configPath);
        upsertTarget(config, parsed.data);
        await saveConfigFile(configPath, config);
        console.log(green(`target "${parsed.data.id}" saved (${configPath})`));
      },
    ),
  );

targetsCmd
  .command("list")
  .description("List targets")
  .option("--json", "print JSON")
  .action(
    handle(async (options: { json?: boolean }, command: Command) => {
      const config = await loadConfigFile(configPathFrom(command));
      const targets = Object.values(config.targets);
      if (options.json) {
        console.log(JSON.stringify(targets, null, 2));
        return;
      }
      if (targets.length === 0) {
        console.log(
          dim("no targets configured — add one with `devera targets add <id> --host ... --user ...`"),
        );
        return;
      }
      for (const target of targets) {
        const where = target.mode === "local" ? "local" : `${target.user}@${target.host}:${target.port}`;
        console.log(
          `${bold(target.id)}  ${cyan(where)}  ${dim(`workdir=${target.workdir}${target.key ? ` key=${target.key}` : ""}`)}`,
        );
      }
    }),
  );

targetsCmd
  .command("remove <id>")
  .description("Remove a target")
  .action(
    handle(async (id: string, _options: unknown, command: Command) => {
      const configPath = configPathFrom(command);
      const config = await loadConfigFile(configPath);
      if (!removeTarget(config, id)) throw new LabError("TARGET_NOT_FOUND", `Target "${id}" not found`);
      await saveConfigFile(configPath, config);
      console.log(green(`target "${id}" removed`));
    }),
  );

targetsCmd
  .command("test <id>")
  .description("Test a target: SSH, Docker/Compose, sudo access")
  .option("--strict", "exit 1 unless Docker, Compose and passwordless sudo are available")
  .action(
    handle(async (id: string, options: { strict?: boolean }, command: Command) => {
      const config = await loadConfigFile(configPathFrom(command));
      const target = getTarget(config, id);
      if (!target) throw new LabError("TARGET_NOT_FOUND", `Target "${id}" not found`);
      const transport = createTransport(target);
      try {
        const script = [
          'echo "os=$(uname -sr)"',
          'echo "host=$(hostname)"',
          'echo "user=$(id -un)"',
          'if command -v docker >/dev/null 2>&1; then echo "docker=$(docker --version)"; else echo "docker=missing"; fi',
          'if docker compose version >/dev/null 2>&1; then echo "compose=ok"; else echo "compose=missing"; fi',
          'if command -v sudo >/dev/null 2>&1; then if sudo -n true 2>/dev/null; then echo "sudo=passwordless"; elif id -nG 2>/dev/null | grep -qwE "sudo|wheel|admin"; then echo "sudo=password-required"; else echo "sudo=not-allowed"; fi; else echo "sudo=missing"; fi',
        ].join("; ");
        const result = await transport.exec(script);
        if (result.stderr.trim()) console.error(dim(result.stderr.trim()));
        const facts = new Map<string, string>();
        for (const line of result.stdout.split("\n")) {
          const at = line.indexOf("=");
          if (at > 0) facts.set(line.slice(0, at).trim(), line.slice(at + 1).trim());
        }
        for (const [key, value] of facts) {
          console.log(`${bold(key.padEnd(8))} ${value}`);
        }
        if (result.exitCode !== 0) {
          process.exitCode = 1;
          console.error(red(`target "${id}" test failed (exit ${result.exitCode})`));
          return;
        }
        const warnings: string[] = [];
        if (!facts.get("docker") || facts.get("docker") === "missing") {
          warnings.push("Docker Engine is missing — step 01 (init-host) installs it");
        }
        if (facts.get("compose") !== "ok") {
          warnings.push("Docker Compose plugin is missing — install docker-compose-plugin");
        }
        const sudo = facts.get("sudo");
        if (sudo === "password-required") {
          warnings.push(
            `user "${facts.get("user") ?? target.user}" needs a password for sudo — for non-interactive apply grant NOPASSWD in /etc/sudoers.d/`,
          );
        } else if (sudo !== "passwordless") {
          warnings.push(
            `user "${facts.get("user") ?? target.user}" cannot use sudo (${sudo ?? "unknown"}) — add it to the sudo group`,
          );
        }
        for (const message of warnings) console.log(yellow(`warning: ${message}`));
        if (options.strict && warnings.length > 0) {
          process.exitCode = 1;
          console.error(red(`target "${id}" is not ready (strict)`));
        } else {
          console.log(green(`target "${id}" reachable${warnings.length ? " (with warnings)" : ""}`));
        }
      } finally {
        await transport.close();
      }
    }),
  );

// ---------------------------------------------------------------------------
// import-legacy
// ---------------------------------------------------------------------------
program
  .command("import-legacy")
  .description("Import the legacy .env (and lab-state.json) into devera.toml (target, blueprint, state)")
  .requiredOption("--env <file>", "legacy .env file")
  .option("--state <file>", "legacy config/lab-state.json")
  .option("--target <id>", "target id (default: slug of SERVER_NAME)")
  .option("--name <name>", "blueprint name (default: PROJECT_NAME)")
  .option("--seed-state", "seed the target state from done legacy steps")
  .option("--skip-target", "do not add/update the target in the inventory")
  .option("--force", "overwrite an existing state entry when seeding")
  .action(
    handle(
      async (
        options: {
          env: string;
          state?: string;
          target?: string;
          name?: string;
          seedState?: boolean;
          skipTarget?: boolean;
          force?: boolean;
        },
        command: Command,
      ) => {
        const configPath = configPathFrom(command);
        const catalog = await catalogFrom(command);
        const envText = await readFile(options.env, "utf8");
        const env = parseEnv(envText);
        let legacyState: Record<string, unknown> | undefined;
        if (options.state) {
          legacyState = JSON.parse(await readFile(options.state, "utf8")) as Record<string, unknown>;
        }
        const result = importLegacy({
          env,
          catalog,
          legacyState,
          name: options.name,
          targetId: options.target,
        });
        const config = await loadConfigFile(configPath);
        setBlueprint(config, result.blueprint);
        if (result.target && !options.skipTarget) {
          upsertTarget(config, result.target);
        }
        if (options.seedState && result.state && result.target) {
          const existing = config.state[result.target.id];
          if (existing && !options.force) {
            console.log(yellow(`state for "${result.target.id}" already exists — use --force to overwrite`));
          } else {
            setConfigState(config, result.target.id, result.state);
            console.log(
              green(`state seeded: ${Object.keys(result.state.tools).length} tools from legacy steps`),
            );
          }
        }
        await saveConfigFile(configPath, config);
        console.log(green(`blueprint "${result.blueprint.name}" saved in ${configPath}`));
        if (result.target && !options.skipTarget) {
          console.log(
            green(
              `target "${result.target.id}" saved: ${result.target.user}@${result.target.host}:${result.target.port}`,
            ),
          );
        }
        const resolution = resolveBlueprint(catalog, result.blueprint);
        for (const warning of [...result.warnings, ...resolution.warnings])
          console.log(yellow(`warning: ${warning}`));
        for (const error of resolution.errors) console.log(red(`error: ${error}`));
        console.log(
          `modules: ${Object.keys(result.blueprint.modules).length} · tools: ${resolution.tools.length}`,
        );
        if (resolution.errors.length > 0) process.exitCode = 1;
      },
    ),
  );

// ---------------------------------------------------------------------------
// plan
// ---------------------------------------------------------------------------
program
  .command("plan")
  .description("Compute the plan for a blueprint in devera.toml (no changes applied)")
  .requiredOption("--blueprint <name>", "blueprint name from the configuration file")
  .option("--target <id>", "target id (default: blueprint target)")
  .option("--force", "plan a full re-apply of all selected tools")
  .option("--json", "print JSON")
  .action(
    handle(
      async (
        options: { blueprint: string; target?: string; force?: boolean; json?: boolean },
        command: Command,
      ) => {
        const configPath = configPathFrom(command);
        const config = await loadConfigFile(configPath);
        const catalog = await catalogFrom(command);
        const blueprint = getBlueprint(config, options.blueprint);
        if (!blueprint) {
          const names = Object.keys(config.blueprints).sort();
          throw new LabError(
            "BLUEPRINT_NOT_FOUND",
            `Blueprint "${options.blueprint}" not found in ${configPath}${names.length ? ` (available: ${names.join(", ")})` : ""}`,
          );
        }
        const targetRef = options.target ?? blueprint.target;
        let target: Target | undefined;
        if (targetRef) {
          target = getTarget(config, targetRef);
          if (!target) {
            if (options.target) {
              throw new LabError("TARGET_NOT_FOUND", `Target "${targetRef}" not found in ${configPath}`);
            }
            console.error(yellow(`warning: blueprint target "${targetRef}" is not defined — using defaults`));
          }
        }
        const stateKey = targetRef ?? slugify(blueprint.name);
        const state = getConfigState(config, stateKey);
        const resolution = resolveBlueprint(catalog, blueprint);
        const plan = await makePlan({ catalog, resolution, state, target, force: options.force });
        if (options.json) {
          console.log(JSON.stringify(planToJson(plan), null, 2));
        } else {
          printPlan(plan);
        }
        if (plan.errors.length > 0) process.exitCode = 1;
      },
    ),
  );

// ---------------------------------------------------------------------------
// apply
// ---------------------------------------------------------------------------
program
  .command("apply")
  .description("Apply a blueprint from devera.toml to its target (SSH or local)")
  .requiredOption("--blueprint <name>", "blueprint name from the configuration file")
  .option("--target <id>", "target id (default: blueprint target)")
  .option("--force", "re-apply every selected tool")
  .option("--yes", "do not ask for confirmation")
  .action(
    handle(
      async (
        options: { blueprint: string; target?: string; force?: boolean; yes?: boolean },
        command: Command,
      ) => {
        const configPath = configPathFrom(command);
        const config = await loadConfigFile(configPath);
        const catalog = await catalogFrom(command);
        const blueprint = getBlueprint(config, options.blueprint);
        if (!blueprint)
          throw new LabError(
            "BLUEPRINT_NOT_FOUND",
            `Blueprint "${options.blueprint}" not found in ${configPath}`,
          );
        const targetRef = options.target ?? blueprint.target;
        if (!targetRef) {
          throw new LabError(
            "TARGET_REQUIRED",
            "apply needs a target: pass --target <id> or set `target` in the blueprint",
          );
        }
        const target = getTarget(config, targetRef);
        if (!target)
          throw new LabError("TARGET_NOT_FOUND", `Target "${targetRef}" not found in ${configPath}`);
        const stateKey = target.id;
        const state = getConfigState(config, stateKey);
        const resolution = resolveBlueprint(catalog, blueprint);
        const plan = await makePlan({ catalog, resolution, state, target, force: options.force });
        if (plan.errors.length > 0) {
          printPlan(plan);
          throw new LabError("PLAN_ERRORS", "the plan has errors — fix them before applying");
        }
        if (plan.changes.length === 0) {
          console.log(green("Nothing to apply: the target state is up to date."));
          return;
        }
        printPlan(plan);
        if (!options.yes) {
          const ok = await confirm(`\nApply ${plan.changes.length} change(s) to "${target.id}"? [y/N] `);
          if (!ok) {
            console.log("canceled");
            return;
          }
        }
        const transport = createTransport(target);
        try {
          const result = await applyPlan({
            plan,
            state,
            transport,
            persist: async (next) => {
              setConfigState(config, stateKey, next);
              await saveConfigFile(configPath, config);
            },
            onEvent: printEvent,
            onOutput: (chunk) => process.stdout.write(chunk),
          });
          if (!result.ok) {
            console.log(
              red(`\napply failed: ${result.failed?.key ?? "?"} — ${result.failed?.message ?? "error"}`),
            );
            process.exitCode = 1;
          } else {
            console.log(
              green(`\napply completed: ${result.applied.length} change(s) applied to "${target.id}"`),
            );
          }
        } finally {
          await transport.close();
        }
      },
    ),
  );

// ---------------------------------------------------------------------------
// status
// ---------------------------------------------------------------------------
program
  .command("status")
  .description("Show the recorded state of a target (or list targets with state)")
  .option("--target <id>", "target id")
  .option("--json", "print JSON")
  .action(
    handle(async (options: { target?: string; json?: boolean }, command: Command) => {
      const config = await loadConfigFile(configPathFrom(command));
      if (!options.target) {
        const ids = listStateKeys(config);
        if (ids.length === 0) {
          console.log(dim("no target state recorded yet"));
          return;
        }
        for (const id of ids) {
          const state = config.state[id] ?? emptyState(id);
          console.log(
            `${bold(id)}  ${dim(`updated ${state.updatedAt} · ${Object.keys(state.tools).length} tools`)}`,
          );
        }
        return;
      }
      const state = getConfigState(config, options.target);
      if (options.json) {
        console.log(JSON.stringify(state, null, 2));
        return;
      }
      console.log(`${bold(options.target)}  ${dim(`updated ${state.updatedAt}`)}`);
      if (state.blueprintHash) console.log(dim(`blueprint hash ${state.blueprintHash.slice(0, 16)}`));
      const keys = Object.keys(state.tools).sort();
      if (keys.length === 0) {
        console.log(dim("no tools recorded in state"));
        return;
      }
      for (const key of keys) {
        const entry = state.tools[key]!;
        const optionsText = Object.keys(entry.options ?? {}).length
          ? `  ${dim(JSON.stringify(entry.options))}`
          : "";
        console.log(
          `  ${green(key)}${optionsText}  ${dim(`(${entry.source ?? "apply"}, ${entry.installedAt})`)}`,
        );
      }
    }),
  );

// ---------------------------------------------------------------------------
// serve (web edition: API + PWA)
// ---------------------------------------------------------------------------
program
  .command("serve")
  .description("Start the Devera web UI + API server (PWA edition)")
  .option("--port <port>", "listen port", "4310")
  .option("--host <host>", "listen host", "127.0.0.1")
  .option("--static <dir>", "web UI build directory (default: apps/web/dist)")
  .action(
    handle(async (options: { port: string; host: string; static?: string }, command: Command) => {
      const { startServer } = await import("@devera/server");
      const globals = optsOf(command);
      const started = await startServer({
        configPath: configPathFrom(command),
        catalogDir: globals.catalog ? path.resolve(globals.catalog) : undefined,
        staticDir: options.static,
        mode: "web",
        version: VERSION,
        port: Number.parseInt(options.port, 10),
        host: options.host,
      });
      console.log(green(`Devera web UI: ${started.url}`));
      console.log(dim(`config: ${started.configPath}`));
      if (!started.staticDir) {
        console.log(
          yellow("warning: web UI build not found — build it with: pnpm --filter @devera/web build"),
        );
      }
    }),
  );

program.parseAsync(process.argv).catch((error) => {
  console.error(red(error instanceof Error ? error.message : String(error)));
  process.exitCode = 1;
});
