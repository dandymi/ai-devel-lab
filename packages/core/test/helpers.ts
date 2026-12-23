import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { Catalog } from "@devera/catalog";
import { loadCatalog } from "@devera/catalog";
import YAML from "yaml";

export interface FixtureModule {
  module: Record<string, unknown>;
  tools: Record<string, unknown>[];
}

export interface CatalogFixture {
  modules: Record<string, FixtureModule>;
  assets?: Record<string, string>;
}

/** Write a temporary catalog on disk and load it through the real loader. */
export async function makeCatalog(fixture: CatalogFixture): Promise<Catalog & { root: string }> {
  const root = await mkdtemp(path.join(os.tmpdir(), "aidl-catalog-"));
  for (const [moduleId, spec] of Object.entries(fixture.modules)) {
    const dir = path.join(root, "modules", moduleId, "tools");
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(root, "modules", moduleId, "module.yaml"), YAML.stringify(spec.module), "utf8");
    for (const tool of spec.tools) {
      await writeFile(path.join(dir, `${String(tool.id)}.yaml`), YAML.stringify(tool), "utf8");
    }
  }
  for (const [assetPath, content] of Object.entries(fixture.assets ?? {})) {
    const full = path.join(root, "assets", assetPath);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, content, "utf8");
  }
  const catalog = await loadCatalog(root);
  return { ...catalog, root };
}

/** Minimal catalog: mandatory lifecycle modules + network + llm + agents. */
export function baseFixture(): CatalogFixture {
  return {
    modules: {
      "init-host": {
        module: {
          id: "init-host",
          name: "Init host",
          description: "Server prerequisites",
          priority: 10,
          lifecycle: true,
          optional: false,
        },
        tools: [
          {
            id: "baseline",
            module: "init-host",
            name: "Baseline",
            description: "Host baseline",
            actions: {
              install: [{ run: "echo init-host-{{lab_root}}" }],
              verify: [{ cmd: "true" }],
            },
          },
        ],
      },
      stack: {
        module: {
          id: "stack",
          name: "Stack",
          description: "Stack",
          priority: 20,
          lifecycle: true,
          optional: false,
          requires: ["init-host"],
        },
        tools: [
          {
            id: "compose",
            module: "stack",
            name: "Compose",
            description: "Compose stack",
            requires: [{ module: "init-host", tool: "baseline" }],
            actions: {
              install: [{ run: "echo stack" }],
              verify: [{ cmd: "true" }],
            },
          },
        ],
      },
      network: {
        module: { id: "network", name: "Network", description: "Network", priority: 40, requires: ["stack"] },
        tools: [
          {
            id: "caddy",
            module: "network",
            name: "Caddy",
            description: "Caddy proxy",
            provides: ["network.proxy", "network.tls"],
            resources: { ramMb: 60, diskGb: 1, imageGb: 0.2 },
            options: [
              { key: "port", type: "int", default: 4430 },
              { key: "tls", type: "enum", values: ["tailscale", "acme", "off"], default: "tailscale" },
            ],
            actions: {
              install: [
                { run: "start-caddy --port {{port}} --tls {{tls}} --root {{lab_root}}" },
                {
                  render: {
                    template: "caddy/Caddyfile.tpl",
                    dest: "{{lab_root}}/caddy/Caddyfile",
                    mode: "644",
                  },
                },
              ],
              update: [{ run: "reload-caddy --port {{port}}" }],
              verify: [
                { cmd: "test -f {{lab_root}}/caddy/Caddyfile" },
                { http: { url: "http://127.0.0.1:{{port}}/health", expect: 200 } },
              ],
              remove: [{ run: "stop-caddy --port {{port}}" }],
            },
          },
          {
            id: "traefik",
            module: "network",
            name: "Traefik",
            description: "Traefik proxy",
            provides: ["network.proxy"],
            conflicts: ["agents/hermes"],
            actions: { install: [{ run: "start-traefik" }] },
          },
        ],
      },
      "llm-provider": {
        module: {
          id: "llm-provider",
          name: "LLM providers",
          description: "LLM providers",
          priority: 50,
          multiple: true,
        },
        tools: [
          {
            id: "litellm",
            module: "llm-provider",
            name: "LiteLLM",
            description: "Gateway",
            provides: ["llm.gateway", "llm.openai-compatible"],
            requires: [{ module: "network", capabilities: ["network.proxy"], optional: false }],
            resources: { ramMb: 300, diskGb: 4 },
            options: [{ key: "model_aliases", type: "list", default: ["auto"] }],
            actions: {
              install: [{ run: "start-litellm {{model_aliases}}" }],
              verify: [{ cmd: "true" }],
              remove: [{ run: "stop-litellm" }],
            },
          },
          {
            id: "router",
            module: "llm-provider",
            name: "Router",
            description: "Provider router",
            provides: ["llm.fallback"],
            requires: [{ module: "llm-provider", tool: "litellm", optional: true }],
            resources: { ramMb: 100, diskGb: 1 },
            actions: { install: [{ run: "start-router" }] },
          },
        ],
      },
      agents: {
        module: { id: "agents", name: "Agents", description: "Agents", priority: 70, multiple: true },
        tools: [
          {
            id: "hermes",
            module: "agents",
            name: "Hermes",
            description: "Hermes agent",
            provides: ["agents.runtime"],
            requires: [
              {
                module: "llm-provider",
                capabilities: ["llm.openai-compatible"],
                optional: true,
                reason: "uses the gateway",
              },
            ],
            actions: {
              install: [{ run: "start-hermes" }],
              verify: [{ cmd: "true" }],
              remove: [{ run: "stop-hermes" }],
            },
          },
        ],
      },
    },
    assets: {
      "caddy/Caddyfile.tpl": "{\n\tsite {{domain}}\n}\n# lab root {{lab_root}}\n",
    },
  };
}
