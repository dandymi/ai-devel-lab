import { loadCatalog } from "@devera/catalog";
import { importLegacy, parseEnv, resolveBlueprint } from "@devera/core";
import { describe, expect, it } from "vitest";

const SAMPLE_ENV = `
# sample legacy .env (fake values)
PROJECT_NAME="devera"
LAB_ROOT="/opt/arch"
WORKSPACE_PATH="$LAB_ROOT/devel/workspace"
PROJECT_PATH="$LAB_ROOT/devel/workspace/myrepos/devera"
DOMAIN="lab.example.test"
NETWORK_MODE="tailscale"
SERVER_NAME="srv1619230"
SSH_USER="agent"
SERVER_IP="100.89.64.1"
SSH_HOST="$SERVER_IP"
SSH_PORT=2222
SSH_KEY="$HOME/.ssh/ed25519.hostinger.agent"
CADDY_PORT=4430
FREEMAPPI_NAME="freellmapi"
OPENAI_API_KEY="super-secret-value"
`;

const LEGACY_STATE = {
  schema: "3",
  project: "devera",
  updated_at: "2026-12-19T07:37:23Z",
  step_01: "done",
  step_02: "done",
  step_03: "unknown",
  step_04: "unknown",
  step_05: "unknown",
  step_06: "unknown",
  step_07: "unknown",
  step_08: "unknown",
  step_09: "unknown",
  step_10: "done",
  step_11: "done",
};

describe("parseEnv", () => {
  it("parses quotes, export, comments and expands variables", () => {
    const vars = parseEnv(
      [
        "A=plain",
        'B="quoted value" # trailing comment',
        "export C='single $A'",
        "D=$A/suffix",
        "E=${B}/more",
        "F=value # comment",
        "G=$UNDEFINED/x",
      ].join("\n"),
      { HOME: "/home/tester" },
    );
    expect(vars.A).toBe("plain");
    expect(vars.B).toBe("quoted value");
    expect(vars.C).toBe("single $A");
    expect(vars.D).toBe("plain/suffix");
    expect(vars.E).toBe("quoted value/more");
    expect(vars.F).toBe("value");
    expect(vars.G).toBe("/x");
  });

  it("expands $HOME from the environment", () => {
    const vars = parseEnv('SSH_KEY="$HOME/.ssh/id"\n', { HOME: "/home/tester" });
    expect(vars.SSH_KEY).toBe("/home/tester/.ssh/id");
  });
});

describe("importLegacy", () => {
  it("builds a blueprint, a target and seeded state from the legacy files", async () => {
    const catalog = await loadCatalog();
    const env = parseEnv(SAMPLE_ENV, { HOME: "/home/tester" });
    const result = importLegacy({ env, catalog, legacyState: LEGACY_STATE });

    expect(result.blueprint.name).toBe("devera");
    expect(result.blueprint.vars.lab_root).toBe("/opt/arch");
    expect(result.blueprint.vars.project_path).toBe("/opt/arch/devel/workspace/myrepos/devera");
    expect(result.blueprint.vars.domain).toBe("lab.example.test");
    // secrets never leak into the blueprint
    expect(JSON.stringify(result.blueprint)).not.toContain("super-secret-value");

    expect(result.target).toMatchObject({
      id: "srv1619230",
      mode: "ssh",
      host: "100.89.64.1",
      port: 2222,
      user: "agent",
      key: "/home/tester/.ssh/ed25519.hostinger.agent",
      workdir: "/opt/arch",
    });
    expect(result.blueprint.target).toBe("srv1619230");

    const modules = result.blueprint.modules;
    expect(modules["init-host"]?.tool).toBe("baseline");
    expect(modules.network?.tool).toBe("caddy");
    expect(modules["llm-provider"]?.tool).toEqual(["litellm", "freellmapi"]);
    expect(modules.agents?.tool).toEqual(["dev", "hermes", "opencode", "pi", "codex", "multica"]);
    expect(modules.security).toBeUndefined();

    // the blueprint resolves cleanly against the reference catalog
    const resolution = resolveBlueprint(catalog, result.blueprint);
    expect(resolution.errors).toEqual([]);

    // state seeded from legacy steps 01, 02, 10, 11
    expect(result.state).toBeDefined();
    const seeded = Object.keys(result.state!.tools).sort();
    expect(seeded).toContain("init-host/baseline");
    expect(seeded).toContain("stack/compose-stack");
    expect(seeded).toContain("network/caddy");
    expect(seeded).toContain("llm-provider/litellm");
    expect(seeded).toContain("observability/observability-stack");
    expect(seeded).toContain("ci-runner/act-runner");
    expect(seeded).not.toContain("backup/restic-backup");
    expect(result.state!.tools["network/caddy"]).toMatchObject({
      module: "network",
      tool: "caddy",
      source: "legacy",
    });
    expect(result.state!.tools["network/caddy"]?.options).toMatchObject({ caddy_port: 4430 });
  });

  it("omits the target when SSH settings are missing", async () => {
    const catalog = await loadCatalog();
    const env = parseEnv('LAB_ROOT="/opt/arch"\nSERVER_NAME="box"\n');
    const result = importLegacy({ env, catalog });
    expect(result.target).toBeUndefined();
    expect(result.blueprint.target).toBeUndefined();
    expect(result.warnings.some((w) => w.includes("target not generated"))).toBe(true);
  });
});
