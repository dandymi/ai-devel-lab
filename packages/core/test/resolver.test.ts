import type { Catalog } from "@devera/catalog";
import { resolveBlueprint } from "@devera/core";
import { BlueprintSchema } from "@devera/shared";
import { beforeAll, describe, expect, it } from "vitest";
import { baseFixture, makeCatalog } from "./helpers.js";

let catalog: Catalog;

beforeAll(async () => {
  catalog = await makeCatalog(baseFixture());
});

const blueprintOf = (modules: Record<string, unknown>, vars: Record<string, string> = {}) =>
  BlueprintSchema.parse({ name: "test", vars, modules });

const fullBlueprint = () =>
  blueprintOf({
    "init-host": { tool: "baseline" },
    stack: { tool: "compose" },
    network: { tool: "caddy" },
    "llm-provider": { tool: ["litellm", "router"] },
    agents: { tool: "hermes" },
  });

describe("resolveBlueprint", () => {
  it("resolves defaults, ordering and resources", () => {
    const resolution = resolveBlueprint(catalog, fullBlueprint());
    expect(resolution.errors).toEqual([]);
    expect(resolution.warnings).toEqual([]);
    expect(resolution.modules.map((mod) => mod.id)).toEqual([
      "init-host",
      "stack",
      "network",
      "llm-provider",
      "agents",
    ]);
    expect(resolution.tools.map((tool) => `${tool.module}/${tool.id}`)).toEqual([
      "init-host/baseline",
      "stack/compose",
      "network/caddy",
      "llm-provider/litellm",
      "llm-provider/router",
      "agents/hermes",
    ]);
    const caddy = resolution.tools.find((tool) => tool.id === "caddy")!;
    expect(caddy.options).toEqual({ port: 4430, tls: "tailscale" });
    expect(resolution.resources).toEqual({ ramMb: 460, diskGb: 6, imageGb: 0.2 });
  });

  it("coerces blueprint option values and reports invalid ones", () => {
    const ok = resolveBlueprint(
      catalog,
      blueprintOf({
        "init-host": { tool: "baseline" },
        stack: { tool: "compose" },
        network: { tool: "caddy", options: { port: "8443", tls: "acme" } },
      }),
    );
    expect(ok.errors).toEqual([]);
    expect(ok.tools.find((tool) => tool.id === "caddy")?.options).toEqual({ port: 8443, tls: "acme" });

    const bad = resolveBlueprint(
      catalog,
      blueprintOf({
        "init-host": { tool: "baseline" },
        stack: { tool: "compose" },
        network: { tool: "caddy", options: { port: "abc", tls: "bogus", unknown_key: 1 } },
      }),
    );
    expect(bad.errors.some((e) => e.includes('Invalid option "port"'))).toBe(true);
    expect(bad.errors.some((e) => e.includes('Invalid option "tls"'))).toBe(true);
    expect(bad.warnings.some((w) => w.includes('Option "unknown_key"'))).toBe(true);
  });

  it("reports unknown modules and tools, and single-tool violations", () => {
    const resolution = resolveBlueprint(
      catalog,
      blueprintOf({
        "init-host": { tool: "baseline" },
        stack: { tool: "compose" },
        network: { tool: ["caddy", "traefik"] },
        ghost: { tool: "x" },
      }),
    );
    expect(resolution.errors.some((e) => e.includes('Unknown module "ghost"'))).toBe(true);
    expect(resolution.errors.some((e) => e.includes("allows a single tool"))).toBe(true);

    const unknownTool = resolveBlueprint(
      catalog,
      blueprintOf({
        "init-host": { tool: "baseline" },
        stack: { tool: "compose" },
        network: { tool: "nginx" },
      }),
    );
    expect(unknownTool.errors.some((e) => e.includes('Unknown tool "nginx"'))).toBe(true);
  });

  it("requires mandatory modules", () => {
    const resolution = resolveBlueprint(catalog, blueprintOf({ network: { tool: "caddy" } }));
    expect(resolution.errors.some((e) => e.includes('Required module "init-host" is missing'))).toBe(true);
    expect(resolution.errors.some((e) => e.includes('Required module "stack" is missing'))).toBe(true);
  });

  it("checks tool requirements (hard and optional) and capabilities", () => {
    const missingCapability = resolveBlueprint(
      catalog,
      blueprintOf({
        "init-host": { tool: "baseline" },
        stack: { tool: "compose" },
        network: { tool: "traefik" },
        "llm-provider": { tool: "litellm" },
      }),
    );
    // traefik does not provide network.proxy? it does; but litellm needs network.proxy — satisfied.
    expect(missingCapability.errors).toEqual([]);

    const noProxy = resolveBlueprint(
      catalog,
      blueprintOf({
        "init-host": { tool: "baseline" },
        stack: { tool: "compose" },
        "llm-provider": { tool: "litellm" },
      }),
    );
    expect(noProxy.errors.some((e) => e.includes("network.proxy"))).toBe(true);

    const optional = resolveBlueprint(
      catalog,
      blueprintOf({
        "init-host": { tool: "baseline" },
        stack: { tool: "compose" },
        agents: { tool: "hermes" },
      }),
    );
    expect(optional.errors).toEqual([]);
    expect(
      optional.warnings.some((w) => w.includes("llm.openai-compatible") && w.includes("not selected")),
    ).toBe(true);
  });

  it("detects conflicts", () => {
    const resolution = resolveBlueprint(
      catalog,
      blueprintOf({
        "init-host": { tool: "baseline" },
        stack: { tool: "compose" },
        network: { tool: "traefik" },
        agents: { tool: "hermes" },
      }),
    );
    expect(resolution.errors.some((e) => e.includes("conflicts with agents/hermes"))).toBe(true);
  });

  it("warns when a module requires another module that is not selected", () => {
    const resolution = resolveBlueprint(catalog, blueprintOf({ network: { tool: "caddy" } }));
    expect(resolution.warnings.some((w) => w.includes('Module "network" requires module "stack"'))).toBe(
      true,
    );
  });

  it("orders modules respecting requires instead of priority alone", async () => {
    const fixture = baseFixture();
    // give network a lower priority number than stack so priority alone would put it first
    fixture.modules.network!.module.priority = 5;
    const reordered = await makeCatalog(fixture);
    const resolution = resolveBlueprint(
      reordered,
      blueprintOf({
        "init-host": { tool: "baseline" },
        stack: { tool: "compose" },
        network: { tool: "caddy" },
      }),
    );
    expect(resolution.errors).toEqual([]);
    expect(resolution.modules.map((mod) => mod.id)).toEqual(["init-host", "stack", "network"]);
  });
});
