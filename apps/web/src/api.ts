export interface ResourceTotals {
  ramMb: number;
  diskGb: number;
  imageGb: number;
}

export interface ToolOption {
  key: string;
  type: string;
  default?: unknown;
  description?: string;
  values?: string[];
  required?: boolean;
}

export interface ToolInfo {
  id: string;
  name: string;
  description: string;
  provides: string[];
  resources: ResourceTotals;
  options: ToolOption[];
  legacyStep?: string | null;
}

export interface ModuleInfo {
  id: string;
  name: string;
  description: string;
  priority: number;
  lifecycle: boolean;
  optional: boolean;
  multiple: boolean;
  requires: string[];
  tools: ToolInfo[];
}

export interface TargetInfo {
  id: string;
  name?: string;
  mode: "ssh" | "local";
  host?: string;
  port: number;
  user?: string;
  key?: string;
  workdir: string;
  tags: string[];
}

export interface ModuleSelection {
  tool: string | string[];
  options?: Record<string, unknown>;
}

export interface BlueprintInfo {
  version?: number;
  name?: string;
  target?: string;
  vars: Record<string, string>;
  modules: Record<string, ModuleSelection>;
}

export interface ToolStateInfo {
  module: string;
  tool: string;
  options?: Record<string, unknown>;
  files?: Record<string, string>;
  installedAt: string;
  updatedAt?: string;
  source?: string;
}

export interface StateInfo {
  version?: number;
  target?: string;
  updatedAt: string;
  blueprintHash?: string;
  tools: Record<string, ToolStateInfo>;
}

export interface ConfigFile {
  version: number;
  settings: Record<string, unknown>;
  targets: Record<string, TargetInfo>;
  blueprints: Record<string, BlueprintInfo>;
  state: Record<string, StateInfo>;
}

export interface ServerBlueprintSummary {
  name: string;
  tools: number;
  toolKeys: string[];
  resources: ResourceTotals;
  errors: string[];
  warnings: string[];
}

export interface DashboardServer {
  id: string;
  name: string;
  mode: string;
  host: string | null;
  port: number;
  user: string | null;
  workdir: string;
  blueprints: ServerBlueprintSummary[];
  totals: ResourceTotals;
  stateTools: number;
  stateUpdatedAt: string | null;
}

export interface DashboardData {
  servers: DashboardServer[];
  unassignedBlueprints: string[];
  generatedAt: string;
}

export type FieldType = "string" | "int" | "bool" | "enum" | "list" | "path";

export interface FieldDescriptor {
  key: string;
  label: string;
  type: FieldType;
  default?: unknown;
  values?: string[];
  description?: string;
  requiredInSsh?: boolean;
  sshOnly?: boolean;
  placeholder?: string;
}

export interface ConfigSchemaInfo {
  version: number;
  settings: FieldDescriptor[];
  targetFields: FieldDescriptor[];
}

export interface MetaInfo {
  name: string;
  description: string;
  version: string;
  mode: "web" | "desktop";
  configPath: string;
  catalogDir: string;
  staticDir: string | null;
  platform: string;
}

export interface UpdateStatus {
  mode: "web" | "desktop";
  supported: boolean;
  currentVersion: string;
  latestVersion?: string;
  available: boolean;
  message?: string;
  lastCheckedAt?: string;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
  });
  if (!response.ok) {
    let detail = `${response.status} ${response.statusText}`;
    try {
      const body = (await response.json()) as { error?: string; details?: string; message?: string };
      if (body.error) detail = body.details ? `${body.error}: ${body.details}` : body.error;
      else if (body.message) detail = body.message;
    } catch {
      // keep status text
    }
    throw new Error(detail);
  }
  return (await response.json()) as T;
}

export const api = {
  meta: () => request<MetaInfo>("/api/meta"),
  schema: () => request<ConfigSchemaInfo>("/api/schema"),
  dashboard: () => request<DashboardData>("/api/dashboard"),
  config: () => request<{ configPath: string; config: ConfigFile }>("/api/config"),
  saveConfig: (config: ConfigFile) =>
    request<{ configPath: string; config: ConfigFile }>("/api/config", {
      method: "PUT",
      body: JSON.stringify(config),
    }),
  rawConfig: () => request<{ configPath: string; toml: string }>("/api/config/raw"),
  saveRawConfig: (toml: string) =>
    request<{ configPath: string; config: ConfigFile }>("/api/config/raw", {
      method: "PUT",
      body: JSON.stringify({ toml }),
    }),
  catalog: () => request<{ modules: ModuleInfo[] }>("/api/catalog"),
  updates: () => request<UpdateStatus>("/api/updates"),
  checkUpdates: () => request<UpdateStatus>("/api/updates/check", { method: "POST" }),
  installUpdate: () =>
    request<{ started: boolean; message: string }>("/api/updates/install", { method: "POST" }),
};
