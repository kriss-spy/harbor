"use client";

import { ButtonLabel } from "./ButtonLabel";
import { DownloadsTracking } from "./DownloadsTracking";
import { Select } from "@/components/Select";
import {
  financeFromCsv,
  financeToCsv,
  type FinancePreview,
} from "@/cli/src/finance-contract";
import { useEffect, useState, type FormEvent } from "react";
import type { Project, Registry } from "@/lib/domain";
import {
  financeOf,
  financeSummary,
  type PropertyValue,
} from "@/lib/project-features";
type RequestApi = (
  path: string,
  method?: string,
  input?: unknown,
  headers?: Record<string, string>,
) => Promise<any>;
export function ProjectFeatures({
  sourceChoice,
  setSourceChoice,
  project,
  definitions = [],
  readOnly,
  api,
  reload,
}: {
  project: Project;
  sourceChoice: string;
  setSourceChoice: (value: string) => void;
  definitions: NonNullable<Registry["propertyDefinitions"]>;
  readOnly: boolean;
  api: RequestApi;
  reload: () => Promise<unknown>;
}) {
  const [period, setPeriod] = useState(() =>
    new Date().toISOString().slice(0, 7),
  );
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const finance = financeOf(project);
  const [csvPreview, setCsvPreview] = useState<FinancePreview | null>(null);
  const [importRequest, setImportRequest] = useState<{
    key: string;
    version: number;
    entries: FinancePreview["entries"];
  } | null>(null);
  async function run(path: string, method: string, input: unknown) {
    if (readOnly || busy) return;
    setBusy(true);
    setError("");
    try {
      await api(`projects/${project.id}${path ? "/" + path : ""}`, method, {
        ...(input as object),
        version: project.version,
      });
      await reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function submitEntry(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const currency = String(f.get("currency")).toUpperCase();
    const digits =
      new Intl.NumberFormat("en", {
        style: "currency",
        currency,
      }).resolvedOptions().maximumFractionDigits ?? 2;
    const amount = Number(f.get("amount"));
    if (!Number.isFinite(amount) || amount < 0) {
      setError("Enter a nonnegative amount.");
      return;
    }
    const entry = {
      kind: f.get("kind"),
      amount: Math.round(amount * 10 ** digits),
      currency,
      date: f.get("date"),
      category: f.get("category"),
      notes: f.get("notes"),
    };
    if (f.get("recurring") === "on")
      await run("finance/recurring", "POST", {
        name: String(f.get("category") || "Monthly entry"),
        start: f.get("date"),
        entry,
      });
    else await run("finance/entries", "POST", entry);
  }
  const money = (value: number | null, currency: string) =>
    value === null
      ? "Unknown"
      : new Intl.NumberFormat(undefined, {
          style: "currency",
          currency,
        }).format(
          value /
            10 **
              (new Intl.NumberFormat("en", {
                style: "currency",
                currency,
              }).resolvedOptions().maximumFractionDigits ?? 2),
        );
  return (
    <>
      {definitions.length > 0 && (
        <details className="detail-section">
          <summary>Custom properties</summary>
          {definitions.map((d) => {
            const value = project.properties?.[d.id];
            return (
              <form
                key={d.id}
                className="property-value-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  const raw = String(f.get("value") ?? "");
                  let next: PropertyValue = raw || null;
                  if (d.type === "number") next = raw ? Number(raw) : null;
                  if (d.type === "boolean") next = raw ? raw === "true" : null;
                  if (d.type === "multiSelect")
                    next = f.getAll("value").map(String);
                  void run("", "PATCH", {
                    properties: { ...project.properties, [d.id]: next },
                  });
                }}
              >
                <label>
                  {d.name}
                  {d.type === "select" || d.type === "boolean" ? (
                    <Select
                      name="value"
                      defaultValue={String(value ?? "")}
                      disabled={readOnly}
                    >
                      <option value="">Not set</option>
                      {(d.type === "boolean"
                        ? ["true", "false"]
                        : d.options
                      ).map((v) => (
                        <option key={v}>{v}</option>
                      ))}
                    </Select>
                  ) : d.type === "multiSelect" ? (
                    <Select
                      name="value"
                      multiple
                      defaultValue={Array.isArray(value) ? value : []}
                      disabled={readOnly}
                    >
                      {d.options.map((v) => (
                        <option key={v}>{v}</option>
                      ))}
                    </Select>
                  ) : (
                    <input
                      name="value"
                      type={
                        d.type === "date"
                          ? "date"
                          : d.type === "number"
                            ? "number"
                            : d.type === "url"
                              ? "url"
                              : "text"
                      }
                      step="any"
                      defaultValue={String(value ?? "")}
                      disabled={readOnly}
                    />
                  )}
                </label>
                <button
                  className="button secondary"
                  disabled={readOnly || busy}
                >
                  Save
                </button>
              </form>
            );
          })}
        </details>
      )}
      <DownloadsTracking
        sourceChoice={sourceChoice}
        setSourceChoice={setSourceChoice}
        project={project}
        readOnly={readOnly}
        onSaveSources={async (sources) => {
          await api(`projects/${project.id}`, "PATCH", {
            version: project.version,
            downloadSources: sources,
          });
          await reload();
          await api(`projects/${project.id}/refresh`, "POST");
          await reload();
        }}
        onRefresh={async () => {
          await api(`projects/${project.id}/refresh`, "POST");
          await reload();
        }}
      />
      <details
        className="detail-section ledger"
        open={finance.entries.length > 0 || undefined}
      >
        <summary>Costs & revenue</summary>
        <details>
          <summary>Accounting rules</summary>
          <p className="muted">
            Amounts cover tracked sources in UTC calendar months. Payment fees
            are costs; revenue excludes collected sales tax. Currencies are
            shown separately.
          </p>
        </details>
        <label>
          Month{" "}
          <input
            type="month"
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
          />
        </label>
        <label className="finance-income">
          Income tracking{" "}
          <Select
            disabled={readOnly || busy}
            value={finance.income}
            onChange={(e) =>
              void run("finance", "PATCH", { income: e.target.value })
            }
          >
            <option value="none">No income</option>
            <option value="tracked">Track revenue</option>
          </Select>
        </label>
        <div className="finance-summary">
          {financeSummary(project, period).map((s) => (
            <div key={s.currency}>
              <strong>{s.currency}</strong>
              <dl>
                <div>
                  <dt>Revenue collected</dt>
                  <dd>{money(s.revenue, s.currency)}</dd>
                </div>
                <div>
                  <dt>Tracked costs</dt>
                  <dd>{money(s.costs, s.currency)}</dd>
                </div>
                <div>
                  <dt>Operating balance</dt>
                  <dd>{money(s.balance, s.currency)}</dd>
                </div>
              </dl>
              <small>
                Costs: {s.costsStatus} · Revenue: {s.revenueStatus}
              </small>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  void run("finance/coverage", "POST", {
                    period,
                    currency: s.currency,
                    costs: f.get("costs"),
                    revenue: f.get("revenue"),
                  });
                }}
              >
                <label>
                  Cost coverage{" "}
                  <Select
                    name="costs"
                    defaultValue={s.costsStatus}
                    disabled={readOnly}
                  >
                    {["unknown", "partial", "complete"].map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </Select>
                </label>
                <label>
                  Revenue coverage{" "}
                  <Select
                    name="revenue"
                    defaultValue={s.revenueStatus}
                    disabled={readOnly}
                  >
                    {["unknown", "partial", "complete"].map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </Select>
                </label>
                <button
                  className="button secondary"
                  disabled={readOnly || busy}
                >
                  Declare coverage
                </button>
              </form>
            </div>
          ))}
        </div>
        <details className="finance-import">
          <summary>Import or export ledger CSV</summary>
          <p className="muted">
            Use integer currency minor units, stable source identities, and
            explicit allocation basis points. Review rows before importing; this
            does not declare complete period coverage. For AWS and Stripe,
            generate a preview with the Harbor CLI.
          </p>
          <button
            className="button secondary"
            onClick={() => {
              const url = URL.createObjectURL(
                new Blob([financeToCsv(finance.entries)], {
                  type: "text/csv;charset=utf-8",
                }),
              );
              const a = document.createElement("a");
              a.href = url;
              a.download = "harbor-ledger.csv";
              a.click();
              URL.revokeObjectURL(url);
            }}
          >
            Export CSV
          </button>
          <label>
            CSV file
            <input
              type="file"
              accept=".csv,text/csv"
              disabled={readOnly || busy}
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                try {
                  const p = financeFromCsv(await file.text());
                  if (p.entries.length > 1000)
                    throw new Error(
                      "Use the CLI for imports larger than 1,000 rows.",
                    );
                  setCsvPreview(p);
                  setImportRequest(null);
                  setError("");
                } catch (error) {
                  setError((error as Error).message);
                }
              }}
            />
          </label>
          {csvPreview && (
            <>
              <p>
                {csvPreview.entries.length} reviewed rows across{" "}
                {new Set(csvPreview.entries.map((e) => e.currency)).size}{" "}
                currencies.
              </p>
              <div className="discovery-results">
                {csvPreview.entries.map((e) => (
                  <p key={e.source + e.externalId}>
                    {e.date} · {e.kind} · {money(e.amount, e.currency)} ·{" "}
                    {e.source} · {e.allocationBps / 100}%
                  </p>
                ))}
              </div>
              <button
                className="button primary"
                disabled={readOnly || busy || !csvPreview.entries.length}
                onClick={async () => {
                  setBusy(true);
                  setError("");
                  const request = importRequest ?? {
                    key: crypto.randomUUID(),
                    version: project.version,
                    entries: csvPreview.entries,
                  };
                  setImportRequest(request);
                  try {
                    const r = await api(
                      `projects/${project.id}/finance/import`,
                      "POST",
                      { version: request.version, entries: request.entries },
                      { "Idempotency-Key": request.key },
                    );
                    await reload();
                    setCsvPreview(null);
                    setImportRequest(null);
                    setError(
                      `Imported ${r.imported}, updated ${r.updated}, skipped ${r.skipped}.`,
                    );
                  } catch (e) {
                    setError(
                      (e as Error).message +
                        " Retry uses the same request; reload and reselect the file to deliberately reconcile a version conflict.",
                    );
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <ButtonLabel
                  label="Import reviewed rows"
                  alternate="Retry import"
                  showAlternate={!!importRequest}
                />
              </button>
            </>
          )}
        </details>
        <form
          className="finance-entry-form"
          onSubmit={(e) => void submitEntry(e)}
        >
          <h4>Add entry</h4>
          <div className="form-grid">
            <label>
              Kind
              <Select name="kind">
                <option value="cost">Operating cost</option>
                <option value="paymentFee">Payment fee</option>
                <option value="costCredit">Cost credit</option>
                <option value="revenue">Revenue collected</option>
                <option value="refund">Refund / reversal</option>
              </Select>
            </label>
            <label>
              Amount
              <input name="amount" type="number" min="0" step="any" required />
            </label>
            <label>
              Currency
              <input
                name="currency"
                defaultValue="USD"
                pattern="[A-Za-z]{3}"
                maxLength={3}
                required
              />
            </label>
            <label>
              Date (UTC)
              <input
                name="date"
                type="date"
                defaultValue={new Date().toISOString().slice(0, 10)}
                required
              />
            </label>
          </div>
          <label>
            Category
            <input name="category" />
          </label>
          <label>
            Notes
            <input name="notes" />
          </label>
          <label className="filter-toggle">
            <input name="recurring" type="checkbox" disabled={readOnly} />
            Repeat monthly from this date
          </label>
          <button className="button primary" disabled={readOnly || busy}>
            Add entry
          </button>
        </form>
        {!!finance.recurring.length && (
          <div>
            <h4>Recurring entries</h4>
            {finance.recurring.map((series) => (
              <p key={series.id}>
                {series.name} · from {series.start}
                <button
                  className="text-button"
                  disabled={readOnly || busy}
                  onClick={() =>
                    void run("finance/recurring/" + series.id, "DELETE", {})
                  }
                >
                  Stop recurring entry
                </button>
              </p>
            ))}
            <button
              className="button secondary"
              disabled={readOnly || busy}
              onClick={() =>
                void run("finance/materialize", "POST", {
                  through: new Date().toISOString().slice(0, 10),
                })
              }
            >
              Materialize due entries
            </button>
          </div>
        )}
        <ul className="finance-entries">
          {finance.entries
            .filter((e) => e.date.startsWith(period))
            .map((entry) => (
              <li key={entry.id}>
                <span>
                  {entry.date} · {entry.kind} · {entry.category || entry.source}
                  {entry.estimated ? " · Estimated" : ""}
                  {entry.allocationBps !== 10000
                    ? ` · ${entry.allocationBps / 100}% allocated`
                    : ""}
                </span>
                <strong>{money(entry.amount, entry.currency)}</strong>
                <button
                  className="text-button"
                  disabled={readOnly || busy}
                  onClick={() =>
                    void run("finance/entries/" + entry.id, "DELETE", {})
                  }
                >
                  Remove
                </button>
              </li>
            ))}
        </ul>
      </details>
      {error && (
        <p role="alert" className="error-text">
          {error}
        </p>
      )}
    </>
  );
}
export function ReviewInbox({
  sample = false,
  api,
  onOpen,
  readOnly,
}: {
  api: RequestApi;
  sample?: boolean;
  onOpen: (id: string) => void;
  readOnly: boolean;
}) {
  const [reviews, setReviews] = useState<
    Array<{
      id: string;
      projectId: string;
      title: string;
      state: { version: number };
    }>
  >([]);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);
  async function load() {
    try {
      setReviews(await api("reviews"));
      setLoaded(true);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    if (sample) {
      setLoaded(true);
      return;
    }
    let live = true;
    api("reviews")
      .then((v) => {
        if (live) {
          setReviews(v);
          setLoaded(true);
        }
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [api]);
  async function act(
    id: string,
    version: number,
    status: string,
    snoozeUntil: string | null = null,
  ) {
    try {
      await api("reviews/" + encodeURIComponent(id), "PATCH", {
        version,
        status,
        snoozeUntil,
      });
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <section className="settings-page">
      <div className="page-heading">
        <h1>Reviews</h1>
        {!sample && (
          <button className="button secondary" onClick={() => void load()}>
            Refresh
          </button>
        )}
      </div>
      {loaded && !reviews.length && <p>No lifecycle reviews need attention.</p>}
      {reviews.map((v) => (
        <article className="detail-section" key={v.id}>
          <button className="text-button" onClick={() => onOpen(v.projectId)}>
            {v.title}
          </button>
          <div className="empty-actions">
            <button
              className="button secondary"
              disabled={readOnly}
              onClick={() => void act(v.id, v.state.version, "acknowledged")}
            >
              Acknowledge
            </button>
            <button
              className="button secondary"
              disabled={readOnly}
              onClick={() => void act(v.id, v.state.version, "dismissed")}
            >
              Dismiss
            </button>
            <button
              className="button secondary"
              disabled={readOnly}
              onClick={() =>
                void act(
                  v.id,
                  v.state.version,
                  "open",
                  new Date(Date.now() + 7 * 86400000).toISOString(),
                )
              }
            >
              Snooze 7 days
            </button>
          </div>
        </article>
      ))}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
export function PropertySettings({
  api,
  reload,
  definitions = [],
}: {
  api: RequestApi;
  reload: () => Promise<unknown>;
  definitions?: NonNullable<Registry["propertyDefinitions"]>;
}) {
  const [error, setError] = useState("");
  return (
    <details className="settings-section">
      <summary>Custom property definitions</summary>
      {definitions.map((d) => (
        <div key={d.id}>
          <form
            className="property-value-form"
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await api("property-definitions/" + d.id, "PATCH", {
                  version: d.version,
                  name: new FormData(e.currentTarget).get("name"),
                });
                await reload();
                setError("");
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          >
            <label>
              {d.type}
              <input name="name" defaultValue={d.name} />
            </label>
            <button className="button secondary">Rename</button>
            <button
              type="button"
              className="text-button"
              onClick={async () => {
                try {
                  await api("property-definitions/" + d.id, "DELETE", {
                    version: d.version,
                  });
                  await reload();
                  setError("");
                } catch (e) {
                  setError((e as Error).message);
                }
              }}
            >
              Delete unused property
            </button>
          </form>
        </div>
      ))}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          try {
            await api("property-definitions", "POST", {
              name: f.get("name"),
              type: f.get("type"),
              options: String(f.get("options") ?? "")
                .split(",")
                .map((v) => v.trim())
                .filter(Boolean),
            });
            await reload();
            setError("");
          } catch (e) {
            setError((e as Error).message);
          }
        }}
      >
        <div className="form-grid">
          <label>
            Name
            <input name="name" required />
          </label>
          <label>
            Type
            <Select name="type">
              {[
                "text",
                "number",
                "date",
                "boolean",
                "select",
                "multiSelect",
                "url",
              ].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </Select>
          </label>
        </div>
        <label>
          Choices (comma separated)
          <input name="options" />
        </label>
        <button className="button secondary">Add property</button>
      </form>
      {error && <p role="alert">{error}</p>}
    </details>
  );
}
