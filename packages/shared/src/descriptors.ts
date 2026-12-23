/**
 * Form metadata for the configuration file, served by the API (`GET /api/schema`) and used by
 * the web/desktop Settings window. Keep these lists in sync with the zod schemas: when a new
 * target field or setting is added to `schema.ts`, add its descriptor here and both UIs (web PWA
 * and Electron desktop) pick it up automatically without touching the React code.
 */

export type FieldType = "string" | "int" | "bool" | "enum" | "list" | "path";

export interface FieldDescriptor {
  key: string;
  label: string;
  type: FieldType;
  default?: unknown;
  values?: string[];
  description?: string;
  /** Required when the target mode is "ssh" (validated by TargetSchema). */
  requiredInSsh?: boolean;
  /** Only shown when the target mode is "ssh". */
  sshOnly?: boolean;
  /** Placeholder shown in the empty input. */
  placeholder?: string;
}

export interface SettingDefinition extends FieldDescriptor {
  key: string;
}

/** Fields of `[targets.<id>]` (`TargetSchema` in schema.ts). */
export const TARGET_FIELDS: FieldDescriptor[] = [
  { key: "name", label: "Display name", type: "string", placeholder: "my-vps" },
  {
    key: "mode",
    label: "Mode",
    type: "enum",
    values: ["ssh", "local"],
    default: "ssh",
    description: "ssh = remote server over SSH; local = the machine running Devera",
  },
  {
    key: "host",
    label: "Host",
    type: "string",
    requiredInSsh: true,
    sshOnly: true,
    placeholder: "203.0.113.10 or hostname",
    description: "SSH host or IP of the server",
  },
  { key: "port", label: "SSH port", type: "int", default: 22, sshOnly: true },
  {
    key: "user",
    label: "SSH user",
    type: "string",
    requiredInSsh: true,
    sshOnly: true,
    placeholder: "agent",
    description: "Existing SSH user on the server; for apply it must be able to use sudo",
  },
  { key: "key", label: "SSH key", type: "path", sshOnly: true, placeholder: "~/.ssh/id_ed25519" },
  {
    key: "workdir",
    label: "Lab root",
    type: "path",
    default: "/opt/arch",
    description: "Lab root directory (workdir) on the target",
  },
  { key: "tags", label: "Tags", type: "list", default: [], description: "Comma-separated labels" },
];

/** Known keys of `[settings]` (`ConfigSchema` in schema.ts); unknown keys stay editable as free-form values. */
export const SETTING_DEFINITIONS: SettingDefinition[] = [
  {
    key: "default_blueprint",
    label: "Default blueprint",
    type: "string",
    description: "Blueprint name used when plan/apply omit --blueprint",
  },
  {
    key: "auto_update_check",
    label: "Automatic update check",
    type: "bool",
    default: false,
    description: "Desktop: check GitHub Releases for updates at startup (packaged builds only)",
  },
];

/** Schema descriptor returned by `GET /api/schema`. */
export interface ConfigSchemaDescriptor {
  version: number;
  settings: SettingDefinition[];
  targetFields: FieldDescriptor[];
}

export function configSchemaDescriptor(): ConfigSchemaDescriptor {
  return { version: 1, settings: SETTING_DEFINITIONS, targetFields: TARGET_FIELDS };
}
