import { test } from "node:test";
import assert from "node:assert/strict";
import {
  readLayout,
  previousCardFields,
} from "../components/usePortfolioLayout";
import { viewInput } from "../lib/domain";
import { detectResourceLink } from "../lib/resources";
import { weekChange } from "../components/PortfolioPages";

test("Board defaults to name only and only migrates the v1 automatic field set", () => {
  const old = JSON.stringify({
    layout: "board",
    cardFields: previousCardFields,
    columns: ["languages", "issues"],
  });
  const migrated = readLayout(old, true);
  assert.equal(migrated.migrated, true);
  assert.deepEqual(migrated.initial.cardFields, []);
  assert.deepEqual(migrated.initial.columns, ["languages", "issues"]);
  assert.equal(migrated.initial.layout, "board");
  assert.deepEqual(
    readLayout(old, false).initial.cardFields,
    previousCardFields,
  );
  assert.deepEqual(readLayout(null, false).initial.cardFields, []);
  assert.deepEqual(viewInput.parse({ name: "Default" }).cardFields, []);
  for (const cardFields of [[], ["issues"], ["languages", "projectType"]]) {
    assert.deepEqual(
      readLayout(JSON.stringify({ cardFields }), true).initial.cardFields,
      cardFields,
    );
    assert.deepEqual(
      viewInput.parse({ name: "Saved", cardFields }).cardFields,
      cardFields,
    );
  }
});

test("Bilibili playback only forwards a canonical video ID and valid multipart number", () => {
  const embed = (url: string) => detectResourceLink(url)?.preview?.url;
  assert.equal(
    embed(
      "https://www.bilibili.com/video/BV1xx411c7mD/?p=2&autoplay=1&redirect=foo",
    ),
    "https://player.bilibili.com/player.html?bvid=BV1xx411c7mD&p=2&autoplay=0",
  );
  assert.equal(
    embed("https://m.bilibili.com/video/av42?p=-1"),
    "https://player.bilibili.com/player.html?aid=42&autoplay=0",
  );
  for (const link of [
    "https://b23.tv/short",
    "https://www.bilibili.com/video/BV1invalid",
    "https://bilibili.com/video/av1/path",
    "https://bilibili.com.invalid/video/av42",
    "https://notbilibili.com/video/av42",
    "https://evil@bilibili.com/video/av42",
  ])
    assert.equal(embed(link), undefined);
});

test("Weekly changes exclude the partial UTC week, preserve zeroes and leave missing observations unknown", () => {
  const today = new Date("2026-12-23T00:15:00Z");
  const days = Array.from({ length: 15 }, (_, i) => ({
    date: new Date(Date.UTC(2026, 11, 7 + i)).toISOString().slice(0, 10),
    count: i === 14 ? 1000 : i < 7 ? 0 : 3,
  }));
  assert.equal(weekChange(days, today), 21);
  assert.equal(weekChange(days.slice(1), today), null);
  assert.equal(
    weekChange(
      days.map((d) => ({ ...d, count: 5 })),
      today,
    ),
    0,
  );
});
