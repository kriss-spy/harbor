// Build trusted Tabler geometry separately from the searchable catalog.
import { readFileSync, writeFileSync } from "node:fs";
const catalog = JSON.parse(readFileSync("public/icons/catalog.json", "utf8"));
const common = [
  "folder",
  "rocket",
  "browser",
  "terminal",
  "device-desktop",
  "puzzle",
  "device-gamepad-2",
  "brain",
  "books",
  "bulb",
  "code",
  "world",
  "database",
  "tools",
  "heart",
  "music",
];
const symbols = Object.fromEntries(
  catalog
    .filter((e) => e.id.startsWith("tabler:"))
    .map((e) => {
      const svg = readFileSync(
        `public/icons/tabler/${e.id.split(":")[1]}.svg`,
        "utf8",
      );
      const body = svg
        .replace(/^[\s\S]*?<svg\b[^>]*>/, "")
        .replace(/<\/svg>\s*$/, "")
        .replace(/\s+/g, " ")
        .trim();
      if (/<(?:script|foreignObject)|\bon\w+=|(?:href|url\()/i.test(body))
        throw Error(`Unsafe SVG: ${e.id}`);
      return [e.id, body];
    }),
);
writeFileSync(
  "lib/icons/common.json",
  JSON.stringify(
    common.map((name) => {
      const entry = catalog.find((e) => e.id === `tabler:${name}`);
      return { ...entry, body: symbols[entry.id] };
    }),
  ),
);
writeFileSync("public/icons/tabler.json", JSON.stringify(symbols));
