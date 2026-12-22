import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CatalogIcon } from "../components/ProjectIcon";
import {
  commonIcons,
  loadIconCatalog,
  loadSymbolGeometry,
} from "../lib/icon-catalog";

test("every pinned Tabler identity has bundled geometry and common icons render without requests", () => {
  const catalog = JSON.parse(
    readFileSync("public/icons/catalog.json", "utf8"),
  ) as { id: string }[];
  const symbols = JSON.parse(readFileSync("public/icons/tabler.json", "utf8"));
  assert.deepEqual(
    Object.keys(symbols).sort(),
    catalog
      .map((e) => e.id)
      .filter((id) => id.startsWith("tabler:"))
      .sort(),
  );
  for (const entry of commonIcons) {
    const markup = renderToStaticMarkup(
      createElement(CatalogIcon, { id: entry.id }),
    );
    assert.match(markup, /<svg/);
    assert.match(markup, /<path/);
    assert.doesNotMatch(markup, /<img|mask|\/icons\//);
  }
  for (const id of ["tabler:unknown-future-icon", "invalid", "devicon:react"]) {
    const markup = renderToStaticMarkup(createElement(CatalogIcon, { id }));
    assert.match(markup, /folder placeholder/);
    assert.match(markup, /<svg/);
  }
});

test("catalog and geometry requests deduplicate, cache success, and retry failures", async () => {
  const original = globalThis.fetch;
  const calls: string[] = [];
  let fail = true;
  globalThis.fetch = async (input) => {
    calls.push(String(input));
    if (fail) return new Response("Unavailable", { status: 503 });
    return Response.json(
      String(input).endsWith("catalog.json")
        ? commonIcons
        : { "tabler:book": "<path/>" },
    );
  };
  try {
    const first = loadIconCatalog();
    assert.equal(first, loadIconCatalog());
    await assert.rejects(first, /Could not load icons/);
    fail = false;
    await loadIconCatalog();
    await loadIconCatalog();
    const geometry = loadSymbolGeometry();
    assert.equal(geometry, loadSymbolGeometry());
    assert.deepEqual(await geometry, { "tabler:book": "<path/>" });
    await loadSymbolGeometry();
    assert.deepEqual(calls, [
      "/icons/catalog.json",
      "/icons/catalog.json",
      "/icons/tabler.json",
    ]);
  } finally {
    globalThis.fetch = original;
  }
});
