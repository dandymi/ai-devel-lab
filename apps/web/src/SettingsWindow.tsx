import { useEffect, useState } from "react";
import type {
  BlueprintInfo,
  ConfigFile,
  ModuleInfo,
  ModuleSelection,
  StateInfo,
  TargetInfo,
  ToolInfo,
  ToolOption,
} from "./api";
import { api } from "./api";
import { Modal } from "./Modals";

type Tab = "settings" | "targets" | "blueprints" | "state" | "raw";

function clone<T>(value: T): T {
  return structuredClone(value);
}

function selectedToolIds(selection: ModuleSelection | undefined): string[] {
  if (!selection) return [];
  return Array.isArray(selection.tool) ? selection.tool : selection.tool ? [selection.tool] : [];
}

function KeyValueEditor({
  value,
  onChange,
  typedValues,
  keyPlaceholder = "key",
  valuePlaceholder = "value",
}: {
  value: Record<string, unknown>;
  onChange: (next: Record<string, unknown>) => void;
  typedValues?: boolean;
  keyPlaceholder?: string;
  valuePlaceholder?: string;
}) {
  const [newKey, setNewKey] = useState("");
  const [newValue, setNewValue] = useState("");

  const parse = (raw: string): unknown => {
    if (!typedValues) return raw;
    const trimmed = raw.trim();
    if (trimmed === "true") return true;
    if (trimmed === "false") return false;
    if (/^-?\d+$/.test(trimmed)) return Number(trimmed);
    return raw;
  };
  const display = (item: unknown): string => (typeof item === "string" ? item : JSON.stringify(item ?? ""));

  return (
    <div className="kv-editor">
      {Object.entries(value).map(([key, item]) => (
        <div className="kv-row" key={key}>
          <input className="mono" value={key} readOnly aria-label={`${key} name`} />
          <input
            value={display(item)}
            aria-label={`${key} value`}
            onChange={(event) => onChange({ ...value, [key]: parse(event.target.value) })}
          />
          <button
            type="button"
            className="btn small danger"
            aria-label={`Remove ${key}`}
            onClick={() => {
              const next = { ...value };
              delete next[key];
              onChange(next);
            }}
          >
            ×
          </button>
        </div>
      ))}
      <div className="kv-row add">
        <input
          placeholder={keyPlaceholder}
          value={newKey}
          onChange={(event) => setNewKey(event.target.value)}
        />
        <input
          placeholder={valuePlaceholder}
          value={newValue}
          onChange={(event) => setNewValue(event.target.value)}
        />
        <button
          type="button"
          className="btn small"
          onClick={() => {
            const key = newKey.trim();
            if (!key) return;
            onChange({ ...value, [key]: parse(newValue) });
            setNewKey("");
            setNewValue("");
          }}
        >
          Add
        </button>
      </div>
    </div>
  );
}

function SettingsTab({
  draft,
  setDraft,
}: {
  draft: ConfigFile;
  setDraft: (updater: (prev: ConfigFile) => ConfigFile) => void;
}) {
  return (
    <div>
      <p className="section-desc">
        Entries of the <code>[settings]</code> table of <code>devera.toml</code>. Example:{" "}
        <code>default_blueprint</code>, <code>auto_update_check</code>.
      </p>
      <KeyValueEditor
        value={draft.settings}
        typedValues
        onChange={(next) => setDraft((prev) => ({ ...prev, settings: next }))}
      />
    </div>
  );
}

function TargetsTab({
  draft,
  setDraft,
}: {
  draft: ConfigFile;
  setDraft: (updater: (prev: ConfigFile) => ConfigFile) => void;
}) {
  const ids = Object.keys(draft.targets);
  const [selected, setSelected] = useState<string>(ids[0] ?? "");
  const [newId, setNewId] = useState("");
  const target = selected ? draft.targets[selected] : undefined;

  useEffect(() => {
    if (selected && !draft.targets[selected] && ids.length > 0) setSelected(ids[0] ?? "");
  }, [draft.targets, ids, selected]);

  const patch = (changes: Partial<TargetInfo>) => {
    if (!selected) return;
    setDraft((prev) => ({
      ...prev,
      targets: { ...prev.targets, [selected]: { ...prev.targets[selected]!, ...changes } },
    }));
  };

  const addTarget = () => {
    const id = newId
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, "-")
      .replace(/^[-0-9]+/, (match) => match.replace(/-/g, ""));
    if (!id || draft.targets[id]) return;
    const created: TargetInfo = {
      id,
      name: id,
      mode: "ssh",
      host: "",
      port: 22,
      user: "",
      key: "~/.ssh/id_ed25519",
      workdir: "/opt/arch",
      tags: [],
    };
    setDraft((prev) => ({ ...prev, targets: { ...prev.targets, [id]: created } }));
    setSelected(id);
    setNewId("");
  };

  const removeTarget = () => {
    if (!selected) return;
    if (!window.confirm(`Remove target "${selected}"?`)) return;
    setDraft((prev) => {
      const targets = { ...prev.targets };
      delete targets[selected];
      return { ...prev, targets };
    });
    setSelected("");
  };

  return (
    <div className="split">
      <aside className="side-list">
        <div className="side-head">Targets</div>
        {ids.map((id) => (
          <button
            type="button"
            key={id}
            className={`side-item ${id === selected ? "active" : ""}`}
            onClick={() => setSelected(id)}
          >
            {id}
          </button>
        ))}
        <div className="side-add">
          <input
            placeholder="new-target-id"
            value={newId}
            onChange={(event) => setNewId(event.target.value)}
          />
          <button type="button" className="btn small" onClick={addTarget}>
            Add
          </button>
        </div>
      </aside>
      <div className="side-content">
        {!target ? (
          <p className="muted">No target selected. Add one with the form on the left.</p>
        ) : (
          <div className="form-grid">
            <label>
              Name
              <input value={target.name ?? ""} onChange={(event) => patch({ name: event.target.value })} />
            </label>
            <label>
              Mode
              <select
                value={target.mode}
                onChange={(event) => patch({ mode: event.target.value as TargetInfo["mode"] })}
              >
                <option value="ssh">ssh</option>
                <option value="local">local</option>
              </select>
            </label>
            {target.mode === "ssh" ? (
              <>
                <label>
                  Host
                  <input
                    className="mono"
                    value={target.host ?? ""}
                    onChange={(event) => patch({ host: event.target.value })}
                  />
                </label>
                <label>
                  Port
                  <input
                    type="number"
                    value={target.port}
                    onChange={(event) => patch({ port: Number(event.target.value) || 22 })}
                  />
                </label>
                <label>
                  User
                  <input
                    value={target.user ?? ""}
                    onChange={(event) => patch({ user: event.target.value })}
                  />
                </label>
                <label>
                  SSH key
                  <input
                    className="mono"
                    value={target.key ?? ""}
                    onChange={(event) => patch({ key: event.target.value })}
                  />
                </label>
              </>
            ) : null}
            <label>
              Workdir
              <input
                className="mono"
                value={target.workdir}
                onChange={(event) => patch({ workdir: event.target.value })}
              />
            </label>
            <label>
              Tags (comma separated)
              <input
                value={target.tags.join(", ")}
                onChange={(event) =>
                  patch({
                    tags: event.target.value
                      .split(",")
                      .map((tag) => tag.trim())
                      .filter(Boolean),
                  })
                }
              />
            </label>
            <div className="form-actions">
              <button type="button" className="btn danger" onClick={removeTarget}>
                Remove target
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function OptionInput({
  option,
  value,
  onChange,
}: {
  option: ToolOption;
  value: unknown;
  onChange: (raw: string) => void;
}) {
  const current = value === undefined ? "" : String(value);
  const defaultLabel =
    option.default !== undefined ? `default: ${JSON.stringify(option.default)}` : "no default";
  if (option.type === "enum" && option.values) {
    return (
      <label>
        {option.key}{" "}
        <span className="muted">
          ({option.type}, {defaultLabel})
        </span>
        <select
          value={current || String(option.default ?? "")}
          onChange={(event) => onChange(event.target.value)}
        >
          <option value="">—</option>
          {option.values.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>
        {option.description ? <span className="field-hint">{option.description}</span> : null}
      </label>
    );
  }
  return (
    <label>
      {option.key}{" "}
      <span className="muted">
        ({option.type}, {defaultLabel})
      </span>
      <input
        value={current}
        placeholder={option.default !== undefined ? JSON.stringify(option.default) : ""}
        onChange={(event) => onChange(event.target.value)}
      />
      {option.description ? <span className="field-hint">{option.description}</span> : null}
    </label>
  );
}

function BlueprintModuleEditor({
  mod,
  selection,
  onChange,
}: {
  mod: ModuleInfo;
  selection: ModuleSelection | undefined;
  onChange: (next: ModuleSelection | undefined) => void;
}) {
  const enabled = Boolean(selection);
  const selected = selectedToolIds(selection);
  const options = selection?.options ?? {};
  const optionDefs = mod.tools
    .filter((tool: ToolInfo) => selected.includes(tool.id))
    .flatMap((tool) => tool.options);
  const uniqueOptions = [...new Map(optionDefs.map((option) => [option.key, option])).values()];

  const toggle = (on: boolean) => {
    if (!on) {
      onChange(undefined);
      return;
    }
    const initialTool = mod.multiple ? [] : (mod.tools[0]?.id ?? "");
    onChange({ tool: initialTool, options: {} });
  };

  const toggleTool = (toolId: string) => {
    if (!selection) return;
    if (mod.multiple) {
      const next = selected.includes(toolId)
        ? selected.filter((item) => item !== toolId)
        : [...selected, toolId];
      onChange({ ...selection, tool: next });
    } else {
      onChange({ ...selection, tool: toolId });
    }
  };

  const setOption = (key: string, raw: string) => {
    if (!selection) return;
    const nextOptions = { ...options };
    if (raw === "") delete nextOptions[key];
    else nextOptions[key] = raw;
    onChange({ ...selection, options: nextOptions });
  };

  return (
    <div className={`mod-row ${enabled ? "enabled" : ""}`}>
      <div className="mod-head">
        <label className="check-row">
          <input type="checkbox" checked={enabled} onChange={(event) => toggle(event.target.checked)} />
          <span>
            <strong>{mod.id}</strong> <span className="muted">— {mod.name}</span>
            {mod.optional ? null : <span className="pill mini">required</span>}
          </span>
        </label>
        <span className="muted small">{mod.description}</span>
      </div>
      {enabled && selection ? (
        <div className="mod-body">
          <div className="tool-picker">
            {mod.multiple ? (
              mod.tools.map((tool) => (
                <label key={tool.id} className="tool-option">
                  <input
                    type="checkbox"
                    checked={selected.includes(tool.id)}
                    onChange={() => toggleTool(tool.id)}
                  />
                  <span>
                    {tool.name} <span className="muted mono">{tool.id}</span>
                  </span>
                </label>
              ))
            ) : (
              <select value={selected[0] ?? ""} onChange={(event) => toggleTool(event.target.value)}>
                {mod.tools.map((tool) => (
                  <option key={tool.id} value={tool.id}>
                    {tool.name} ({tool.id})
                  </option>
                ))}
              </select>
            )}
          </div>
          {uniqueOptions.length > 0 ? (
            <div className="form-grid two">
              {uniqueOptions.map((option) => (
                <OptionInput
                  key={option.key}
                  option={option}
                  value={options[option.key]}
                  onChange={(raw) => setOption(option.key, raw)}
                />
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function BlueprintsTab({
  draft,
  setDraft,
  catalog,
}: {
  draft: ConfigFile;
  setDraft: (updater: (prev: ConfigFile) => ConfigFile) => void;
  catalog: ModuleInfo[];
}) {
  const names = Object.keys(draft.blueprints);
  const [selected, setSelected] = useState<string>(names[0] ?? "");
  const [newName, setNewName] = useState("");
  const blueprint: BlueprintInfo | undefined = selected ? draft.blueprints[selected] : undefined;

  const patch = (changes: Partial<BlueprintInfo>) => {
    if (!selected) return;
    setDraft((prev) => ({
      ...prev,
      blueprints: { ...prev.blueprints, [selected]: { ...prev.blueprints[selected]!, ...changes } },
    }));
  };

  const addBlueprint = () => {
    const name = newName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, "-");
    if (!name || draft.blueprints[name]) return;
    setDraft((prev) => ({
      ...prev,
      blueprints: { ...prev.blueprints, [name]: { version: 1, vars: {}, modules: {} } },
    }));
    setSelected(name);
    setNewName("");
  };

  const removeBlueprint = () => {
    if (!selected) return;
    if (!window.confirm(`Remove blueprint "${selected}"?`)) return;
    setDraft((prev) => {
      const blueprints = { ...prev.blueprints };
      delete blueprints[selected];
      return { ...prev, blueprints };
    });
    setSelected("");
  };

  const sortedCatalog = [...catalog].sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id));

  return (
    <div className="split">
      <aside className="side-list">
        <div className="side-head">Blueprints</div>
        {names.map((name) => (
          <button
            type="button"
            key={name}
            className={`side-item ${name === selected ? "active" : ""}`}
            onClick={() => setSelected(name)}
          >
            {name}
          </button>
        ))}
        <div className="side-add">
          <input
            placeholder="new-blueprint"
            value={newName}
            onChange={(event) => setNewName(event.target.value)}
          />
          <button type="button" className="btn small" onClick={addBlueprint}>
            Add
          </button>
        </div>
      </aside>
      <div className="side-content">
        {!blueprint ? (
          <p className="muted">No blueprint selected. Add one with the form on the left.</p>
        ) : (
          <div>
            <div className="form-grid">
              <label>
                Target
                <select
                  value={blueprint.target ?? ""}
                  onChange={(event) => patch({ target: event.target.value || undefined })}
                >
                  <option value="">— none —</option>
                  {Object.keys(draft.targets).map((id) => (
                    <option key={id} value={id}>
                      {id}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <h3 className="sub-title">Variables (vars)</h3>
            <KeyValueEditor
              value={blueprint.vars}
              keyPlaceholder="lab_root"
              valuePlaceholder="/opt/arch"
              onChange={(next) =>
                patch({
                  vars: Object.fromEntries(
                    Object.entries(next).map(([key, item]) => [key, String(item ?? "")]),
                  ),
                })
              }
            />

            <h3 className="sub-title">Modules — tool library</h3>
            <p className="section-desc">
              Pick a tool for each module (modules that allow multiple tools show checkboxes).
            </p>
            <div className="modules-editor">
              {sortedCatalog.map((mod) => (
                <BlueprintModuleEditor
                  key={mod.id}
                  mod={mod}
                  selection={blueprint.modules[mod.id]}
                  onChange={(next) => {
                    const modules = { ...blueprint.modules };
                    if (next === undefined) delete modules[mod.id];
                    else modules[mod.id] = next;
                    patch({ modules });
                  }}
                />
              ))}
            </div>
            <div className="form-actions">
              <button type="button" className="btn danger" onClick={removeBlueprint}>
                Remove blueprint
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function StateTab({ draft }: { draft: ConfigFile }) {
  const entries = Object.entries(draft.state);
  if (entries.length === 0) {
    return <p className="muted">No state recorded yet.</p>;
  }
  return (
    <div>
      <p className="section-desc">
        Recorded state per target (read-only, written by <code>devera apply</code>).
      </p>
      {entries.map(([key, state]) => (
        <div className="state-block" key={key}>
          <div className="state-head">
            <strong>{key}</strong>
            <span className="muted">{state.updatedAt}</span>
          </div>
          <table className="table">
            <thead>
              <tr>
                <th>Tool</th>
                <th>Options</th>
                <th>Source</th>
                <th>Installed</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(state.tools ?? {}).map(([toolKey, tool]) => (
                <tr key={toolKey}>
                  <td className="mono">{toolKey}</td>
                  <td className="mono">{JSON.stringify(tool.options ?? {})}</td>
                  <td>{tool.source ?? "apply"}</td>
                  <td className="mono">{tool.installedAt}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}

function RawTab({ value, onChange }: { value: string; onChange: (next: string) => void }) {
  return (
    <div>
      <p className="section-desc">
        Raw text of <code>devera.toml</code>: edit and save to replace the whole file (validated on the
        server).
      </p>
      <textarea
        className="raw-editor mono"
        spellCheck={false}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

export function SettingsWindow({
  configPath,
  config,
  catalog,
  onSaved,
  onClose,
}: {
  configPath: string;
  config: ConfigFile;
  catalog: ModuleInfo[];
  onSaved: (saved: { configPath: string; config: ConfigFile }) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<ConfigFile>(() => clone(config));
  const [tab, setTab] = useState<Tab>("settings");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [rawToml, setRawToml] = useState("");
  const [rawLoaded, setRawLoaded] = useState(false);

  useEffect(() => {
    if (tab === "raw" && !rawLoaded) {
      api
        .rawConfig()
        .then((result) => {
          setRawToml(result.toml);
          setRawLoaded(true);
        })
        .catch((caught) => setError(caught instanceof Error ? caught.message : String(caught)));
    }
  }, [tab, rawLoaded]);

  async function saveStructured() {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const saved = await api.saveConfig(draft);
      setDraft(clone(saved.config));
      setNotice("Configuration saved");
      onSaved(saved);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setSaving(false);
    }
  }

  async function saveRaw() {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const saved = await api.saveRawConfig(rawToml);
      setDraft(clone(saved.config));
      setRawLoaded(false);
      setNotice("TOML saved");
      onSaved(saved);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title="Settings" subtitle={configPath} onClose={onClose} wide>
      <div className="tabs" role="tablist">
        {(["settings", "targets", "blueprints", "state", "raw"] as Tab[]).map((item) => (
          <button
            type="button"
            key={item}
            role="tab"
            aria-selected={tab === item}
            className={`tab ${tab === item ? "active" : ""}`}
            onClick={() => setTab(item)}
          >
            {item === "raw" ? "Raw TOML" : item[0]!.toUpperCase() + item.slice(1)}
          </button>
        ))}
      </div>
      {error ? <div className="alert">{error}</div> : null}
      {notice ? <div className="notice">{notice}</div> : null}
      <div className="tab-body">
        {tab === "settings" ? <SettingsTab draft={draft} setDraft={setDraft} /> : null}
        {tab === "targets" ? <TargetsTab draft={draft} setDraft={setDraft} /> : null}
        {tab === "blueprints" ? <BlueprintsTab draft={draft} setDraft={setDraft} catalog={catalog} /> : null}
        {tab === "state" ? <StateTab draft={draft} /> : null}
        {tab === "raw" ? <RawTab value={rawToml} onChange={setRawToml} /> : null}
      </div>
      <div className="modal-foot">
        {tab !== "raw" ? (
          <button
            type="button"
            className="btn ghost"
            onClick={() => {
              setDraft(clone(config));
              setNotice(null);
              setError(null);
            }}
          >
            Reset
          </button>
        ) : null}
        <span className="spacer" />
        <button type="button" className="btn ghost" onClick={onClose}>
          Close
        </button>
        {tab === "raw" ? (
          <button type="button" className="btn primary" onClick={() => void saveRaw()} disabled={saving}>
            {saving ? "Saving…" : "Save TOML"}
          </button>
        ) : (
          <button
            type="button"
            className="btn primary"
            onClick={() => void saveStructured()}
            disabled={saving}
          >
            {saving ? "Saving…" : "Save configuration"}
          </button>
        )}
      </div>
    </Modal>
  );
}

export type { StateInfo };
