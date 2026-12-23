import { homedir } from "node:os";
import type { Catalog } from "@devera/catalog";
import type { Blueprint, State, Target, ToolState } from "@devera/shared";
import { BlueprintSchema, emptyState, slugify } from "@devera/shared";
import { resolveBlueprint } from "./resolver.js";

/**
 * Parse a shell-style .env file: `KEY=value`, optional `export`, single/double quotes,
 * inline comments on unquoted values and `$VAR` / `${VAR}` expansion from previously
 * defined variables, the process environment or `$HOME`.
 */
export function parseEnv(
  text: string,
  env: Record<string, string | undefined> = process.env,
): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const match = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match) continue;
    const key = match[1]!;
    const rest = match[2]!;
    let value: string;
    const doubleQuoted = rest.match(/^"((?:[^"\\]|\\.)*)"\s*(?:#.*)?$/);
    const singleQuoted = rest.match(/^'([^']*)'\s*(?:#.*)?$/);
    if (doubleQuoted) {
      value = expandVariables(doubleQuoted[1]!.replace(/\\(["\\$`])/g, "$1"), vars, env);
    } else if (singleQuoted) {
      value = singleQuoted[1]!;
    } else {
      value = expandVariables(rest.replace(/\s+#.*$/, "").trim(), vars, env);
    }
    vars[key] = value;
  }
  return vars;
}

function expandVariables(
  value: string,
  vars: Record<string, string>,
  env: Record<string, string | undefined>,
): string {
  return value.replace(
    /\$\{([A-Za-z_][A-Za-z0-9_]*)\}|\$([A-Za-z_][A-Za-z0-9_]*)/g,
    (_match, braced: string | undefined, bare: string | undefined) => {
      const name = braced ?? bare ?? "";
      if (Object.hasOwn(vars, name)) return vars[name]!;
      if (env[name] !== undefined) return env[name]!;
      if (name === "HOME") return homedir();
      return "";
    },
  );
}

/** Non-secret .env keys copied into blueprint `vars`. */
const VARS_FROM_ENV: [string, string][] = [
  ["lab_root", "LAB_ROOT"],
  ["workspace_path", "WORKSPACE_PATH"],
  ["project_path", "PROJECT_PATH"],
  ["domain", "DOMAIN"],
  ["subdomains", "SUBDOMAINS"],
  ["server_name", "SERVER_NAME"],
  ["network_mode", "NETWORK_MODE"],
  ["server_ip", "SERVER_IP"],
  ["tailnet_name", "TAILNET_NAME"],
  ["monitoring_dir", "MONITORING_DIR"],
  ["ci_dir", "CI_DIR"],
  ["backup_path", "BACKUP_PATH"],
  ["secrets_path", "SECRETS_PATH"],
  ["knowledge_path", "KNOWLEDGE_PATH"],
];

export interface LegacyImportOptions {
  env: Record<string, string>;
  catalog: Catalog;
  /** Parsed `config/lab-state.json` of the legacy CLI (optional). */
  legacyState?: Record<string, unknown>;
  name?: string;
  targetId?: string;
}

export interface LegacyImportResult {
  blueprint: Blueprint;
  target?: Target;
  state?: State;
  warnings: string[];
  seeded: string[];
}

/**
 * Build a blueprint (and target / optional seeded state) from the legacy .env and
 * `config/lab-state.json`. Secret values are never copied: only paths, names and ports.
 */
export function importLegacy(options: LegacyImportOptions): LegacyImportResult {
  const { env, catalog } = options;
  const warnings: string[] = [];
  const name = options.name ?? env.PROJECT_NAME ?? "devera";
  const targetId = options.targetId ?? slugify(env.SERVER_NAME ?? env.SSH_HOST ?? env.SERVER_IP ?? "server");

  const vars: Record<string, string> = {};
  for (const [varName, envKey] of VARS_FROM_ENV) {
    const value = env[envKey];
    if (value) vars[varName] = value;
  }

  // Reference stack of the legacy lab
  const legacySelection: Record<string, string | string[]> = {
    "init-host": "baseline",
    stack: "compose-stack",
    configure: "post-setup",
    network: "caddy",
    data: ["postgres", "mysql"],
    "llm-provider": env.FREEMAPPI_NAME !== undefined ? ["litellm", "freellmapi"] : "litellm",
    git: "gitea",
    agents: ["dev", "hermes", "opencode", "pi", "codex", "multica"],
    observability: "observability-stack",
    monitoring: "portainer",
    knowledge: "shared-knowledge",
    ci: "gitea-actions",
    "ci-runner": "act-runner",
    ide: ["vscode-remote", "openchamber", "paseo"],
    backup: "restic-backup",
    updates: "builtin-updates",
  };

  const modules: Blueprint["modules"] = {};
  for (const [moduleId, selection] of Object.entries(legacySelection)) {
    const mod = catalog.modules.get(moduleId);
    if (!mod) {
      warnings.push(`legacy module "${moduleId}" has no catalog module — skipped`);
      continue;
    }
    const wanted = Array.isArray(selection) ? selection : [selection];
    const available = wanted.filter((toolId) => mod.tools.has(toolId));
    for (const missing of wanted.filter((toolId) => !mod.tools.has(toolId))) {
      warnings.push(`catalog has no tool ${moduleId}/${missing} — skipped`);
    }
    if (available.length === 0) continue;
    modules[moduleId] = {
      tool: available.length === 1 ? available[0]! : available,
      options: {},
    };
  }

  // Target from SSH settings
  let target: Target | undefined;
  const host = env.SSH_HOST || env.SERVER_IP;
  const user = env.SSH_USER;
  if (host && user) {
    const port = Number.parseInt(env.SSH_PORT ?? "22", 10);
    target = {
      id: targetId,
      name: env.SERVER_NAME ?? targetId,
      mode: "ssh",
      host,
      port: Number.isFinite(port) && port > 0 ? port : 22,
      user,
      ...(env.SSH_KEY ? { key: env.SSH_KEY } : {}),
      workdir: env.LAB_ROOT ?? "/opt/arch",
      tags: ["legacy-import"],
    };
  } else {
    warnings.push("SSH_HOST/SERVER_IP or SSH_USER missing in .env — target not generated");
  }

  const blueprint = BlueprintSchema.parse({
    version: 1,
    name,
    ...(target ? { target: targetId } : {}),
    vars,
    modules,
  });

  let state: State | undefined;
  const seeded: string[] = [];
  if (options.legacyState) {
    const resolution = resolveBlueprint(catalog, blueprint);
    state = emptyState(targetId);
    const updatedAt = String(options.legacyState.updated_at ?? new Date().toISOString());
    for (const tool of resolution.tools) {
      const step = tool.manifest.legacyStep;
      if (!step) continue;
      if (options.legacyState[`step_${step}`] === "done") {
        const key = `${tool.module}/${tool.id}`;
        const entry: ToolState = {
          module: tool.module,
          tool: tool.id,
          options: tool.options,
          files: {},
          installedAt: updatedAt,
          source: "legacy",
        };
        state.tools[key] = entry;
        seeded.push(key);
      }
    }
    state.updatedAt = new Date().toISOString();
  }

  return { blueprint, target, state, warnings, seeded };
}
