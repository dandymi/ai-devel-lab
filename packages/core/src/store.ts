import { access, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { Blueprint, DeveraConfig, State, Target } from "@devera/shared";
import { ConfigSchema, emptyConfig, emptyState, formatZodIssues } from "@devera/shared";
import { parse as parseToml, stringify as stringifyToml } from "smol-toml";
import { LabError } from "./errors.js";

/** Default configuration file name (single TOML file managed by CLI, web and desktop). */
export const CONFIG_FILE_NAME = "devera.toml";

/** Devera config directory: DEVERA_HOME, or `$XDG_CONFIG_HOME/devera` / `~/.config/devera`. */
export function getDeveraHome(): string {
  const fromEnv = process.env.DEVERA_HOME?.trim();
  if (fromEnv) return path.resolve(fromEnv);
  const xdg = process.env.XDG_CONFIG_HOME?.trim();
  return path.join(xdg || path.join(os.homedir(), ".config"), "devera");
}

/** Path of the TOML configuration file (explicit argument, DEVERA_CONFIG, or default). */
export function getConfigPath(explicit?: string): string {
  if (explicit) return path.resolve(explicit);
  const fromEnv = process.env.DEVERA_CONFIG?.trim();
  if (fromEnv) return path.resolve(fromEnv);
  return path.join(getDeveraHome(), CONFIG_FILE_NAME);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Fill key-derived fields from table keys so hand-written TOML stays short:
 * `[targets.<id>]` → `id`, `[blueprints.<name>]` → `name`, `[state.<target>]` → `target`.
 */
export function normalizeConfigRaw(raw: unknown): unknown {
  if (!isObject(raw)) return raw;
  const out: Record<string, unknown> = { ...raw };
  const tables: [string, string][] = [
    ["targets", "id"],
    ["blueprints", "name"],
    ["state", "target"],
  ];
  for (const [table, idField] of tables) {
    const entries = raw[table];
    if (!isObject(entries)) continue;
    const mapped: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(entries)) {
      mapped[key] = isObject(value) ? { ...value, [idField]: value[idField] ?? key } : value;
    }
    out[table] = mapped;
  }
  return out;
}

export function parseConfigText(text: string, source = CONFIG_FILE_NAME): DeveraConfig {
  let raw: unknown;
  try {
    raw = parseToml(text);
  } catch (error) {
    throw new LabError("CONFIG_TOML", `Invalid TOML in ${source}: ${(error as Error).message}`);
  }
  const parsed = ConfigSchema.safeParse(normalizeConfigRaw(raw));
  if (!parsed.success) {
    throw new LabError("CONFIG_INVALID", `Invalid config ${source}: ${formatZodIssues(parsed.error)}`);
  }
  const config = parsed.data;
  // The table key is authoritative for identity fields
  for (const [key, value] of Object.entries(config.targets)) value.id = key;
  for (const [key, value] of Object.entries(config.blueprints)) value.name = key;
  for (const [key, value] of Object.entries(config.state)) value.target = key;
  return config;
}

async function fileExists(target: string): Promise<boolean> {
  try {
    await access(target);
    return true;
  } catch {
    return false;
  }
}

export async function loadConfigFile(configPath: string): Promise<DeveraConfig> {
  if (!(await fileExists(configPath))) return emptyConfig();
  const text = await readFile(configPath, "utf8");
  if (!text.trim()) return emptyConfig();
  return parseConfigText(text, configPath);
}

/** Serialize the configuration to TOML (key-derived fields omitted from the output). */
export function serializeConfig(config: DeveraConfig): string {
  const targets: Record<string, unknown> = {};
  for (const [key, target] of Object.entries(config.targets)) {
    const { id: _id, ...rest } = target;
    targets[key] = rest;
  }
  const blueprints: Record<string, unknown> = {};
  for (const [key, blueprint] of Object.entries(config.blueprints)) {
    const { name: _name, ...rest } = blueprint;
    blueprints[key] = rest;
  }
  const state: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(config.state)) {
    const { target: _target, ...rest } = entry;
    state[key] = rest;
  }
  const doc: Record<string, unknown> = { version: config.version };
  if (Object.keys(config.settings).length > 0) doc.settings = config.settings;
  if (Object.keys(targets).length > 0) doc.targets = targets;
  if (Object.keys(blueprints).length > 0) doc.blueprints = blueprints;
  if (Object.keys(state).length > 0) doc.state = state;
  return stringifyToml(doc);
}

export async function saveConfigFile(configPath: string, config: DeveraConfig): Promise<void> {
  await mkdir(path.dirname(configPath), { recursive: true });
  const tmp = `${configPath}.tmp`;
  await writeFile(tmp, `${serializeConfig(config)}\n`, { encoding: "utf8", mode: 0o600 });
  await rename(tmp, configPath);
}

// --- Helpers over the config object ---------------------------------------------

export function getTarget(config: DeveraConfig, id: string): Target | undefined {
  return config.targets[id];
}

export function upsertTarget(config: DeveraConfig, target: Target): void {
  config.targets[target.id] = target;
}

export function removeTarget(config: DeveraConfig, id: string): boolean {
  if (!(id in config.targets)) return false;
  delete config.targets[id];
  return true;
}

export function getBlueprint(config: DeveraConfig, name: string): Blueprint | undefined {
  return config.blueprints[name];
}

export function setBlueprint(config: DeveraConfig, blueprint: Blueprint): void {
  config.blueprints[blueprint.name] = blueprint;
}

export function removeBlueprint(config: DeveraConfig, name: string): boolean {
  if (!(name in config.blueprints)) return false;
  delete config.blueprints[name];
  return true;
}

/** State of a target/blueprint key (`emptyState` when nothing was recorded yet). */
export function getConfigState(config: DeveraConfig, key: string): State {
  return config.state[key] ?? emptyState(key);
}

export function setConfigState(config: DeveraConfig, key: string, state: State): void {
  config.state[key] = { ...state, target: key };
}

export function listStateKeys(config: DeveraConfig): string[] {
  return Object.keys(config.state).sort();
}
