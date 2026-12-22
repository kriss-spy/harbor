"use client";
import { useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  ChevronRight,
  Monitor,
  Pencil,
  Plus,
  Search,
} from "lucide-react";
import { states, derived, type Project, type Location } from "@/lib/domain";
import {
  distributionProviders,
  downloadSourcesFor,
  providerNames,
  sourceKey,
  sourceUrl,
  type DistributionObservation,
  type DistributionSource,
} from "@/lib/distribution-downloads";
import { ProjectIcon } from "./ProjectIcon";
import { Select } from "./Select";
import { dailySeries, snapshotSeries } from "@/lib/insights";

type Open = (id: string, tab?: string, source?: string) => void;
function Find({
  value,
  change,
  label,
}: {
  value: string;
  change: (v: string) => void;
  label: string;
}) {
  return (
    <label className="find">
      <Search size={16} />
      <input
        type="search"
        value={value}
        aria-label={label}
        placeholder={label}
        onChange={(e) => change(e.target.value)}
      />
    </label>
  );
}
export function Environments({
  locations,
  projects,
  open,
  edit,
  environment,
  choose,
}: {
  locations: Location[];
  projects: Project[];
  open: Open;
  edit?: (item?: Location) => void;
  environment: string;
  choose: (id: string) => void;
}) {
  const [filter, setFilter] = useState("");
  const active = locations.find((l) => l.id === environment);
  function select(id: string) {
    setFilter("");
    choose(id);
  }
  const needle = filter.trim().toLowerCase();
  const matches = projects.filter(
    (p) =>
      p.workingCopies.some((c) => c.locationId === active?.id) &&
      p.name.toLowerCase().includes(needle),
  );
  const visible = locations.filter((l) =>
    [l.name, l.hostname, l.os, l.type].join(" ").toLowerCase().includes(needle),
  );
  return (
    <>
      <div className="page-heading">
        <div className="heading-title">
          {active && (
            <button
              className="icon-button"
              aria-label="All environments"
              onClick={() => select("")}
            >
              <ArrowLeft size={18} />
            </button>
          )}
          <h1>{active?.name ?? "Environments"}</h1>
        </div>
        {edit && (
          <button className="button secondary" onClick={() => edit(active)}>
            {active ? <Pencil size={15} /> : <Plus size={15} />}
            {active ? "Edit" : "Add environment"}
          </button>
        )}
      </div>
      <Find
        value={filter}
        change={setFilter}
        label={active ? "Find a project" : "Find an environment"}
      />
      <div className="directory">
        {active
          ? matches.map((p) => (
              <button
                className="directory-row"
                key={p.id}
                onClick={() => open(p.id, "Environments")}
              >
                <ProjectIcon project={p} />
                <strong>{p.name}</strong>
                <code>
                  {p.workingCopies
                    .filter((c) => c.locationId === active.id)
                    .map((c) => c.path)
                    .join(", ")}
                </code>
                <ChevronRight size={16} />
              </button>
            ))
          : visible.map((l) => {
              const count = projects.filter((p) =>
                p.workingCopies.some((w) => w.locationId === l.id),
              ).length;
              return (
                <button
                  className="directory-row"
                  key={l.id}
                  onClick={() => select(l.id)}
                >
                  <Monitor size={17} />
                  <strong>{l.name}</strong>
                  <small>
                    {[l.type, l.os, l.hostname].filter(Boolean).join(" · ")}
                  </small>
                  <span>
                    {count} {count === 1 ? "project" : "projects"}
                  </span>
                  <ChevronRight size={16} />
                </button>
              );
            })}
        {!(active ? matches : visible).length && (
          <p className="quiet">
            {needle
              ? "No matches"
              : active
                ? "No working copies"
                : "No environments"}
          </p>
        )}
      </div>
    </>
  );
}

function packagesFor(projects: Project[]) {
  const rows = new Map<
    string,
    {
      source: DistributionSource;
      projects: Project[];
      stats?: DistributionObservation;
    }
  >();
  for (const p of projects)
    for (const source of downloadSourcesFor(p)) {
      const key = sourceKey(source);
      const item = rows.get(key) ?? {
        source,
        projects: [] as Project[],
        stats: undefined,
      };
      item.projects.push(p);
      const stats = p.downloadObservations?.[key];
      if (
        stats &&
        (!item.stats ||
          (stats.observedAt ?? "") > (item.stats.observedAt ?? ""))
      )
        item.stats = stats;
      rows.set(key, item);
    }
  return [...rows.values()].sort((a, b) =>
    a.source.identifier.localeCompare(b.source.identifier),
  );
}
export function Packages({
  projects,
  open,
}: {
  projects: Project[];
  open: Open;
}) {
  const [query, search] = useState("");
  const [provider, filter] = useState("");
  const [project, choose] = useState("");
  const rows = packagesFor(projects);
  const visible = rows.filter(
    (r) =>
      (!provider || r.source.provider === provider) &&
      (!project || r.projects.some((p) => p.id === project)) &&
      [r.source.identifier, ...r.projects.map((p) => p.name)]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  return (
    <>
      <div className="page-heading">
        <h1>Packages</h1>
      </div>
      <div className="directory-tools">
        <Find value={query} change={search} label="Find a package" />
        <Select
          aria-label="Registry"
          value={provider}
          onChange={(e) => filter(e.target.value)}
        >
          <option value="">All registries</option>
          {distributionProviders.map((id) => (
            <option key={id} value={id}>
              {providerNames[id]}
            </option>
          ))}
        </Select>
        <Select
          aria-label="Package project"
          value={project}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="">All projects</option>
          {projects
            .filter((p) => rows.some((r) => r.projects.includes(p)))
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
        </Select>
      </div>
      <div className="directory">
        {visible.map(({ source, projects, stats }) => (
          <div key={sourceKey(source)} className="directory-row">
            <small>{providerNames[source.provider]}</small>
            <strong>
              <a href={sourceUrl(source)} target="_blank" rel="noreferrer">
                {source.identifier} <ArrowUpRight size={13} />
              </a>
            </strong>
            <div>
              {projects.map((p) => (
                <button
                  className="text-button"
                  key={p.id}
                  onClick={() => open(p.id, "Tracking", sourceKey(source))}
                >
                  {p.name}
                </button>
              ))}
            </div>
            <div>
              {stats?.total != null ? (
                <>
                  {stats.total.toLocaleString()} {stats.unit}
                  <small>All time</small>
                </>
              ) : stats?.period ? (
                <>
                  {stats.period.count.toLocaleString()} {stats.unit}
                  <small>
                    {stats.period.start} – {stats.period.end}
                  </small>
                </>
              ) : (
                "—"
              )}
              <small>
                {stats?.status === "failed"
                  ? "Refresh failed"
                  : stats?.observedAt
                    ? "Updated " + stats.observedAt.slice(0, 10)
                    : "Awaiting sync"}
              </small>
            </div>
          </div>
        ))}
        {!visible.length && (
          <p className="quiet">
            {rows.length
              ? "No matches"
              : "Add a download source in project Tracking."}
          </p>
        )}
      </div>
    </>
  );
}

export function weekChange(
  daily: { date: string; count: number }[],
  today = new Date(),
) {
  const monday = Date.UTC(
    today.getUTCFullYear(),
    today.getUTCMonth(),
    today.getUTCDate() - ((today.getUTCDay() + 6) % 7),
  );
  const days = new Map(daily.map((d) => [d.date, d.count]));
  let change = 0;
  for (let i = 1; i <= 14; i++) {
    const count = days.get(
      new Date(monday - i * 86400000).toISOString().slice(0, 10),
    );
    if (count === undefined) return null;
    change += i <= 7 ? count : -count;
  }
  return change;
}
const metrics = ["Downloads", "Last worked", "Projects added"];
const ranges = [7, 30, 90];
function savedFilters(key: string) {
  try {
    const [metric, range, registry] =
      sessionStorage.getItem(key)?.split("|") ?? [];
    return {
      metric: metrics.find((m) => m === metric),
      range: ranges.find((n) => n === Number(range)),
      registry: distributionProviders.find((id) => id === registry) ?? "",
    };
  } catch {
    return {};
  }
}

export function Insights({
  storageKey,
  projects,
  open,
  days,
}: {
  projects: Project[];
  open: Open;
  days: number;
  storageKey: string;
}) {
  const packages = packagesFor(projects);
  const [saved] = useState(() => savedFilters(storageKey));
  const [range, setRange] = useState(saved.range ?? 30);
  const [metric, setMetric] = useState(
    saved.metric ??
      (packages.some((r) => r.stats?.daily.length || r.stats?.total != null)
        ? "Downloads"
        : "Last worked"),
  );
  const [registry, setRegistry] = useState<string>(saved.registry ?? "");
  useEffect(() => {
    try {
      sessionStorage.setItem(storageKey, [metric, range, registry].join("|"));
    } catch {
      /* Storage may be disabled. */
    }
  }, [storageKey, metric, range, registry]);
  const downloads = metric === "Downloads";
  const filtered = packages.filter(
    (r) => !registry || r.source.provider === registry,
  );
  const daily = (r: (typeof packages)[number]) =>
    r.source.provider === "npm" || r.source.provider === "pypi";
  const rows = filtered.filter(daily);
  const snapshots = filtered.filter((r) => !daily(r));
  const [chosen, choose] = useState("");
  const snapshot =
    downloads && !rows.length
      ? (snapshots.find((r) => sourceKey(r.source) === chosen) ?? snapshots[0])
      : undefined;
  const portfolio = projects.map((p) => ({ p, ...derived(p, days) }));
  const dated = portfolio.map((item) => ({
    ...item,
    date: (metric === "Projects added"
      ? item.p.createdAt
      : item.lastWorked
    )?.slice(0, 10),
  }));
  const counts = new Map<string, number>();
  for (const { date } of dated)
    if (date) counts.set(date, (counts.get(date) ?? 0) + 1);
  const sources = downloads ? rows.map((r) => r.stats?.daily ?? []) : [];
  const now = new Date();
  const { points, rows: series } = dailySeries(sources, range, !downloads, now);
  const data = snapshot
    ? snapshotSeries(snapshot.stats?.history ?? [], range, now).points
    : downloads
      ? points
      : points.map(({ date }) => ({ date, count: counts.get(date) ?? 0 }));
  const recent = dated
    .filter(
      ({ date }) => date && date >= data[0].date && date <= data.at(-1)!.date,
    )
    .sort((a, b) => b.date!.localeCompare(a.date!));
  const ranked = (downloads ? rows : [])
    .map((row, i) => ({ ...row, ...series[i] }))
    .sort((a, b) => (b.total ?? -1) - (a.total ?? -1));
  const paused = portfolio
    .filter((item) => item.displayed === "Paused")
    .sort((a, b) => (a.lastWorked ?? "z").localeCompare(b.lastWorked ?? "z"));
  const known = data.filter((d) => d.count !== null);
  const total = downloads
    ? series.reduce((sum, r) => sum + (r.total ?? 0), 0)
    : recent.length;
  const incomplete = downloads && known.length < range;
  const previous = dailySeries(
    sources,
    range,
    !downloads,
    new Date(now.getTime() - range * 86400000),
  );
  const baseline = downloads
    ? previous.rows.length && previous.rows.every((r) => r.coverage === range)
      ? previous.rows.reduce((sum, r) => sum + (r.total ?? 0), 0)
      : null
    : metric === "Projects added"
      ? previous.points.reduce((sum, r) => sum + (counts.get(r.date) ?? 0), 0)
      : null;
  const failed = filtered.filter((r) => r.stats?.status === "failed").length;
  return (
    <>
      <div className="page-heading">
        <h1>Insights</h1>
      </div>
      {!projects.length ? (
        <p className="quiet">Add a project to see portfolio activity.</p>
      ) : (
        <div className="analytics">
          <div className="analysis-tools">
            <div className="analysis-options" role="group" aria-label="Metric">
              {metrics.map((m) => (
                <button
                  key={m}
                  aria-pressed={metric === m}
                  onClick={() => setMetric(m)}
                >
                  {m}
                </button>
              ))}
            </div>
            {downloads && (
              <Select
                aria-label="Registry"
                value={registry}
                onChange={(e) => setRegistry(e.target.value)}
              >
                <option value="">All registries</option>
                {distributionProviders.map((id) => (
                  <option key={id} value={id}>
                    {providerNames[id]}
                  </option>
                ))}
              </Select>
            )}
            <div
              className="analysis-options"
              role="group"
              aria-label="Date range"
            >
              {ranges.map((n) => (
                <button
                  key={n}
                  aria-pressed={range === n}
                  onClick={() => setRange(n)}
                >
                  {n} days
                </button>
              ))}
            </div>
          </div>
          <div className="analysis-top">
            <section className="trend">
              {snapshot ? (
                <>
                  <h2>All-time {snapshot.stats?.unit ?? "totals"}</h2>
                  {snapshots.length > 1 ? (
                    <Select
                      aria-label="Package history"
                      value={sourceKey(snapshot.source)}
                      onChange={(e) => choose(e.target.value)}
                    >
                      {snapshots.map((r) => (
                        <option
                          key={sourceKey(r.source)}
                          value={sourceKey(r.source)}
                        >
                          {providerNames[r.source.provider]} ·{" "}
                          {r.source.identifier}
                        </option>
                      ))}
                    </Select>
                  ) : (
                    <small>{snapshot.source.identifier}</small>
                  )}
                  <strong>
                    {snapshot.stats?.total?.toLocaleString() ?? "—"}
                  </strong>
                  <small>
                    {snapshot.stats?.observedAt
                      ? "Updated " + snapshot.stats.observedAt.slice(0, 10)
                      : "Awaiting sync"}{" "}
                    · UTC
                  </small>
                </>
              ) : (
                <>
                  <h2>
                    {downloads
                      ? "Package downloads"
                      : metric === "Last worked"
                        ? "Projects by latest work date"
                        : "Projects added"}
                  </h2>
                  <strong>
                    {downloads && !series.some((r) => r.coverage)
                      ? "—"
                      : total.toLocaleString()}
                  </strong>
                  {baseline !== null && !incomplete && (
                    <small className="period-change">
                      {(total - baseline).toLocaleString(undefined, {
                        signDisplay: "exceptZero",
                      })}{" "}
                      vs previous {range} days
                    </small>
                  )}
                  <small>
                    {downloads
                      ? incomplete
                        ? "Partial total · " +
                          known.length +
                          " of " +
                          range +
                          " days complete"
                        : "Through yesterday · UTC"
                      : metric === "Last worked"
                        ? portfolio.filter((r) => !r.lastWorked).length +
                          " unknown dates · UTC"
                        : "By creation date · UTC"}
                  </small>
                  {downloads && snapshots.length > 0 && (
                    <small>
                      Daily totals cover npm and PyPI. Other registries appear
                      below.
                    </small>
                  )}
                </>
              )}
              {failed > 0 && downloads && (
                <p>
                  Refresh failed for {failed}{" "}
                  {failed === 1 ? "package" : "packages"}. Showing saved data.
                </p>
              )}
              {known.length ? (
                <Trend key={metric + range + registry} data={data} />
              ) : (
                <p className="quiet">
                  {snapshot
                    ? "No observations in this period."
                    : rows.length
                      ? "No complete days to plot. Check package coverage below."
                      : packages.length
                        ? "No packages in this registry."
                        : "Add a download source in project Tracking."}
                </p>
              )}
            </section>
            <section className="lifecycle-summary">
              <h2>Current portfolio</h2>
              <strong>{projects.length.toLocaleString()}</strong>
              <small>Projects by lifecycle</small>
              {states.map((state, i) => {
                const count = portfolio.filter(
                  (r) => r.displayed === state,
                ).length;
                return (
                  <div className="state-count" key={state}>
                    <span>{state}</span>
                    <div>
                      <i
                        style={{
                          width: (count / projects.length) * 100 + "%",
                          background: [
                            "var(--muted)",
                            "var(--accent)",
                            "var(--warning, #c18a40)",
                            "#9284d6",
                            "#6895c7",
                          ][i],
                        }}
                      />
                    </div>
                    {count}
                  </div>
                );
              })}
            </section>
          </div>
          <div className="insight-columns">
            <section>
              {downloads && snapshots.length > 0 && (
                <>
                  <h2>All-time totals</h2>
                  <small>
                    Change between first and last observations in {range} days
                  </small>
                  {snapshots.map(({ source, stats, projects }) => {
                    const { change } = snapshotSeries(
                      stats?.history ?? [],
                      range,
                      now,
                    );
                    return (
                      <button
                        className="directory-row"
                        key={sourceKey(source)}
                        onClick={() =>
                          open(projects[0].id, "Tracking", sourceKey(source))
                        }
                      >
                        <strong>
                          {source.identifier}
                          <small>
                            {providerNames[source.provider]}
                            {stats?.status === "failed"
                              ? " · Refresh failed"
                              : ""}
                          </small>
                        </strong>
                        <span>
                          {stats?.total != null
                            ? stats.total.toLocaleString() + " " + stats.unit
                            : "—"}
                          <small>
                            {change == null
                              ? "Insufficient history"
                              : change.toLocaleString(undefined, {
                                  signDisplay: "exceptZero",
                                })}
                          </small>
                        </span>
                      </button>
                    );
                  })}
                </>
              )}
              {!snapshot && (
                <>
                  <h2>
                    {downloads
                      ? "Downloads by package"
                      : metric === "Last worked"
                        ? "Recently worked on"
                        : "New projects"}
                  </h2>
                  <small>
                    {downloads
                      ? "Recorded days · Change over the last two full UTC weeks"
                      : "Newest first · " + range + " days"}
                  </small>
                  {downloads
                    ? ranked.map(
                        ({ source, stats, projects, total, coverage }) => {
                          const delta = weekChange(stats?.daily ?? []);
                          return (
                            <button
                              className="directory-row"
                              key={sourceKey(source)}
                              onClick={() =>
                                open(
                                  projects[0].id,
                                  "Tracking",
                                  sourceKey(source),
                                )
                              }
                            >
                              <strong>
                                {source.identifier}
                                <small>
                                  {providerNames[source.provider]} · {coverage}/
                                  {range} days
                                  {stats?.status === "failed"
                                    ? " · Refresh failed"
                                    : ""}
                                </small>
                              </strong>
                              <span>
                                {total?.toLocaleString() ?? "—"}
                                <small>
                                  {delta === null
                                    ? "Incomplete"
                                    : (delta > 0 ? "+" : "") +
                                      delta.toLocaleString() +
                                      " weekly"}
                                </small>
                              </span>
                            </button>
                          );
                        },
                      )
                    : recent.map(({ p, date }) => (
                        <button
                          key={p.id}
                          className="directory-row"
                          onClick={() => open(p.id)}
                        >
                          <ProjectIcon project={p} />
                          <strong>{p.name}</strong>
                          <small>{date}</small>
                        </button>
                      ))}
                  {!(downloads ? rows : recent).length && (
                    <p className="quiet">
                      {downloads
                        ? "No tracked packages"
                        : "No projects in this period"}
                    </p>
                  )}
                </>
              )}{" "}
            </section>
            <section>
              <h2>Paused projects</h2>
              <small>Oldest activity first · All time</small>
              {paused.map(({ p, lastWorked }) => (
                <button
                  key={p.id}
                  className="directory-row"
                  onClick={() => open(p.id)}
                >
                  <ProjectIcon project={p} />
                  <strong>{p.name}</strong>
                  <small>{lastWorked?.slice(0, 10) ?? "Unknown"}</small>
                </button>
              ))}
              {!paused.length && <p className="quiet">No paused projects</p>}
            </section>
          </div>
        </div>
      )}
    </>
  );
}

function Trend({ data }: { data: { date: string; count: number | null }[] }) {
  const [cursor, setCursor] = useState<number | null>(null);
  const max = Math.max(...data.map((d) => d.count ?? 0), 2);
  const step = Math.ceil(max / 2);
  const selected = cursor === null ? null : data[cursor];
  const x = (i: number) => (i / (data.length - 1)) * 100;
  const y = (n: number) => 100 - (n / step) * 50;
  const label = (date: string) =>
    new Date(date).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    });
  return (
    <div className="trend-plot">
      <div className="trend-readout" aria-live="polite">
        {selected &&
          selected.date +
            " · " +
            (selected.count?.toLocaleString() ?? "Incomplete")}
      </div>
      {[0, step, step * 2].map((n) => (
        <div className="trend-grid" key={n} style={{ top: y(n) + "%" }}>
          <span>
            {Intl.NumberFormat("en", { notation: "compact" }).format(n)}
          </span>
        </div>
      ))}
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <path
          d={data
            .map(({ count }, i) =>
              count === null
                ? ""
                : (data[i - 1]?.count == null ? "M" : "L") +
                  x(i) +
                  " " +
                  y(count),
            )
            .join(" ")}
          stroke="currentColor"
          fill="none"
          strokeWidth="2.5"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      {data.map(
        ({ count }, i) =>
          count !== null &&
          (i === cursor ||
            data[i - 1]?.count == null ||
            data[i + 1]?.count == null) && (
            <i key={i} style={{ left: x(i) + "%", top: y(count) + "%" }} />
          ),
      )}
      {selected && (
        <div className="trend-guide" style={{ left: x(cursor!) + "%" }} />
      )}
      <input
        type="range"
        aria-label="Inspect daily values"
        min={0}
        max={data.length - 1}
        value={selected ? cursor! : 0}
        aria-valuetext={
          (selected ?? data[0]).date +
          " " +
          ((selected ?? data[0]).count ?? "Incomplete")
        }
        onChange={(e) => setCursor(+e.target.value)}
        onFocus={() => setCursor(0)}
        onBlur={() => setCursor(null)}
        onPointerMove={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          setCursor(
            Math.round(
              ((e.clientX - box.left) / box.width) * (data.length - 1),
            ),
          );
        }}
        onPointerLeave={(e) => {
          if (e.pointerType === "mouse") setCursor(null);
        }}
      />
      <div className="trend-dates">
        {[0, Math.floor(data.length / 2), data.length - 1].map((i) => (
          <span key={i}>{label(data[i].date)}</span>
        ))}
      </div>
    </div>
  );
}
