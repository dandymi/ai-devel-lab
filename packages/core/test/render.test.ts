import { buildContext, LabError, renderTemplate } from "@devera/core";
import type { Blueprint } from "@devera/shared";
import { describe, expect, it } from "vitest";

const blueprint: Blueprint = {
  version: 1,
  name: "test",
  vars: { lab_root: "/srv/lab", domain: "lab.example.test" },
  modules: {},
};

describe("renderTemplate", () => {
  it("substitutes flat and dotted variables", () => {
    const context = buildContext({
      blueprint,
      options: { port: 4430 },
      moduleId: "network",
      toolId: "caddy",
      target: {
        id: "t1",
        mode: "ssh",
        host: "10.0.0.1",
        port: 22,
        user: "agent",
        workdir: "/srv/lab",
        tags: [],
      },
    });
    expect(renderTemplate("port={{port}} host={{target.host}} root={{lab_root}}", context)).toBe(
      "port=4430 host=10.0.0.1 root=/srv/lab",
    );
  });

  it("joins list values with commas", () => {
    const context = buildContext({
      blueprint,
      options: { aliases: ["auto", "fusion"] },
      moduleId: "llm-provider",
      toolId: "litellm",
    });
    expect(renderTemplate("{{aliases}}", context)).toBe("auto,fusion");
  });

  it("derives project_path from lab_root when missing", () => {
    const context = buildContext({
      blueprint,
      options: {},
      moduleId: "init-host",
      toolId: "baseline",
    });
    expect(renderTemplate("{{project_path}}", context)).toBe("/srv/lab/devel/workspace/myrepos/devera");
  });

  it("throws a typed error on missing variables", () => {
    const context = buildContext({ blueprint, options: {}, moduleId: "init-host", toolId: "baseline" });
    expect(() => renderTemplate("{{nope}}", context)).toThrowError(LabError);
    try {
      renderTemplate("{{nope}}", context);
    } catch (error) {
      expect((error as LabError).code).toBe("TEMPLATE_VAR");
      expect((error as Error).message).toContain('"nope"');
    }
  });
});
