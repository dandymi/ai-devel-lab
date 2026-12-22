import { describe, expect, it } from "vitest";
import {
  BlueprintSchema,
  coerceOptionValue,
  ModuleManifestSchema,
  OptionSchema,
  slugify,
  TargetSchema,
  ToolManifestSchema,
} from "../src/index.js";

describe("schemas", () => {
  it("parses a minimal module manifest and applies defaults", () => {
    const parsed = ModuleManifestSchema.parse({
      id: "network",
      name: "Network",
      description: "Ingress",
      priority: 40,
    });
    expect(parsed.optional).toBe(true);
    expect(parsed.multiple).toBe(false);
    expect(parsed.requires).toEqual([]);
  });

  it("rejects invalid module ids", () => {
    expect(() =>
      ModuleManifestSchema.parse({ id: "Bad_ID", name: "x", description: "x", priority: 1 }),
    ).toThrow();
  });

  it("parses a tool manifest with actions, options and verify checks", () => {
    const parsed = ToolManifestSchema.parse({
      id: "caddy",
      module: "network",
      name: "Caddy",
      description: "Reverse proxy",
      options: [{ key: "port", type: "int", default: 4430 }],
      services: ["caddy"],
      actions: {
        install: [{ run: "docker compose up -d caddy" }],
        verify: [{ cmd: "docker inspect caddy | grep -q '\"Running\": true'" }],
      },
    });
    expect(parsed.actions.install).toHaveLength(1);
    expect(parsed.actions.install[0]).toMatchObject({ run: "docker compose up -d caddy", sudo: false });
    expect(parsed.actions.update).toEqual([]);
  });

  it("parses a blueprint with string and list tool selections", () => {
    const parsed = BlueprintSchema.parse({
      name: "lab",
      modules: {
        network: { tool: "caddy" },
        agents: { tool: ["hermes", "opencode"] },
      },
    });
    expect(parsed.version).toBe(1);
    expect(parsed.vars).toEqual({});
    expect(parsed.modules.network?.options).toEqual({});
  });

  it("rejects ssh targets without host/user", () => {
    const result = TargetSchema.safeParse({ id: "vps", mode: "ssh" });
    expect(result.success).toBe(false);
  });

  it("accepts local targets without host/user", () => {
    const parsed = TargetSchema.parse({ id: "here", mode: "local" });
    expect(parsed.port).toBe(22);
    expect(parsed.workdir).toBe("/opt/arch");
  });
});

describe("coerceOptionValue", () => {
  const intOption = OptionSchema.parse({ key: "port", type: "int", default: 4000 });
  const boolOption = OptionSchema.parse({ key: "tls", type: "bool" });
  const enumOption = OptionSchema.parse({ key: "tls", type: "enum", values: ["tailscale", "acme"] });
  const listOption = OptionSchema.parse({ key: "aliases", type: "list" });

  it("coerces integers from strings", () => {
    expect(coerceOptionValue(intOption, "4430")).toEqual({ ok: true, value: 4430 });
    expect(coerceOptionValue(intOption, "abc").ok).toBe(false);
  });

  it("coerces booleans", () => {
    expect(coerceOptionValue(boolOption, "true")).toEqual({ ok: true, value: true });
    expect(coerceOptionValue(boolOption, "nope").ok).toBe(false);
  });

  it("validates enums", () => {
    expect(coerceOptionValue(enumOption, "acme")).toEqual({ ok: true, value: "acme" });
    expect(coerceOptionValue(enumOption, "other").ok).toBe(false);
  });

  it("splits lists from comma-separated strings", () => {
    expect(coerceOptionValue(listOption, "auto, fusion")).toEqual({ ok: true, value: ["auto", "fusion"] });
    expect(coerceOptionValue(listOption, ["a", "b"])).toEqual({ ok: true, value: ["a", "b"] });
  });
});

describe("slugify", () => {
  it("normalizes names", () => {
    expect(slugify("Lab Prod!")).toBe("lab-prod");
    expect(slugify("   ")).toBe("lab");
  });
});
