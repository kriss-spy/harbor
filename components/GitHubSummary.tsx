"use client";
import { useState } from "react";
export function GitHubSummary({
  projectId,
  api,
}: {
  projectId: string;
  api: (path: string) => Promise<any>;
}) {
  const [data, setData] = useState<any[] | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  return (
    <details className="github-summary">
      <summary>Pull requests, releases & CI</summary>
      <button
        className="button secondary"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            setData(await api(`projects/${projectId}/github-summary`));
            setError("");
          } catch (e) {
            setError((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        Refresh GitHub summaries
      </button>
      {data?.map((v) => (
        <article key={v.repository}>
          <h4>{v.repository}</h4>
          <small>
            Observed {v.observedAt}. Summaries cover the repository.
          </small>
          {v.errors.map((e: string) => (
            <p className="muted" key={e}>
              {e}
            </p>
          ))}
          {v.pullRequests && (
            <p>
              <a href={v.url + "/pulls"} target="_blank" rel="noreferrer">
                {v.pullRequests.count}
                {v.pullRequests.partial ? "+" : ""} open pull requests
              </a>
            </p>
          )}
          {v.release && (
            <p>
              Latest release:{" "}
              <a href={v.release.url} target="_blank" rel="noreferrer">
                {v.release.name}
              </a>{" "}
              · {v.release.publishedAt}
            </p>
          )}
          {v.release === null && <p>No published release observed.</p>}
          {v.runs?.map((run: any) => (
            <p key={run.id}>
              <a href={run.url} target="_blank" rel="noreferrer">
                {run.name}
              </a>{" "}
              · {run.conclusion ?? run.status}
            </p>
          ))}
        </article>
      ))}
      {error && <p role="alert">{error}</p>}
    </details>
  );
}
