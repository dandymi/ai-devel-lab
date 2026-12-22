import { mkdtemp, readFile, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { Catalog } from "@devera/catalog";
import type { Plan } from "@devera/core";
import { applyPlan, LocalTransport, makePlan, planToJson, resolveBlueprint } from "@devera/core";
import type { Blueprint, State } from "@devera/shared";
import { BlueprintSchema, emptyState } from "@devera/shared";
import { describe, expect, it } from "vitest";
import { makeCatalog } from "./helpers.js";

interface RunFixture {
  catalog: Catalog;
  labRoot: string;
}

async function setup(): Promise<RunFixture> {
  const labRoot = await mkdtemp(path.join(os.tmpdir(), "aidl-lab-"));
  const catalog = await makeCatalog({
    modules: {
      host: {
        module: {
          id: "host",
          name: "Host",
          description: "Host",
          priority: 10,
          lifecycle: true,
          optional: false,
        },
        tools: [
          {
            id: "base",
            module: "host",
            name: "Base",
            description: "Baseline",
            actions: {
              install: [{ run: 'mkdir -p "{{lab_root}}" && echo base >> "{{lab_root}}/applied.log"' }],
              verify: [{ cmd: 'test -f "{{lab_root}}/applied.log"' }],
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
        },
        tools: [
          {
            id: "compose",
            module: "stack",
            name: "Compose",
            description: "Compose",
            requires: [{ module: "host", tool: "base" }],
            options: [{ key: "greeting", type: "string", default: "hi" }],
            actions: {
              install: [
                {
                  render: {
                    template: "stack/config.txt.tpl",
                    dest: "{{lab_root}}/stack/config.txt",
                    mode: "640",
                  },
                },
                { run: 'echo compose >> "{{lab_root}}/applied.log"' },
              ],
              verify: [{ cmd: 'test -f "{{lab_root}}/stack/config.txt"' }],
              remove: [{ run: 'rm -f "{{lab_root}}/stack/config.txt"' }],
            },
          },
        ],
      },
      network: {
        module: { id: "network", name: "Network", description: "Network", priority: 40 },
        tools: [
          {
            id: "caddy",
            module: "network",
            name: "Caddy",
            description: "Caddy",
            options: [{ key: "port", type: "int", default: 4430 }],
            actions: {
              install: [{ run: 'echo "caddy {{port}}" >> "{{lab_root}}/applied.log"' }],
              update: [{ run: 'echo "update-caddy {{port}}" >> "{{lab_root}}/applied.log"' }],
              verify: [{ cmd: "true" }],
              remove: [{ run: 'echo "remove-caddy" >> "{{lab_root}}/applied.log"' }],
            },
          },
        ],
      },
    },
    assets: {
      "stack/config.txt.tpl": "greeting={{greeting}} root={{lab_root}}\n",
    },
  });
  return { catalog, labRoot };
}

function blueprintFor(labRoot: string, options: Record<string, unknown> = {}): Blueprint {
  return BlueprintSchema.parse({
    name: "run-test",
    vars: { lab_root: labRoot },
    modules: {
      host: { tool: "base" },
      stack: { tool: "compose", options: { greeting: options.greeting ?? "hi" } },
      network: { tool: "caddy", options: { port: options.port ?? 4430 } },
    },
  });
}

describe("plan and apply (local transport)", () => {
  it("runs install, re-run is idempotent, option change updates, deselection removes", async () => {
    const { catalog, labRoot } = await setup();
    const transport = new LocalTransport();

    // 1. fresh plan
    let blueprint = blueprintFor(labRoot);
    let resolution = resolveBlueprint(catalog, blueprint);
    expect(resolution.errors).toEqual([]);
    let plan: Plan = await makePlan({ catalog, resolution, state: emptyState("t") });
    expect(plan.errors).toEqual([]);
    expect(plan.changes.map((change) => `${change.kind}:${change.key}`)).toEqual([
      "install:host/base",
      "install:stack/compose",
      "install:network/caddy",
    ]);
    const caddy = plan.changes[2]!;
    expect(caddy.steps[0]).toMatchObject({
      type: "run",
      command: `echo "caddy 4430" >> "${labRoot}/applied.log"`,
    });
    expect(caddy.verify).toEqual([{ type: "cmd", command: "true", expectExit: 0, description: undefined }]);
    const render = plan.changes[1]!.steps[0]!;
    expect(render.type).toBe("render");
    if (render.type === "render") {
      expect(render.dest).toBe(`${labRoot}/stack/config.txt`);
      expect(render.content).toBe(`greeting=hi root=${labRoot}\n`);
      expect(render.sha256).toMatch(/^[0-9a-f]{64}$/);
    }

    // 2. apply
    const events: string[] = [];
    let stored: State = emptyState("t");
    const result = await applyPlan({
      plan,
      state: stored,
      transport,
      persist: async (state) => {
        stored = state;
      },
      onEvent: (event) => events.push(event.type),
    });
    expect(result.ok).toBe(true);
    expect(result.applied.map((entry) => entry.key)).toEqual(["host/base", "stack/compose", "network/caddy"]);
    expect(Object.keys(stored.tools).sort()).toEqual(["host/base", "network/caddy", "stack/compose"]);
    expect(stored.tools["stack/compose"]?.files).toEqual(
      expect.objectContaining({ [`${labRoot}/stack/config.txt`]: expect.stringMatching(/^[0-9a-f]{64}$/) }),
    );
    expect(events).toContain("change-start");
    expect(events).toContain("verify-done");
    expect(events[events.length - 1]).toBe("apply-done");
    expect(await readFile(`${labRoot}/applied.log`, "utf8")).toBe("base\ncompose\ncaddy 4430\n");
    expect(await readFile(`${labRoot}/stack/config.txt`, "utf8")).toBe(`greeting=hi root=${labRoot}\n`);
    expect((await stat(`${labRoot}/stack/config.txt`)).mode & 0o777).toBe(0o640);

    // 3. re-plan with the new state → nothing to do
    resolution = resolveBlueprint(catalog, blueprint);
    plan = await makePlan({ catalog, resolution, state: stored });
    expect(plan.changes).toEqual([]);
    expect(plan.unchanged.sort()).toEqual(["host/base", "network/caddy", "stack/compose"]);

    // 4. option change → updates
    blueprint = blueprintFor(labRoot, { greeting: "hello", port: 8443 });
    resolution = resolveBlueprint(catalog, blueprint);
    plan = await makePlan({ catalog, resolution, state: stored });
    expect(plan.changes.map((change) => `${change.kind}:${change.key}`)).toEqual([
      "update:stack/compose",
      "update:network/caddy",
    ]);
    const updateResult = await applyPlan({
      plan,
      state: stored,
      transport,
      persist: async (state) => {
        stored = state;
      },
    });
    expect(updateResult.ok).toBe(true);
    expect(await readFile(`${labRoot}/stack/config.txt`, "utf8")).toBe(`greeting=hello root=${labRoot}\n`);
    expect(await readFile(`${labRoot}/applied.log`, "utf8")).toContain("update-caddy 8443");

    // 5. deselect network → remove
    const reduced = BlueprintSchema.parse({
      name: "run-test",
      vars: { lab_root: labRoot },
      modules: { host: { tool: "base" }, stack: { tool: "compose", options: { greeting: "hello" } } },
    });
    resolution = resolveBlueprint(catalog, reduced);
    plan = await makePlan({ catalog, resolution, state: stored });
    expect(plan.changes.map((change) => `${change.kind}:${change.key}`)).toEqual(["remove:network/caddy"]);
    const removeResult = await applyPlan({
      plan,
      state: stored,
      transport,
      persist: async (state) => {
        stored = state;
      },
    });
    expect(removeResult.ok).toBe(true);
    expect(Object.keys(stored.tools).sort()).toEqual(["host/base", "stack/compose"]);
    expect(await readFile(`${labRoot}/applied.log`, "utf8")).toContain("remove-caddy");
    await transport.close();
  });

  it("stops on a failing command and does not mark the tool as applied", async () => {
    const { catalog, labRoot } = await setup();
    const transport = new LocalTransport();
    const blueprint = BlueprintSchema.parse({
      name: "fail-test",
      vars: { lab_root: labRoot },
      modules: { host: { tool: "base" }, stack: { tool: "compose" }, network: { tool: "caddy" } },
    });
    const resolution = resolveBlueprint(catalog, blueprint);
    // break the caddy command by pointing lab_root to a path that cannot be written
    const broken = BlueprintSchema.parse({
      ...blueprint,
      vars: { lab_root: "/proc/definitely-not-writable" },
    });
    const plan = await makePlan({
      catalog,
      resolution: resolveBlueprint(catalog, broken),
      state: emptyState("t"),
    });
    // host/base install tries mkdir under /proc → fails
    const result = await applyPlan({ plan, state: emptyState("t"), transport });
    expect(result.ok).toBe(false);
    expect(result.failed?.key).toBe("host/base");
    expect(Object.keys(result.state.tools)).toEqual([]);
    await transport.close();
    expect(resolution.errors).toEqual([]);
  });

  it("fails when a verify check fails, keeping earlier changes in state", async () => {
    const { labRoot } = await setup();
    const transport = new LocalTransport();
    const catalogBad = await makeCatalog({
      modules: {
        host: {
          module: {
            id: "host",
            name: "Host",
            description: "H",
            priority: 10,
            lifecycle: true,
            optional: false,
          },
          tools: [
            {
              id: "base",
              module: "host",
              name: "Base",
              description: "B",
              actions: { install: [{ run: "true" }], verify: [{ cmd: "exit 3" }] },
            },
          ],
        },
        stack: {
          module: {
            id: "stack",
            name: "Stack",
            description: "S",
            priority: 20,
            lifecycle: true,
            optional: false,
          },
          tools: [
            {
              id: "compose",
              module: "stack",
              name: "Compose",
              description: "C",
              actions: { install: [{ run: "true" }], verify: [{ cmd: "true" }] },
            },
          ],
        },
      },
    });
    const blueprint = BlueprintSchema.parse({
      name: "verify-fail",
      vars: { lab_root: labRoot },
      modules: { host: { tool: "base" }, stack: { tool: "compose" } },
    });
    const resolution = resolveBlueprint(catalogBad, blueprint);
    const plan = await makePlan({ catalog: catalogBad, resolution, state: emptyState("t") });
    const result = await applyPlan({ plan, state: emptyState("t"), transport });
    expect(result.ok).toBe(false);
    expect(result.failed?.key).toBe("host/base");
    expect(result.failed?.message).toContain("verify failed");
    expect(Object.keys(result.state.tools)).toEqual([]);
    await transport.close();
  });

  it("reports template errors and serializes plans without file bodies", async () => {
    const { catalog, labRoot } = await setup();
    const blueprint = blueprintFor(labRoot);
    const resolution = resolveBlueprint(catalog, blueprint);
    const plan = await makePlan({ catalog, resolution, state: emptyState("t") });
    const json = planToJson(plan) as { changes: { key: string; steps: Record<string, unknown>[] }[] };
    const stackSteps = json.changes.find((change) => change.key === "stack/compose")?.steps ?? [];
    const renderJson = stackSteps.find((step) => step.type === "render");
    expect(renderJson).toBeDefined();
    expect(renderJson).not.toHaveProperty("content");
    expect(JSON.stringify(json)).not.toContain(`greeting=hi root=${labRoot}`);

    // missing variable in a template → error recorded on the plan, not thrown
    const catalogMissing = await makeCatalog({
      modules: {
        host: {
          module: {
            id: "host",
            name: "Host",
            description: "H",
            priority: 10,
            lifecycle: true,
            optional: false,
          },
          tools: [
            {
              id: "base",
              module: "host",
              name: "Base",
              description: "B",
              actions: {
                install: [{ render: { template: "bad.tpl", dest: "{{lab_root}}/x", mode: "644" } }],
              },
            },
          ],
        },
      },
      assets: { "bad.tpl": "value={{missing_one}}\n" },
    });
    const badBlueprint = BlueprintSchema.parse({
      name: "bad",
      vars: { lab_root: labRoot },
      modules: { host: { tool: "base" } },
    });
    const badPlan = await makePlan({
      catalog: catalogMissing,
      resolution: resolveBlueprint(catalogMissing, badBlueprint),
      state: emptyState("t"),
    });
    expect(badPlan.errors.some((e) => e.includes("missing_one"))).toBe(true);
  });
});
