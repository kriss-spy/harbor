"use client";

import { companionRequest } from "./companionRequest";
import { Select } from "@/components/Select";
import { useEffect, useRef, useState } from "react";
import type { Location, Project, Session } from "@/lib/domain";
import { SessionList } from "./SessionList";
import type { DiscoveryPreview } from "@/cli/src/session-contract";
type Api = (path: string, method?: string, input?: unknown) => Promise<any>;
export default function CompanionPanel({
  project,
  readOnly,
  api,
  reload,
  locations,
  onCopy,
  onEdit,
  formatDate,
}: {
  project: Project;
  readOnly: boolean;
  api: Api;
  reload: () => Promise<unknown>;
  locations: Location[];
  onCopy: (value: string) => Promise<void>;
  onEdit: (session: Session) => void;
  formatDate: (value: string | null) => string;
}) {
  const panel = useRef<HTMLDetailsElement>(null);
  const pairingInput = useRef<HTMLInputElement>(null);
  const [pendingSession, setPendingSession] = useState<string | null>(null);
  const [resumeFocusId, setResumeFocusId] = useState<string | null>(null);
  const [key, setKey] = useState(""),
    [port, setPort] = useState("4318"),
    [status, setStatus] = useState<{
      host: string;
      locationId: string;
      capabilities: string[];
    } | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [copyId, setCopyId] = useState(project.workingCopies[0]?.id ?? ""),
    [preview, setPreview] = useState<DiscoveryPreview | null>(null),
    [selected, setSelected] = useState<string[]>([]),
    [search, setSearch] = useState(""),
    [descendants, setDescendants] = useState(false),
    [report, setReport] = useState<any>(null);
  const local = (path: string, input?: unknown) =>
    companionRequest(port, key, path, input);
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(
        (e as Error).message +
          " Check that the companion is running on this device and the browser permits local network access.",
      );
    } finally {
      setBusy(false);
    }
  }
  const [provider, setProvider] = useState<"Codex" | "OpenCode" | "T3 Code">(
      "Codex",
    ),
    [includeArchived, setIncludeArchived] = useState(false);
  const [previewId, setPreviewId] = useState(""),
    [importAttempt, setImportAttempt] = useState<{
      key: string;
      version: number;
    } | null>(null),
    [page, setPage] = useState(0);
  const copy = project.workingCopies.find((c) => c.id === copyId),
    links = project.folderLinks ?? [],
    link = links.find((l) => l.workingCopyId === copyId);
  const candidates =
    report?.copies?.filter(
      (c: any) =>
        c.remote &&
        project.repositories.some(
          (r) =>
            c.remote.toLowerCase() ===
            `https://github.com/${r.fullName.toLowerCase()}`,
        ),
    ) ?? [];
  function canResume(session: Session) {
    const folder = project.workingCopies.find(
      (c) => c.id === session.workingCopyId,
    );
    return !!(
      status &&
      folder &&
      folder.locationId === status.locationId &&
      session.locationId === status.locationId &&
      status.capabilities.includes(session.provider)
    );
  }
  useEffect(() => {
    if (busy || !resumeFocusId) return;
    document
      .querySelector<HTMLButtonElement>(
        `[data-resume-id="${CSS.escape(resumeFocusId)}"]`,
      )
      ?.focus();
    setResumeFocusId(null);
  }, [busy, resumeFocusId]);
  function resume(session: Session) {
    if (readOnly || busy) return;
    if (!status) {
      setPendingSession(session.id);
      if (panel.current) panel.current.open = true;
      pairingInput.current?.focus();
      return;
    }
    if (!canResume(session)) return;
    void run(async () => {
      await local("launch", {
        projectId: project.id,
        copyId: session.workingCopyId,
        capability: session.provider,
        sessionId: session.reference,
      });
    });
  }
  const companion = (
    <details ref={panel} className="companion-panel session-tools">
      <summary>Find sessions & local launch</summary>
      {pendingSession && !status && (
        <p className="session-pairing-hint">
          Connect the companion on this session’s machine, then resume it from
          the list.
        </p>
      )}
      <p className="muted">
        Start <code>harbor companion serve</code> on the source machine after
        configuring its roots and environment with{" "}
        <code>harbor companion init</code>. Pairing authorizes this browser to
        use that companion. The key stays in this panel's memory.
      </p>
      <div className="form-grid">
        <label>
          Local port
          <input
            inputMode="numeric"
            value={port}
            onChange={(e) => {
              setPort(e.target.value);
              setStatus(null);
              setPreview(null);
            }}
          />
        </label>
        <label>
          Pairing key
          <input
            ref={pairingInput}
            type="password"
            autoComplete="off"
            value={key}
            onChange={(e) => {
              setKey(e.target.value);
              setStatus(null);
              setPreview(null);
            }}
          />
        </label>
      </div>
      <button
        className="button secondary"
        disabled={!key || busy || readOnly}
        onClick={() =>
          void run(async () => {
            const connected = await local("status");
            setStatus(connected);
            if (pendingSession) {
              const session = project.sessions.find(
                (s) => s.id === pendingSession,
              );
              const folder = project.workingCopies.find(
                (c) => c.id === session?.workingCopyId,
              );
              if (
                session &&
                folder?.locationId === connected.locationId &&
                session.locationId === connected.locationId &&
                connected.capabilities.includes(session.provider)
              ) {
                if (panel.current) panel.current.open = false;
                setResumeFocusId(session.id);
                setPendingSession(null);
              }
            }
            setCopyId(
              project.workingCopies.find(
                (c) => c.locationId === connected.locationId,
              )?.id ?? "",
            );
            setPreview(null);
          })
        }
      >
        Connect companion
      </button>
      {status && (
        <>
          <p>
            Connected: <strong>{status.host}</strong> · environment{" "}
            {locations.find((l) => l.id === status.locationId)?.name ??
              status.locationId}
          </p>
          <label>
            Working copy
            <Select
              value={copyId}
              onChange={(e) => {
                setCopyId(e.target.value);
                setPreview(null);
              }}
            >
              {project.workingCopies
                .filter((c) => c.locationId === status.locationId)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.path}
                  </option>
                ))}
            </Select>
          </label>
          <label>
            Session provider
            <Select
              value={provider}
              onChange={(e) =>
                setProvider(e.target.value as "Codex" | "OpenCode" | "T3 Code")
              }
              disabled={!!link}
            >
              <option>Codex</option>
              <option>OpenCode</option>
              <option>T3 Code</option>
            </Select>
          </label>
          <label className="filter-toggle">
            <input
              type="checkbox"
              checked={includeArchived}
              onChange={(e) => setIncludeArchived(e.target.checked)}
              disabled={!!link}
            />
            Include archived sessions
          </label>
          <div className="empty-actions">
            <button
              className="button secondary"
              disabled={busy || !copy || copy.locationId !== status.locationId}
              onClick={() =>
                void run(async () => {
                  const p = await local("discover", {
                    projectId: project.id,
                    copyId,
                    linkId: link?.id,
                    provider,
                    includeArchived,
                  });
                  setPreview(p.preview);
                  setPreviewId(p.previewId);
                  setImportAttempt(null);
                  setPage(0);
                  setSelected(p.preview.sessions.map((s: any) => s.reference));
                })
              }
            >
              Find sessions
            </button>
            <button
              className="button secondary"
              disabled={busy}
              onClick={() =>
                void run(async () => setReport(await local("scan", {})))
              }
            >
              Discover working copies
            </button>
          </div>
          {copy?.locationId === status.locationId && (
            <div className="empty-actions">
              {status.capabilities.map((capability) => (
                <button
                  key={capability}
                  className="button secondary"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await local("launch", {
                        projectId: project.id,
                        copyId,
                        capability,
                      });
                    })
                  }
                >
                  Open {capability} on {status.host}
                </button>
              ))}
            </div>
          )}
          {report && (
            <>
              <p>
                Working-copy scan: {report.status}. Review matches before
                adding.
              </p>
              {candidates.map((c: any) => (
                <div key={c.path} className="working-copy">
                  <code>{c.path}</code>
                  <small>
                    {c.branch} · dirty {String(c.dirty ?? "unknown")} · ahead{" "}
                    {String(c.ahead ?? "unknown")}
                  </small>
                  <button
                    className="button secondary"
                    disabled={
                      busy ||
                      project.workingCopies.some(
                        (w) =>
                          w.locationId === status.locationId &&
                          w.path === c.path,
                      )
                    }
                    onClick={() =>
                      void run(async () => {
                        const repositoryId = project.repositories.find(
                          (r) =>
                            c.remote.toLowerCase() ===
                            `https://github.com/${r.fullName.toLowerCase()}`,
                        )?.id;
                        await api(
                          `projects/${project.id}/working-copies`,
                          "POST",
                          {
                            version: project.version,
                            locationId: status.locationId,
                            path: c.path,
                            branch: c.branch,
                            repositoryId,
                            kind: c.kind,
                          },
                        );
                        await reload();
                      })
                    }
                  >
                    Add reviewed path
                  </button>
                </div>
              ))}
              {!candidates.length && (
                <p>
                  No repository matches for this project. Add ambiguous or
                  repository-less paths manually.
                </p>
              )}
            </>
          )}
        </>
      )}
      {preview && (
        <>
          <p>
            Coverage: <strong>{preview.coverage.status}</strong> ·{" "}
            {preview.sessions.length} matching sessions
          </p>
          {preview.coverage.gaps.map((g) => (
            <p className="muted" key={g}>
              {g}
            </p>
          ))}
          <label>
            Search sessions
            <input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(0);
              }}
            />
          </label>
          <button
            className="text-button"
            onClick={() =>
              setSelected(
                preview.sessions
                  .filter((s) =>
                    (s.title + " " + s.reference)
                      .toLowerCase()
                      .includes(search.toLowerCase()),
                  )
                  .map((s) => s.reference),
              )
            }
          >
            Select matching sessions
          </button>
          <div className="discovery-results">
            {preview.sessions
              .filter((s) =>
                (s.title + " " + s.reference)
                  .toLowerCase()
                  .includes(search.toLowerCase()),
              )
              .slice(page * 50, (page + 1) * 50)
              .map((s) => (
                <label key={s.reference}>
                  <input
                    type="checkbox"
                    checked={selected.includes(s.reference)}
                    onChange={(e) =>
                      setSelected((old) =>
                        e.target.checked
                          ? [...old, s.reference]
                          : old.filter((id) => id !== s.reference),
                      )
                    }
                  />
                  <span>
                    {s.title || s.reference}
                    <small>
                      {s.recordedDirectory} ·{" "}
                      {s.lastUsedAt ?? "Unknown activity"}
                      {s.archived ? " · Archived" : ""}
                      {project.sessions.some(
                        (v) =>
                          v.reference === s.reference &&
                          v.providerProfile === preview.providerProfile,
                      )
                        ? " · Already attached"
                        : ""}
                    </small>
                  </span>
                </label>
              ))}
          </div>
          <div className="empty-actions">
            <button
              className="button secondary"
              disabled={page === 0}
              onClick={() => setPage((p) => p - 1)}
            >
              Previous sessions
            </button>
            <span>Page {page + 1}</span>
            <button
              className="button secondary"
              disabled={
                (page + 1) * 50 >=
                preview.sessions.filter((s) =>
                  (s.title + " " + s.reference)
                    .toLowerCase()
                    .includes(search.toLowerCase()),
                ).length
              }
              onClick={() => setPage((p) => p + 1)}
            >
              Next sessions
            </button>
          </div>
          <button
            className="button primary"
            disabled={
              busy ||
              !selected.length ||
              !["complete", "incomplete"].includes(preview.coverage.status)
            }
            onClick={() =>
              void run(async () => {
                const attempt = importAttempt ?? {
                  key: crypto.randomUUID(),
                  version: project.version,
                };
                setImportAttempt(attempt);
                const result = await local("import", {
                  previewId,
                  ids: selected,
                  all: false,
                  version: attempt.version,
                  key: attempt.key,
                });
                await reload();
                setPreview(null);
                setError(
                  `Imported ${result.imported}, skipped ${result.skipped}.`,
                );
              })
            }
          >
            Import selected ({selected.length})
          </button>
          {!link && (
            <>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={descendants}
                  onChange={(e) => setDescendants(e.target.checked)}
                />
                Include descendant folders in future scans
              </label>
              <button
                className="button secondary"
                disabled={busy || readOnly}
                onClick={() =>
                  void run(async () => {
                    await api(`projects/${project.id}/folder-links`, "POST", {
                      version: project.version,
                      workingCopyId: copyId,
                      includeDescendants: descendants,
                      provider: preview.provider,
                      providerProfile: preview.providerProfile,
                      includeArchived: preview.includeArchived,
                    });
                    await reload();
                    setPreview(null);
                  })
                }
              >
                Link this folder for future syncs
              </button>
            </>
          )}
        </>
      )}
      {!!links.length && (
        <>
          <h4>Linked folders</h4>
          {links.map((l) => (
            <div key={l.id}>
              <p>
                {
                  project.workingCopies.find((w) => w.id === l.workingCopyId)
                    ?.path
                }{" "}
                ·{" "}
                {l.includeDescendants ? "Includes descendants" : "Exact folder"}{" "}
                · {l.coverage}
              </p>
              <small>
                Last scan: {l.lastScan ?? "Never"} ·{" "}
                {l.excludedReferences.length} excluded sessions
              </small>
              <small>
                Last successful scan:{" "}
                {l.lastSuccessfulScanAt ??
                  (l.coverage === "complete" ? l.lastScan : null) ??
                  "Never"}
              </small>
              <button
                className="text-button"
                disabled={readOnly || busy}
                onClick={() =>
                  void run(async () => {
                    await api(
                      `projects/${project.id}/folder-links/${l.id}`,
                      "DELETE",
                      { version: project.version },
                    );
                    await reload();
                  })
                }
              >
                Unlink folder
              </button>
            </div>
          ))}
          <p className="muted">
            Removing an imported reference excludes it from linked scans.
            Provider sessions are kept. Run <code>harbor companion sync</code>{" "}
            or enable a companion interval for subsequent scans.
          </p>
        </>
      )}
      {(project.companionReports ?? []).map((report) => (
        <div key={report.locationId}>
          <h4>
            {report.host} · {report.status}
          </h4>
          <small>Observed {report.scannedAt}</small>
          <small>
            Last successful scan:{" "}
            {report.lastSuccessfulScanAt ??
              (report.status === "complete" ? report.scannedAt : null) ??
              "Never"}
          </small>
          {report.gaps.map((g) => (
            <p className="muted" key={g}>
              {g}
            </p>
          ))}
          {report.copies.map((c) => (
            <p key={c.path}>
              <code>{c.path}</code> · {c.branch} · Dirty{" "}
              {String(c.dirty ?? "Unknown")} · Ahead{" "}
              {String(c.ahead ?? "Unknown")}
            </p>
          ))}
        </div>
      ))}
      {error && <p role="status">{error}</p>}
    </details>
  );
  return (
    <>
      <SessionList
        project={project}
        locations={locations}
        readOnly={readOnly}
        busy={busy}
        connected={!!status}
        canResume={canResume}
        onResume={resume}
        onCopy={onCopy}
        onEdit={onEdit}
        formatDate={formatDate}
      />
      {!readOnly && project.workingCopies.length > 0 && companion}
    </>
  );
}
