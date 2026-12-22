import { mkdir, writeFile, lstat, realpath } from "node:fs/promises";
import { join, isAbsolute } from "node:path";
import type { RequestApi } from "./session-commands.js";
export function projectNote(p: any) {
  const text = (s: unknown) => String(s ?? "");
  const lines = [
    "---",
    "harbor_id: " + JSON.stringify(p.id),
    "harbor_version: " + p.version,
    "lifecycle: " + JSON.stringify(p.manualIntent ?? "Computed"),
    "updated: " + JSON.stringify(p.updatedAt),
    "---",
    "",
    "# " + text(p.name).replaceAll("\n", " "),
    "",
    text(p.description),
    "",
    "## References",
  ];
  for (const r of p.repositories ?? [])
    lines.push("- " + r.fullName + " — " + r.url);
  for (const r of p.resources ?? []) lines.push("- " + r.name + " — " + r.url);
  lines.push("", "## Development");
  for (const c of p.workingCopies ?? [])
    lines.push("- " + c.locationId + ": " + c.path);
  lines.push("", "## Session references");
  for (const s of p.sessions ?? [])
    lines.push(
      "- " + s.provider + ": " + s.reference + (s.title ? " — " + s.title : ""),
    );
  lines.push("", "## Custom properties");
  for (const [id, value] of Object.entries(p.properties ?? {}))
    lines.push("- " + id + ": " + JSON.stringify(value));
  lines.push(
    "",
    "Exported from Harbor. Re-exporting replaces this generated note only when explicitly requested.",
    "",
  );
  return lines.join("\n");
}
export async function obsidianCommand(args: string[], api: RequestApi) {
  const index = args.indexOf("--directory"),
    dir = args[index + 1];
  if (args[1] !== "export" || index < 0 || !dir || !isAbsolute(dir))
    throw new Error(
      "Use obsidian export --directory /absolute/vault/Harbor [--replace].",
    );
  await mkdir(dir, { recursive: true });
  const root = await realpath(dir);
  const registry = (await api("registry")) as { projects: any[] };
  let written = 0,
    skipped = 0;
  for (const p of registry.projects) {
    if (p.trashedAt) continue;
    if (!/^[a-zA-Z0-9_-]+$/.test(p.id))
      throw new Error("Unsupported project identity for a filename.");
    const path = join(root, "Harbor-" + p.id + ".md");
    const old = await lstat(path).catch((e) => {
      if (e.code !== "ENOENT") throw e;
      return null;
    });
    if (old?.isSymbolicLink() || (old && !old.isFile()))
      throw new Error("Export target is not a regular file.");
    if (old && !args.includes("--replace")) {
      skipped++;
      continue;
    }
    await writeFile(path, projectNote(p), {
      flag: old ? "w" : "wx",
      mode: 0o600,
    });
    written++;
  }
  console.log(JSON.stringify({ written, skipped, directory: root }, null, 2));
  return 0;
}
