import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { buildDashboard, parseConfigText } from "../src/index.js";
import { baseFixture, makeCatalog } from "./helpers.js";

const LAB_TOML = `
version = 1

[targets.vps-1]
name = "vps-one"
mode = "ssh"
host = "203.0.113.10"
port = 22
user = "agent"
key = "~/.ssh/id_ed25519"
workdir = "/opt/arch"
tags = ["prod"]

[blueprints.lab]
target = "vps-1"

[blueprints.lab.vars]
lab_root = "/opt/arch"
domain = "lab.example.test"

[blueprints.lab.modules."init-host"]
tool = "baseline"

[blueprints.lab.modules.stack]
tool = "compose"

[blueprints.lab.modules.network]
tool = "caddy"

[blueprints.lab.modules.llm-provider]
tool = "litellm"

[blueprints.lab.modules.agents]
tool = "hermes"

[blueprints.orphan.modules]

[state.vps-1]
updatedAt = "2026-12-22T18:00:00.000Z"

[state.vps-1.tools."network/caddy"]
module = "network"
tool = "caddy"
installedAt = "2026-12-22T18:00:00.000Z"
`;

describe("buildDashboard", () => {
  it("computes per-server resource prerequisites and state counters", async () => {
    const catalog = await makeCatalog(baseFixture());
    const config = parseConfigText(LAB_TOML, "test.toml");
    const now = new Date("2026-12-22T19:00:00.000Z");

    const dashboard = buildDashboard(config, catalog, now);

    expect(dashboard.generatedAt).toBe("2026-12-22T19:00:00.000Z");
    expect(dashboard.servers).toHaveLength(1);
    const server = dashboard.servers[0]!;
    expect(server.id).toBe("vps-1");
    expect(server.name).toBe("vps-one");
    expect(server.host).toBe("203.0.113.10");
    expect(server.user).toBe("agent");
    expect(server.stateTools).toBe(1);
    expect(server.stateUpdatedAt).toBe("2026-12-22T18:00:00.000Z");
    expect(server.blueprints).toHaveLength(1);
    expect(server.blueprints[0]!.name).toBe("lab");
    expect(server.blueprints[0]!.errors).toEqual([]);
    expect(server.blueprints[0]!.toolKeys).toContain("network/caddy");
    expect(server.totals.ramMb).toBe(360); // caddy 60 + litellm 300
    expect(server.totals.diskGb).toBe(5); // caddy 1 + litellm 4
    expect(server.totals.imageGb).toBeCloseTo(0.2, 5);
    expect(dashboard.unassignedBlueprints).toEqual(["orphan"]);
  });

  it("sums the resources of every blueprint assigned to the same target", async () => {
    const catalog = await makeCatalog(baseFixture());
    const config = parseConfigText(
      `
[targets.vps-1]
mode = "local"
workdir = "/opt/arch"

[blueprints.first]
target = "vps-1"
[blueprints.first.modules."init-host"]
tool = "baseline"
[blueprints.first.modules.stack]
tool = "compose"
[blueprints.first.modules.network]
tool = "caddy"

[blueprints.second]
target = "vps-1"
[blueprints.second.modules."init-host"]
tool = "baseline"
[blueprints.second.modules.stack]
tool = "compose"
[blueprints.second.modules.network]
tool = "caddy"
`,
      "two.toml",
    );

    const dashboard = buildDashboard(config, catalog);
    const server = dashboard.servers[0]!;
    expect(server.blueprints.map((blueprint) => blueprint.name)).toEqual(["first", "second"]);
    expect(server.totals.ramMb).toBe(120);
    expect(server.totals.diskGb).toBe(2);
    expect(dashboard.unassignedBlueprints).toEqual([]);
  });

  it("reports resolution errors on the blueprint and lists unknown targets as unassigned", async () => {
    const catalog = await makeCatalog(baseFixture());
    const config = parseConfigText(
      `
[targets.vps-1]
mode = "ssh"
host = "203.0.113.10"
user = "agent"
workdir = "/opt/arch"

[blueprints.broken]
target = "vps-1"
[blueprints.broken.modules."init-host"]
tool = "does-not-exist"

[blueprints.ghost]
target = "no-such-target"
[blueprints.ghost.modules]
`,
      "broken.toml",
    );

    const dashboard = buildDashboard(config, catalog);
    expect(dashboard.servers).toHaveLength(1);
    const broken = dashboard.servers[0]!.blueprints[0]!;
    expect(broken.errors.length).toBeGreaterThan(0);
    expect(dashboard.servers[0]!.totals).toEqual({ ramMb: 0, diskGb: 0, imageGb: 0 });
    expect(dashboard.unassignedBlueprints).toEqual(["ghost"]);
  });

  it("summarises more than one target independently", async () => {
    const catalog = await makeCatalog(baseFixture());
    const config = parseConfigText(
      `
[targets.vps-a]
mode = "local"
workdir = "/opt/arch"

[targets.vps-b]
mode = "ssh"
host = "203.0.113.20"
user = "agent"
workdir = "/opt/arch"

[blueprints.a]
target = "vps-a"
[blueprints.a.modules."init-host"]
tool = "baseline"
[blueprints.a.modules.stack]
tool = "compose"
[blueprints.a.modules.network]
tool = "caddy"

[blueprints.b]
target = "vps-b"
[blueprints.b.modules."init-host"]
tool = "baseline"
[blueprints.b.modules.stack]
tool = "compose"
`,
      "multi.toml",
    );

    const dashboard = buildDashboard(config, catalog);
    expect(dashboard.servers.map((server) => server.id)).toEqual(["vps-a", "vps-b"]);
    expect(dashboard.servers[0]!.totals.ramMb).toBe(60);
    expect(dashboard.servers[1]!.totals.ramMb).toBe(0);
    expect(dashboard.servers[1]!.host).toBe("203.0.113.20");
    expect(dashboard.servers[1]!.user).toBe("agent");
    expect(dashboard.unassignedBlueprints).toEqual([]);
  });

  it("accepts the repository example configuration (devera.example.toml)", async () => {
    const catalog = await makeCatalog(baseFixture());
    const text = await readFile(new URL("../../../devera.example.toml", import.meta.url), "utf8");
    const config = parseConfigText(text, "devera.example.toml");
    expect(Object.keys(config.targets)).toEqual(["vps-1"]);
    expect(Object.keys(config.blueprints)).toContain("lab");
    const dashboard = buildDashboard(config, catalog);
    expect(dashboard.servers).toHaveLength(1);
    expect(dashboard.unassignedBlueprints).toEqual([]);
  });
});
