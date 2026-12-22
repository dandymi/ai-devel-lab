import type { DashboardData, DashboardServer } from "./api";

function formatMarker(value: number, unit: string): string {
  if (value === 0) return `0 ${unit}`;
  return `${value} ${unit}`;
}

function ResourceStat({ label, value, icon }: { label: string; value: string; icon: string }) {
  return (
    <div className="resource-stat">
      <span className="resource-icon" aria-hidden="true">
        {icon}
      </span>
      <div>
        <div className="resource-value">{value}</div>
        <div className="resource-label">{label}</div>
      </div>
    </div>
  );
}

function ServerCard({ server }: { server: DashboardServer }) {
  const errors = server.blueprints.flatMap((blueprint) => blueprint.errors);
  const warnings = server.blueprints.flatMap((blueprint) => blueprint.warnings);
  const tools = server.blueprints.flatMap((blueprint) => blueprint.toolKeys);
  const where =
    server.mode === "local" ? "local" : `${server.user ?? "?"}@${server.host ?? "?"}:${server.port}`;
  return (
    <article className="card server-card">
      <div className="card-head">
        <div>
          <h3>{server.name}</h3>
          <span className="muted mono">{where}</span>
        </div>
        <span className={`pill ${server.blueprints.length > 0 ? "ok" : "warn"}`}>
          {server.blueprints.length > 0
            ? `${server.blueprints.length} blueprint${server.blueprints.length > 1 ? "s" : ""}`
            : "no blueprint"}
        </span>
      </div>

      <div className="resources">
        <ResourceStat label="RAM required" value={formatMarker(server.totals.ramMb, "MB")} icon="▤" />
        <ResourceStat label="Disk required" value={formatMarker(server.totals.diskGb, "GB")} icon="▣" />
        <ResourceStat label="Images" value={formatMarker(server.totals.imageGb, "GB")} icon="◫" />
      </div>

      <div className="card-body">
        <div className="kv">
          <span>Blueprints</span>
          <span>
            {server.blueprints.length > 0
              ? server.blueprints.map((bp) => `${bp.name} (${bp.tools} tools)`).join(", ")
              : "—"}
          </span>
        </div>
        <div className="kv">
          <span>Applied tools</span>
          <span>
            {server.stateTools}
            {server.stateUpdatedAt ? ` · last apply ${server.stateUpdatedAt}` : ""}
          </span>
        </div>
        <div className="kv">
          <span>Workdir</span>
          <span className="mono">{server.workdir}</span>
        </div>
      </div>

      {tools.length > 0 ? (
        <div className="chips">
          {tools.map((tool) => (
            <span className="chip" key={tool}>
              {tool}
            </span>
          ))}
        </div>
      ) : null}

      {errors.length > 0 ? (
        <div className="alert small">
          {errors.map((message) => (
            <div key={message}>✗ {message}</div>
          ))}
        </div>
      ) : null}
      {warnings.length > 0 ? (
        <div className="warning small">
          {warnings.slice(0, 4).map((message) => (
            <div key={message}>! {message}</div>
          ))}
        </div>
      ) : null}
    </article>
  );
}

function PlaceholderSection({ title, hint }: { title: string; hint: string }) {
  return (
    <section className="section section-placeholder">
      <div className="section-head">
        <h2>{title}</h2>
        <span className="badge badge-muted">to be populated</span>
      </div>
      <p className="section-desc">{hint}</p>
    </section>
  );
}

export function Dashboard({ data, onOpenSettings }: { data: DashboardData; onOpenSettings: () => void }) {
  return (
    <div className="dashboard">
      <section className="section section-main">
        <div className="section-head">
          <h2>Servers</h2>
          <span className="badge">{data.servers.length} configured</span>
        </div>
        <p className="section-desc">
          Remote servers from the configuration file, with the <strong>resource prerequisites</strong>{" "}
          required by the tools selected in their blueprints.{" "}
          <button type="button" className="link-btn" onClick={onOpenSettings}>
            Edit configuration
          </button>
        </p>
        {data.servers.length === 0 ? (
          <div className="empty">
            <p>
              No remote server configured yet. Open <strong>Settings</strong> to add a target and a blueprint,
              or import a legacy lab with <code>devera import-legacy</code>.
            </p>
            <button type="button" className="btn primary" onClick={onOpenSettings}>
              Open settings
            </button>
          </div>
        ) : (
          <div className="server-grid">
            {data.servers.map((server) => (
              <ServerCard key={server.id} server={server} />
            ))}
          </div>
        )}
        {data.unassignedBlueprints.length > 0 ? (
          <p className="note">
            Blueprints without a configured target: {data.unassignedBlueprints.join(", ")}
          </p>
        ) : null}
      </section>

      <div className="section-grid">
        <PlaceholderSection
          title="Activity"
          hint="Plans, applies and the history of changes per server — to be populated."
        />
        <PlaceholderSection
          title="Operations"
          hint="Backups, updates and service status per server — to be populated."
        />
        <PlaceholderSection
          title="Agents & tools"
          hint="Tool catalog per module and agent wiring — to be populated."
        />
      </div>
    </div>
  );
}
