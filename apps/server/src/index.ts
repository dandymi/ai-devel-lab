import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Catalog } from "@devera/catalog";
import { defaultCatalogDir, loadCatalog } from "@devera/catalog";
import {
  getConfigPath,
  loadConfigFile,
  parseConfigText,
  resolveBlueprint,
  saveConfigFile,
  serializeConfig,
} from "@devera/core";
import type { Blueprint, DeveraConfig } from "@devera/shared";
import { ConfigSchema, formatZodIssues } from "@devera/shared";
import fastifyStatic from "@fastify/static";
import type { FastifyInstance } from "fastify";
import Fastify from "fastify";

export interface UpdateStatus {
  mode: "web" | "desktop";
  supported: boolean;
  currentVersion: string;
  latestVersion?: string;
  available: boolean;
  message?: string;
  lastCheckedAt?: string;
}

export interface UpdateProvider {
  status(): Promise<UpdateStatus>;
  check(): Promise<UpdateStatus>;
  install?(): Promise<{ started: boolean; message: string }>;
}

function webUpdateProvider(version: string): UpdateProvider {
  const status = async (): Promise<UpdateStatus> => ({
    mode: "web",
    supported: false,
    currentVersion: version,
    available: false,
    message: "Web deployment: updates are applied by redeploying the server (no in-app updater).",
  });
  return {
    status,
    check: async () => {
      const base = await status();
      return { ...base, lastCheckedAt: new Date().toISOString() };
    },
  };
}

export interface ServerOptions {
  configPath?: string;
  catalogDir?: string;
  staticDir?: string;
  mode?: "web" | "desktop";
  version?: string;
  updateProvider?: UpdateProvider;
  port?: number;
  host?: string;
  logger?: boolean;
}

export interface StartedServer {
  app: FastifyInstance;
  url: string;
  port: number;
  host: string;
  configPath: string;
  catalogDir: string;
  staticDir?: string;
  close(): Promise<void>;
}

/** Default web build directory: DEVERA_WEB_DIST or ../../../apps/web/dist next to this package. */
export function defaultStaticDir(): string | undefined {
  const candidates = [
    process.env.DEVERA_WEB_DIST,
    fileURLToPath(new URL("../../../apps/web/dist", import.meta.url)),
    fileURLToPath(new URL("../../web/dist", import.meta.url)),
  ].filter((value): value is string => Boolean(value));
  return candidates.find((candidate) => existsSync(path.join(candidate, "index.html")));
}

function normalizeIdentity(config: DeveraConfig): void {
  for (const [key, value] of Object.entries(config.targets)) value.id = key;
  for (const [key, value] of Object.entries(config.blueprints)) value.name = key;
  for (const [key, value] of Object.entries(config.state)) value.target = key;
}

function catalogToJson(catalog: Catalog): unknown {
  return {
    modules: [...catalog.modules.values()].map((mod) => ({
      id: mod.id,
      name: mod.name,
      description: mod.description,
      priority: mod.priority,
      lifecycle: mod.lifecycle,
      optional: mod.optional,
      multiple: mod.multiple,
      requires: mod.requires,
      tools: [...mod.tools.values()].map((tool) => ({
        id: tool.id,
        name: tool.name,
        description: tool.description,
        provides: tool.provides,
        resources: tool.resources,
        options: tool.options,
        legacyStep: tool.legacyStep ?? null,
      })),
    })),
  };
}

async function buildDashboard(configPath: string, catalogDir: string): Promise<unknown> {
  const config = await loadConfigFile(configPath);
  const catalog = await loadCatalog(catalogDir);
  const blueprints = Object.values(config.blueprints);

  const servers = Object.values(config.targets).map((target) => {
    const assigned = blueprints.filter((blueprint) => blueprint.target === target.id);
    const perBlueprint = assigned.map((blueprint) => {
      const resolution = resolveBlueprint(catalog, blueprint);
      return {
        name: blueprint.name,
        tools: resolution.tools.length,
        toolKeys: resolution.tools.map((tool) => `${tool.module}/${tool.id}`),
        resources: resolution.resources,
        errors: resolution.errors,
        warnings: resolution.warnings,
      };
    });
    const totals = perBlueprint.reduce(
      (acc, item) => ({
        ramMb: acc.ramMb + item.resources.ramMb,
        diskGb: acc.diskGb + item.resources.diskGb,
        imageGb: acc.imageGb + item.resources.imageGb,
      }),
      { ramMb: 0, diskGb: 0, imageGb: 0 },
    );
    const state = config.state[target.id];
    const stateTools = state ? Object.keys(state.tools).length : 0;
    return {
      id: target.id,
      name: target.name ?? target.id,
      mode: target.mode,
      host: target.host ?? null,
      port: target.port,
      user: target.user ?? null,
      workdir: target.workdir,
      blueprints: perBlueprint,
      totals,
      stateTools,
      stateUpdatedAt: state?.updatedAt ?? null,
    };
  });

  const unassignedBlueprints = blueprints
    .filter((blueprint) => !blueprint.target || !(blueprint.target in config.targets))
    .map((blueprint) => blueprint.name);

  return {
    servers,
    unassignedBlueprints,
    generatedAt: new Date().toISOString(),
  };
}

/**
 * Start the Devera HTTP API (and, when `staticDir` is available, the web UI).
 * Used by the CLI (`devera serve`), the standalone web deployment and the Electron shell.
 */
export async function startServer(options: ServerOptions = {}): Promise<StartedServer> {
  const configPath = options.configPath ?? getConfigPath();
  const catalogDir = options.catalogDir ?? defaultCatalogDir();
  const staticDir = options.staticDir ? path.resolve(options.staticDir) : defaultStaticDir();
  const mode = options.mode ?? "web";
  const version = options.version ?? "2.0.0-dev";
  const updateProvider = options.updateProvider ?? webUpdateProvider(version);
  const host = options.host ?? "127.0.0.1";
  const port = options.port ?? 4310;

  const app = Fastify({ logger: options.logger ?? false });

  if (staticDir) {
    await app.register(fastifyStatic, { root: staticDir, prefix: "/" });
  } else {
    app.get("/", async (_request, reply) => {
      reply
        .type("text/plain")
        .send(
          "Devera API is running. Web UI build not found: build apps/web (pnpm --filter @devera/web build) or pass --static <dir>.",
        );
    });
  }

  app.setNotFoundHandler((request, reply) => {
    if (request.url.startsWith("/api/")) {
      reply.code(404).send({ error: "not found" });
      return;
    }
    if (staticDir) {
      reply.sendFile("index.html");
      return;
    }
    reply.code(404).send({ error: "not found" });
  });

  app.get("/api/meta", async () => ({
    name: "Devera",
    description: "Development Remote AI",
    version,
    mode,
    configPath,
    catalogDir,
    staticDir: staticDir ?? null,
    platform: process.platform,
  }));

  app.get("/api/config", async () => ({
    configPath,
    config: await loadConfigFile(configPath),
  }));

  app.put("/api/config", async (request, reply) => {
    const parsed = ConfigSchema.safeParse(request.body);
    if (!parsed.success) {
      reply.code(400).send({ error: "invalid config", details: formatZodIssues(parsed.error) });
      return;
    }
    const config = parsed.data;
    normalizeIdentity(config);
    await saveConfigFile(configPath, config);
    return { configPath, config };
  });

  app.get("/api/config/raw", async () => ({
    configPath,
    toml: serializeConfig(await loadConfigFile(configPath)),
  }));

  app.put("/api/config/raw", async (request, reply) => {
    const body = request.body as { toml?: unknown } | undefined;
    if (!body || typeof body.toml !== "string") {
      reply.code(400).send({ error: "body must be { toml: string }" });
      return;
    }
    try {
      const config = parseConfigText(body.toml, configPath);
      await saveConfigFile(configPath, config);
      return { configPath, config };
    } catch (error) {
      reply.code(400).send({ error: (error as Error).message });
      return;
    }
  });

  app.get("/api/catalog", async () => catalogToJson(await loadCatalog(catalogDir)));

  app.get("/api/dashboard", async () => buildDashboard(configPath, catalogDir));

  app.get("/api/updates", async () => updateProvider.status());

  app.post("/api/updates/check", async () => updateProvider.check());

  app.post("/api/updates/install", async (_request, reply) => {
    if (!updateProvider.install) {
      reply
        .code(400)
        .send({ started: false, message: "This deployment does not support in-app installation." });
      return;
    }
    return await updateProvider.install();
  });

  await app.listen({ host, port });
  const address = app.server.address();
  const actualPort = typeof address === "object" && address ? address.port : port;
  const urlHost = host === "0.0.0.0" || host === "::" ? "127.0.0.1" : host;

  return {
    app,
    url: `http://${urlHost}:${actualPort}`,
    port: actualPort,
    host,
    configPath,
    catalogDir,
    staticDir,
    close: async () => {
      await app.close();
    },
  };
}

export type { Blueprint };
