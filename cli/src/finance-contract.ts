import { z } from "zod";
export function validCalendarDate(value: string) {
  const d = new Date(value + "T00:00:00Z");
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(d.getTime()) &&
    d.toISOString().slice(0, 10) === value
  );
}
export const financeEntryInput = z.object({
  kind: z.enum(["revenue", "refund", "cost", "paymentFee", "costCredit"]),
  amount: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  currency: z.string().regex(/^[A-Z]{3}$/),
  date: z.string().refine(validCalendarDate, "Use a valid YYYY-MM-DD date."),
  category: z.string().max(100).default(""),
  source: z.string().max(100).default("Manual"),
  origin: z.enum(["manual", "provider", "csv"]).optional(),
  observedAt: z.iso.datetime().optional(),
  estimated: z.boolean().optional(),
  basis: z.string().max(300).optional(),
  notes: z.string().max(3000).default(""),
  externalId: z.string().max(300).default(""),
  allocationBps: z.number().int().min(0).max(10000).default(10000),
});
export type Entry = z.infer<typeof financeEntryInput>;
export const financePreviewInput = z
  .object({
    format: z.literal("harbor-finance-preview"),
    schemaVersion: z.literal(1),
    period: z
      .string()
      .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
      .optional(),
    status: z.enum(["complete", "incomplete"]),
    gaps: z.array(z.string()).max(1000),
    entries: z.array(financeEntryInput).max(100000),
  })
  .strict();
export type FinancePreview = z.infer<typeof financePreviewInput>;
// Amount is already an integer minor-unit value; no locale-dependent rounding on import.
export const financeCsvColumns = [
  "externalId",
  "kind",
  "amount",
  "currency",
  "date",
  "category",
  "source",
  "allocationBps",
  "notes",
] as const;
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [],
    value = "",
    quoted = false,
    closed = false;
  const push = () => {
    row.push(value);
    value = "";
    closed = false;
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          value += '"';
          i++;
        } else {
          quoted = false;
          closed = true;
        }
      } else value += c;
    } else if (c === '"') {
      if (value || closed) throw new Error("Invalid CSV quote.");
      quoted = true;
    } else if (c === ",") push();
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      push();
      if (row.some(Boolean)) rows.push(row);
      row = [];
    } else {
      if (closed) throw new Error("Unexpected text after CSV quote.");
      value += c;
    }
  }
  if (quoted) throw new Error("Unclosed CSV quote.");
  if (value || row.length || closed) {
    push();
    if (row.some(Boolean)) rows.push(row);
  }
  return rows;
}
export function financeFromCsv(text: string): FinancePreview {
  if (text.length > 8 * 1024 * 1024) throw new Error("CSV exceeds 8 MiB.");
  const [header, ...rows] = parseCsv(text.replace(/^\uFEFF/, ""));
  if (
    !header ||
    new Set(header).size !== header.length ||
    financeCsvColumns.some((c) => !header.includes(c)) ||
    header.some(
      (c) =>
        !financeCsvColumns.includes(c as (typeof financeCsvColumns)[number]),
    )
  )
    throw new Error(
      "CSV header must contain exactly: " + financeCsvColumns.join(","),
    );
  const entries = rows.map((row, index) => {
    if (row.length !== header.length)
      throw new Error(
        `CSV row ${index + 2} has a different number of columns.`,
      );
    const o = Object.fromEntries(header.map((c, i) => [c, row[i]]));
    if (!/^\d+$/.test(o.amount) || !/^\d+$/.test(o.allocationBps))
      throw new Error(
        `CSV row ${index + 2} requires integer minor units and allocation basis points.`,
      );
    if (!o.externalId || !o.source)
      throw new Error("CSV entries require stable externalId and source.");
    return financeEntryInput.parse({
      ...o,
      amount: Number(o.amount),
      allocationBps: Number(o.allocationBps),
      origin: "csv",
    });
  });
  if (
    new Set(entries.map((e) => JSON.stringify([e.source, e.externalId])))
      .size !== entries.length
  )
    throw new Error("CSV contains duplicate source identities.");
  return financePreviewInput.parse({
    format: "harbor-finance-preview",
    schemaVersion: 1,
    status: "complete",
    gaps: [
      "CSV coverage is the supplied rows only. Declare period coverage separately after reconciliation.",
    ],
    entries,
  });
}
export function financeToCsv(entries: Entry[]) {
  const cell = (s: unknown) => {
    const v = String(s ?? "");
    return '"' + v.replaceAll('"', '""') + '"';
  };
  return (
    financeCsvColumns.join(",") +
    "\n" +
    entries
      .map((e) => financeCsvColumns.map((k) => cell(e[k])).join(","))
      .join("\n") +
    "\n"
  );
}
