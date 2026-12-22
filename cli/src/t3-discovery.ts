import { readFile, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { z } from "zod";
import type { DiscoveryPreview } from "./session-contract.js";

const rowInput = z.object({
  reference: z.string().min(1).max(2000),
  title: z.string().nullable(),
  recordedDirectory: z.string().min(1).max(2000).refine(isAbsolute),
  createdAt: z.iso.datetime(),
  lastUsedAt: z.iso.datetime(),
  archivedAt: z.iso.datetime().nullable(),
});

/** Read only metadata columns from the verified T3 Code 0.1.7 projection. */
export async function discoverT3Code(
  preview: DiscoveryPreview,
  requestedProfile?: string,
): Promise<DiscoveryPreview> {
  const profile = resolve(
    requestedProfile ?? join(homedir(), ".t3", "userdata"),
  );
  preview.providerProfile = await realpath(profile).catch(() => profile);
  preview.providerVersion = "statev2";
  preview.coverage.sources = ["T3 Code local thread metadata"];
  preview.coverage.gaps = [
    "Only this local T3 Code profile is covered. Child agents, deleted threads, other machines and provider transcripts are excluded. Settled threads remain included.",
  ];
  const path = join(preview.providerProfile, "statev2.sqlite");
  try {
    if (!(await stat(path)).isFile()) throw new Error("Missing index.");
  } catch {
    preview.coverage.status = "unavailable";
    preview.coverage.gaps.push(
      "No existing T3 Code statev2.sqlite index at this profile. Use --profile /absolute/t3/userdata on the source machine.",
    );
    return preview;
  }
  const version = await readFile(
    join(profile, "desktop-last-started-version"),
    "utf8",
  ).catch(() => "");
  if (version.trim()) preview.providerVersion = version.trim().slice(0, 100);
  // Dynamic import keeps other providers usable on Node versions without SQLite.
  let database: import("node:sqlite").DatabaseSync | undefined;
  try {
    const { DatabaseSync } = await import("node:sqlite");
    database = new DatabaseSync(path, { readOnly: true });
    database.exec("PRAGMA busy_timeout = 3000; BEGIN");
    // Extract only directory/lineage scalars, never load message or payload objects.
    const query = database.prepare(`
      SELECT t.thread_id AS reference, t.title,
        COALESCE(json_extract(t.payload_json, '$.worktreePath'), p.workspace_root) AS recordedDirectory,
        t.created_at AS createdAt, t.updated_at AS lastUsedAt, t.archived_at AS archivedAt
      FROM orchestration_v2_projection_threads t
      JOIN projection_projects p ON p.project_id = t.project_id
      WHERE t.deleted_at IS NULL AND p.deleted_at IS NULL
        AND (? = 1 OR t.archived_at IS NULL)
        AND COALESCE(json_extract(t.payload_json, '$.lineage.relationshipToParent'), '') != 'subagent'
        AND NOT EXISTS (SELECT 1 FROM orchestration_v2_projection_subagents s WHERE s.child_thread_id = t.thread_id)
      ORDER BY t.thread_id LIMIT 100 OFFSET ?
    `);
    for (let offset = 0; offset < 100000; offset += 100) {
      const rows = query.all(preview.includeArchived ? 1 : 0, offset);
      preview.coverage.pages++;
      for (const value of rows) {
        const row = rowInput.parse(value);
        preview.coverage.scanned++;
        const directory = resolve(row.recordedDirectory);
        const target = resolve(preview.workingCopy.path);
        if (
          directory !== target &&
          !(
            preview.includeDescendants &&
            directory.startsWith(target.replace(/\/$/, "") + "/")
          )
        )
          continue;
        preview.sessions.push({
          reference: row.reference,
          title: (row.title ?? "").slice(0, 300),
          recordedDirectory: row.recordedDirectory,
          createdAt: row.createdAt,
          lastUsedAt: row.lastUsedAt,
          source: "unknown",
          archived: row.archivedAt !== null,
        });
      }
      if (rows.length < 100) {
        preview.coverage.status = "complete";
        return preview;
      }
    }
    preview.coverage.status = "incomplete";
    preview.coverage.gaps.push(
      "T3 Code scan reached its 100,000-thread limit.",
    );
  } catch {
    preview.coverage.status = preview.coverage.pages
      ? "incomplete"
      : "unsupported";
    preview.coverage.gaps.push(
      "T3 Code metadata could not be read with the verified statev2 schema. Known matches are retained; no provider data was changed.",
    );
  } finally {
    database?.close();
  }
  return preview;
}
