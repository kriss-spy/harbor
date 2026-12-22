"use client";
import { useState, useRef, useEffect } from "react";
import { ArrowUpRight, Plus } from "lucide-react";
import type { Location } from "@/lib/domain";
import { pair, threadLink, type Connection } from "@/lib/t3-client";
import { Select } from "./Select";

const prefix = "harbor:t3:";
export function clearT3Connections() {
  try {
    for (const k of Object.keys(sessionStorage))
      if (k.startsWith(prefix)) sessionStorage.removeItem(k);
  } catch {
    /* Storage disabled */
  }
}
function storageKey(scope: string, location: Location) {
  return prefix + JSON.stringify([scope, location.id]);
}
function read(scope: string, location: Location): Connection | null {
  try {
    return JSON.parse(
      sessionStorage.getItem(storageKey(scope, location)) ?? "null",
    );
  } catch {
    return null;
  }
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
  const target = locations.find((l) => l.id === selected) ?? locations[0];
  const connection = target && connections.get(target.id);
  return (
    <details className="settings-section" id="t3-settings" open={!!initial}>
      <summary>T3 Code</summary>
      <p>
        Connect each environment once per browser tab. All projects with
        matching working directories share the connection. Reload keeps it.
        Signing out clears it.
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
                  sessionStorage.removeItem(storageKey(scope, target));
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
                  sessionStorage.setItem(
                    storageKey(scope, target),
                    JSON.stringify(connection),
                  );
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
                Run this on the T3 server. Paste the credential value into the
                token field.
              </p>
              <code className="t3-command">
                t3 auth pairing create --scope orchestration:read --scope
                orchestration:operate --json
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
  settings,
}: {
  scope: string;
  environment: Location;
  path: string;
  settings: () => void;
}) {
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
  if (
    !c ||
    (environment.t3EnvironmentId &&
      c.environmentId !== environment.t3EnvironmentId)
  )
    return (
      <button className="text-button" onClick={settings}>
        Connect T3 Code in Settings
      </button>
    );
  async function open(connection: Connection, create: boolean) {
    setBusy(true);
    setError("");
    setLink("");
    try {
      const url = await threadLink(connection, path, create);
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
        onClick={() => void open(c, false)}
      >
        Continue in T3 Code <ArrowUpRight size={14} />
      </button>
      <button
        className="text-button"
        disabled={busy}
        onClick={() => void open(c, true)}
      >
        <Plus size={14} />
        New thread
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
