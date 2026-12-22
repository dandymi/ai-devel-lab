import type { Catalog } from "@devera/catalog";
import type { DeveraConfig } from "@devera/shared";
import type { ResourceTotals } from "./resolver.js";
import { resolveBlueprint } from "./resolver.js";

export interface DashboardBlueprint {
  name: string;
  tools: number;
  toolKeys: string[];
  resources: ResourceTotals;
  errors: string[];
  warnings: string[];
}

export interface DashboardServer {
  id: string;
  name: string;
  mode: string;
  host: string | null;
  port: number;
  user: string | null;
  workdir: string;
  blueprints: DashboardBlueprint[];
  /** Sum of the resource requirements of every blueprint assigned to the target. */
  totals: ResourceTotals;
  stateTools: number;
  stateUpdatedAt: string | null;
}

export interface DashboardData {
  servers: DashboardServer[];
  /** Blueprints whose `target` is missing or points to an unknown target id. */
  unassignedBlueprints: string[];
  generatedAt: string;
}

/**
 * Pure projection of the configuration + catalog for the dashboard:
 * for every configured target, the resource prerequisites (RAM / disk / image)
 * of the blueprints assigned to it, plus resolution diagnostics and state counters.
 * No I/O: the HTTP layer loads config and catalog and serializes the result.
 */
export function buildDashboard(
  config: DeveraConfig,
  catalog: Catalog,
  now: Date = new Date(),
): DashboardData {
  const blueprints = Object.values(config.blueprints);

  const servers: DashboardServer[] = Object.values(config.targets).map((target) => {
    const assigned = blueprints.filter((blueprint) => blueprint.target === target.id);
    const perBlueprint: DashboardBlueprint[] = assigned.map((blueprint) => {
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
    const totals = perBlueprint.reduce<ResourceTotals>(
      (acc, item) => ({
        ramMb: acc.ramMb + item.resources.ramMb,
        diskGb: acc.diskGb + item.resources.diskGb,
        imageGb: acc.imageGb + item.resources.imageGb,
      }),
      { ramMb: 0, diskGb: 0, imageGb: 0 },
    );
    const state = config.state[target.id];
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
      stateTools: state ? Object.keys(state.tools).length : 0,
      stateUpdatedAt: state?.updatedAt ?? null,
    };
  });

  const unassignedBlueprints = blueprints
    .filter((blueprint) => !blueprint.target || !(blueprint.target in config.targets))
    .map((blueprint) => blueprint.name);

  return {
    servers,
    unassignedBlueprints,
    generatedAt: now.toISOString(),
  };
}
