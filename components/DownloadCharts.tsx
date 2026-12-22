"use client";

import { useId, useState } from "react";
import type { DownloadObservation, DownloadRelease } from "@/lib/downloads";
import { downloadPlatforms, platformDownloads } from "@/lib/downloads";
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
export function DownloadLines({
  history,
  releases,
  label = "Cumulative downloads",
  unit = "downloads",
}: {
  history: DownloadObservation["history"];
  releases: DownloadRelease[];
  label?: string;
  unit?: "downloads" | "installs";
}) {
  const [inspected, setInspected] = useState<number | null>(null);
  const helpId = useId();
  const available = history.some((s) =>
    releases.some((r) => s.counts[String(r.id)] !== undefined),
  );
  if (!available)
    return (
      <div className="download-chart-empty">
        {!releases.length
          ? "Select a release with observed downloads to see its history."
          : "No snapshots in this period. Refresh to start collecting download history."}
      </div>
    );
  const max = Math.max(
    1,
    ...history.flatMap((s) => releases.map((r) => s.counts[String(r.id)] ?? 0)),
  );
  const ceiling = Math.ceil(max / 4) * 4;
  const start = Date.parse(history[0].at),
    end = Date.parse(history.at(-1)!.at);
  const x = (at: string) =>
    start === end ? 300 : 56 + ((Date.parse(at) - start) / (end - start)) * 508;
  const y = (count: number) => 202 - (count / ceiling) * 174;
  const index = Math.min(inspected ?? history.length - 1, history.length - 1);
  const point = history[index];
  const pointLabel = `${date(point.at)}: ${releases.map((r) => `${r.tag}, ${point.counts[String(r.id)] === undefined ? "unavailable" : number(point.counts[String(r.id)])} ${unit}`).join("; ")}`;
  return (
    <>
      <div className="download-chart-inspection" aria-hidden="true">
        <span>{date(point.at)}</span>
        <div>
          {releases.map((r, i) => (
            <span key={r.id}>
              <i style={{ background: colors[i % colors.length] }} />
              {r.tag}{" "}
              <strong>
                {point.counts[String(r.id)] === undefined
                  ? "—"
                  : number(point.counts[String(r.id)])}
              </strong>
            </span>
          ))}
        </div>
      </div>
      <p id={helpId} className="sr-only">
        Use Left and Right arrow keys to inspect observations. Home selects the
        first date; End selects the latest.
      </p>
      <div
        className="download-chart-interactive"
        role="slider"
        tabIndex={0}
        aria-label="Inspect download history"
        aria-describedby={helpId}
        aria-valuemin={0}
        aria-valuemax={history.length - 1}
        aria-valuenow={index}
        aria-valuetext={pointLabel}
        onKeyDown={(e) => {
          if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key))
            return;
          e.preventDefault();
          setInspected(
            e.key === "Home"
              ? 0
              : e.key === "End"
                ? history.length - 1
                : Math.max(
                    0,
                    Math.min(
                      history.length - 1,
                      index + (e.key === "ArrowRight" ? 1 : -1),
                    ),
                  ),
          );
        }}
        onPointerMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const px = ((e.clientX - rect.left) / rect.width) * 600;
          const target =
            start + Math.max(0, Math.min(1, (px - 56) / 508)) * (end - start);
          let nearest = 0;
          for (let i = 1; i < history.length; i++)
            if (
              Math.abs(Date.parse(history[i].at) - target) <
              Math.abs(Date.parse(history[nearest].at) - target)
            )
              nearest = i;
          setInspected(nearest);
        }}
        onPointerLeave={() => setInspected(null)}
        onBlur={() => setInspected(null)}
      >
        <svg
          className="download-line-chart"
          viewBox="0 0 600 245"
          role="img"
          aria-label={`${label} over time for ${releases.map((r) => r.tag).join(", ")}`}
        >
          {[0, 1, 2, 3, 4].map((i) => (
            <g key={i}>
              <line
                x1="56"
                x2="564"
                y1={y((ceiling * i) / 4)}
                y2={y((ceiling * i) / 4)}
                className="download-grid"
              />
              <text x="45" y={y((ceiling * i) / 4) + 4} textAnchor="end">
                {new Intl.NumberFormat("en", { notation: "compact" }).format(
                  (ceiling * i) / 4,
                )}
              </text>
            </g>
          ))}
          {inspected !== null && (
            <line
              x1={x(point.at)}
              x2={x(point.at)}
              y1="28"
              y2="202"
              className="download-chart-cursor"
            />
          )}
          {releases.map((r, i) => {
            // Missing observations break the line instead of inventing a zero.
            let path = "",
              drawing = false;
            for (const s of history) {
              const count = s.counts[String(r.id)];
              if (count === undefined) {
                drawing = false;
                continue;
              }
              path += `${drawing ? "L" : "M"}${x(s.at).toFixed(1)},${y(count).toFixed(1)} `;
              drawing = true;
            }
            return (
              <g key={r.id} style={{ color: colors[i % colors.length] }}>
                <path
                  d={path}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinejoin="round"
                />
                {history.map((s) =>
                  s.counts[String(r.id)] === undefined ? null : (
                    <circle
                      key={s.at}
                      cx={x(s.at)}
                      cy={y(s.counts[String(r.id)])}
                      r="3"
                      fill="currentColor"
                    >
                      <title>
                        {r.tag} · {date(s.at)} ·{" "}
                        {number(s.counts[String(r.id)])} {unit}
                      </title>
                    </circle>
                  ),
                )}
              </g>
            );
          })}
          {history.length > 1 && (
            <text x="56" y="229">
              {date(history[0].at)}
            </text>
          )}
          {history.length > 2 && (
            <text x="310" y="229" textAnchor="middle">
              {date(history[Math.floor(history.length / 2)].at)}
            </text>
          )}
          <text
            x={history.length === 1 ? 300 : 564}
            y="229"
            textAnchor={history.length === 1 ? "middle" : "end"}
          >
            {date(history.at(-1)!.at)}
          </text>
        </svg>
      </div>
      <div className="download-legend">
        {releases.map((r, i) => (
          <span key={r.id}>
            <i style={{ background: colors[i % colors.length] }} />
            {r.tag}
          </span>
        ))}
      </div>
      <details className="download-chart-values">
        <summary>View chart data</summary>
        <div className="download-data-scroll">
          <table>
            <thead>
              <tr>
                <th>Date (UTC)</th>
                {releases.map((r) => (
                  <th key={r.id}>{r.tag}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {history.map((s) => (
                <tr key={s.at}>
                  <td>{s.at.slice(0, 10)}</td>
                  {releases.map((r) => (
                    <td key={r.id}>
                      {s.counts[String(r.id)] === undefined
                        ? "—"
                        : number(s.counts[String(r.id)])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  );
}

export function PlatformPie({
  releases,
  known,
}: {
  releases: DownloadRelease[];
  known: boolean;
}) {
  const platforms = platformDownloads(releases),
    total = Object.values(platforms).reduce((a, b) => a + b, 0);
  if (!known || !total)
    return (
      <div className="download-chart-empty">
        {known
          ? "No asset downloads in this selection yet."
          : "Platform distribution appears after the first successful sync."}
      </div>
    );
  let angle = -Math.PI / 2;
  return (
    <div className="download-pie-layout">
      <svg
        viewBox="0 0 240 240"
        className="download-pie"
        role="img"
        aria-label="Download share by platform"
      >
        {downloadPlatforms.map((p, i) => {
          const share = platforms[p] / total,
            start = angle;
          angle += share * Math.PI * 2;
          if (!share) return null;
          const path = `M120,120 L${120 + 104 * Math.cos(start)},${120 + 104 * Math.sin(start)} A104,104 0 ${share > 0.5 ? 1 : 0} 1 ${120 + 104 * Math.cos(angle)},${120 + 104 * Math.sin(angle)} Z`;
          return share === 1 ? (
            <circle key={p} cx="120" cy="120" r="104" fill={colors[i]}>
              <title>
                {p}: {number(platforms[p])} (100%)
              </title>
            </circle>
          ) : (
            <path
              key={p}
              d={path}
              fill={colors[i]}
              stroke="var(--surface)"
              strokeWidth="2"
            >
              <title>
                {p}: {number(platforms[p])} ({(share * 100).toFixed(1)}%)
              </title>
            </path>
          );
        })}
      </svg>
      <dl className="download-pie-legend">
        {downloadPlatforms.map((p, i) => (
          <div key={p}>
            <dt>
              <i style={{ background: colors[i] }} />
              {p}
            </dt>
            <dd>
              <strong>{number(platforms[p])}</strong>
              <span>{((platforms[p] / total) * 100).toFixed(1)}%</span>
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
