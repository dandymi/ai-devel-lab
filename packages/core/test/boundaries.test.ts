import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Architecture boundaries — the "where does logic belong" contract, enforced by a test.
 *
 *   shared   zod schemas + option coercion (no @devera/* imports, no I/O frameworks)
 *   catalog  catalog loader + data            → shared
 *   core     resolver, planner, executor, store, dashboard → shared, catalog (no HTTP/UI)
 *   cli      thin command layer               → shared, catalog, core, server (dynamic import only)
 *   server   HTTP layer (Fastify)             → shared, catalog, core (no UI/electron)
 *   web      browser SPA/PWA (fetch only)     → no @devera/* imports, no node/ssh/electron
 *   desktop  Electron shell                   → server only (plus electron/electron-updater)
 */

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

interface LayerRule {
  dir: string;
  allowedDevera: string[];
  forbiddenPackages: string[];
}

const LAYERS: Record<string, LayerRule> = {
  "packages/shared": {
    dir: "packages/shared/src",
    allowedDevera: [],
    forbiddenPackages: ["fastify", "react", "react-dom", "electron", "electron-updater", "ssh2"],
  },
  "packages/catalog": {
    dir: "packages/catalog/src",
    allowedDevera: ["@devera/shared"],
    forbiddenPackages: ["fastify", "react", "react-dom", "electron", "electron-updater", "ssh2"],
  },
  "packages/core": {
    dir: "packages/core/src",
    allowedDevera: ["@devera/shared", "@devera/catalog"],
    forbiddenPackages: ["fastify", "react", "react-dom", "electron", "electron-updater"],
  },
  "packages/cli": {
    dir: "packages/cli/src",
    allowedDevera: ["@devera/shared", "@devera/catalog", "@devera/core", "@devera/server"],
    forbiddenPackages: ["react", "react-dom", "electron", "electron-updater", "fastify"],
  },
  "apps/server": {
    dir: "apps/server/src",
    allowedDevera: ["@devera/shared", "@devera/catalog", "@devera/core"],
    forbiddenPackages: ["react", "react-dom", "electron", "electron-updater"],
  },
  "apps/web": {
    dir: "apps/web/src",
    allowedDevera: [],
    forbiddenPackages: ["fastify", "ssh2", "electron", "electron-updater"],
  },
  "apps/desktop": {
    dir: "apps/desktop/src",
    allowedDevera: ["@devera/server"],
    forbiddenPackages: ["react", "react-dom", "fastify"],
  },
};

async function sourceFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await sourceFiles(full)));
    else if (/\.(ts|tsx)$/.test(entry.name)) files.push(full);
  }
  return files;
}

function importSpecifiers(source: string): string[] {
  const found = new Set<string>();
  const patterns = [
    /\bfrom\s+["']([^"']+)["']/g,
    /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
    /\bimport\s+["']([^"']+)["']/g,
  ];
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) {
      if (match[1]) found.add(match[1]);
    }
  }
  return [...found];
}

function packageOf(specifier: string): string | null {
  if (specifier.startsWith(".") || specifier.startsWith("node:")) return null;
  const parts = specifier.split("/");
  return specifier.startsWith("@") ? parts.slice(0, 2).join("/") : (parts[0] ?? null);
}

describe("architecture boundaries", () => {
  it("keeps every layer inside its allowed dependencies (source imports)", async () => {
    const violations: string[] = [];
    for (const [layer, rule] of Object.entries(LAYERS)) {
      const files = await sourceFiles(path.join(repoRoot, rule.dir));
      expect(files.length, `${layer} must have source files`).toBeGreaterThan(0);
      for (const file of files) {
        const source = await readFile(file, "utf8");
        for (const specifier of importSpecifiers(source)) {
          const pkg = packageOf(specifier);
          if (!pkg) continue;
          const rel = path.relative(repoRoot, file);
          if (pkg.startsWith("@devera/")) {
            if (specifier !== pkg)
              violations.push(`${rel}: deep import "${specifier}" (use the package entry point)`);
            if (!rule.allowedDevera.includes(pkg)) {
              violations.push(
                `${rel}: "${pkg}" is not allowed in ${layer} (allowed: ${rule.allowedDevera.join(", ") || "none"})`,
              );
            }
          } else if (rule.forbiddenPackages.includes(pkg)) {
            violations.push(`${rel}: "${pkg}" is forbidden in ${layer}`);
          }
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it("declares exactly the workspace dependencies each layer imports", async () => {
    const problems: string[] = [];
    for (const rule of Object.values(LAYERS)) {
      const pkgJson = JSON.parse(
        await readFile(path.join(repoRoot, rule.dir, "..", "package.json"), "utf8"),
      ) as {
        dependencies?: Record<string, string>;
      };
      const declared = Object.keys(pkgJson.dependencies ?? {})
        .filter((name) => name.startsWith("@devera/"))
        .sort();
      const imported = new Set<string>();
      for (const file of await sourceFiles(path.join(repoRoot, rule.dir))) {
        for (const specifier of importSpecifiers(await readFile(file, "utf8"))) {
          const pkg = packageOf(specifier);
          if (pkg?.startsWith("@devera/")) imported.add(pkg);
        }
      }
      const used = [...imported].sort();
      if (JSON.stringify(declared) !== JSON.stringify(used)) {
        problems.push(
          `${rule.dir}: declared ${JSON.stringify(declared)} vs imported ${JSON.stringify(used)}`,
        );
      }
      const allowed = [...rule.allowedDevera].sort();
      if (JSON.stringify(declared) !== JSON.stringify(allowed)) {
        problems.push(
          `${rule.dir}: declared ${JSON.stringify(declared)} vs allowed ${JSON.stringify(allowed)}`,
        );
      }
    }
    expect(problems).toEqual([]);
  });

  it("keeps business logic out of the HTTP layer (dashboard lives in core)", async () => {
    const serverSource = await readFile(path.join(repoRoot, "apps/server/src/index.ts"), "utf8");
    expect(serverSource).toContain("buildDashboard");
    expect(serverSource).not.toContain("resolveBlueprint(");
    const coreIndex = await readFile(path.join(repoRoot, "packages/core/src/index.ts"), "utf8");
    expect(coreIndex).toContain('"./dashboard.js"');
  });
});
