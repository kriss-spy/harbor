import { test } from "node:test";
import assert from "node:assert/strict";
import { dailySeries } from "../lib/insights";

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
