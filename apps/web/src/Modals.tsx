import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import type { ConfigFile, MetaInfo, UpdateStatus } from "./api";
import { api } from "./api";

export function Modal({
  title,
  subtitle,
  onClose,
  wide,
  children,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  wide?: boolean;
  children: ReactNode;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: clicking the backdrop closes the modal
    <div
      className="overlay"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className={`modal ${wide ? "modal-wide" : ""}`} role="dialog" aria-modal="true" aria-label={title}>
        <header className="modal-head">
          <div>
            <h2>{title}</h2>
            {subtitle ? <p className="modal-sub mono">{subtitle}</p> : null}
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            ×
          </button>
        </header>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

export function AboutModal({ meta, onClose }: { meta: MetaInfo; onClose: () => void }) {
  const isDesktop = meta.mode === "desktop" || window.devera?.isDesktop;
  return (
    <Modal title="About Devera" onClose={onClose}>
      <div className="about">
        <div className="about-head">
          <span className="brand-mark large" aria-hidden="true">
            D
          </span>
          <div>
            <h3 style={{ margin: 0 }}>Devera</h3>
            <p className="muted" style={{ margin: "2px 0 0" }}>
              Development Remote AI
            </p>
          </div>
        </div>
        <p>
          Prepare one or more remote servers as AI-assisted development environments: modular architecture
          with a library of tools per module, a single TOML configuration file and a previewable plan applied
          over SSH.
        </p>
        <dl className="about-grid">
          <dt>Version</dt>
          <dd>{meta.version}</dd>
          <dt>Edition</dt>
          <dd>{isDesktop ? "Desktop (Electron)" : "Web (PWA)"}</dd>
          <dt>Platform</dt>
          <dd>{meta.platform}</dd>
          <dt>Configuration</dt>
          <dd className="mono">{meta.configPath}</dd>
          <dt>Catalog</dt>
          <dd className="mono">{meta.catalogDir}</dd>
          <dt>Source</dt>
          <dd>
            <a href="https://github.com/dandymi/devera" target="_blank" rel="noreferrer">
              github.com/dandymi/devera
            </a>
          </dd>
          <dt>License</dt>
          <dd>MIT</dd>
        </dl>
      </div>
    </Modal>
  );
}

export function UpdatesModal({
  meta,
  config,
  onConfigSaved,
  onClose,
}: {
  meta: MetaInfo;
  config: ConfigFile;
  onConfigSaved: (config: ConfigFile) => void;
  onClose: () => void;
}) {
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const autoCheck = Boolean(config.settings.auto_update_check);

  useEffect(() => {
    api
      .updates()
      .then(setStatus)
      .catch((caught) => setError(caught instanceof Error ? caught.message : String(caught)));
  }, []);

  async function check() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      setStatus(await api.checkUpdates());
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }

  async function install() {
    setBusy(true);
    setError(null);
    try {
      const result = await api.installUpdate();
      setMessage(result.message);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }

  async function toggleAuto(next: boolean) {
    try {
      const saved = await api.saveConfig({
        ...config,
        settings: { ...config.settings, auto_update_check: next },
      });
      onConfigSaved(saved.config);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }

  const supported = status?.supported ?? meta.mode === "desktop";
  return (
    <Modal title="Updates" subtitle={meta.configPath} onClose={onClose}>
      <div className="updates">
        <div className="kv">
          <span>Installed version</span>
          <span className="mono">{status?.currentVersion ?? meta.version}</span>
        </div>
        <div className="kv">
          <span>Update channel</span>
          <span>
            {status?.mode === "desktop" || meta.mode === "desktop"
              ? "GitHub Releases (dandymi/devera)"
              : "Server deployment"}
          </span>
        </div>
        {status?.latestVersion ? (
          <div className="kv">
            <span>Latest available</span>
            <span className="mono">{status.latestVersion}</span>
          </div>
        ) : null}
        {status?.lastCheckedAt ? (
          <div className="kv">
            <span>Last checked</span>
            <span className="mono">{status.lastCheckedAt}</span>
          </div>
        ) : null}
        {status?.message ? <p className="note">{status.message}</p> : null}
        {!supported ? (
          <p className="note">
            Automatic updates are available in the desktop (Electron) edition. This web deployment is updated
            by redeploying the server with a new build.
          </p>
        ) : null}
        <label className="check-row">
          <input
            type="checkbox"
            checked={autoCheck}
            onChange={(event) => void toggleAuto(event.target.checked)}
          />
          <span>
            Check for updates automatically at startup{" "}
            <span className="muted">(saved in devera.toml → settings.auto_update_check)</span>
          </span>
        </label>
        {error ? <div className="alert">{error}</div> : null}
        {message ? <div className="notice">{message}</div> : null}
        {status?.available ? (
          <div className="notice">
            <strong>Update {status.latestVersion} available.</strong>
            {supported ? (
              <button type="button" className="btn primary" onClick={() => void install()} disabled={busy}>
                Download and install
              </button>
            ) : null}
          </div>
        ) : null}
        <div className="modal-actions">
          <button type="button" className="btn primary" onClick={() => void check()} disabled={busy}>
            {busy ? "Checking…" : "Check now"}
          </button>
          <button type="button" className="btn ghost" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function HelpModal({ onClose }: { onClose: () => void }) {
  const dialogRef = useRef<HTMLDivElement>(null);
  return (
    <Modal title="Help" onClose={onClose}>
      <div className="help" ref={dialogRef}>
        <div className="badge badge-muted">to be developed</div>
        <p className="section-desc">
          The integrated help is a placeholder for now: it will host guides, tours and contextual links.
        </p>
        <h3>Quick reference</h3>
        <ul>
          <li>
            <strong>Settings</strong> — edit everything stored in <code>devera.toml</code>: settings, targets,
            blueprints (tool per module), state and raw TOML.
          </li>
          <li>
            <strong>Dashboard → Servers</strong> — per-server <em>resource prerequisites</em> (RAM, disk,
            images) computed from the tools selected in each blueprint.
          </li>
          <li>
            <strong>CLI</strong> — <code>devera catalog validate</code>,{" "}
            <code>devera plan --blueprint &lt;name&gt;</code>,{" "}
            <code>devera apply --blueprint &lt;name&gt;</code>, <code>devera serve</code>.
          </li>
          <li>
            <strong>Documentation</strong> — <code>docs/DEVELOPMENT.md</code> and{" "}
            <code>docs/EVOLUTION.md</code> in the repository.
          </li>
        </ul>
      </div>
    </Modal>
  );
}
