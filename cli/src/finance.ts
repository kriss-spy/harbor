import { z } from "zod";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFile, writeFile, rename, open, unlink } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import {
  financePreviewInput,
  financeEntryInput,
  financeFromCsv,
  financeToCsv,
  type Entry,
  type FinancePreview,
} from "./finance-contract.js";
import type { RequestApi } from "./session-commands.js";
export function periodRange(period: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period))
    throw new Error("Use a YYYY-MM period.");
  const start = period + "-01",
    d = new Date(start + "T00:00:00Z");
  d.setUTCMonth(d.getUTCMonth() + 1);
  return { start, end: d.toISOString().slice(0, 10) };
}
function allocation(value: number) {
  if (!Number.isInteger(value) || value < 0 || value > 10000)
    throw new Error("Specify allocation basis points (0–10000) explicitly.");
  return value;
}
export function decimalMinor(decimal: string, currency: string) {
  if (!/^-?\d+(\.\d+)?$/.test(decimal))
    throw new Error("Unsupported decimal amount.");
  const digits =
    new Intl.NumberFormat("en", {
      style: "currency",
      currency,
    }).resolvedOptions().maximumFractionDigits ?? 2;
  const negative = decimal.startsWith("-"),
    [whole, fraction = ""] = decimal.replace(/^-/, "").split(".");
  const scaled =
    BigInt(whole) * 10n ** BigInt(digits) +
    BigInt((fraction + "0".repeat(digits)).slice(0, digits) || "0") +
    (Number(fraction[digits] ?? 0) >= 5 ? 1n : 0n);
  const n = Number(scaled) * (negative ? -1 : 1);
  if (!Number.isSafeInteger(n))
    throw new Error("Amount exceeds safe integer range.");
  return n;
}
function stripeMinor(amount: number, currency: string) {
  if (!Number.isSafeInteger(amount))
    throw new Error("Unsupported Stripe amount.");
  if (["ISK", "UGX"].includes(currency)) {
    if (amount % 100)
      throw new Error("Unsupported fractional Stripe amount for " + currency);
    return amount / 100;
  }
  return amount;
}
export function stripeEntries(
  records: any[],
  options: {
    account: string;
    period: string;
    allocationBps: number;
    noSalesTax: boolean;
    tax: Record<string, number>;
    observedAt: string;
  },
): FinancePreview {
  const { start, end } = periodRange(options.period),
    entries: Entry[] = [],
    gaps: string[] = [];
  allocation(options.allocationBps);
  const add = (t: any, kind: Entry["kind"], amount: number, suffix: string) => {
    const currency = String(t.currency).toUpperCase();
    entries.push(
      financeEntryInput.parse({
        kind,
        amount: stripeMinor(Math.abs(amount), currency),
        currency,
        date: new Date(t.created * 1000).toISOString().slice(0, 10),
        source: "Stripe:" + options.account,
        origin: "provider",
        observedAt: options.observedAt,
        externalId: t.id + ":" + suffix,
        category: t.type,
        allocationBps: options.allocationBps,
        basis:
          "Balance transactions; " +
          (options.noSalesTax
            ? "owner declared no collected sales tax"
            : "explicit tax map"),
      }),
    );
  };
  const ignored =
    /^(payout(?:_|$)|transfer(?:_|$)|topup(?:_|$)|reserve_|reserved_funds$|payment_network_reserve_|advance(?:_|$)|balance_transfer_|currency_conversion$|tax_fund$)/;
  const ids = new Set<string>();
  for (const t of records) {
    if (typeof t.id !== "string" || ids.has(t.id)) continue;
    ids.add(t.id);
    if (
      !Number.isSafeInteger(t.amount) ||
      !Number.isSafeInteger(t.fee) ||
      typeof t.created !== "number" ||
      !Number.isFinite(t.created) ||
      !Number.isFinite(new Date(t.created * 1000).getTime()) ||
      !/^[a-z]{3}$/.test(t.currency ?? "")
    ) {
      gaps.push("Unsupported balance transaction metadata: " + t.id);
      continue;
    }
    const date = new Date(t.created * 1000).toISOString().slice(0, 10);
    if (date < start || date >= end) continue;
    if (ignored.test(t.type)) {
      continue;
    }
    if (t.status !== "available") {
      gaps.push("Pending/unavailable transaction excluded: " + t.id);
      continue;
    }
    const category = t.reporting_category,
      dispute =
        t.type === "adjustment" &&
        ["dispute", "dispute_reversal", "refund_failure"].includes(category);
    const payment =
      [
        "charge",
        "payment",
        "refund",
        "payment_refund",
        "payment_reversal",
        "payment_failure_refund",
        "refund_failure",
      ].includes(t.type) || dispute;
    if (payment) {
      const tax = options.noSalesTax ? 0 : options.tax[t.id];
      if (!Number.isSafeInteger(tax) || tax < 0 || tax > Math.abs(t.amount)) {
        gaps.push("Missing or invalid tax mapping: " + t.id);
      } else
        add(
          t,
          t.amount >= 0 ? "revenue" : "refund",
          Math.abs(t.amount) - tax,
          "principal",
        );
      if (t.fee) add(t, t.fee > 0 ? "paymentFee" : "costCredit", t.fee, "fee");
    } else if (["stripe_fee", "stripe_fx_fee", "tax_fee"].includes(t.type)) {
      if (t.amount)
        add(t, t.amount < 0 ? "paymentFee" : "costCredit", t.amount, "fee");
      if (t.fee)
        gaps.push(
          "Separate fee on a fee transaction requires manual review: " + t.id,
        );
    } else
      gaps.push(
        "Unsupported transaction type excluded: " + t.type + " (" + t.id + ")",
      );
  }
  return financePreviewInput.parse({
    format: "harbor-finance-preview",
    schemaVersion: 1,
    period: options.period,
    status: gaps.length ? "incomplete" : "complete",
    entries,
    gaps: [
      ...gaps,
      "Balances use settlement currency and available balance transactions created in the UTC month. Payouts/transfers are excluded. MRR and recognized revenue are separate measures; period coverage requires owner reconciliation.",
    ],
  });
}
export async function stripePreview(
  options: {
    period: string;
    account: string;
    allocationBps: number;
    noSalesTax: boolean;
    tax: Record<string, number>;
    token: string;
  },
  request: typeof fetch = fetch,
) {
  if (!/^rk_live_[a-zA-Z0-9]+$/.test(options.token))
    throw new Error(
      "Set HARBOR_STRIPE_READ_KEY to a live restricted key with read-only balance-transaction permission. Test data is excluded from portfolio finance.",
    );
  if (!/^[a-zA-Z0-9_-]{1,60}$/.test(options.account))
    throw new Error("Supply a stable Stripe account identity with --account.");
  const accountResponse = await request("https://api.stripe.com/v1/account", {
    headers: {
      Authorization: "Bearer " + options.token,
      "Stripe-Version": "2026-08-26.dahlia",
    },
    signal: AbortSignal.timeout(30000),
    redirect: "error",
  });
  if (!accountResponse.ok)
    throw new Error(
      "Stripe account identity could not be verified. Grant read-only account and balance-transaction permissions.",
    );
  const identity = (await accountResponse.json()) as { id?: string };
  if (identity.id !== options.account)
    throw new Error(
      "Stripe credential belongs to a different account. No finance data was imported.",
    );
  const range = periodRange(options.period),
    records: any[] = [],
    cursors = new Set<string>();
  let cursor: string | undefined,
    incomplete = false;
  for (let page = 0; page < 1000; page++) {
    const url = new URL("https://api.stripe.com/v1/balance_transactions");
    url.searchParams.set("limit", "100");
    url.searchParams.set(
      "created[gte]",
      String(Date.parse(range.start + "T00:00:00Z") / 1000),
    );
    url.searchParams.set(
      "created[lt]",
      String(Date.parse(range.end + "T00:00:00Z") / 1000),
    );
    if (cursor) url.searchParams.set("starting_after", cursor);
    const response = await request(url, {
      headers: {
        Authorization: "Bearer " + options.token,
        "Stripe-Version": "2026-08-26.dahlia",
      },
      signal: AbortSignal.timeout(30000),
      redirect: "error",
    });
    if (!response.ok)
      throw new Error(
        "Stripe read failed (HTTP " +
          response.status +
          "). No finance entries were written.",
      );
    const data = (await response.json()) as { data: any[]; has_more: boolean };
    if (!Array.isArray(data.data) || typeof data.has_more !== "boolean")
      throw new Error("Unsupported Stripe pagination.");
    records.push(...data.data);
    if (!data.has_more) break;
    const next = data.data.at(-1)?.id;
    if (typeof next !== "string" || cursors.has(next))
      throw new Error("Stripe repeated or omitted its pagination cursor.");
    cursors.add(next);
    cursor = next;
    if (page === 999) incomplete = true;
  }
  const preview = stripeEntries(records, {
    ...options,
    observedAt: new Date().toISOString(),
  });
  if (incomplete) {
    preview.status = "incomplete";
    preview.gaps.unshift("Pagination limit reached.");
  }
  return preview;
}
export function awsEntries(
  data: any,
  options: {
    period: string;
    account: string;
    tagKey: string;
    tagValue: string;
    metric: string;
    allocationBps: number;
    observedAt: string;
  },
): FinancePreview {
  const entries: Entry[] = [],
    gaps: string[] = [];
  const range = periodRange(options.period);
  allocation(options.allocationBps);
  if (!Array.isArray(data.ResultsByTime))
    throw new Error("Unsupported AWS Cost Explorer response.");
  const basis = JSON.stringify({
    account: options.account,
    tagKey: options.tagKey,
    tagValue: options.tagValue,
    metric: options.metric,
  });
  const scope = createHash("sha256").update(basis).digest("hex").slice(0, 20);
  for (const interval of data.ResultsByTime) {
    if (
      interval.TimePeriod?.Start !== range.start ||
      interval.TimePeriod?.End !== range.end
    )
      throw new Error("AWS returned a different period.");
    if (!Array.isArray(interval.Groups))
      throw new Error("AWS grouped result missing.");
    if (interval.Estimated)
      gaps.push(
        "AWS estimated costs may change. Re-import this query to revise the same entries.",
      );
    for (const group of interval.Groups) {
      if (!Array.isArray(group.Keys) || group.Keys.length !== 2)
        throw new Error("AWS requires SERVICE and RECORD_TYPE grouping.");
      const m = group.Metrics?.[options.metric];
      if (!m || !/^[A-Z]{3}$/.test(m.Unit))
        throw new Error("Unsupported AWS metric currency.");
      const amount = decimalMinor(m.Amount, m.Unit);
      const key = createHash("sha256")
        .update(JSON.stringify([scope, group.Keys, m.Unit]))
        .digest("hex")
        .slice(0, 30);
      entries.push(
        financeEntryInput.parse({
          kind: amount < 0 ? "costCredit" : "cost",
          amount: Math.abs(amount),
          currency: m.Unit,
          date: range.start,
          category: group.Keys.join(" / ").slice(0, 100),
          source: "AWS:" + options.account,
          externalId: options.period + ":" + key,
          origin: "provider",
          allocationBps: options.allocationBps,
          estimated: !!interval.Estimated,
          observedAt: options.observedAt,
          basis: basis.slice(0, 300),
        }),
      );
    }
  }
  return financePreviewInput.parse({
    format: "harbor-finance-preview",
    schemaVersion: 1,
    period: options.period,
    status: gaps.length ? "incomplete" : "complete",
    entries,
    gaps: [
      ...gaps,
      "Cost Explorer query coverage is the selected account/tag and metric only. Untagged/shared costs need explicit allocation. Owner declares full cost coverage separately.",
    ],
  });
}
const financeResultInput = z
  .object({
    imported: z.number().int().nonnegative(),
    updated: z.number().int().nonnegative(),
    skipped: z.number().int().nonnegative(),
    version: z.number().int().positive(),
  })
  .strict();
const financeProgressInput = z
  .object({
    fingerprint: z.string(),
    batches: z.array(
      z
        .object({
          key: z.string(),
          body: z
            .object({
              version: z.number().int().positive(),
              entries: z.array(financeEntryInput).min(1).max(500),
            })
            .strict(),
          result: financeResultInput.optional(),
        })
        .strict(),
    ),
  })
  .strict();
export async function importFinance(
  preview: FinancePreview,
  projectId: string,
  version: number,
  key: string,
  path: string,
  api: RequestApi,
  server: string,
) {
  if (
    !Number.isSafeInteger(version) ||
    version < 1 ||
    !/^[a-zA-Z0-9_-]{1,100}$/.test(key)
  )
    throw new Error(
      "Supply current --version and a stable --key (letters, digits, underscore or dash).",
    );
  const fingerprint = createHash("sha256")
    .update(JSON.stringify({ preview, projectId, version, key, server }))
    .digest("hex");
  const lock = await open(path + ".lock", "wx", 0o600);
  const save = async (p: unknown) => {
    const temp = path + "." + randomUUID() + ".tmp";
    await writeFile(temp, JSON.stringify(p, null, 2), {
      flag: "wx",
      mode: 0o600,
    });
    await rename(temp, path);
  };
  try {
    let progress: {
      fingerprint: string;
      batches: {
        key: string;
        body: { version: number; entries: Entry[] };
        result?: {
          imported: number;
          updated: number;
          skipped: number;
          version: number;
        };
      }[];
    };
    try {
      progress = financeProgressInput.parse(
        JSON.parse(await readFile(path, "utf8")),
      );
      if (progress.fingerprint !== fingerprint)
        throw new Error(
          "Progress belongs to different input. Resume the original command.",
        );
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
      progress = { fingerprint, batches: [] };
      for (let i = 0; i < preview.entries.length; i += 500)
        progress.batches.push({
          key: key + "_" + i,
          body: { version, entries: preview.entries.slice(i, i + 500) },
        });
      await save(progress);
    }
    if (progress.batches.length !== Math.ceil(preview.entries.length / 500))
      throw new Error("Saved finance batch count does not match preview.");
    let current = version;
    for (let i = 0; i < progress.batches.length; i++) {
      const batch = progress.batches[i];
      if (
        batch.key !== key + "_" + i * 500 ||
        JSON.stringify(batch.body.entries) !==
          JSON.stringify(preview.entries.slice(i * 500, (i + 1) * 500))
      )
        throw new Error("Saved finance request does not match preview.");
      if (batch.result) {
        current = batch.result.version;
        continue;
      }
      batch.body.version = current;
      await save(progress);
      batch.result = financeResultInput.parse(
        await api(
          `projects/${encodeURIComponent(projectId)}/finance/import`,
          "POST",
          batch.body,
          batch.key,
        ),
      );
      current = batch.result.version;
      await save(progress);
    }
    return {
      version: current,
      imported: progress.batches.reduce(
        (s, b) => s + (b.result?.imported ?? 0),
        0,
      ),
      updated: progress.batches.reduce(
        (s, b) => s + (b.result?.updated ?? 0),
        0,
      ),
      skipped: progress.batches.reduce(
        (s, b) => s + (b.result?.skipped ?? 0),
        0,
      ),
      progressPath: path,
    };
  } finally {
    await lock.close();
    await unlink(path + ".lock");
  }
}
export async function financeCommand(
  args: string[],
  api: RequestApi,
  server: string,
) {
  const opt = (n: string) => {
    const i = args.indexOf(n);
    return i < 0 ? undefined : args[i + 1];
  };
  const cmd = args[1];
  if (cmd === "csv-preview") {
    const from = opt("--from");
    if (!from) throw new Error("Supply --from ledger.csv.");
    console.log(
      JSON.stringify(financeFromCsv(await readFile(from, "utf8")), null, 2),
    );
    return 0;
  }
  if (cmd === "stripe-preview") {
    if (args.includes("--no-sales-tax") === !!opt("--tax-file"))
      throw new Error(
        "Choose --no-sales-tax or --tax-file mapping.json explicitly.",
      );
    const p = await stripePreview({
      period: opt("--period") ?? "",
      account: opt("--account") ?? "",
      allocationBps: Number(opt("--allocation-bps")),
      noSalesTax: args.includes("--no-sales-tax"),
      tax: opt("--tax-file")
        ? JSON.parse(await readFile(opt("--tax-file")!, "utf8"))
        : {},
      token: process.env.HARBOR_STRIPE_READ_KEY ?? "",
    });
    console.log(JSON.stringify(p, null, 2));
    return p.status === "complete" ? 0 : 2;
  }
  if (cmd === "aws-preview") {
    const period = opt("--period") ?? "",
      range = periodRange(period),
      account = opt("--account") ?? "",
      tagKey = opt("--tag-key") ?? "",
      tagValue = opt("--tag-value") ?? "",
      metric = opt("--metric") ?? "NetUnblendedCost";
    if (
      !/^\d{12}$/.test(account) ||
      !tagKey ||
      !tagValue ||
      tagKey.length > 100 ||
      tagValue.length > 100 ||
      ![
        "NetUnblendedCost",
        "UnblendedCost",
        "AmortizedCost",
        "NetAmortizedCost",
      ].includes(metric)
    )
      throw new Error(
        "Supply --account AWS_ACCOUNT_ID, --tag-key, --tag-value and a supported cost metric.",
      );
    const data = JSON.parse(
      (
        await promisify(execFile)(
          "aws",
          [
            "ce",
            "get-cost-and-usage",
            "--time-period",
            `Start=${range.start},End=${range.end}`,
            "--granularity",
            "MONTHLY",
            "--metrics",
            metric,
            "--filter",
            JSON.stringify({
              And: [
                { Dimensions: { Key: "LINKED_ACCOUNT", Values: [account] } },
                {
                  Tags: {
                    Key: tagKey,
                    Values: [tagValue],
                    MatchOptions: ["EQUALS"],
                  },
                },
              ],
            }),
            "--group-by",
            "Type=DIMENSION,Key=SERVICE",
            "Type=DIMENSION,Key=RECORD_TYPE",
            "--output",
            "json",
            ...(opt("--profile") ? ["--profile", opt("--profile")!] : []),
          ],
          {
            timeout: 120000,
            maxBuffer: 8 * 1024 * 1024,
            env: { ...process.env, AWS_PAGER: "" },
          },
        )
      ).stdout,
    );
    if (data.NextPageToken)
      throw new Error(
        "AWS response has another page; query narrower scope before importing.",
      );
    const p = awsEntries(data, {
      period,
      account,
      tagKey,
      tagValue,
      metric,
      allocationBps: Number(opt("--allocation-bps")),
      observedAt: new Date().toISOString(),
    });
    console.log(JSON.stringify(p, null, 2));
    return p.status === "complete" ? 0 : 2;
  }
  const id = args[2];
  if (!id || id.startsWith("--")) throw new Error("Supply project ID.");
  if (cmd === "export") {
    const data = (await api(`projects/${encodeURIComponent(id)}/finance`)) as {
      entries: Entry[];
    };
    console.log(financeToCsv(data.entries));
    return 0;
  }
  if (cmd === "import") {
    const from = opt("--from"),
      key = opt("--key");
    if (!from || !key)
      throw new Error("Supply --from preview.json, --version and --key.");
    const p = financePreviewInput.parse(
      JSON.parse(await readFile(from, "utf8")),
    );
    console.log(
      JSON.stringify(
        await importFinance(
          p,
          id,
          Number(opt("--version")),
          key,
          opt("--progress") ?? from + "." + key + ".progress.json",
          api,
          server,
        ),
        null,
        2,
      ),
    );
    return 0;
  }
  throw new Error(
    "Use finance csv-preview, stripe-preview, aws-preview, import or export.",
  );
}
