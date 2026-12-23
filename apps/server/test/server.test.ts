import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { StartedServer } from "../src/index.js";
import { startServer } from "../src/index.js";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

describe("HTTP API (apps/server)", () => {
  let server: StartedServer;
  let configPath: string;
  let staticDir: string;

  beforeAll(async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "devera-server-"));
    configPath = path.join(dir, "devera.toml");
    await writeFile(configPath, await readFile(path.join(repoRoot, "devera.example.toml"), "utf8"), "utf8");

    staticDir = path.join(dir, "web");
    await mkdir(staticDir, { recursive: true });
    await writeFile(
      path.join(staticDir, "index.html"),
      "<!doctype html><title>Devera test shell</title>",
      "utf8",
    );
    await writeFile(path.join(staticDir, "sw.js"), "// service worker", "utf8");

    server = await startServer({
      configPath,
      staticDir,
      mode: "web",
      version: "0.0.0-test",
      port: 0,
      host: "127.0.0.1",
    });
  });

  afterAll(async () => {
    await server.close();
  });

  async function call(method: string, url: string, body?: unknown): Promise<Response> {
    return fetch(`${server.url}${url}`, {
      method,
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  it("serves meta and the catalog", async () => {
    const meta = (await (await call("GET", "/api/meta")).json()) as Record<string, unknown>;
    expect(meta.name).toBe("Devera");
    expect(meta.mode).toBe("web");
    expect(meta.version).toBe("0.0.0-test");
    expect(meta.configPath).toBe(configPath);

    const catalog = (await (await call("GET", "/api/catalog")).json()) as { modules: unknown[] };
    expect(catalog.modules.length).toBe(15);
  });

  it("exposes the config schema descriptor for the Settings UI", async () => {
    const response = await call("GET", "/api/schema");
    expect(response.status).toBe(200);
    const schema = (await response.json()) as {
      version: number;
      settings: { key: string; type: string }[];
      targetFields: { key: string; type: string; sshOnly?: boolean; requiredInSsh?: boolean }[];
    };
    expect(schema.version).toBe(1);
    expect(schema.settings.map((item) => item.key)).toEqual(["default_blueprint", "auto_update_check"]);
    const targetKeys = schema.targetFields.map((item) => item.key);
    expect(targetKeys).toEqual(
      expect.arrayContaining(["mode", "host", "port", "user", "key", "workdir", "tags"]),
    );
    expect(schema.targetFields.find((item) => item.key === "user")).toMatchObject({
      type: "string",
      sshOnly: true,
      requiredInSsh: true,
    });
  });

  it("returns the dashboard with per-server resource prerequisites", async () => {
    const response = await call("GET", "/api/dashboard");
    expect(response.status).toBe(200);
    const dashboard = (await response.json()) as {
      servers: { id: string; totals: Record<string, number>; blueprints: { errors: string[] }[] }[];
      unassignedBlueprints: string[];
    };
    expect(dashboard.servers).toHaveLength(1);
    const target = dashboard.servers[0]!;
    expect(target.id).toBe("vps-1");
    expect(target.totals.diskGb).toBeGreaterThanOrEqual(0);
    expect(target.totals.ramMb).toBeGreaterThan(0);
    expect(dashboard.unassignedBlueprints).toEqual([]);
  });

  it("saves a valid configuration and rejects an invalid one", async () => {
    const current = (await (await call("GET", "/api/config")).json()) as {
      config: Record<string, unknown> & { settings: Record<string, unknown> };
    };
    const updated = { ...current.config, settings: { ...current.config.settings, auto_update_check: true } };
    const saved = await call("PUT", "/api/config", updated);
    expect(saved.status).toBe(200);
    expect((await readFile(configPath, "utf8")).includes("auto_update_check = true")).toBe(true);

    const invalid = await call("PUT", "/api/config", { version: 1, targets: { "bad id!": { host: "" } } });
    expect(invalid.status).toBe(400);
    const body = (await invalid.json()) as { error: string };
    expect(body.error).toBe("invalid config");
  });

  it("round-trips raw TOML and rejects broken TOML", async () => {
    const raw = (await (await call("GET", "/api/config/raw")).json()) as { toml: string };
    expect(raw.toml).toContain("[targets.vps-1]");
    expect((await call("PUT", "/api/config/raw", { toml: raw.toml })).status).toBe(200);
    expect((await call("PUT", "/api/config/raw", { toml: "not = [valid" })).status).toBe(400);
    expect((await call("PUT", "/api/config/raw", {})).status).toBe(400);
  });

  it("reports web update support and serves the SPA with history fallback", async () => {
    const updates = (await (await call("GET", "/api/updates")).json()) as {
      mode: string;
      supported: boolean;
    };
    expect(updates.mode).toBe("web");
    expect(updates.supported).toBe(false);
    expect((await call("POST", "/api/updates/install")).status).toBe(400);

    const index = await call("GET", "/");
    expect(index.status).toBe(200);
    expect(await index.text()).toContain("Devera test shell");
    const deepLink = await call("GET", "/settings/targets");
    expect(deepLink.status).toBe(200);
    expect(await deepLink.text()).toContain("Devera test shell");
    expect((await call("GET", "/sw.js")).status).toBe(200);
    expect((await call("GET", "/api/unknown")).status).toBe(404);
  });
});
