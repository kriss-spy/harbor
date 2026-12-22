"use client";

import { useId, useState } from "react";
import { DownloadLines, PlatformPie } from "./DownloadCharts";
import { Download, RefreshCw, PackageX } from "lucide-react";
import {
  DistributionTracking,
  DownloadSourceEditor,
} from "./DistributionTracking";
import {
  downloadSourcesFor,
  sourceKey,
  providerNames,
  type DistributionSource,
} from "@/lib/distribution-downloads";
import { Select } from "./Select";
import type { Project } from "@/lib/domain";
import {
  downloadPlatforms,
  platformDownloads,
  pluginDownloads,
  releaseDownloads,
} from "@/lib/downloads";

const colors = [
  "#177e89",
  "#6385d1",
  "#bd8641",
  "#9973b0",
  "#73945b",
  "#ce6875",
];
const number = (n: number) => n.toLocaleString("en-US");
const date = (s: string) =>
  new Date(s).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
type Mode = "releases" | "latest" | "platforms";

export function DownloadsTracking({
  sourceChoice,
  setSourceChoice,
  project,
  readOnly,
  onRefresh,
  onSaveSources,
}: {
  sourceChoice: string;
  setSourceChoice: (value: string) => void;
  project: Project;
  readOnly: boolean;
  onRefresh: () => Promise<unknown>;
  onSaveSources: (sources: DistributionSource[]) => Promise<void>;
}) {
  const sources = downloadSourcesFor(project);
  const distribution =
    sources.find((s) => sourceKey(s) === sourceChoice) ??
    (!project.repositories.length || sourceChoice !== "github"
      ? sources[0]
      : undefined);
  const activeSource = distribution ? sourceKey(distribution) : "github";
  const [repositoryId, setRepositoryId] = useState(
    project.repositories[0]?.id ?? "",
  );
  const [requestedMode, setMode] = useState<Mode>("releases");
  const [days, setDays] = useState(30);
  const [platformScope, setPlatformScope] = useState("all");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [chosen, setChosen] = useState<string[] | null>(null);
  const panelId = useId();
  const repo =
    project.repositories.find((r) => r.id === repositoryId) ??
    project.repositories[0];
  const data = repo?.downloads;
  const latest = data?.releases.find((r) => r.id === data.latestId);
  const mode =
    requestedMode === "latest" && !latest ? "releases" : requestedMode;
  const known = !!data?.observedAt;
  const total =
    data?.releases.reduce((sum, r) => sum + releaseDownloads(r), 0) ?? 0;
  const platforms = platformDownloads(data?.releases ?? []);
  const latestPlatforms = platformDownloads(latest ? [latest] : []);
  const selected =
    chosen ?? data?.releases.slice(0, 4).map((r) => String(r.id)) ?? [];
  const series =
    mode === "latest"
      ? latest
        ? [latest]
        : []
      : (data?.releases ?? []).filter((r) => selected.includes(String(r.id)));
  const history = (data?.history ?? []).filter(
    (s) =>
      Date.parse(s.at) >= Date.now() - days * 86400000 &&
      (mode !== "latest" ||
        (latest && s.counts[String(latest.id)] !== undefined)),
  );
  async function refresh() {
    setBusy(true);
    setError("");
    try {
      await onRefresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      className="detail-section downloads-section"
      aria-label="Downloads tracking"
    >
      <div className="section-heading">
        <h3>
          <Download size={18} aria-hidden="true" /> Downloads
        </h3>
        {!readOnly && (!!repo || sources.length > 0) && (
          <button
            className="icon-button icon-action"
            title="Refresh downloads"
            aria-label="Refresh downloads"
            disabled={busy}
            onClick={() => void refresh()}
          >
            <RefreshCw size={17} className={busy ? "spin" : ""} />
          </button>
        )}
      </div>
      {sources.length + Number(!!project.repositories.length) > 1 && (
        <label className="download-provider-label">
          Download source
          <Select
            aria-label="Download source"
            value={activeSource}
            onChange={(e) => setSourceChoice(e.target.value)}
          >
            {project.repositories.length > 0 && (
              <option value="github">GitHub releases</option>
            )}
            {sources.map((s) => (
              <option key={sourceKey(s)} value={sourceKey(s)}>
                {providerNames[s.provider]} · {s.identifier}
              </option>
            ))}
          </Select>
        </label>
      )}

      {error && (
        <p role="alert" className="downloads-notice">
          {error}
        </p>
      )}
      {distribution ? (
        <DistributionTracking
          key={sourceKey(distribution)}
          source={distribution}
          observation={project.downloadObservations?.[sourceKey(distribution)]}
        />
      ) : !repo ? (
        <p className="muted">
          Attach a GitHub repository or connect a directory/package source to
          track downloads.
        </p>
      ) : (
        <>
          <div className="downloads-source">
            {project.repositories.length > 1 ? (
              <label>
                Repository{" "}
                <Select
                  value={repo.id}
                  onChange={(e) => {
                    setRepositoryId(e.target.value);
                    setChosen(null);
                  }}
                >
                  {project.repositories.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.fullName}
                    </option>
                  ))}
                </Select>
              </label>
            ) : (
              <a href={repo.url} target="_blank" rel="noreferrer">
                {repo.fullName}
              </a>
            )}
            <small title={data?.observedAt ?? undefined}>
              {busy
                ? "Refreshing…"
                : data?.status === "failed"
                  ? known
                    ? "Stale"
                    : "Unavailable"
                  : known
                    ? date(data!.observedAt!)
                    : "Awaiting sync"}
            </small>
            {known && !latest && (
              <>
                <strong>{number(total)} downloads</strong>
                <button
                  className="icon-button missing-release"
                  aria-label="No stable release"
                  type="button"
                >
                  <PackageX size={17} />
                  <span role="tooltip">No stable release</span>
                </button>
              </>
            )}
          </div>
          {data?.status === "failed" && (
            <p role="alert" className="downloads-notice">
              {data?.error}{" "}
              {known
                ? "Showing last successful observation."
                : "Downloads are unavailable."}
            </p>
          )}
          {known && !!data?.releases.length && (
            <>
              {latest && (
                <div className="download-totals">
                  <div>
                    <span>Total downloads</span>
                    <strong>{number(total)}</strong>
                  </div>
                  <div>
                    <a href={latest.url} target="_blank" rel="noreferrer">
                      {latest.tag}
                    </a>
                    <strong>{number(releaseDownloads(latest))}</strong>
                  </div>
                </div>
              )}
              <div className="download-platforms">
                {downloadPlatforms.map((p, i) => (
                  <div key={p}>
                    <span>
                      <i style={{ background: colors[i] }} />
                      {p}
                    </span>
                    <strong>{known ? number(platforms[p]) : "—"}</strong>
                    {latest && (
                      <small>{number(latestPlatforms[p])} latest</small>
                    )}{" "}
                  </div>
                ))}
              </div>
              <div className="downloads-chart-heading">
                <h4>Download trends</h4>
                <span>Cumulative downloads</span>
              </div>
              <div
                className="download-chart-tabs"
                role="group"
                aria-label="Download chart view"
              >
                {(
                  [
                    ["releases", "By release"],
                    ["latest", "Latest release"],
                    ["platforms", "By platform"],
                  ] as const
                )
                  .filter(([v]) => v !== "latest" || latest)
                  .map(([value, label]) => (
                    <button
                      key={value}
                      aria-pressed={mode === value}
                      aria-controls={panelId}
                      onClick={() => setMode(value)}
                    >
                      {label}
                    </button>
                  ))}
              </div>
              <div id={panelId} className="download-chart-panel">
                <div className="download-chart-toolbar">
                  <strong>
                    {mode === "platforms"
                      ? "Downloads by platform"
                      : mode === "latest"
                        ? `Latest release${latest ? ` · ${latest.tag}` : ""}`
                        : "Release comparison"}
                  </strong>
                  {mode === "platforms" ? (
                    <Select
                      aria-label="Platform chart release scope"
                      value={latest ? platformScope : "all"}
                      onChange={(e) => setPlatformScope(e.target.value)}
                    >
                      <option value="all">All releases</option>
                      {latest && <option value="latest">Latest release</option>}
                    </Select>
                  ) : (
                    <Select
                      aria-label="Download history period"
                      value={days}
                      onChange={(e) => setDays(Number(e.target.value))}
                    >
                      <option value={7}>Last 7 days</option>
                      <option value={30}>Last 30 days</option>
                      <option value={90}>Last 90 days</option>
                      <option value={366}>Last year</option>
                    </Select>
                  )}
                </div>
                {mode === "platforms" ? (
                  <PlatformPie
                    releases={
                      latest && platformScope === "latest"
                        ? latest
                          ? [latest]
                          : []
                        : (data?.releases ?? [])
                    }
                    known={known}
                  />
                ) : (
                  <>
                    <DownloadLines history={history} releases={series} />
                    {mode === "releases" &&
                      data &&
                      data.releases.length > 0 && (
                        <div
                          className="download-series"
                          aria-label="Releases to compare"
                        >
                          {data.releases.map((r) => (
                            <label key={r.id}>
                              <input
                                type="checkbox"
                                checked={selected.includes(String(r.id))}
                                disabled={
                                  selected.length >= 6 &&
                                  !selected.includes(String(r.id))
                                }
                                onChange={(e) =>
                                  setChosen(
                                    e.target.checked
                                      ? [...selected, String(r.id)]
                                      : selected.filter(
                                          (id) => id !== String(r.id),
                                        ),
                                  )
                                }
                              />
                              <span>{r.tag}</span>
                              {r.prerelease && <small>pre</small>}
                            </label>
                          ))}
                        </div>
                      )}
                    <p className="download-chart-note">
                      Daily UTC snapshots · History begins with the first sync.
                      {mode === "releases" && (data?.releases.length ?? 0) > 6
                        ? " Compare up to six releases at a time."
                        : ""}
                      {history.length === 1
                        ? " One observation so far; a line appears after the next day’s sync."
                        : ""}
                    </p>
                  </>
                )}
              </div>
              <details className="downloads-data">
                <summary>
                  Release & asset breakdown
                  {data ? ` (${data.releases.length} releases)` : ""}
                </summary>
                {data?.releases.map((r) => (
                  <details key={r.id}>
                    <summary>
                      {r.tag}
                      {r.prerelease ? " (prerelease)" : ""}
                      <strong>{number(releaseDownloads(r))}</strong>
                    </summary>
                    {pluginDownloads(r) !== undefined && (
                      <p className="muted">
                        Estimated Obsidian plugin downloads use the lowest count
                        among main.js, manifest.json and styles.css when
                        present. Other files are excluded.
                      </p>
                    )}
                    <ul>
                      {r.assets.map((a) => (
                        <li key={a.id}>
                          <span>
                            {a.name}
                            <small>{a.platform}</small>
                          </span>
                          <strong>{number(a.downloads)}</strong>
                        </li>
                      ))}
                    </ul>
                    {!r.assets.length && (
                      <p className="muted">No uploaded assets · 0 downloads</p>
                    )}
                  </details>
                ))}
              </details>
              <details className="download-measurement">
                <summary>About these counts</summary>
                <p>
                  GitHub asset downloads include prereleases. Source ZIP/tar
                  archives are excluded. Platforms are inferred from filenames;
                  unrecognized files appear under Other. Counts cover the whole
                  repository
                  {repo.scope?.path
                    ? ", including assets outside the project’s path scope"
                    : ""}
                  .
                </p>
              </details>
            </>
          )}
        </>
      )}
      <DownloadSourceEditor
        project={project}
        sources={sources}
        readOnly={readOnly}
        onSave={onSaveSources}
      />
    </section>
  );
}
