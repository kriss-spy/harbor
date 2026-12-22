"use client";

import { useState } from "react";
import { Select } from "./Select";
import { DownloadLines, PlatformPie } from "./DownloadCharts";
import type { DownloadObservation, DownloadRelease } from "@/lib/downloads";
import {
  providerNames,
  sourceUrl,
  sourceKey,
  sourceInput,
  distributionProviders,
  type DistributionSource,
  type DistributionObservation,
} from "@/lib/distribution-downloads";
import type { Project } from "@/lib/domain";
const number = (n: number | null | undefined) =>
  n == null ? "—" : n.toLocaleString("en-US");
const periodLabel = (p: { start: string; end: string }) => {
  const options: Intl.DateTimeFormatOptions = {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  };
  const start = new Date(p.start + "T00:00:00Z"),
    end = new Date(p.end + "T00:00:00Z");
  return `${start.toLocaleDateString("en-US", { ...options, ...(start.getUTCFullYear() !== end.getUTCFullYear() ? { year: "numeric" } : {}) })} – ${end.toLocaleDateString("en-US", { ...options, year: "numeric" })} · UTC`;
};

export function DownloadSourceEditor({
  project,
  sources,
  readOnly,
  onSave,
}: {
  project: Project;
  sources: DistributionSource[];
  readOnly: boolean;
  onSave: (sources: DistributionSource[]) => Promise<void>;
}) {
  const hint =
    `${project.projectType} ${project.platforms.join(" ")}`.toLowerCase();
  const [provider, setProvider] = useState<DistributionSource["provider"]>(
    hint.includes("obsidian")
      ? "obsidian"
      : /vscode|vs code|visual studio/.test(hint)
        ? "vscode"
        : /userstyle|stylus/.test(hint)
          ? "userstyles"
          : "npm",
  );
  const [identifier, setIdentifier] = useState("");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function save(next: DistributionSource[]) {
    setError("");
    setBusy(true);
    try {
      await onSave(next);
      setIdentifier("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="download-source-editor">
      <summary>Manage download sources</summary>
      <p className="download-chart-note">
        Connect a package or directory. Resource links and Obsidian repositories
        are also detected automatically.
      </p>
      {sources.length > 0 && (
        <ul>
          {sources.map((s) => {
            const explicit = project.downloadSources?.some(
              (v) => sourceKey(v) === sourceKey(s),
            );
            return (
              <li key={sourceKey(s)}>
                <span>
                  <strong>{providerNames[s.provider]}</strong>
                  <small>
                    {s.identifier}
                    {!explicit ? " · Detected" : ""}
                  </small>
                </span>
                {explicit ? (
                  <button
                    className="button secondary"
                    disabled={readOnly || busy}
                    onClick={() =>
                      void save(
                        (project.downloadSources ?? []).filter(
                          (v) => sourceKey(v) !== sourceKey(s),
                        ),
                      )
                    }
                  >
                    Remove
                  </button>
                ) : (
                  <small>From repository or resource</small>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const parsed = sourceInput.safeParse({ provider, identifier });
          if (!parsed.success) {
            setError(parsed.error.issues[0].message);
            return;
          }
          if (sources.some((s) => sourceKey(s) === sourceKey(parsed.data))) {
            setError("This source is already connected.");
            return;
          }
          void save([...(project.downloadSources ?? []), parsed.data]);
        }}
      >
        <label>
          Directory
          <Select
            value={provider}
            disabled={readOnly || busy}
            onChange={(e) =>
              setProvider(e.target.value as DistributionSource["provider"])
            }
          >
            {distributionProviders.map((p) => (
              <option key={p} value={p}>
                {providerNames[p]}
              </option>
            ))}
          </Select>
        </label>
        <label>
          {provider === "vscode"
            ? "Extension ID"
            : provider === "obsidian"
              ? "Plugin ID"
              : provider === "userstyles"
                ? "Style ID"
                : "Package name"}
          <input
            disabled={readOnly || busy}
            required
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            placeholder={
              provider === "obsidian"
                ? "obsidian-git"
                : provider === "vscode"
                  ? "publisher.extension"
                  : provider === "userstyles"
                    ? "31517"
                    : provider === "npm"
                      ? "@scope/package or package"
                      : "my-python-package"
            }
          />
        </label>
        <button className="button secondary" disabled={readOnly || busy}>
          Connect source
        </button>
      </form>
      {error && (
        <p role="alert" className="downloads-notice">
          {error}
        </p>
      )}
    </details>
  );
}

export function DistributionTracking({
  source,
  observation: data,
}: {
  source: DistributionSource;
  observation?: DistributionObservation;
}) {
  const cumulative =
    source.provider === "obsidian" ||
    source.provider === "vscode" ||
    source.provider === "userstyles";
  const [mode, setMode] = useState<
    "total" | "versions" | "latest" | "platforms" | "daily"
  >(cumulative ? "total" : "daily");
  const [days, setDays] = useState(30);
  const [chosen, setChosen] = useState<string[] | null>(null);
  const known = !!data?.observedAt;
  const versions = Object.keys(data?.versions ?? {}).sort(
    (a, b) => (data?.versions[b] ?? 0) - (data?.versions[a] ?? 0),
  );
  const hasVersions = versions.length > 0;
  const hasLatest =
    !!data?.latestVersion && Object.hasOwn(data.versions, data.latestVersion);
  const hasPlatforms = !!data?.platforms;
  const activeMode =
    (mode === "latest" && !hasLatest) ||
    (mode === "platforms" && !hasPlatforms) ||
    (mode === "daily" && !data?.daily.length)
      ? cumulative
        ? "total"
        : "daily"
      : mode;
  const periodPrimary = !cumulative && !!data?.period;
  const selected = chosen ?? versions.slice(0, 4);
  const visible =
    activeMode === "latest"
      ? data?.latestVersion
        ? [data.latestVersion]
        : []
      : selected;
  const release = (tag: string, id: number): DownloadRelease => ({
    id,
    tag,
    publishedAt: data?.observedAt ?? "",
    url: sourceUrl(source),
    prerelease: false,
    assets: [],
  });
  let series: DownloadRelease[], history: DownloadObservation["history"];
  if (hasVersions && (activeMode === "versions" || activeMode === "latest")) {
    series = visible.map((tag, i) => release(tag, i + 1));
    history = (data?.history ?? []).map<DownloadObservation["history"][number]>(
      (h) => ({
        at: h.at,
        counts: Object.fromEntries(
          visible.flatMap((tag, i) =>
            h.versions[tag] === undefined
              ? []
              : [[String(i + 1), h.versions[tag]]],
          ),
        ),
      }),
    );
  } else if (activeMode === "daily" && data?.daily.length) {
    series = [release("Daily downloads", 1)];
    history = data.daily.map((d) => ({
      at: `${d.date}T00:00:00.000Z`,
      counts: { "1": d.count },
    }));
  } else {
    series = [
      release(
        data?.unit === "installs" ? "Total installs" : "Total downloads",
        1,
      ),
    ];
    history = (data?.history ?? []).map<DownloadObservation["history"][number]>(
      (h) => ({
        at: h.at,
        counts: Object.fromEntries(h.total === null ? [] : [["1", h.total]]),
      }),
    );
  }
  history = history.filter(
    (h) => Date.parse(h.at) >= Date.now() - days * 86400000,
  );
  const lineLabel =
    activeMode === "versions" || activeMode === "latest"
      ? data?.versionPeriod === "last-week"
        ? "Rolling 7-day downloads"
        : "Cumulative downloads"
      : activeMode === "daily"
        ? "Daily downloads"
        : `Cumulative ${data?.unit ?? "downloads"}`;
  const pieRelease = release("Platform downloads", 1);
  pieRelease.assets = Object.entries(data?.platforms ?? {}).map(
    ([platform, downloads], i) => ({
      id: i + 1,
      name: platform,
      platform: platform as "Windows" | "Linux" | "macOS" | "Other",
      downloads,
    }),
  );
  return (
    <>
      <div className="downloads-source">
        <a href={sourceUrl(source)} target="_blank" rel="noreferrer">
          {source.identifier}
        </a>
        <span>
          {known
            ? `Updated ${new Date(data!.observedAt!).toLocaleString()}${data?.status === "failed" ? " · Stale" : ""}`
            : "Awaiting first sync"}
        </span>
      </div>
      {data?.status === "failed" && (
        <p role="alert" className="downloads-notice">
          {known
            ? "Showing the last successful observation. "
            : "Statistics unavailable. "}
          {data.error}
        </p>
      )}
      <div className="download-totals">
        <div>
          <span>
            {periodPrimary
              ? "Downloads in period"
              : data?.unit === "installs" || source.provider === "userstyles"
                ? "Total installs"
                : "Total downloads"}
          </span>
          <strong>
            {known ? number(periodPrimary ? data?.period?.count : data?.total) : "—"}
          </strong>
          <small>
            {periodPrimary
              ? periodLabel(data!.period!)
              : source.provider === "vscode"
                ? "Marketplace lifetime statistic"
                : source.provider === "obsidian"
                  ? "Community directory · all versions"
                  : source.provider === "userstyles"
                    ? "UserStyles.world lifetime statistic"
                    : "Recent-period statistics"}
          </small>
        </div>
        <div>
          <span>
            {source.provider === "vscode" && data?.unit === "downloads"
              ? "Total installs"
              : source.provider === "userstyles"
                ? "Weekly installs"
                : hasLatest
                  ? "Latest version downloads"
                  : "Current version"}
          </span>
          <strong
            className={
              !hasLatest &&
              source.provider !== "userstyles" &&
              !(source.provider === "vscode" && data?.unit === "downloads")
                ? "download-version-value"
                : undefined
            }
          >
            {source.provider === "vscode" && data?.unit === "downloads"
              ? number(data.installs)
              : source.provider === "userstyles"
                ? known
                  ? number(data?.period?.count)
                  : "—"
                : hasLatest
                  ? number(data?.versions[data.latestVersion!])
                  : (data?.latestVersion ?? "—")}
          </strong>
          <small>
            {source.provider === "vscode" && data?.unit === "downloads"
              ? "Marketplace lifetime install statistic"
              : source.provider === "userstyles"
                ? "Reported last 7 days"
                : hasLatest
                  ? `${data.latestVersion} · ${data?.versionPeriod === "last-week" ? "last 7 available days" : "cumulative downloads"}`
                  : "Per-version downloads unavailable"}
          </small>
        </div>
      </div>
      <div className="downloads-chart-heading">
        <h4>Download trends</h4>
        <span>
          {activeMode === "platforms" ? "By operating system" : lineLabel}
        </span>
      </div>
      <div
        className="download-chart-tabs"
        role="group"
        aria-label="Directory download chart view"
      >
        {cumulative && (
          <button
            aria-pressed={activeMode === "total"}
            onClick={() => setMode("total")}
          >
            Total over time
          </button>
        )}
        {(source.provider === "npm" || source.provider === "pypi") && (
          <button
            aria-pressed={activeMode === "daily"}
            onClick={() => setMode("daily")}
          >
            Daily downloads
          </button>
        )}
        {hasVersions && (
          <button
            aria-pressed={activeMode === "versions"}
            onClick={() => setMode("versions")}
          >
            By version
          </button>
        )}
        {hasLatest && (
          <button
            aria-pressed={activeMode === "latest"}
            onClick={() => setMode("latest")}
          >
            Latest version
          </button>
        )}
        {hasPlatforms && (
          <button
            aria-pressed={activeMode === "platforms"}
            onClick={() => setMode("platforms")}
          >
            By platform
          </button>
        )}
      </div>
      <div className="download-chart-panel">
        <div className="download-chart-toolbar">
          <strong>
            {activeMode === "platforms"
              ? "Downloads by platform"
              : activeMode === "latest"
                ? `Version ${data?.latestVersion}`
                : activeMode === "versions"
                  ? "Version comparison"
                  : data?.unit === "installs" || source.provider === "userstyles"
                    ? "Installs over time"
                    : "Downloads over time"}
          </strong>
          {activeMode !== "platforms" && (
            <Select
              aria-label="Directory download history period"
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
        {activeMode === "platforms" ? (
          <>
            <PlatformPie releases={[pieRelease]} known={known} />
            <p className="download-chart-note">
              {data?.platformPeriod && periodLabel(data.platformPeriod)} ·
              Reported operating systems; unrecognized or absent values appear
              in Other.
            </p>
          </>
        ) : (
          <>
            <DownloadLines
              history={history}
              releases={series}
              label={lineLabel}
              unit={data?.unit}
            />
            {hasVersions && activeMode === "versions" && (
              <div className="download-series" aria-label="Versions to compare">
                {versions.map((v) => (
                  <label key={v}>
                    <input
                      type="checkbox"
                      checked={selected.includes(v)}
                      disabled={selected.length >= 6 && !selected.includes(v)}
                      onChange={(e) =>
                        setChosen(
                          e.target.checked
                            ? [...selected, v]
                            : selected.filter((s) => s !== v),
                        )
                      }
                    />
                    {v}
                  </label>
                ))}
              </div>
            )}
            <p className="download-chart-note">
              {activeMode === "daily"
                ? "Daily counts reported by the registry."
                : `Saved daily · ${history.length} ${history.length === 1 ? "observation" : "observations"} in this period.`}
              {history.length === 1 && activeMode !== "daily"
                ? " The trend begins with your first sync."
                : ""}
              {(activeMode === "versions" || activeMode === "latest") &&
              data?.versionPeriod === "last-week"
                ? " Each point reports the preceding 7 available days."
                : ""}
            </p>
          </>
        )}
      </div>
      <details className="download-measurement">
        <summary>About these counts</summary>
        <p>
          {source.provider === "obsidian"
            ? "Cumulative community downloads across all versions. Latest version means the highest stable version in the directory’s reported counts. Platform counts are not provided."
            : source.provider === "vscode"
              ? "Downloads and installs are separate Marketplace metrics. Version and operating-system download breakdowns are not provided."
              : source.provider === "userstyles"
                ? "Total and weekly installs are reported on the UserStyles.world style page. Per-version and operating-system breakdowns are not provided."
                : source.provider === "npm"
                  ? "The package total covers the dated period above, not all time. Version counts cover the last 7 available days. Platform counts are not provided."
                  : "The package total covers the dated period above, not all time. PyPI Stats excludes known mirrors. OS shares appear only when they match the same period’s total. Per-version download counts are not provided."}
        </p>
        <p>
          Sources are measured separately and can overlap. Statistics refresh
          once per day; failed requests retry after an hour. Historical total
          trends begin with the first successful sync.
        </p>
        {hasVersions && (
          <p>
            Compare up to six versions. Up to 20 of the most downloaded versions
            are retained, including the latest.
          </p>
        )}
      </details>
    </>
  );
}
