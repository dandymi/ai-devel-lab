import type { ToolOption } from "./schema.js";

export interface OptionCoercion {
  ok: boolean;
  value?: unknown;
  error?: string;
}

/**
 * Validate and coerce a user-provided option value according to the option declaration.
 */
export function coerceOptionValue(option: ToolOption, raw: unknown): OptionCoercion {
  switch (option.type) {
    case "string":
    case "path": {
      if (typeof raw !== "string") return { ok: false, error: "expected a string" };
      if (raw.length === 0) return { ok: false, error: "must not be empty" };
      return { ok: true, value: raw };
    }
    case "int": {
      if (typeof raw === "number") {
        return Number.isInteger(raw) ? { ok: true, value: raw } : { ok: false, error: "expected an integer" };
      }
      if (typeof raw === "string" && /^-?\d+$/.test(raw.trim())) {
        return { ok: true, value: Number.parseInt(raw.trim(), 10) };
      }
      return { ok: false, error: "expected an integer" };
    }
    case "bool": {
      if (typeof raw === "boolean") return { ok: true, value: raw };
      if (raw === "true" || raw === "yes" || raw === "1") return { ok: true, value: true };
      if (raw === "false" || raw === "no" || raw === "0") return { ok: true, value: false };
      return { ok: false, error: "expected a boolean (true/false)" };
    }
    case "enum": {
      if (typeof raw !== "string") return { ok: false, error: "expected a string" };
      if (!option.values || option.values.length === 0) {
        return { ok: false, error: "enum option has no allowed values declared" };
      }
      if (!option.values.includes(raw)) {
        return { ok: false, error: `allowed values: ${option.values.join(", ")}` };
      }
      return { ok: true, value: raw };
    }
    case "list": {
      if (Array.isArray(raw)) {
        return { ok: true, value: raw.map((item) => String(item)) };
      }
      if (typeof raw === "string") {
        const items = raw
          .split(/[\s,]+/)
          .map((item) => item.trim())
          .filter((item) => item.length > 0);
        return { ok: true, value: items };
      }
      return { ok: false, error: "expected a list" };
    }
  }
}

/** Validate a declared default value for an option (used by catalog validation). */
export function validateOptionDefault(option: ToolOption): string | undefined {
  if (option.default === undefined) {
    return option.required ? "required option has no default (must be provided by the blueprint)" : undefined;
  }
  const result = coerceOptionValue(option, option.default);
  return result.ok ? undefined : `default ${JSON.stringify(option.default)}: ${result.error}`;
}
