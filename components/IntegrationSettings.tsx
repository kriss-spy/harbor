"use client";

import { Select } from "@/components/Select";
import { useEffect, useState } from "react";
import type { Project } from "@/lib/domain";
type Item = {
  id: string;
  name: string;
  provider: string;
  version: number;
  status: string;
  lastSync: string | null;
  error: string | null;
  mapping: Record<string, string>;
  destinations: Array<{ externalId: string; name: string; status: string }>;
};
export function IntegrationSettings({
  projects,
  api,
  reload,
}: {
  projects: Project[];
  api: (path: string, method?: string, input?: unknown) => Promise<any>;
  reload: () => Promise<unknown>;
}) {
  const [items, setItems] = useState<Item[]>([]),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    api("integrations")
      .then((v) => {
        if (live) setItems(v);
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [api]);
  async function load() {
    setItems(await api("integrations"));
    await reload();
  }
  async function act(path: string, method: string, input: unknown) {
    setBusy(true);
    setError("");
    try {
      await api(path, method, input);
      await load();
    } catch (e) {
      setError((e as Error).message);
      await load();
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="settings-section">
      <summary>Provider destinations</summary>
      <p>
        Discover provider projects, then map destinations to Harbor projects.
        Tokens are encrypted and excluded from exports. Manual resource names
        and links remain yours.
      </p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          await act("integrations", "POST", {
            name: f.get("name"),
            provider: f.get("provider"),
            accountId: f.get("accountId"),
            accountSlug: f.get("accountSlug"),
            token: f.get("token"),
          });
        }}
      >
        <div className="form-grid">
          <label>
            Name
            <input name="name" required />
          </label>
          <label>
            Provider
            <Select name="provider">
              {["Vercel", "Neon", "Supabase", "Cloudflare Pages"].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </Select>
          </label>
        </div>
        <label>
          Account / team / organization ID (when required)
          <input name="accountId" />
        </label>
        <label>
          Vercel account/team slug for direct dashboard links (optional)
          <input name="accountSlug" />
        </label>
        <label>
          Read token
          <input name="token" type="password" required autoComplete="off" />
        </label>
        <button className="button secondary" disabled={busy}>
          Connect provider
        </button>
      </form>
      {items.map((item) => (
        <article className="detail-section" key={item.id}>
          <h4>
            {item.name} · {item.provider}
          </h4>
          <p>
            {item.status} ·{" "}
            {item.lastSync
              ? "Last successful sync " +
                new Date(item.lastSync).toLocaleString()
              : "Not synced yet"}
          </p>
          {item.error && <p role="alert">{item.error}</p>}
          <button
            className="button secondary"
            disabled={busy}
            onClick={() =>
              void act("integrations/" + item.id + "/sync", "POST", {
                version: item.version,
              })
            }
          >
            Discover / sync
          </button>
          <button
            className="text-button"
            disabled={busy}
            onClick={() =>
              void act("integrations/" + item.id, "DELETE", {
                version: item.version,
              })
            }
          >
            Disconnect
          </button>
          {item.destinations.map((d) => (
            <label className="destination-mapping" key={d.externalId}>
              <span>
                {d.name} · {d.status}
              </span>
              <Select
                aria-label={"Map " + d.name}
                disabled={busy}
                value={item.mapping[d.externalId] ?? ""}
                onChange={(e) => {
                  const mapping = { ...item.mapping };
                  if (e.target.value) mapping[d.externalId] = e.target.value;
                  else delete mapping[d.externalId];
                  void act("integrations/" + item.id, "PATCH", {
                    version: item.version,
                    mapping,
                  });
                }}
              >
                <option value="">Leave unassigned</option>
                {projects
                  .filter((p) => !p.trashedAt)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </Select>
            </label>
          ))}
        </article>
      ))}
      {error && <p role="alert">{error}</p>}
    </details>
  );
}
