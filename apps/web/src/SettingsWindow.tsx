import { useCallback, useEffect, useRef, useState } from "react";
import type {
  BlueprintInfo,
  ConfigFile,
  ConfigSchemaInfo,
  FieldDescriptor,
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

/** Generic input driven by a FieldDescriptor coming from GET /api/schema. */
function FieldInput({
  def,
  value,
  onChange,
}: {
  def: FieldDescriptor;
  value: unknown;
  onChange: (next: unknown) => void;
}) {
  const hint = [def.description, def.requiredInSsh ? "required in ssh mode" : undefined]
    .filter(Boolean)
    .join(" · ");

  if (def.type === "enum" && def.values) {
    const current =
      value === undefined || value === null || value === "" ? String(def.default ?? "") : String(value);
    return (
      <label>
        {def.label} <span className="muted">({def.key})</span>
        <select value={current} onChange={(event) => onChange(event.target.value)}>
          {def.values.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>
        {hint ? <span className="field-hint">{hint}</span> : null}
      </label>
    );
  }

  if (def.type === "int") {
    const current =
      value === undefined || value === null || value === "" ? String(def.default ?? "") : String(value);
    return (
      <label>
        {def.label} <span className="muted">({def.key}, int)</span>
        <input
          type="number"
          value={current}
          onChange={(event) => {
            const raw = event.target.value;
            if (raw === "") {
              onChange(undefined);
              return;
            }
            const parsed = Number.parseInt(raw, 10);
            onChange(Number.isNaN(parsed) ? raw : parsed);
          }}
        />
        {hint ? <span className="field-hint">{hint}</span> : null}
      </label>
    );
  }

  if (def.type === "list") {
    const current = Array.isArray(value)
      ? value.join(", ")
      : value === undefined || value === null
        ? ""
        : String(value);
    return (
      <label>
        {def.label} <span className="muted">({def.key}, list — comma separated)</span>
        <input
          value={current}
          placeholder={Array.isArray(def.default) ? def.default.join(", ") : ""}
          onChange={(event) =>
            onChange(
              event.target.value
                .split(",")
                .map((item) => item.trim())
                .filter(Boolean),
            )
          }
        />
        {hint ? <span className="field-hint">{hint}</span> : null}
      </label>
    );
  }

  const current = value === undefined || value === null ? "" : String(value);
  return (
    <label>
      {def.label}{" "}
      <span className="muted">
        ({def.key}
        {def.type === "path" ? ", path" : ""})
      </span>
      <input
        className={def.type === "path" || def.key === "host" ? "mono" : undefined}
        value={current}
        placeholder={def.placeholder ?? (def.default !== undefined ? String(def.default) : "")}
        onChange={(event) => onChange(event.target.value === "" ? undefined : event.target.value)}
      />
      {hint ? <span className="field-hint">{hint}</span> : null}
    </label>
  );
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
  schema,
}: {
  draft: ConfigFile;
  setDraft: (updater: (prev: ConfigFile) => ConfigFile) => void;
  schema: ConfigSchemaInfo;
}) {
  const known = schema.settings;
  const knownKeys = new Set(known.map((def) => def.key));
  const extra = Object.fromEntries(Object.entries(draft.settings).filter(([key]) => !knownKeys.has(key)));

  const setSetting = (key: string, value: unknown) => {
    setDraft((prev) => {
      const settings = { ...prev.settings };
      if (value === undefined) delete settings[key];
      else settings[key] = value;
      return { ...prev, settings };
    });
  };

  const setExtra = (next: Record<string, unknown>) => {
    setDraft((prev) => {
      const merged: Record<string, unknown> = {};
      for (const def of known) {
        if (prev.settings[def.key] !== undefined) merged[def.key] = prev.settings[def.key];
      }
      return { ...prev, settings: { ...merged, ...next } };
    });
  };

  return (
    <div>
      <p className="section-desc">
        Known entries of the <code>[settings]</code> table of <code>devera.toml</code> (driven by the server
        schema). Unknown keys are preserved and editable below.
      </p>
      <div className="form-grid two">
        {known.map((def) =>
          def.type === "bool" ? (
            <label className="check-row setting-check" key={def.key}>
              <input
                type="checkbox"
                checked={
                  draft.settings[def.key] === undefined
                    ? Boolean(def.default)
                    : Boolean(draft.settings[def.key])
                }
                onChange={(event) => setSetting(def.key, event.target.checked)}
              />
              <span>
                {def.label} <span className="muted mono">({def.key})</span>
                {def.description ? <span className="field-hint">{def.description}</span> : null}
              </span>
            </label>
          ) : (
            <FieldInput
              key={def.key}
              def={def}
              value={draft.settings[def.key]}
              onChange={(next) => setSetting(def.key, next)}
            />
          ),
        )}
      </div>
      <h3 className="sub-title">Other settings (free-form)</h3>
      <KeyValueEditor value={extra} typedValues onChange={setExtra} />
    </div>
  );
}

function TargetsTab({
  draft,
  setDraft,
  schema,
}: {
  draft: ConfigFile;
  setDraft: (updater: (prev: ConfigFile) => ConfigFile) => void;
  schema: ConfigSchemaInfo;
}) {
  const ids = Object.keys(draft.targets);
  const [selected, setSelected] = useState<string>(ids[0] ?? "");
  const [newId, setNewId] = useState("");
  const target = selected ? draft.targets[selected] : undefined;

  useEffect(() => {
    if (selected && !draft.targets[selected] && ids.length > 0) setSelected(ids[0] ?? "");
  }, [draft.targets, ids, selected]);

  const patch = (changes: Record<string, unknown>) => {
    if (!selected) return;
    setDraft((prev) => {
      const current = prev.targets[selected];
      if (!current) return prev;
      return {
        ...prev,
        targets: { ...prev.targets, [selected]: { ...current, ...changes } as TargetInfo },
      };
    });
  };

  const addTarget = () => {
    const id = newId
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, "-")
      .replace(/^[-0-9]+/, "");
    if (!id || draft.targets[id]) return;
    const created: Record<string, unknown> = { id };
    for (const def of schema.targetFields) {
      if (def.default !== undefined) created[def.key] = clone(def.default);
    }
    if (created.mode === undefined) created.mode = "ssh";
    if (created.port === undefined) created.port = 22;
    if (created.workdir === undefined) created.workdir = "/opt/arch";
    if (created.tags === undefined) created.tags = [];
    setDraft((prev) => ({
      ...prev,
      targets: { ...prev.targets, [id]: created as unknown as TargetInfo },
    }));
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
            {schema.targetFields
              .filter((def) => !(def.sshOnly && target.mode !== "ssh"))
              .map((def) => (
                <FieldInput
                  key={def.key}
                  def={def}
                  value={(target as unknown as Record<string, unknown>)[def.key]}
                  onChange={(next) => patch({ [def.key]: next })}
                />
              ))}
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
        ({option.type}
        {option.type === "list" ? " — comma separated" : ""}, {defaultLabel})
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
  const selected = selectedToolIds(selection);
  const enabled = mod.multiple ? selected.length > 0 : Boolean(selection);
  const options = selection?.options ?? {};
  const optionDefs = mod.tools
    .filter((tool: ToolInfo) => selected.includes(tool.id))
    .flatMap((tool) => tool.options);
  const uniqueOptions = [...new Map(optionDefs.map((option) => [option.key, option])).values()];

  const toggle = (on: boolean) => {
    if (mod.multiple) return;
    if (!on) {
      onChange(undefined);
      return;
    }
    onChange({ tool: mod.tools[0]?.id ?? "", options: {} });
  };

  const toggleTool = (toolId: string) => {
    if (mod.multiple) {
      const next = selected.includes(toolId)
        ? selected.filter((item) => item !== toolId)
        : [...selected, toolId];
      if (next.length === 0) {
        // Multi-tool modules never store an empty tool array: removing the last tool disables the module.
        onChange(undefined);
        return;
      }
      onChange({ ...(selection ?? { tool: [], options: {} }), tool: next });
    } else {
      onChange({ ...(selection ?? { options: {} }), tool: toolId });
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
        {mod.multiple ? (
          <span className="check-row">
            <strong>{mod.id}</strong> <span className="muted">— {mod.name}</span>
            {mod.optional ? null : <span className="pill mini">required</span>}
            <span className="pill mini">explicit</span>
          </span>
        ) : (
          <label className="check-row">
            <input type="checkbox" checked={enabled} onChange={(event) => toggle(event.target.checked)} />
            <span>
              <strong>{mod.id}</strong> <span className="muted">— {mod.name}</span>
              {mod.optional ? null : <span className="pill mini">required</span>}
            </span>
          </label>
        )}
        <span className="muted small">
          {mod.description}
          {mod.multiple ? " — select each tool explicitly." : ""}
        </span>
      </div>
      {mod.multiple || (enabled && selection) ? (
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
              Pick a tool for each module (modules that allow multiple tools show checkboxes). Options come
              from the server catalog, so new tools and options appear automatically.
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

function RawTab({
  value,
  onChange,
  onReload,
}: {
  value: string;
  onChange: (next: string) => void;
  onReload: () => void;
}) {
  return (
    <div>
      <p className="section-desc">
        Raw text of <code>devera.toml</code>: edit and save to replace the whole file (validated on the
        server).{" "}
        <button type="button" className="btn small" onClick={onReload}>
          Reload from disk
        </button>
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
  schema,
  onSaved,
  onClose,
}: {
  configPath: string;
  config: ConfigFile;
  catalog: ModuleInfo[];
  schema: ConfigSchemaInfo;
  onSaved: (saved: { configPath: string; config: ConfigFile }) => void;
  onClose: () => void;
}) {
  const [base, setBase] = useState<ConfigFile>(() => clone(config));
  const [draft, setDraft] = useState<ConfigFile>(() => clone(config));
  const baseJsonRef = useRef(JSON.stringify(config));
  const dirty = JSON.stringify(draft) !== JSON.stringify(base);
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;

  const [tab, setTab] = useState<Tab>("settings");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [externalChange, setExternalChange] = useState(false);
  const [rawToml, setRawToml] = useState("");
  const [rawLoaded, setRawLoaded] = useState(false);

  // Keep in sync with config changes made outside this window (CLI, another browser tab):
  // adopt them silently when there are no local edits, otherwise offer to load the latest.
  useEffect(() => {
    const incoming = JSON.stringify(config);
    if (incoming === baseJsonRef.current) return;
    baseJsonRef.current = incoming;
    setBase(clone(config));
    if (!dirtyRef.current) {
      setDraft(clone(config));
      setRawLoaded(false);
      setExternalChange(false);
      setNotice("Configuration reloaded from disk");
    } else {
      setExternalChange(true);
    }
  }, [config]);

  const reloadRaw = useCallback(async () => {
    try {
      const result = await api.rawConfig();
      setRawToml(result.toml);
      setRawLoaded(true);
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }, []);

  useEffect(() => {
    if (tab === "raw" && !rawLoaded) void reloadRaw();
  }, [tab, rawLoaded, reloadRaw]);

  function adoptExternal() {
    const latest = clone(config);
    baseJsonRef.current = JSON.stringify(config);
    setBase(latest);
    setDraft(clone(latest));
    setExternalChange(false);
    setRawLoaded(false);
    setError(null);
    setNotice("Loaded the latest configuration");
  }

  function applySaved(saved: { configPath: string; config: ConfigFile }) {
    const snapshot = JSON.stringify(saved.config);
    baseJsonRef.current = snapshot;
    setBase(clone(saved.config));
    setDraft(clone(saved.config));
    setExternalChange(false);
    onSaved(saved);
  }

  async function saveStructured() {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const saved = await api.saveConfig(draft);
      applySaved(saved);
      setNotice("Configuration saved");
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
      applySaved(saved);
      setRawLoaded(false);
      setNotice("TOML saved");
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
      {externalChange ? (
        <div className="warning">
          The configuration file changed on disk while you were editing.{" "}
          <button type="button" className="link-btn" onClick={adoptExternal}>
            Load the latest version
          </button>
        </div>
      ) : null}
      <div className="tab-body">
        {tab === "settings" ? <SettingsTab draft={draft} setDraft={setDraft} schema={schema} /> : null}
        {tab === "targets" ? <TargetsTab draft={draft} setDraft={setDraft} schema={schema} /> : null}
        {tab === "blueprints" ? <BlueprintsTab draft={draft} setDraft={setDraft} catalog={catalog} /> : null}
        {tab === "state" ? <StateTab draft={draft} /> : null}
        {tab === "raw" ? (
          <RawTab value={rawToml} onChange={setRawToml} onReload={() => void reloadRaw()} />
        ) : null}
      </div>
      <div className="modal-foot">
        {tab !== "raw" ? (
          <button
            type="button"
            className="btn ghost"
            onClick={() => {
              setDraft(clone(base));
              setExternalChange(false);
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
