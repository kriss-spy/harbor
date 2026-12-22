import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { financeFromCsv, financeToCsv } from "./dist/finance-contract.js";
import {
  stripeEntries,
  stripePreview,
  awsEntries,
  decimalMinor,
  importFinance,
} from "./dist/finance.js";
const tx = (id, type, amount, fee = 0, extra = {}) => ({
  id,
  type,
  amount,
  fee,
  currency: "usd",
  created: Date.parse("2026-09-10T00:00:00Z") / 1000,
  status: "available",
  ...extra,
});
test("CSV source and external IDs remain distinct when either contains colons", () => {
  const csv =
    "externalId,kind,amount,currency,date,category,source,allocationBps,notes\nc,cost,100,USD,2026-10-01,,a:b,10000,\nb:c,cost,200,USD,2026-10-01,,a,10000,\n";
  assert.equal(financeFromCsv(csv).entries.length, 2);
});
const options = {
  account: "acct_test",
  period: "2026-09",
  allocationBps: 10000,
  noSalesTax: true,
  tax: {},
  observedAt: "2026-10-08T00:00:00Z",
};
test("Stripe payments, refunds, fee credits and dispute reversals reconcile without payouts, duplicates or tax", () => {
  const p = stripeEntries(
    [
      tx("charge", "charge", 100000, 3000),
      tx("refund", "refund", -10000),
      tx("payout", "payout", -87000),
      tx("charge", "charge", 100000, 3000),
    ],
    options,
  );
  assert.equal(p.entries.length, 3);
  const total = p.entries.reduce(
    (s, e) =>
      s +
      (e.kind === "revenue" ? e.amount : e.kind === "refund" ? -e.amount : 0),
    0,
  );
  assert.equal(total, 90000);
  assert.equal(p.entries.find((e) => e.kind === "paymentFee").amount, 3000);
  const d = stripeEntries(
    [
      tx("dispute", "adjustment", -2000, 1500, {
        reporting_category: "dispute",
      }),
      tx("reverse", "adjustment", 2000, -1500, {
        reporting_category: "dispute_reversal",
      }),
    ],
    options,
  );
  assert.deepEqual(
    d.entries.map((e) => [e.kind, e.amount]),
    [
      ["refund", 2000],
      ["paymentFee", 1500],
      ["revenue", 2000],
      ["costCredit", 1500],
    ],
  );
  const taxes = stripeEntries(
    [tx("tax", "charge", 11000, 300), tx("tax-refund", "refund", -1100)],
    { ...options, noSalesTax: false, tax: { tax: 1000, "tax-refund": 100 } },
  );
  assert.deepEqual(
    taxes.entries.map((e) => e.amount),
    [10000, 300, 1000],
  );
  assert.equal(
    stripeEntries([tx("missing", "charge", 11000)], {
      ...options,
      noSalesTax: false,
    }).status,
    "incomplete",
  );
  assert.equal(
    stripeEntries(
      [
        tx("pending", "payment", 100, { status: "pending" }),
        tx("unknown", "adjustment", 1),
      ],
      options,
    ).entries.length,
    0,
  );
  assert.equal(
    stripeEntries([tx("isk", "charge", 500, 0, { currency: "isk" })], options)
      .entries[0].amount,
    5,
  );
});
test("Stripe verifies account identity, reads only fixed endpoints and paginates", async () => {
  const urls = [];
  let pages = 0;
  const request = async (url, init) => {
    urls.push(String(url));
    assert.equal(init.redirect, "error");
    assert.equal(init.method, undefined);
    if (String(url).endsWith("/account"))
      return Response.json({ id: "acct_test" });
    pages++;
    return Response.json({
      data: [tx("p" + pages, "charge", 100)],
      has_more: pages === 1,
    });
  };
  const p = await stripePreview(
    { ...options, token: "rk_live_fixture" },
    request,
  );
  assert.equal(p.entries.length, 2);
  assert.equal(new URL(urls[2]).searchParams.get("starting_after"), "p1");
  await assert.rejects(
    stripePreview(
      { ...options, account: "wrong", token: "rk_live_fixture" },
      request,
    ),
    /different account/,
  );
  await assert.rejects(
    stripePreview({ ...options, token: "rk_test_fixture" }, request),
    /Test data/,
  );
});
test("AWS decimal costs retain revisions, currency, allocation and credit identity", () => {
  const o = {
    period: "2026-09",
    account: "123456789012",
    tagKey: "project",
    tagValue: "Harbor",
    metric: "NetUnblendedCost",
    allocationBps: 5000,
    observedAt: "2026-10-08T00:00:00Z",
  };
  const data = {
    ResultsByTime: [
      {
        TimePeriod: { Start: "2026-09-01", End: "2026-10-01" },
        Estimated: true,
        Groups: [
          {
            Keys: ["EC2", "Usage"],
            Metrics: { NetUnblendedCost: { Amount: "120.005", Unit: "USD" } },
          },
          {
            Keys: ["EC2", "Credit"],
            Metrics: { NetUnblendedCost: { Amount: "-1.20", Unit: "USD" } },
          },
        ],
      },
    ],
  };
  const p = awsEntries(data, o);
  assert.equal(p.status, "incomplete");
  assert.equal(p.entries[0].amount, 12001);
  assert.equal(p.entries[1].kind, "costCredit");
  assert.equal(p.entries[0].allocationBps, 5000);
  data.ResultsByTime[0].Groups[0].Metrics.NetUnblendedCost.Amount = "125";
  data.ResultsByTime[0].Estimated = false;
  const revised = awsEntries(data, o);
  assert.equal(p.entries[0].externalId, revised.entries[0].externalId);
  assert.equal(revised.entries[0].amount, 12500);
  assert.equal(revised.status, "complete");
  assert.equal(decimalMinor("100", "JPY"), 100);
});
test("CSV preserves quoted newlines and rejects ambiguous decimals and duplicate identities", () => {
  const entries = stripeEntries(
    [tx("charge", "charge", 100)],
    options,
  ).entries.map((e) => ({ ...e, notes: 'two lines\n"quoted", comma' }));
  const csv = financeToCsv(entries),
    p = financeFromCsv(csv);
  assert.equal(p.entries[0].notes, entries[0].notes);
  assert.equal(p.entries[0].amount, 100);
  assert.throws(
    () => financeFromCsv(csv.replace('"100"', '"1.00"')),
    /integer/,
  );
  assert.throws(
    () => financeFromCsv(csv + csv.split("\n").slice(1).join("\n")),
    /duplicate|columns|quote/,
  );
});
test("finance import persists uncertain request and resumes with identical body and key", async () => {
  const dir = await mkdtemp(join(tmpdir(), "harbor-finance-"));
  try {
    const p = stripeEntries([tx("a", "charge", 100)], options);
    let firstBody,
      firstKey,
      calls = 0;
    const api = async (path, method, body, key) => {
      calls++;
      if (calls === 1) {
        firstBody = structuredClone(body);
        firstKey = key;
        throw new Error("lost response");
      }
      assert.deepEqual(body, firstBody);
      assert.equal(key, firstKey);
      return { version: 4, imported: 1, updated: 0, skipped: 0 };
    };
    await assert.rejects(
      importFinance(
        p,
        "project",
        3,
        "retry",
        join(dir, "progress"),
        api,
        "https://harbor.test",
      ),
      /lost/,
    );
    const result = await importFinance(
      p,
      "project",
      3,
      "retry",
      join(dir, "progress"),
      api,
      "https://harbor.test",
    );
    assert.equal(result.imported, 1);
    assert.equal(result.version, 4);
    await assert.rejects(
      importFinance(
        p,
        "project",
        4,
        "retry",
        join(dir, "progress"),
        api,
        "https://harbor.test",
      ),
      /different input/,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
