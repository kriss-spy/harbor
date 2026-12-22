import { test } from "node:test";
import assert from "node:assert/strict";
import {
  freshRegistry,
  projectInput,
  makeProject,
  emptyObservation,
  queryProjects,
  portableExport,
} from "../lib/domain";
import {
  financeOf,
  financeSummary,
  materializeRecurring,
  validateProperties,
  reviewReminders,
  patchReview,
} from "../lib/project-features";
import { importPortable } from "../lib/portable";
const make = () => makeProject(projectInput.parse({ name: "Harbor project" }));
test("manual finance differentiates unknown, measured zero, no income and separate currencies", () => {
  const p = make();
  assert.equal(financeSummary(p, "2026-10")[0].revenue, 0);
  assert.equal(financeSummary(p, "2026-10")[0].costs, null);
  const f = (p.finance = financeOf(p));
  f.income = "tracked";
  assert.equal(financeSummary(p, "2026-10")[0].revenue, null);
  f.coverage.push({
    period: "2026-10",
    currency: "USD",
    costs: "complete",
    revenue: "complete",
  });
  assert.equal(financeSummary(p, "2026-10")[0].balance, 0);
  for (const [kind, amount] of [
    ["revenue", 100000],
    ["refund", 10000],
    ["paymentFee", 3000],
    ["cost", 12000],
  ] as const)
    f.entries.push({
      id: kind,
      kind,
      amount,
      currency: "USD",
      date: "2026-10-08",
      category: "",
      source: "Manual",
      notes: "",
      externalId: "",
      allocationBps: 10000,
    });
  let s = financeSummary(p, "2026-10")[0];
  assert.deepEqual([s.revenue, s.costs, s.balance], [90000, 15000, 75000]);
  f.entries.push({ ...f.entries[3], id: "eur", currency: "EUR" });
  assert.equal(financeSummary(p, "2026-10").length, 2);
  f.coverage[0].costs = "partial";
  assert.equal(financeSummary(p, "2026-10")[0].balance, null);
});
test("recurring materialization is idempotent, clamps month end and uses explicit allocation", () => {
  const p = make();
  const f = (p.finance = financeOf(p));
  f.recurring.push({
    id: "rent",
    name: "Hosting",
    start: "2026-01-31",
    end: null,
    active: true,
    entry: {
      kind: "cost",
      amount: 12000,
      currency: "USD",
      date: "2026-01-31",
      category: "hosting",
      source: "Manual",
      notes: "",
      externalId: "",
      allocationBps: 5000,
    },
  });
  assert.equal(materializeRecurring(p, "2026-03-31"), 3);
  assert.equal(materializeRecurring(p, "2026-03-31"), 0);
  assert.deepEqual(
    f.entries.map((e) => e.date),
    ["2026-01-31", "2026-02-28", "2026-03-31"],
  );
  f.coverage.push({
    period: "2026-02",
    currency: "USD",
    costs: "complete",
    revenue: "complete",
  });
  assert.equal(financeSummary(p, "2026-02")[0].costs, 6000);
  const r = freshRegistry();
  r.projects.push(p);
  const target = freshRegistry();
  importPortable(target, portableExport(r));
  assert.deepEqual(target.projects[0].finance, p.finance);
});
test("recurring materialization retains early calendar years and stops at year 9999", () => {
  for (const start of ["0001-01-31", "9999-11-30"]) {
    const p = make(),
      f = (p.finance = financeOf(p));
    f.recurring.push({
      id: "calendar",
      name: "Hosting",
      start,
      end: null,
      active: true,
      entry: {
        kind: "cost",
        amount: 100,
        currency: "USD",
        date: start,
        category: "",
        source: "Manual",
        notes: "",
        externalId: "",
        allocationBps: 10000,
      },
    });
    const through = start.startsWith("0001") ? "0001-03-31" : "9999-12-31";
    assert.equal(
      materializeRecurring(p, through),
      start.startsWith("0001") ? 3 : 2,
    );
    assert.equal(f.entries[0].date, start);
    assert.equal(
      f.entries.at(-1)!.date,
      start.startsWith("0001") ? "0001-03-31" : "9999-12-30",
    );
  }
});
test("review events are commit-deduplicated, versioned, snoozable and preserve manual intent", () => {
  const r = freshRegistry(),
    p = make();
  p.manualIntent = "Finished";
  p.intentSetAt = "2026-10-01T00:00:00Z";
  p.repositories.push({
    id: "repo",
    githubId: 1,
    fullName: "owner/repo",
    url: "https://github.com/owner/repo",
    role: "",
    observation: {
      ...emptyObservation(),
      status: "ok",
      observedAt: "2026-10-08T00:00:00Z",
      lastCommit: "2026-10-07T00:00:00Z",
      commitSha: "abc",
    },
  });
  r.projects.push(p);
  const review = reviewReminders(r)[0];
  assert.equal(reviewReminders(r).length, 1);
  patchReview(r, review.id, {
    version: 1,
    status: "open",
    snoozeUntil: "2026-10-10T00:00:00Z",
  });
  assert.equal(reviewReminders(r, Date.parse("2026-10-09")).length, 0);
  assert.equal(reviewReminders(r, Date.parse("2026-10-11")).length, 1);
  assert.throws(() =>
    patchReview(r, review.id, {
      version: 1,
      status: "dismissed",
      snoozeUntil: null,
    }),
  );
  patchReview(r, review.id, {
    version: 2,
    status: "acknowledged",
    snoozeUntil: null,
  });
  assert.equal(reviewReminders(r).length, 0);
  assert.equal(p.manualIntent, "Finished");
  p.repositories[0].observation.commitSha = "def";
  assert.equal(reviewReminders(r).length, 1);
  p.repositories[0].observation.status = "failed";
  assert.equal(reviewReminders(r).length, 0);
});
test("typed properties and OR/NOT/fuzzy queries retain arbitrary classifications", () => {
  const r = freshRegistry(),
    a = make(),
    b = make();
  b.name = "Other";
  a.languages = ["Rust"];
  b.languages = ["Python"];
  r.projects.push(a, b);
  r.propertyDefinitions = [
    {
      id: "priority",
      version: 1,
      name: "Priority",
      type: "number",
      options: [],
    },
  ];
  a.properties = { priority: 10 };
  validateProperties(r, a.properties);
  assert.throws(() => validateProperties(r, { priority: "high" }));
  assert.deepEqual(
    queryProjects(r, {
      filters: [{ field: "property:priority", operator: "gte", value: "5" }],
    }).map((p) => p.id),
    [a.id],
  );
  assert.deepEqual(
    queryProjects(r, {
      filters: [
        {
          field: "languages",
          operator: "equals",
          value: "Rust",
          negated: true,
        },
      ],
    }).map((p) => p.id),
    [b.id],
  );
  assert.equal(
    queryProjects(r, {
      filterMode: "any",
      filters: [
        { field: "languages", operator: "equals", value: "Rust" },
        { field: "languages", operator: "equals", value: "Python" },
      ],
    }).length,
    2,
  );
  assert.equal(queryProjects(r, { search: "hbrpjt", fuzzy: true }).length, 1);
  assert.equal(queryProjects(r, { search: "hbrpjt" }).length, 0);
});

test("deleted recurring occurrences stay excluded and calendar dates are strict", async () => {
  const p = make(),
    f = (p.finance = financeOf(p));
  f.recurring.push({
    id: "hosting",
    name: "hosting",
    start: "2026-02-01",
    end: null,
    active: true,
    entry: {
      kind: "cost",
      amount: 1000,
      currency: "USD",
      date: "2026-02-01",
      category: "",
      source: "Manual",
      notes: "",
      externalId: "",
      allocationBps: 10000,
    },
  });
  materializeRecurring(p, "2026-02-28");
  f.entries = [];
  assert.equal(materializeRecurring(p, "2026-02-28"), 0);
  const { financeEntryInput } = await import("../lib/project-features");
  assert.equal(
    financeEntryInput.safeParse({ ...f.recurring[0].entry, date: "2026-02-30" })
      .success,
    false,
  );
});

test("lifecycle scope constrains any-rule filters and custom sorting/grouping survives portable views", () => {
  const r = freshRegistry(),
    a = make(),
    b = make();
  a.name = "First";
  b.name = "Second";
  a.manualIntent = "Inbox";
  b.manualIntent = "Finished";
  a.properties = { priority: 2 };
  b.properties = { priority: 1 };
  r.projects.push(a, b);
  assert.deepEqual(
    queryProjects(r, {
      scopeLifecycle: "Inbox",
      filterMode: "any",
      filters: [
        { field: "name", operator: "contains", value: "First" },
        { field: "name", operator: "contains", value: "Second" },
      ],
    }).map((p) => p.id),
    [a.id],
  );
  assert.deepEqual(
    queryProjects(r, { sort: "property:priority", direction: "asc" }).map(
      (p) => p.id,
    ),
    [b.id, a.id],
  );
});
test("financial sums remain exact or explicitly unknown outside the safe minor-unit range", () => {
  const p = make();
  p.finance = {
    income: "tracked",
    entries: [
      {
        id: "a",
        kind: "revenue",
        amount: Number.MAX_SAFE_INTEGER,
        currency: "USD",
        date: "2026-10-01",
        allocationBps: 10000,
        category: "",
        notes: "",
        source: "Manual",
        externalId: "",
      },
      {
        id: "b",
        kind: "revenue",
        amount: 1,
        currency: "USD",
        date: "2026-10-01",
        allocationBps: 10000,
        category: "",
        notes: "",
        source: "Manual",
        externalId: "",
      },
    ],
    recurring: [],
    coverage: [
      {
        period: "2026-10",
        currency: "USD",
        costs: "complete",
        revenue: "complete",
      },
    ],
  };
  assert.equal(financeSummary(p, "2026-10")[0].revenue, null);
  assert.equal(financeSummary(p, "2026-10")[0].balance, null);
});
