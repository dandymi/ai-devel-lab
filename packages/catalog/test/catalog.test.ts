import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CatalogError, loadCatalog, validateCatalog } from "../src/index.js";

describe("reference catalog", () => {
  it("loads and validates without errors", async () => {
    const catalog = await loadCatalog();
    expect(catalog.modules.size).toBeGreaterThanOrEqual(15);
    const errors = validateCatalog(catalog);
    expect(errors).toEqual([]);
  });

  it("covers relational, non-relational and vector databases in the data module", async () => {
    const catalog = await loadCatalog();
    const data = catalog.modules.get("data");
    expect(data?.multiple).toBe(true);
    for (const toolId of ["postgres", "mysql", "mariadb", "oracle", "mssql", "pgvector"]) {
      expect(data?.tools.get(toolId), `data/${toolId}`).toBeDefined();
      expect(data?.tools.get(toolId)?.provides).toContain("data.sql");
    }
    for (const toolId of ["mongo", "redis", "neo4j"]) {
      expect(data?.tools.get(toolId)?.provides).toContain("data.nosql");
    }
    for (const toolId of ["qdrant", "chroma", "pgvector"]) {
      expect(data?.tools.get(toolId)?.provides).toContain("data.vector");
    }
    expect(data?.tools.get("oracle")?.resources.ramMb).toBeGreaterThanOrEqual(2048);
    expect(data?.tools.get("pgvector")?.services).toEqual(["pgvector"]);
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
    expect(toolIds("agents")).toEqual([
      "aider",
      "claude-code",
      "codex",
      "copilot-cli",
      "crush",
      "dev",
      "gemini-cli",
      "goose",
      "hermes",
      "multica",
      "opencode",
      "pi",
      "qwen-code",
    ]);
    expect(toolIds("security")).toEqual([
      "consul-kv",
      "docker-swarm-secrets",
      "hashicorp-vault",
      "infisical",
      "openbao",
      "sops-age",
      "vaultwarden",
    ]);
    expect(toolIds("ide")).toEqual(["openchamber", "paseo", "vscode-remote"]);
    expect(toolIds("data")).toEqual([
      "chroma",
      "mariadb",
      "mongo",
      "mssql",
      "mysql",
      "neo4j",
      "oracle",
      "pgvector",
      "postgres",
      "qdrant",
      "redis",
    ]);
    expect(toolIds("monitoring")).toEqual([
      "elk",
      "grafana",
      "netdata",
      "observability-stack",
      "portainer",
      "uptime-kuma",
    ]);
    expect(catalog.modules.has("observability")).toBe(false);
    expect(toolIds("ci")).toEqual([
      "act-runner",
      "forgejo-runner",
      "gitea-actions",
      "github-actions-runner",
      "gitlab-ci",
      "jenkins",
      "woodpecker-ci",
    ]);
    expect(catalog.modules.has("ci-runner")).toBe(false);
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

  it("keeps agents multi-tool with explicit per-agent selection and a broad agent library", async () => {
    const catalog = await loadCatalog();
    const agents = catalog.modules.get("agents");
    expect(agents?.multiple).toBe(true);
    for (const toolId of [
      "claude-code",
      "gemini-cli",
      "qwen-code",
      "copilot-cli",
      "aider",
      "goose",
      "crush",
    ]) {
      const tool = agents?.tools.get(toolId);
      expect(tool, `agents/${toolId}`).toBeDefined();
      expect(tool?.provides).toContain("agents.runtime");
      expect(tool?.requires.some((req) => req.module === "llm-provider")).toBe(true);
      expect(tool?.actions.install.some((action) => "render" in action)).toBe(true);
    }
  });

  it("offers vaults, secret stores, GitOps encryption and Swarm secrets in security", async () => {
    const catalog = await loadCatalog();
    const security = catalog.modules.get("security");
    expect(security?.multiple).toBe(true);
    for (const toolId of ["hashicorp-vault", "openbao", "infisical"]) {
      expect(security?.tools.get(toolId)?.provides).toContain("security.vault");
    }
    expect(security?.tools.get("consul-kv")?.provides).toContain("security.secrets-kv");
    expect(security?.tools.get("sops-age")?.provides).toContain("security.gitops-secrets");
    const swarm = security?.tools.get("docker-swarm-secrets");
    expect(swarm?.provides).toContain("security.swarm-secrets");
    expect(swarm?.options.find((option) => option.key === "advertise_addr")).toBeDefined();
    expect(swarm?.actions.install.some((action) => "render" in action)).toBe(true);
  });

  it("unifies pipelines, runners and CI servers in the single ci module", async () => {
    const catalog = await loadCatalog();
    const ci = catalog.modules.get("ci");
    expect(ci?.multiple).toBe(true);
    for (const toolId of [
      "gitea-actions",
      "act-runner",
      "forgejo-runner",
      "gitlab-ci",
      "github-actions-runner",
    ]) {
      const tool = ci?.tools.get(toolId);
      expect(tool, `ci/${toolId}`).toBeDefined();
      expect(tool?.provides.length).toBeGreaterThan(0);
      expect(tool?.provides.some((cap) => ["ci.pipelines", "ci.runner", "ci.server"].includes(cap))).toBe(
        true,
      );
    }
    expect(ci?.tools.get("jenkins")?.provides).toContain("ci.server");
    expect(ci?.tools.get("gitlab-ci")?.provides).toContain("ci.runner");
    expect(ci?.tools.get("woodpecker-ci")?.provides).toEqual(
      expect.arrayContaining(["ci.server", "ci.pipelines", "ci.runner"]),
    );
  });

  it("checks the extended agent CLI tool belt in init-host/baseline verify", async () => {
    const catalog = await loadCatalog();
    const verify = catalog.modules.get("init-host")?.tools.get("baseline")?.actions.verify ?? [];
    const command = verify.flatMap((check) => ("cmd" in check ? [check.cmd] : [])).join(" ");
    for (const tool of [
      "uvx",
      "mise",
      "cargo",
      "sg",
      "ast-grep",
      "difft",
      "hurl",
      "lnav",
      "oha",
      "bun",
      "hyperfine",
      "git-cliff",
      "dive",
      "direnv",
      "chezmoi",
    ]) {
      expect(command).toContain(tool);
    }
  });

  it("unifies monitoring and observability in one multi-tool module with ELK, Grafana and agents", async () => {
    const catalog = await loadCatalog();
    const monitoring = catalog.modules.get("monitoring");
    expect(monitoring?.multiple).toBe(true);
    expect(monitoring?.tools.get("observability-stack")?.legacyStep).toBe("10");
    expect(monitoring?.tools.get("portainer")?.legacyStep).toBe("02");
    expect(monitoring?.tools.get("grafana")?.provides).toContain("monitoring.dashboards");
    expect(monitoring?.tools.get("grafana")?.conflicts).toContain("monitoring/observability-stack");
    expect(monitoring?.tools.get("observability-stack")?.conflicts).toContain("monitoring/grafana");
    expect(monitoring?.tools.get("elk")?.services).toEqual(["elasticsearch", "logstash", "kibana"]);
    expect(monitoring?.tools.get("netdata")?.provides).toEqual(
      expect.arrayContaining(["monitoring.metrics", "monitoring.realtime"]),
    );
    expect(monitoring?.tools.get("uptime-kuma")?.provides).toContain("monitoring.uptime");
  });
});
