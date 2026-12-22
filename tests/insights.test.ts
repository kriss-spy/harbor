import { test } from "node:test";
import assert from "node:assert/strict";
import { dailySeries, snapshotSeries } from "../lib/insights";

test("download trends require all sources, including reported zeroes", () => {
  const { points, rows } = dailySeries(
    [
      [
        { date: "2026-12-30", count: 8 },
        { date: "2026-12-31", count: 0 },
      ],
      [{ date: "2026-12-31", count: 3 }],
    ],
    2,
    false,
    new Date("2027-01-01T23:59Z"),
  );
  assert.deepEqual(points, [
    { date: "2026-12-30", count: null },
    { date: "2026-12-31", count: 3 },
  ]);
  assert.equal(rows[0].total, 8);
  assert.equal(rows[1].coverage, 1);
});
test("current project dates include today in UTC", () => {
  assert.equal(
    dailySeries([], 7, true, new Date("2027-01-01T01:00+08:00")).points.at(-1)
      ?.date,
    "2026-12-31",
  );
});
test("snapshot charts keep gaps and counter corrections without summing totals", () => {
  const history = [
    { at: "2026-12-28T00:00Z", total: 10 },
    { at: "2026-12-29T02:00Z", total: 12 },
    { at: "2026-12-30T02:00Z", total: null },
    { at: "2026-12-31T02:00Z", total: 11 },
  ];
  const now = new Date("2026-12-31T12:00Z");
  const { points, change } = snapshotSeries(history, 3, now);
  assert.deepEqual(
    points.map((p) => p.count),
    [12, null, 11],
  );
  assert.equal(change, -1);
  assert.equal(snapshotSeries(history, 2, now).change, null);
});
