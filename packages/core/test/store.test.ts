import { mkdtemp, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  getBlueprint,
  getConfigPath,
  getConfigState,
  getDeveraHome,
  getTarget,
  listStateKeys,
  loadConfigFile,
  parseConfigText,
  removeTarget,
  saveConfigFile,
  serializeConfig,
  setBlueprint,
  setConfigState,
  upsertTarget,
} from "@devera/core";
import type { Target } from "@devera/shared";
import { BlueprintSchema, emptyConfig, emptyState } from "@devera/shared";
import { describe, expect, it } from "vitest";

const target = (id: string): Target => ({
  id,
  name: id,
  mode: "ssh",
  host: "10.0.0.1",
  port: 22,
  user: "agent",
  key: "~/.ssh/id",
  workdir: "/opt/arch",
  tags: [],
});

describe("TOML configuration file (devera.toml)", () => {
  it("parses a hand-written file deriving ids from table keys", () => {
    const toml = `
version = 1

[settings]
default_blueprint = "lab"

[targets.vps-1]
name = "srv"
host = "100.64.0.10"
user = "agent"
port = 2222
key = "~/.ssh/id_ed25519"

[blueprints.lab]
target = "vps-1"

[blueprints.lab.vars]
lab_root = "/opt/arch"
domain = "lab.example.test"

[blueprints.lab.modules."init-host"]
tool = "baseline"

[blueprints.lab.modules.network]
tool = "caddy"
options = { caddy_port = 4430, tls = "acme" }

[blueprints.lab.modules.agents]
tool = ["hermes", "opencode"]

[state.vps-1]
updatedAt = "2026-12-22T18:00:00.000Z"

[state.vps-1.tools."network/caddy"]
module = "network"
tool = "caddy"
installedAt = "2026-12-22T18:00:00.000Z"
options = { caddy_port = 4430 }
`;
    const config = parseConfigText(toml, "test.toml");
    expect(config.settings.default_blueprint).toBe("lab");
    expect(getTarget(config, "vps-1")).toMatchObject({
      id: "vps-1",
      host: "100.64.0.10",
      port: 2222,
      workdir: "/opt/arch",
    });
    const bp = getBlueprint(config, "lab");
    expect(bp?.name).toBe("lab");
    expect(bp?.target).toBe("vps-1");
    expect(bp?.modules.network).toEqual({ tool: "caddy", options: { caddy_port: 4430, tls: "acme" } });
    expect(bp?.modules.agents?.tool).toEqual(["hermes", "opencode"]);
    const state = getConfigState(config, "vps-1");
    expect(state.tools["network/caddy"]).toMatchObject({
      module: "network",
      tool: "caddy",
      options: { caddy_port: 4430 },
    });
    expect(getConfigState(config, "other").tools).toEqual({});
  });

  it("rejects invalid TOML and invalid configs with typed errors", () => {
    expect(() => parseConfigText("this is not = [ toml")).toThrowError(/Invalid TOML/);
    expect(() => parseConfigText('[targets.bad]\nmode = "ssh"\n')).toThrowError(/Invalid config/);
  });

  it("round-trips through save/load omitting key-derived fields", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "devera-config-"));
    const configPath = path.join(dir, "devera.toml");
    const config = emptyConfig();
    upsertTarget(config, target("vps-1"));
    setBlueprint(
      config,
      BlueprintSchema.parse({
        name: "lab",
        target: "vps-1",
        vars: { lab_root: "/opt/arch" },
        modules: { "init-host": { tool: "baseline" } },
      }),
    );
    const state = { ...emptyState("vps-1"), updatedAt: "2026-12-22T18:00:00.000Z" };
    state.tools["network/caddy"] = {
      module: "network",
      tool: "caddy",
      options: { caddy_port: 4430 },
      files: { "/opt/arch/x": "abc" },
      installedAt: "2026-12-22T18:00:00.000Z",
      source: "apply",
    };
    setConfigState(config, "vps-1", state);

    await saveConfigFile(configPath, config);
    const text = await readFile(configPath, "utf8");
    expect(text).toContain("[targets.vps-1]");
    expect(text).toContain("[blueprints.lab");
    expect(text).toContain("network/caddy");
    expect(text).not.toMatch(/^id = /m);
    expect(text).not.toContain('name = "lab"');

    const loaded = await loadConfigFile(configPath);
    expect(getTarget(loaded, "vps-1")).toEqual(config.targets["vps-1"]);
    expect(getBlueprint(loaded, "lab")).toEqual(config.blueprints.lab);
    expect(getConfigState(loaded, "vps-1")).toEqual(config.state["vps-1"]);
    expect(serializeConfig(loaded)).toBe(serializeConfig(config));
  });

  it("returns an empty config when the file does not exist and manages entries", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "devera-config-"));
    const configPath = path.join(dir, "missing.toml");
    const config = await loadConfigFile(configPath);
    expect(config).toEqual(emptyConfig());
    upsertTarget(config, target("a"));
    upsertTarget(config, target("b"));
    expect(Object.keys(config.targets)).toEqual(["a", "b"]);
    expect(removeTarget(config, "b")).toBe(true);
    expect(removeTarget(config, "b")).toBe(false);
    expect(listStateKeys(config)).toEqual([]);
    await saveConfigFile(configPath, config);
    expect(await readFile(configPath, "utf8")).toContain("[targets.a]");
  });

  it("resolves the config path from explicit, DEVERA_CONFIG or DEVERA_HOME", () => {
    expect(getConfigPath("/tmp/x/devera.toml")).toBe("/tmp/x/devera.toml");
    expect(getConfigPath()).toMatch(/devera\.toml$/);
    expect(getDeveraHome()).toMatch(/devera$/);
  });
});
