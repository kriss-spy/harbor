"use client";

import { ButtonLabel } from "./ButtonLabel";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Download, RefreshCw } from "lucide-react";
import { version } from "../package.json";
import type { UpdateStatus, PublicUpdateConfig } from "@/lib/update-contract";
import { Select } from "./Select";

type Api = (path: string, method?: string, body?: unknown) => Promise<any>;
const active = (s: UpdateStatus | null) =>
  !!s?.job && !["complete", "rolled-back", "failed"].includes(s.job.phase);
type Form = PublicUpdateConfig & {
  releaseToken?: string;
  vercelToken?: string;
  bypassToken?: string;
  updaterToken?: string;
};
export function UpdateSettings({
  api,
  readOnly = false,
}: {
  api: Api;
  readOnly?: boolean;
}) {
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState<"install" | "rollback" | null>(null);
  const [setupOpen, setSetupOpen] = useState(false);
  const receive = useCallback((value: UpdateStatus) => {
    setStatus(value);
    return value;
  }, []);
  useEffect(() => {
    if (readOnly) return;
    let cancelled = false;
    api("updates")
      .then((s: UpdateStatus) => {
        if (!cancelled) {
          setStatus(s);
          setForm(s.config);
        }
      })
      .catch((e) => {
        if (!cancelled) setError(e.message);
      });
    return () => {
      cancelled = true;
    };
  }, [api, readOnly]);
  const running = active(status);
  useEffect(() => {
    if (!running || readOnly || status?.job?.phase === "attention") return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const s = await api("updates/progress", "POST");
        if (!cancelled) {
          setStatus(s);
          setError("");
        }
      } catch {
        if (!cancelled)
          setError("Reconnecting to Harbor. The updater keeps its progress.");
      } finally {
        if (!cancelled) timer = setTimeout(poll, 5000);
      }
    };
    timer = setTimeout(poll, 2000);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [api, running, readOnly, status?.job?.phase]);
  async function run(task: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await task();
    } catch (e) {
      setError(e instanceof Error ? e.message : "The update request failed.");
    } finally {
      setBusy(false);
    }
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!form) return;
    await run(async () => {
      const {
        releaseTokenConfigured: _r,
        vercelTokenConfigured: _v,
        bypassTokenConfigured: _b,
        updaterTokenConfigured: _u,
        ...data
      } = form;
      const s = receive(await api("updates/config", "PATCH", data));
      setForm(s.config);
      setSetupOpen(false);
    });
  }
  function field<K extends keyof Form>(key: K, value: Form[K]) {
    setForm((f) => (f ? { ...f, [key]: value } : f));
  }
  const release = status?.release;
  return (
    <section
      className="settings-section update-settings"
      aria-labelledby="updates-heading"
    >
      <div className="section-heading">
        <Download size={20} />
        <h2 id="updates-heading">Harbor updates</h2>
        <span className="update-installed">
          Installed {status?.installedVersion ?? version}
        </span>
      </div>
      {readOnly ? (
        <p>Sign in as the owner to manage installation updates.</p>
      ) : (
        <>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          {!status && !error && <p role="status">Loading update settings…</p>}
          {status && (
            <>
              <div className="update-actions">
                <button
                  className="button secondary"
                  disabled={busy || running}
                  onClick={() =>
                    void run(async () => {
                      receive(await api("updates/check", "POST"));
                      setConfirm(null);
                    })
                  }
                >
                  <RefreshCw size={15} />
                  <ButtonLabel
                    label="Check for updates"
                    alternate="Checking…"
                    showAlternate={busy}
                  />
                </button>
                <button
                  className="text-button"
                  disabled={running}
                  onClick={() => setSetupOpen(!setupOpen)}
                  aria-expanded={setupOpen}
                >
                  <ButtonLabel
                    label="Set up updates"
                    alternate="Update connection"
                    showAlternate={status.config.provider !== "none"}
                  />
                </button>
                {status.config.provider !== "none" && (
                  <button
                    className="text-button"
                    disabled={busy || running}
                    onClick={() =>
                      void run(async () => {
                        const s = receive(
                          await api("updates/config", "DELETE"),
                        );
                        setForm(s.config);
                        setSetupOpen(false);
                      })
                    }
                  >
                    Disconnect updates
                  </button>
                )}
              </div>
              {status.checkError && <p role="alert">{status.checkError}</p>}
              {!status.ready && <p className="muted">{status.setupMessage}</p>}
              {status.checkedAt && !release && !status.checkError && (
                <p>
                  No newer installable release was found on the{" "}
                  {status.config.channel === "stable" ? "stable" : "preview"}{" "}
                  channel.
                </p>
              )}
              {release && (
                <div className="update-release">
                  <div className="update-release-heading">
                    <strong>Harbor {release.version}</strong>
                    <a
                      href={release.url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Release notes
                    </a>
                  </div>
                  {release.notes && (
                    <details>
                      <summary>What changed</summary>
                      <p className="update-notes">{release.notes}</p>
                    </details>
                  )}
                  {!running && confirm !== "install" && (
                    <button
                      className="button primary"
                      disabled={
                        busy ||
                        !status.ready ||
                        status.installedVersion === release.version
                      }
                      onClick={() => setConfirm("install")}
                    >
                      Update Harbor
                    </button>
                  )}
                  {confirm === "install" && (
                    <div className="update-confirm">
                      <p>
                        Install {release.version} on{" "}
                        {status.config.provider === "vercel"
                          ? status.config.projectId
                          : "this server"}
                        ? Harbor will save a recovery copy first.
                      </p>
                      <div className="update-actions">
                        <button
                          className="button primary"
                          disabled={busy}
                          onClick={() =>
                            void run(async () => {
                              receive(
                                await api("updates/start", "POST", {
                                  releaseId: release.id,
                                  commit: release.manifest.commit,
                                }),
                              );
                              setConfirm(null);
                            })
                          }
                        >
                          Install {release.version}
                        </button>
                        <button
                          className="button secondary"
                          disabled={busy}
                          onClick={() => setConfirm(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
              {status.job && (
                <div className="update-job">
                  <p role="status" aria-live="polite">
                    {status.job.message}
                  </p>
                  <div className="update-actions">
                    {status.job.backupReady && (
                      <a
                        href={`/api/updates/backups/${status.job.backupId}`}
                        download
                      >
                        Download recovery copy
                      </a>
                    )}
                    {status.job.deploymentUrl && (
                      <a
                        href={status.job.deploymentUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Staged release
                      </a>
                    )}
                    {status.job.phase === "attention" && (
                      <a
                        href="https://vercel.com/dashboard"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Open Vercel
                      </a>
                    )}
                    {status.job.phase === "complete" && (
                      <button
                        className="button primary"
                        onClick={() => window.location.reload()}
                      >
                        Reload Harbor
                      </button>
                    )}
                    {status.canRollback &&
                      status.job.previousDeploymentId &&
                      confirm !== "rollback" && (
                        <button
                          className="text-button"
                          onClick={() => setConfirm("rollback")}
                        >
                          Restore previous release
                        </button>
                      )}
                  </div>
                  {confirm === "rollback" && (
                    <div className="update-confirm">
                      <p>
                        Restore Harbor {status.job.previousVersion}? Your
                        current registry stays in place.
                      </p>
                      <div className="update-actions">
                        <button
                          className="button secondary"
                          disabled={busy}
                          onClick={() =>
                            void run(async () => {
                              receive(await api("updates/rollback", "POST"));
                              setConfirm(null);
                            })
                          }
                        >
                          Restore previous release
                        </button>
                        <button
                          className="text-button"
                          onClick={() => setConfirm(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
          {setupOpen && form && (
            <form className="update-setup" onSubmit={save}>
              <label className="field">
                <span>Hosting</span>
                <Select
                  value={form.provider}
                  onChange={(e) =>
                    field("provider", e.target.value as Form["provider"])
                  }
                >
                  <option value="none">Updates disabled</option>
                  <option value="vercel">Vercel</option>
                  <option value="self-hosted">Self-hosted SQLite</option>
                </Select>
              </label>
              <label className="field">
                <span>Release repository</span>
                <input
                  value={form.repository}
                  onChange={(e) => field("repository", e.target.value)}
                  required
                  placeholder="owner/harbor"
                  autoComplete="off"
                />
              </label>
              <label className="field">
                <span>Release channel</span>
                <Select
                  value={form.channel}
                  onChange={(e) =>
                    field("channel", e.target.value as Form["channel"])
                  }
                >
                  <option value="stable">Stable</option>
                  <option value="preview">Stable and preview</option>
                </Select>
              </label>
              <label className="field">
                <span>
                  GitHub release token{" "}
                  {form.releaseTokenConfigured
                    ? "(saved)"
                    : "(private repositories only)"}
                </span>
                <input
                  type="password"
                  value={form.releaseToken ?? ""}
                  onChange={(e) => field("releaseToken", e.target.value)}
                  autoComplete="new-password"
                  placeholder={
                    form.releaseTokenConfigured
                      ? "Leave blank to keep saved token"
                      : "Token with read access to releases"
                  }
                />
              </label>
              {form.provider === "vercel" && (
                <>
                  <p>
                    Connect Vercel to the release repository first. Harbor
                    stages and checks the selected release before switching your
                    domain.
                  </p>
                  <label className="field">
                    <span>Vercel project ID</span>
                    <input
                      value={form.projectId}
                      onChange={(e) => field("projectId", e.target.value)}
                      placeholder="prj_…"
                      required
                    />
                  </label>
                  <label className="field">
                    <span>Vercel team ID (if applicable)</span>
                    <input
                      value={form.teamId}
                      onChange={(e) => field("teamId", e.target.value)}
                      placeholder="team_…"
                    />
                  </label>
                  <label className="field">
                    <span>
                      Vercel token {form.vercelTokenConfigured ? "(saved)" : ""}
                    </span>
                    <input
                      type="password"
                      value={form.vercelToken ?? ""}
                      onChange={(e) => field("vercelToken", e.target.value)}
                      autoComplete="new-password"
                      placeholder="Leave blank to keep saved token"
                    />
                  </label>
                  <label className="field">
                    <span>
                      Deployment protection bypass secret (if enabled)
                    </span>
                    <input
                      type="password"
                      value={form.bypassToken ?? ""}
                      onChange={(e) => field("bypassToken", e.target.value)}
                      autoComplete="new-password"
                      placeholder={
                        form.bypassTokenConfigured
                          ? "Leave blank to keep saved secret"
                          : "Used only for deployment health checks"
                      }
                    />
                  </label>
                </>
              )}
              {form.provider === "self-hosted" && (
                <>
                  <p>
                    Install the separate updater service once. Routine updates
                    then run here, including backups and recovery.
                  </p>
                  <label className="field">
                    <span>Updater address</span>
                    <input
                      value={form.updaterUrl}
                      onChange={(e) => field("updaterUrl", e.target.value)}
                      required
                    />
                  </label>
                  <label className="field">
                    <span>
                      Updater token{" "}
                      {form.updaterTokenConfigured ? "(saved)" : ""}
                    </span>
                    <input
                      type="password"
                      value={form.updaterToken ?? ""}
                      onChange={(e) => field("updaterToken", e.target.value)}
                      autoComplete="new-password"
                      placeholder="Leave blank to keep saved token"
                    />
                  </label>
                </>
              )}
              <p className="muted">
                Saved tokens are encrypted and never returned to the browser.
                Existing backups and configuration remain separate from portable
                exports.
              </p>
              <div className="update-actions">
                <button className="button primary" disabled={busy || running}>
                  Save update connection
                </button>
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => {
                    setForm(status!.config);
                    setSetupOpen(false);
                  }}
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
        </>
      )}
    </section>
  );
}
