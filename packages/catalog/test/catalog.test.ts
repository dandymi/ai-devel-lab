import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CatalogError, loadCatalog, validateCatalog } from "../src/index.js";

describe("reference catalog", () => {
  it("loads and validates without errors", async () => {
    const catalog = await loadCatalog();
    expect(catalog.modules.size).toBeGreaterThanOrEqual(17);
    const errors = validateCatalog(catalog);
    expect(errors).toEqual([]);
  });

  it("exposes the reference tools of the current stack", async () => {
    const catalog = await loadCatalog();
    const toolIds = (moduleId: string) => [...(catalog.modules.get(moduleId)?.tools.keys() ?? [])].sort();

    expect(toolIds("init-host")).toEqual(["baseline"]);
    expect(toolIds("network")).toEqual(["caddy", "ingress", "nginx"]);
    expect(toolIds("llm-provider")).toEqual([
      "freellmapi",
      "litellm",
      "llamacpp",
      "lmstudio",
      "localai",
      "ollama",
      "vllm",
    ]);
    expect(toolIds("git")).toEqual(["external", "forgejo", "gitea", "gitlab"]);
    expect(toolIds("agents")).toEqual(["codex", "dev", "hermes", "multica", "opencode", "pi"]);
    expect(toolIds("ide")).toEqual(["openchamber", "paseo", "vscode-remote"]);
    expect(toolIds("backup")).toEqual(["restic-backup"]);
    expect(toolIds("updates")).toEqual(["builtin-updates"]);
  });

  it("offers alternative reverse proxies with the shared ingress options", async () => {
    const catalog = await loadCatalog();
    const network = catalog.modules.get("network");
    for (const toolId of ["caddy", "nginx", "ingress"]) {
      const tool = network?.tools.get(toolId);
      expect(tool, `network/${toolId}`).toBeDefined();
      const keys = (tool?.options ?? []).map((option) => option.key);
      expect(keys).toEqual(
        expect.arrayContaining([
          "ingress_mode",
          "domain",
          "dns_provider",
          "service_ports",
          "subdomains",
          "tls",
        ]),
      );
      expect(tool?.provides).toContain("network.proxy");
      const mode = tool?.options.find((option) => option.key === "ingress_mode");
      expect(mode?.values).toEqual(["subdomains", "ports"]);
      const dns = tool?.options.find((option) => option.key === "dns_provider");
      expect(dns?.values).toEqual(["none", "desec", "duckdns", "cloudflare", "nipio", "sslipio"]);
    }
  });

  it("marks lifecycle modules as mandatory and single-tool", async () => {
    const catalog = await loadCatalog();
    for (const id of ["init-host", "stack", "configure"]) {
      const mod = catalog.modules.get(id);
      expect(mod?.lifecycle).toBe(true);
      expect(mod?.optional).toBe(false);
    }
    expect(catalog.modules.get("agents")?.multiple).toBe(true);
    expect(catalog.modules.get("network")?.multiple).toBe(false);
  });

  it("orders modules by priority", async () => {
    const catalog = await loadCatalog();
    const priorities = [...catalog.modules.values()].map((mod) => mod.priority);
    expect(priorities).toEqual([...priorities].sort((a, b) => a - b));
  });
});

describe("catalog loading errors", () => {
  async function makeCatalog(files: Record<string, string>): Promise<string> {
    const root = await mkdtemp(path.join(os.tmpdir(), "catalog-"));
    for (const [file, content] of Object.entries(files)) {
      const full = path.join(root, file);
      await mkdir(path.dirname(full), { recursive: true });
      await writeFile(full, content, "utf8");
    }
    return root;
  }

  it("rejects a tool whose module does not match its directory", async () => {
    const root = await makeCatalog({
      "modules/network/module.yaml": "id: network\nname: Network\ndescription: Net\npriority: 40\n",
      "modules/network/tools/caddy.yaml": "id: caddy\nmodule: git\nname: Caddy\ndescription: x\n",
    });
    await expect(loadCatalog(root)).rejects.toBeInstanceOf(CatalogError);
  });

  it("reports missing tools and unknown dependencies in validation", async () => {
    const root = await makeCatalog({
      "modules/empty/module.yaml": "id: empty\nname: Empty\ndescription: No tools\npriority: 1\n",
      "modules/a/module.yaml": "id: a\nname: A\ndescription: A\npriority: 2\nrequires: [ghost]\n",
      "modules/a/tools/t.yaml": "id: t\nmodule: a\nname: T\ndescription: T\nrequires:\n  - module: missing\n",
    });
    const catalog = await loadCatalog(root);
    const errors = validateCatalog(catalog);
    expect(errors.some((e) => e.includes('requires unknown module "ghost"'))).toBe(true);
    expect(errors.some((e) => e.includes("has no tools"))).toBe(true);
    expect(errors.some((e) => e.includes('requires unknown module "missing"'))).toBe(true);
  });

  it("offers local LLM runtimes exposing an OpenAI-compatible API", async () => {
    const catalog = await loadCatalog();
    const module = catalog.modules.get("llm-provider");
    expect(module?.multiple).toBe(true);
    for (const toolId of ["ollama", "lmstudio", "llamacpp", "vllm", "localai"]) {
      const tool = module?.tools.get(toolId);
      expect(tool, `llm-provider/${toolId}`).toBeDefined();
      expect(tool?.provides).toEqual(
        expect.arrayContaining(["llm.openai-compatible", "llm.local-inference"]),
      );
    }
    expect(module?.tools.get("ollama")?.actions.install.some((action) => "render" in action)).toBe(true);
  });

  it("offers self-hosted git alternatives plus a hosted-only option", async () => {
    const catalog = await loadCatalog();
    const git = catalog.modules.get("git");
    for (const toolId of ["gitea", "forgejo", "gitlab", "external"]) {
      const tool = git?.tools.get(toolId);
      expect(tool, `git/${toolId}`).toBeDefined();
      expect(tool?.provides).toContain("git.registry");
    }
    expect(git?.tools.get("external")?.resources).toEqual({});
    expect(git?.tools.get("gitlab")?.resources.ramMb).toBeGreaterThanOrEqual(4096);
  });
});
