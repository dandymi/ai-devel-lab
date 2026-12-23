import { loadCatalog } from "@devera/catalog";
import { emptyState } from "@devera/shared";
import { describe, expect, it } from "vitest";
import { makePlan, parseConfigText, resolveBlueprint } from "../src/index.js";

function blueprintFor(tool: string, options = "") {
  return parseConfigText(
    `
[targets.vps-1]
mode = "local"
workdir = "/opt/arch"

[blueprints.lab]
target = "vps-1"

[blueprints.lab.modules.init-host]
tool = "baseline"

[blueprints.lab.modules.stack]
tool = "compose-stack"

[blueprints.lab.modules.configure]
tool = "post-setup"

[blueprints.lab.modules.network]
tool = "${tool}"
${options}
`,
    "network.toml",
  );
}

describe("network module — reverse proxy choice and exposure modes", () => {
  it.each(["caddy", "nginx", "ingress"])(
    "resolves %s and exposes the shared ingress option defaults",
    async (toolId) => {
      const catalog = await loadCatalog();
      const config = blueprintFor(toolId);
      const resolution = resolveBlueprint(catalog, config.blueprints.lab!);
      expect(resolution.errors).toEqual([]);
      const network = resolution.tools.find((tool) => tool.module === "network");
      expect(network?.id).toBe(toolId);
      expect(network?.options.ingress_mode).toBe("subdomains");
      expect(network?.options.dns_provider).toBe("none");
      expect(network?.options.tls).toBe("tailscale");
      expect(String(network?.options.service_ports)).toContain("gitea=3001");
    },
  );

  it.each(["nginx", "ingress"])("renders the %s proxy configuration for ports mode", async (toolId) => {
    const catalog = await loadCatalog();
    const config = blueprintFor(
      toolId,
      'options = { ingress_mode = "ports", tls = "off", dns_provider = "nipio", service_ports = "gitea=3001,grafana=3002" }',
    );
    const resolution = resolveBlueprint(catalog, config.blueprints.lab!);
    expect(resolution.errors).toEqual([]);
    const plan = await makePlan({ catalog, resolution, state: emptyState("vps-1") });
    const change = plan.changes.find((item) => item.key === `network/${toolId}`);
    expect(change).toBeDefined();
    const render = change?.steps.find((step) => step.type === "render");
    expect(render, "render step").toBeDefined();
    if (!render || render.type !== "render") return;
    expect(render.dest).toMatch(
      toolId === "nginx" ? /infra\/nginx\/nginx\.conf$/ : /infra\/ingress\/traefik\.yml$/,
    );
    expect(render.content).toContain("ingress_mode=ports");
    expect(render.content).toContain("gitea=3001,grafana=3002");
    expect(render.content).toContain("dns_provider=nipio");
    expect(render.content).not.toContain("{{");
  });

  it("rejects an unknown dns_provider (option validation)", async () => {
    const catalog = await loadCatalog();
    const config = blueprintFor("nginx", 'options = { dns_provider = "no-such-dns" }');
    const resolution = resolveBlueprint(catalog, config.blueprints.lab!);
    expect(resolution.errors.some((error) => error.includes("dns_provider"))).toBe(true);
  });
});
