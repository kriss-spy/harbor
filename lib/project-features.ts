import { z } from "zod";
import { DomainError, requireVersion } from "./errors";
import type { Project, Registry } from "./domain";
function validDate(value: string) {
  const d = new Date(value + "T00:00:00Z");
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(d.getTime()) &&
    d.toISOString().slice(0, 10) === value
  );
}
const calendarDate = z
  .string()
  .refine(validDate, "Use a valid YYYY-MM-DD date.");
export const propertyDefinitionInput = z.object({
  name: z.string().trim().min(1).max(100),
  type: z.enum([
    "text",
    "number",
    "date",
    "boolean",
    "select",
    "multiSelect",
    "url",
  ]),
  options: z.array(z.string().trim().min(1).max(100)).max(100).default([]),
});
export type PropertyDefinition = z.infer<typeof propertyDefinitionInput> & {
  id: string;
  version: number;
};
export type PropertyValue = string | number | boolean | string[] | null;
export const propertyValuesInput = z.record(
  z.string().max(200),
  z.union([
    z.string().max(10000),
    z.number().finite(),
    z.boolean(),
    z.array(z.string().max(300)).max(100),
    z.null(),
  ]),
);
export function validateProperties(
  r: Registry,
  values: Record<string, PropertyValue>,
) {
  for (const [id, value] of Object.entries(values)) {
    const definition = r.propertyDefinitions?.find((d) => d.id === id);
    if (!definition) throw new DomainError(422, "Unknown custom property.");
    if (value === null) continue;
    const valid =
      definition.type === "number"
        ? typeof value === "number"
        : definition.type === "boolean"
          ? typeof value === "boolean"
          : definition.type === "multiSelect"
            ? Array.isArray(value) &&
              value.every((v) => definition.options.includes(v))
            : typeof value === "string" &&
              (definition.type === "select"
                ? definition.options.includes(value)
                : definition.type === "date"
                  ? validDate(value)
                  : definition.type === "url"
                    ? /^https?:\/\//.test(value) && URL.canParse(value)
                    : true);
    if (!valid)
      throw new DomainError(
        422,
        "Custom property value does not match its definition.",
      );
  }
}
export { financeEntryInput } from "../cli/src/finance-contract";
import { financeEntryInput } from "../cli/src/finance-contract";
export type FinanceEntry = z.infer<typeof financeEntryInput> & {
  id: string;
  recurringId?: string;
};
export const recurringInput = z.object({
  name: z.string().min(1).max(100),
  start: calendarDate,
  end: calendarDate.nullable().default(null),
  entry: financeEntryInput,
  active: z.boolean().default(true),
});
export type RecurringEntry = z.infer<typeof recurringInput> & { id: string };
export const financeCoverageInput = z.object({
  period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  currency: z.string().regex(/^[A-Z]{3}$/),
  costs: z.enum(["complete", "partial", "unknown"]),
  revenue: z.enum(["complete", "partial", "unknown"]),
});
export type Finance = {
  income: "none" | "tracked";
  entries: FinanceEntry[];
  recurring: RecurringEntry[];
  exclusions?: string[];
  occurrences?: string[];
  coverage: z.infer<typeof financeCoverageInput>[];
};
export const financeInput = z.object({
  income: z.enum(["none", "tracked"]),
  entries: z.array(
    financeEntryInput.safeExtend({
      id: z.string(),
      recurringId: z.string().optional(),
    }),
  ),
  recurring: z.array(recurringInput.extend({ id: z.string() })),
  exclusions: z.array(z.string()).optional(),
  occurrences: z.array(z.string()).optional(),
  coverage: z.array(financeCoverageInput),
});
export function financeOf(p: Project): Finance {
  return (
    p.finance ?? { income: "none", entries: [], recurring: [], coverage: [] }
  );
}
export function financeSummary(p: Project, period: string) {
  const finance = financeOf(p);
  const currencies = new Set([
    ...finance.entries
      .filter((e) => e.date.startsWith(period))
      .map((e) => e.currency),
    ...finance.coverage
      .filter((c) => c.period === period)
      .map((c) => c.currency),
  ]);
  if (!currencies.size) currencies.add("USD");
  return [...currencies].map((currency) => {
    const entries = finance.entries.filter(
      (e) => e.currency === currency && e.date.startsWith(period),
    );
    const amount = (e: FinanceEntry) =>
      (BigInt(e.amount) * BigInt(e.allocationBps) + 5000n) / 10000n;
    const revenueExact =
      finance.income === "none"
        ? 0n
        : entries.reduce(
            (sum, e) =>
              sum +
              (e.kind === "revenue"
                ? amount(e)
                : e.kind === "refund"
                  ? -amount(e)
                  : 0n),
            0n,
          );
    const costsExact = entries.reduce(
      (sum, e) =>
        sum +
        (["cost", "paymentFee"].includes(e.kind)
          ? amount(e)
          : e.kind === "costCredit"
            ? -amount(e)
            : 0n),
      0n,
    );
    const safe = (n: bigint) =>
      n > BigInt(Number.MAX_SAFE_INTEGER) || n < BigInt(Number.MIN_SAFE_INTEGER)
        ? null
        : Number(n);
    const revenue = safe(revenueExact),
      costs = safe(costsExact);
    const coverage = finance.coverage.find(
      (c) => c.period === period && c.currency === currency,
    );
    const revenueStatus =
      finance.income === "none" ? "complete" : (coverage?.revenue ?? "unknown");
    const costsStatus = coverage?.costs ?? "unknown";
    return {
      currency,
      period,
      revenue:
        finance.income === "none" || revenueStatus === "complete"
          ? revenue
          : null,
      costs: costsStatus === "complete" ? costs : null,
      knownRevenue: revenue,
      knownCosts: costs,
      balance:
        revenueStatus === "complete" && costsStatus === "complete"
          ? safe(revenueExact - costsExact)
          : null,
      revenueStatus,
      costsStatus,
    };
  });
}
export function materializeRecurring(p: Project, through: string) {
  if (!validDate(through))
    throw new DomainError(422, "A valid through date is required.");
  const finance = (p.finance = financeOf(p));
  let added = 0;
  const recorded = new Set([
    ...(finance.occurrences ?? []),
    ...finance.entries.map((e) => e.externalId).filter(Boolean),
  ]);
  for (const series of finance.recurring) {
    if (!series.active) continue;
    const start = new Date(series.start + "T00:00:00Z");
    if (!Number.isFinite(start.getTime()))
      throw new DomainError(422, "Invalid recurring start.");
    const stop = series.end && series.end < through ? series.end : through;
    const stopTime = new Date(stop + "T00:00:00Z").getTime();
    if (
      (new Date(stop).getUTCFullYear() - start.getUTCFullYear()) * 12 +
        new Date(stop).getUTCMonth() -
        start.getUTCMonth() >=
      1200
    )
      throw new DomainError(
        422,
        "Materialize at most 100 years from the recurring start.",
      );
    for (let month = 0; month < 1200; month++) {
      const base = new Date(0);
      base.setUTCFullYear(
        start.getUTCFullYear(),
        start.getUTCMonth() + month,
        1,
      );
      if (base.getTime() > stopTime) break;
      const endOfMonth = new Date(base);
      endOfMonth.setUTCMonth(base.getUTCMonth() + 1, 0);
      const day = Math.min(start.getUTCDate(), endOfMonth.getUTCDate());
      base.setUTCDate(day);
      if (base.getTime() > stopTime) break;
      const date = base.toISOString().slice(0, 10);
      const externalId = `recurring:${series.id}:${date}`;
      if (!recorded.has(externalId)) {
        recorded.add(externalId);
        (finance.occurrences ??= []).push(externalId);
        finance.entries.push({
          ...series.entry,
          date,
          externalId,
          source: "Recurring",
          recurringId: series.id,
          id: crypto.randomUUID(),
        });
        added++;
      }
    }
  }
  return added;
}
export type Reminder = {
  id: string;
  projectId: string;
  kind: "new-development" | "unarchived";
  title: string;
  observedAt: string;
};
export type ReviewState = {
  version: number;
  status: "open" | "acknowledged" | "dismissed";
  snoozeUntil: string | null;
};
export function reviewReminders(r: Registry, now = Date.now()) {
  const result: Reminder[] = [];
  for (const p of r.projects) {
    if (p.trashedAt) continue;
    for (const repo of p.repositories) {
      const o = repo.observation;
      if (o.status !== "ok") continue;
      if (
        p.manualIntent === "Finished" &&
        o.lastCommit &&
        Date.parse(o.lastCommit) > Date.parse(p.intentSetAt ?? p.updatedAt)
      ) {
        const identity = o.commitSha ?? o.lastCommit;
        result.push({
          id: `commit:${p.id}:${repo.githubId}:${identity}`,
          projectId: p.id,
          kind: "new-development",
          title: `${p.name}: new development on ${repo.fullName}`,
          observedAt: o.observedAt ?? o.lastCommit,
        });
      }
      if (
        p.manualIntent === "Archived" &&
        repo.unarchivedAt &&
        Date.parse(repo.unarchivedAt) > Date.parse(p.intentSetAt ?? p.updatedAt)
      )
        result.push({
          id: `unarchive:${p.id}:${repo.githubId}:${repo.unarchivedAt}`,
          projectId: p.id,
          kind: "unarchived",
          title: `${p.name}: ${repo.fullName} was unarchived`,
          observedAt: repo.unarchivedAt,
        });
    }
  }
  return result
    .map((v) => ({
      ...v,
      state: r.reviews?.[v.id] ?? {
        version: 1,
        status: "open" as const,
        snoozeUntil: null,
      },
    }))
    .filter(
      (v) =>
        v.state.status === "open" &&
        (!v.state.snoozeUntil || Date.parse(v.state.snoozeUntil) <= now),
    );
}
export function patchReview(
  r: Registry,
  id: string,
  input: {
    version: number;
    status: "open" | "acknowledged" | "dismissed";
    snoozeUntil: string | null;
  },
) {
  const all = reviewReminders({ ...r, reviews: {} });
  if (!all.some((v) => v.id === id))
    throw new DomainError(404, "Review event is no longer available.");
  const state = r.reviews?.[id] ?? {
    version: 1,
    status: "open",
    snoozeUntil: null,
  };
  requireVersion(state.version, input.version);
  r.reviews ??= {};
  return (r.reviews[id] = { ...input, version: state.version + 1 });
}
