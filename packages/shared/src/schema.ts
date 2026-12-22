import { z } from "zod";

/** Identifier rules: lowercase, starts with a letter, dashes allowed. */
export const ID_PATTERN = /^[a-z][a-z0-9-]*$/;

// ---------------------------------------------------------------------------
// Module manifest (a capability / slot of the architecture)
// ---------------------------------------------------------------------------

export const ModuleManifestSchema = z.object({
  id: z.string().regex(ID_PATTERN),
  name: z.string().min(1),
  description: z.string().min(1),
  priority: z.number().int(),
  lifecycle: z.boolean().default(false),
  optional: z.boolean().default(true),
  multiple: z.boolean().default(false),
  requires: z.array(z.string().regex(ID_PATTERN)).default([]),
  tags: z.array(z.string()).default([]),
});
export type ModuleManifest = z.output<typeof ModuleManifestSchema>;

// ---------------------------------------------------------------------------
// Tool manifest (a concrete implementation of a module)
// ---------------------------------------------------------------------------

export const OptionSchema = z.object({
  key: z.string().regex(/^[a-zA-Z_][a-zA-Z0-9_.-]*$/),
  type: z.enum(["string", "int", "bool", "enum", "list", "path"]),
  default: z.unknown().optional(),
  description: z.string().optional(),
  values: z.array(z.string()).optional(),
  required: z.boolean().default(false),
});
export type ToolOption = z.output<typeof OptionSchema>;

export const RunActionSchema = z.object({
  run: z.string().min(1),
  description: z.string().optional(),
  timeoutSec: z.number().int().positive().optional(),
  sudo: z.boolean().default(false),
});
export const RenderActionSchema = z.object({
  render: z.object({
    template: z.string().min(1),
    dest: z.string().min(1),
    mode: z.string().default("644"),
  }),
  description: z.string().optional(),
});
export const ActionSchema = z.union([RunActionSchema, RenderActionSchema]);
export type ToolAction = z.output<typeof ActionSchema>;

export const HttpVerifySchema = z.object({
  http: z.object({
    url: z.string().min(1),
    expect: z.number().int().default(200),
    timeoutSec: z.number().int().positive().default(10),
  }),
  description: z.string().optional(),
});
export const CmdVerifySchema = z.object({
  cmd: z.string().min(1),
  expectExit: z.number().int().default(0),
  description: z.string().optional(),
});
export const VerifySchema = z.union([HttpVerifySchema, CmdVerifySchema]);
export type ToolVerify = z.output<typeof VerifySchema>;

export const ToolRequirementSchema = z.object({
  module: z.string().regex(ID_PATTERN),
  tool: z.union([z.string(), z.array(z.string())]).optional(),
  capabilities: z.array(z.string()).default([]),
  optional: z.boolean().default(false),
  reason: z.string().optional(),
});
export type ToolRequirement = z.output<typeof ToolRequirementSchema>;

export const ResourcesSchema = z.object({
  ramMb: z.number().nonnegative().optional(),
  diskGb: z.number().nonnegative().optional(),
  imageGb: z.number().nonnegative().optional(),
});
export type Resources = z.output<typeof ResourcesSchema>;

export const ToolManifestSchema = z.object({
  id: z.string().regex(ID_PATTERN),
  module: z.string().regex(ID_PATTERN),
  name: z.string().min(1),
  description: z.string().min(1),
  tags: z.array(z.string()).default([]),
  provides: z.array(z.string()).default([]),
  requires: z.array(ToolRequirementSchema).default([]),
  conflicts: z.array(z.string()).default([]),
  resources: ResourcesSchema.default({}),
  options: z.array(OptionSchema).default([]),
  services: z.array(z.string()).default([]),
  legacyStep: z
    .string()
    .regex(/^\d{2}$/)
    .optional(),
  actions: z
    .object({
      install: z.array(ActionSchema).default([]),
      update: z.array(ActionSchema).default([]),
      verify: z.array(VerifySchema).default([]),
      remove: z.array(ActionSchema).default([]),
    })
    .default({ install: [], update: [], verify: [], remove: [] }),
});
export type ToolManifest = z.output<typeof ToolManifestSchema>;
export type ToolManifestInput = z.input<typeof ToolManifestSchema>;

// ---------------------------------------------------------------------------
// Blueprint (per-server selection of tools)
// ---------------------------------------------------------------------------

export const ModuleSelectionSchema = z.object({
  tool: z.union([z.string().min(1), z.array(z.string().min(1)).min(1)]),
  options: z.record(z.string(), z.unknown()).default({}),
});
export type ModuleSelection = z.output<typeof ModuleSelectionSchema>;

export const BlueprintSchema = z.object({
  version: z.literal(1).default(1),
  name: z.string().min(1),
  target: z.string().optional(),
  vars: z.record(z.string(), z.string()).default({}),
  modules: z.record(z.string(), ModuleSelectionSchema),
});
export type Blueprint = z.output<typeof BlueprintSchema>;
export type BlueprintInput = z.input<typeof BlueprintSchema>;

// ---------------------------------------------------------------------------
// State (what was applied on a target)
// ---------------------------------------------------------------------------

export const ToolStateSchema = z.object({
  module: z.string(),
  tool: z.string(),
  options: z.record(z.string(), z.unknown()).default({}),
  files: z.record(z.string(), z.string()).default({}),
  installedAt: z.string(),
  updatedAt: z.string().optional(),
  source: z.enum(["apply", "legacy"]).optional(),
});
export type ToolState = z.output<typeof ToolStateSchema>;

export const StateSchema = z.object({
  version: z.literal(1).default(1),
  target: z.string().optional(),
  updatedAt: z.string(),
  blueprintHash: z.string().optional(),
  tools: z.record(z.string(), ToolStateSchema).default({}),
});
export type State = z.output<typeof StateSchema>;

export function emptyState(target?: string): State {
  return { version: 1, target, updatedAt: new Date().toISOString(), tools: {} };
}

// ---------------------------------------------------------------------------
// Targets (server inventory)
// ---------------------------------------------------------------------------

export const TargetSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
    name: z.string().optional(),
    mode: z.enum(["ssh", "local"]).default("ssh"),
    host: z.string().optional(),
    port: z.number().int().positive().default(22),
    user: z.string().optional(),
    key: z.string().optional(),
    workdir: z.string().default("/opt/arch"),
    tags: z.array(z.string()).default([]),
  })
  .superRefine((target, ctx) => {
    if (target.mode === "ssh") {
      if (!target.host) {
        ctx.addIssue({ code: "custom", path: ["host"], message: "host is required in ssh mode" });
      }
      if (!target.user) {
        ctx.addIssue({ code: "custom", path: ["user"], message: "user is required in ssh mode" });
      }
    }
  });
export type Target = z.output<typeof TargetSchema>;

export const TargetsFileSchema = z.object({
  version: z.literal(1).default(1),
  targets: z.array(TargetSchema).default([]),
});
export type TargetsFile = z.output<typeof TargetsFileSchema>;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export function formatZodIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => {
      const where = issue.path.length > 0 ? issue.path.join(".") : "(root)";
      return `${where}: ${issue.message}`;
    })
    .join("; ");
}

export function slugify(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "lab"
  );
}

// ---------------------------------------------------------------------------
// Single TOML configuration file (devera.toml): targets, blueprints, state
// ---------------------------------------------------------------------------

export const ConfigSchema = z.object({
  version: z.literal(1).default(1),
  settings: z.record(z.string(), z.unknown()).default({}),
  targets: z.record(z.string(), TargetSchema).default({}),
  blueprints: z.record(z.string(), BlueprintSchema).default({}),
  state: z.record(z.string(), StateSchema).default({}),
});
export type DeveraConfig = z.output<typeof ConfigSchema>;

export function emptyConfig(): DeveraConfig {
  return { version: 1, settings: {}, targets: {}, blueprints: {}, state: {} };
}
