import { useCallback, useEffect, useRef, useState } from "react";
import type { ConfigFile, ConfigSchemaInfo, DashboardData, MetaInfo, ModuleInfo, UpdateStatus } from "./api";
import { api } from "./api";
import { Dashboard } from "./Dashboard";
import { AboutModal, HelpModal, UpdatesModal } from "./Modals";
import { SettingsWindow } from "./SettingsWindow";

export type ModalKey = "settings" | "about" | "updates" | "help" | null;

export function App() {
  const [meta, setMeta] = useState<MetaInfo | null>(null);
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [configData, setConfigData] = useState<{ configPath: string; config: ConfigFile } | null>(null);
  const [catalog, setCatalog] = useState<ModuleInfo[]>([]);
  const [schema, setSchema] = useState<ConfigSchemaInfo | null>(null);
  const configJsonRef = useRef<string>("");
  const [modal, setModal] = useState<ModalKey>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const [m, d, c, cat, sch] = await Promise.all([
        api.meta(),
        api.dashboard(),
        api.config(),
        api.catalog(),
        api.schema(),
      ]);
      setMeta(m);
      setDashboard(d);
      setConfigData(c);
      setCatalog(cat.modules);
      setSchema(sch);
      configJsonRef.current = JSON.stringify(c.config);
      setError(null);
      api
        .updates()
        .then(setUpdateStatus)
        .catch(() => {});
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  // Live refresh: when devera.toml changes outside this window (CLI, another tab, another client)
  // reload config, catalog/schema and dashboard so Settings and the dashboard stay current.
  useEffect(() => {
    let stopped = false;
    const refresh = async () => {
      try {
        const next = await api.config();
        if (stopped) return;
        const snapshot = JSON.stringify(next.config);
        if (snapshot === configJsonRef.current) return;
        configJsonRef.current = snapshot;
        setConfigData(next);
        const [d, cat, sch] = await Promise.all([api.dashboard(), api.catalog(), api.schema()]);
        if (stopped) return;
        setDashboard(d);
        setCatalog(cat.modules);
        setSchema(sch);
      } catch {
        // transient errors are ignored here; the explicit Reload/Retry surfaces them
      }
    };
    const timer = window.setInterval(() => void refresh(), 5000);
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, []);

  // Desktop (Electron) native menu → open the same in-app modal
  useEffect(() => {
    const off = window.devera?.onMenuAction?.((action: string) => {
      if (action === "settings" || action === "about" || action === "updates" || action === "help") {
        setModal(action);
      }
    });
    return () => off?.();
  }, []);

  const openModal = (key: Exclude<ModalKey, null>) => setModal(key);

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            D
          </span>
          <div className="brand-text">
            <strong>Devera</strong>
            <span className="brand-sub">Development Remote AI</span>
          </div>
        </div>
        <nav className="menu" aria-label="Main menu">
          <button type="button" className="menu-btn" onClick={() => openModal("settings")}>
            Settings
          </button>
          <button type="button" className="menu-btn" onClick={() => openModal("updates")}>
            Updates
            {updateStatus?.available ? (
              <span className="dot" title="update available" aria-hidden="true" />
            ) : null}
          </button>
          <button type="button" className="menu-btn" onClick={() => openModal("about")}>
            About
          </button>
          <button type="button" className="menu-btn" onClick={() => openModal("help")}>
            Help
          </button>
        </nav>
      </header>

      <main className="content">
        {error ? (
          <div className="alert" role="alert">
            <strong>Cannot load configuration:</strong> {error}
            <button type="button" className="btn small" onClick={() => void reload()}>
              Retry
            </button>
          </div>
        ) : null}
        {loading && !dashboard ? <p className="muted">Loading…</p> : null}
        {dashboard ? <Dashboard data={dashboard} onOpenSettings={() => openModal("settings")} /> : null}
      </main>

      <footer className="footer">
        <span>
          Devera {meta?.version ?? ""} ·{" "}
          {meta?.mode === "desktop" || window.devera?.isDesktop ? "desktop" : "web"}
        </span>
        <span className="muted">{meta?.configPath}</span>
      </footer>

      {modal === "settings" && configData && schema ? (
        <SettingsWindow
          configPath={configData.configPath}
          config={configData.config}
          catalog={catalog}
          schema={schema}
          onSaved={(saved) => {
            setConfigData({ configPath: saved.configPath, config: saved.config });
            void reload();
          }}
          onClose={() => setModal(null)}
        />
      ) : null}
      {modal === "about" && meta ? <AboutModal meta={meta} onClose={() => setModal(null)} /> : null}
      {modal === "updates" && meta && configData ? (
        <UpdatesModal
          meta={meta}
          config={configData.config}
          onConfigSaved={(next) => {
            setConfigData({ configPath: configData.configPath, config: next });
            void reload();
          }}
          onClose={() => setModal(null)}
        />
      ) : null}
      {modal === "help" ? <HelpModal onClose={() => setModal(null)} /> : null}
    </div>
  );
}
