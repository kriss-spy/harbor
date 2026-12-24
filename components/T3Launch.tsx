"use client";
import { useState, useRef, useEffect } from "react";
import { ArrowUpRight, Plus } from "lucide-react";
import type { Location } from "@/lib/domain";
import { pair, threadLink, type Connection } from "@/lib/t3-client";
import {
  checkDraftConnection,
  openDraft,
  type DraftConnection,
} from "./t3Draft";
import {
  T3_STORAGE_PREFIX,
  clearStoredT3Connections,
  readStoredJson,
  removeStoredKey,
  t3StorageKey,
  writeStoredJson,
} from "./t3Storage";
import { Select } from "./Select";

export function clearT3Connections() {
  clearStoredT3Connections();
}
function storageKey(scope: string, location: Location) {
  return t3StorageKey(scope, location.id);
}
function read(scope: string, location: Location): Connection | null {
  return readStoredJson<Connection>(storageKey(scope, location));
}
function readDraft(key: string): DraftConnection | null {
  return readStoredJson<DraftConnection>(key);
}
function useT3StorageSync(onSync: () => void) {
  const latest = useRef(onSync);
  latest.current = onSync;
  useEffect(() => {
    function handleStorage(e: StorageEvent) {
      if (e.key === null || e.key.startsWith(T3_STORAGE_PREFIX)) {
        latest.current();
      }
    }
    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, []);
}
function DraftSettings({
  storage,
  locationId,
  environmentId,
}: {
  storage: string;
  locationId: string;
  environmentId?: string;
}) {
  const [connected, setConnected] = useState(() => !!readDraft(storage));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useT3StorageSync(() => setConnected(!!readDraft(storage)));
  return (
    <div>
      <h3>New thread on this computer</h3>
      <p>
        Run <code>harbor companion serve</code> with the <code>t3</code>{" "}
        capability on this computer.
      </p>
      {connected ? (
        <button
          type="button"
          className="text-button"
          onClick={() => {
            removeStoredKey(storage);
            setConnected(false);
          }}
        >
          Disconnect companion
        </button>
      ) : (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            const connection = {
              port: String(data.get("port")),
              key: String(data.get("key")).trim(),
            };
            setBusy(true);
            setError("");
            try {
              await checkDraftConnection(connection, locationId, environmentId);
              writeStoredJson(storage, connection);
              setConnected(true);
            } catch (err) {
              setError(errorText(err));
            } finally {
              setBusy(false);
            }
          }}
        >
          <div className="form-grid">
            <label className="field">
              Local port
              <input
                name="port"
                defaultValue="4318"
                required
                inputMode="numeric"
              />
            </label>
            <label className="field">
              Companion pairing key
              <input name="key" type="password" autoComplete="off" required />
            </label>
          </div>
          {error && (
            <p role="alert" className="inline-error">
              {error}
            </p>
          )}
          <button className="button secondary" disabled={busy}>
            {busy ? "Connecting…" : "Connect companion"}
          </button>
        </form>
      )}
    </div>
  );
}
function errorText(e: unknown) {
  return e instanceof Error && e.name === "Error"
    ? e.message
    : "Check the T3 Code server version, address and browser storage permissions.";
}

export function T3Settings({
  initial,
  locations,
  scope,
}: {
  initial: string;
  locations: Location[];
  scope: string;
}) {
  const [selected, setSelected] = useState(initial);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [connections, setConnections] = useState(
    () => new Map(locations.map((l) => [l.id, read(scope, l)])),
  );
  useT3StorageSync(() =>
    setConnections(new Map(locations.map((l) => [l.id, read(scope, l)]))),
  );
  const target = locations.find((l) => l.id === selected) ?? locations[0];
  const connection = target && connections.get(target.id);
  return (
    <details className="settings-section" id="t3-settings" open={!!initial}>
      <summary>T3 Code</summary>
      <p>
        Each connection applies to all projects in the selected environment in
        this browser until you disconnect or sign out.
      </p>
      {!target ? (
        <p>Add an environment first.</p>
      ) : (
        <>
          <label className="field">
            Harbor environment
            <Select
              value={target.id}
              disabled={busy}
              onChange={(e) => {
                setSelected(e.target.value);
                setError("");
              }}
            >
              {locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </Select>
          </label>
          <DraftSettings
            key={target.id}
            storage={storageKey(scope, target) + ":draft"}
            locationId={target.id}
            environmentId={target.t3EnvironmentId || connection?.environmentId}
          />
          <h3>Continue in T3 Code</h3>
          {connection ? (
            <div className="t3-connection">
              <p role="status">
                {target.t3EnvironmentId &&
                target.t3EnvironmentId !== connection.environmentId
                  ? "Environment ID changed. Disconnect and pair again."
                  : "Paired with " + connection.origin}
              </p>
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  removeStoredKey(storageKey(scope, target));
                  setConnections((old) => new Map(old).set(target.id, null));
                  setError("");
                }}
              >
                Disconnect
              </button>
            </div>
          ) : (
            <form
              key={target.id}
              onSubmit={async (e) => {
                e.preventDefault();
                const form = e.currentTarget;
                const data = new FormData(form);
                setBusy(true);
                setError("");
                try {
                  const connection = await pair(
                    String(data.get("address")),
                    String(data.get("token")),
                    target.t3EnvironmentId,
                  );
                  writeStoredJson(storageKey(scope, target), connection);
                  form.reset();
                  setConnections((old) =>
                    new Map(old).set(target.id, connection),
                  );
                } catch (err) {
                  setError(errorText(err));
                } finally {
                  setBusy(false);
                }
              }}
            >
              <div className="form-grid">
                <label className="field">
                  T3 server URL
                  <input
                    required
                    name="address"
                    type="url"
                    defaultValue="http://127.0.0.1:3773"
                  />
                </label>
                <label className="field">
                  One-time pairing token
                  <input
                    required
                    name="token"
                    type="password"
                    autoComplete="off"
                  />
                </label>
              </div>
              <p>
                Run this on the T3 server once and paste the credential value.
                Harbor exchanges it for a saved browser connection.
              </p>
              <code className="t3-command">
                t3 auth pairing create --scope orchestration:read --json
              </code>
              {error && (
                <p role="alert" className="inline-error">
                  {error}
                </p>
              )}
              <button className="button secondary" disabled={busy}>
                {busy ? "Connecting…" : "Connect T3 Code"}
              </button>
            </form>
          )}
        </>
      )}
    </details>
  );
}
export function T3Launch({
  scope,
  environment,
  path,
  projectId,
  copyId,
  settings,
}: {
  scope: string;
  environment: Location;
  path: string;
  projectId: string;
  copyId: string;
  settings: () => void;
}) {
  const [, setSyncTick] = useState(0);
  useT3StorageSync(() => setSyncTick((n) => n + 1));
  const c = read(scope, environment);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [link, setLink] = useState("");
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const draft = readDraft(storageKey(scope, environment) + ":draft");
  const paired =
    c &&
    (!environment.t3EnvironmentId ||
      c.environmentId === environment.t3EnvironmentId);
  async function open(create: boolean) {
    setBusy(true);
    setError("");
    setLink("");
    try {
      if (create) {
        if (!draft) return;
        await openDraft(
          draft,
          environment.id,
          environment.t3EnvironmentId || c?.environmentId,
          projectId,
          copyId,
        );
        return;
      }
      if (!c) return;
      const url = await threadLink(c, path);
      if (active.current) {
        setLink(url);
        window.location.assign(url);
      }
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="t3-actions">
      <button
        className="text-button"
        disabled={busy}
        onClick={paired ? () => void open(false) : settings}
      >
        {paired ? (
          <>
            Continue in T3 Code <ArrowUpRight size={14} />
          </>
        ) : (
          "Connect T3 Code in Settings"
        )}
      </button>
      <button
        className="text-button"
        disabled={busy}
        onClick={draft ? () => void open(true) : settings}
      >
        <Plus size={14} />
        {draft ? "New thread" : "Set up local drafts"}
      </button>
      {busy && <small role="status">Contacting T3 Code…</small>}
      {error && (
        <div role="alert">
          {error}{" "}
          <button className="text-button" onClick={settings}>
            Settings
          </button>
        </div>
      )}
      {link && (
        <a className="text-button" href={link}>
          Open thread again <ArrowUpRight size={14} />
        </a>
      )}
    </div>
  );
}
