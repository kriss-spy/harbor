import { createHash, randomUUID } from "node:crypto";
import { open, readFile, rename, unlink } from "node:fs/promises";
import { resolve } from "node:path";
import { z } from "zod";
import { discover } from "./discovery.js";
import {
  discoveryPreviewInput,
  sessionImportInput,
  sessionImportResultInput,
  sessionImportBytes,
  sessionImportLimit,
  type DiscoveryPreview,
  type SessionImportInput,
  type SessionImportResult,
} from "./session-contract.js";

export class ApiFailure extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export type RequestApi = (
  path: string,
  method?: string,
  data?: unknown,
  key?: string,
) => Promise<unknown>;
export function planBatches(
  preview: DiscoveryPreview,
  sessions: DiscoveryPreview["sessions"],
  version: number,
) {
  const base = {
    version,
    ...(preview.folderLinkId ? { folderLinkId: preview.folderLinkId } : {}),
    locationId: preview.location.id,
    workingCopyId: preview.workingCopy.id,
    workingCopyPath: preview.workingCopy.path,
    platform: preview.platform,
    provider: preview.provider,
    providerProfile: preview.providerProfile,
    providerVersion: preview.providerVersion,
    scannedAt: preview.scannedAt,
  };
  const batches: SessionImportInput[] = [];
  let current: DiscoveryPreview["sessions"] = [];
  for (const session of sessions) {
    const candidate = [...current, session];
    // Reserve room for the version returned by earlier batches.
    if (
      candidate.length > sessionImportLimit ||
      Buffer.byteLength(
        JSON.stringify({
          ...base,
          version: Number.MAX_SAFE_INTEGER,
          sessions: candidate,
        }),
      ) > sessionImportBytes
    ) {
      if (!current.length)
        throw new Error("One session exceeds the server batch size limit.");
      batches.push(sessionImportInput.parse({ ...base, sessions: current }));
      current = [session];
    } else current = candidate;
  }
  if (current.length)
    batches.push(sessionImportInput.parse({ ...base, sessions: current }));
  return batches;
}

const progressInput = z
  .object({
    schemaVersion: z.literal(1),
    fingerprint: z.string(),
    batches: z.array(
      z
        .object({
          key: z.string(),
          body: sessionImportInput,
          result: sessionImportResultInput.optional(),
        })
        .strict(),
    ),
  })
  .strict();
type Progress = z.infer<typeof progressInput>;
async function saveProgress(path: string, progress: Progress) {
  const temporary = path + "." + randomUUID() + ".tmp";
  const file = await open(temporary, "wx", 0o600);
  try {
    await file.writeFile(JSON.stringify(progress, null, 2));
    await file.sync();
  } finally {
    await file.close();
  }
  await rename(temporary, path);
}

export async function importPreview(
  options: {
    projectId: string;
    preview: DiscoveryPreview;
    ids?: string[];
    all: boolean;
    version: number;
    key: string;
    progressPath: string;
    server: string;
  },
  api: RequestApi,
) {
  const { preview } = options;
  if (preview.projectId !== options.projectId)
    throw new Error("Preview belongs to another project.");
  if (options.all === !!options.ids)
    throw new Error("Choose exactly one of --all or --ids ID1,ID2.");
  if (!Number.isSafeInteger(options.version) || options.version < 1)
    throw new Error("Supply the current parent --version explicitly.");
  if (!options.key.trim() || options.key.length > 160)
    throw new Error(
      "Supply a stable --key of 1–160 characters; reuse it when resuming.",
    );
  if (!["complete", "incomplete"].includes(preview.coverage.status))
    throw new Error(
      "This preview has no importable scan. Resolve the provider limitation and rerun discovery.",
    );
  for (const gap of preview.coverage.gaps) console.error("Coverage: " + gap);
  if (preview.coverage.status === "incomplete")
    console.error("Incomplete scan: importing known matches only.");
  const wanted = options.ids ? new Set(options.ids) : null;
  if (
    wanted &&
    (!wanted.size ||
      [...wanted].some(
        (id) => !preview.sessions.some((s) => s.reference === id),
      ))
  )
    throw new Error("Every selected ID must exist in the preview.");
  const sessions = preview.sessions.filter(
    (s) => !wanted || wanted.has(s.reference),
  );
  const batches = planBatches(preview, sessions, options.version);
  const health = (await api("health")) as {
    features?: { sessionImport?: { maxSessions?: number; maxBytes?: number } };
  };
  if (
    health.features?.sessionImport?.maxSessions !== sessionImportLimit ||
    health.features.sessionImport.maxBytes !== sessionImportBytes
  )
    throw new Error(
      "This server does not support this session-import contract. Deploy the additive beta server before using the new CLI; no references were written.",
    );
  const fingerprint = createHash("sha256")
    .update(
      JSON.stringify({
        server: options.server,
        projectId: options.projectId,
        key: options.key,
        batches,
      }),
    )
    .digest("hex");
  const path = resolve(options.progressPath);
  const lock = await open(path + ".lock", "wx", 0o600).catch(() => {
    throw new Error(
      "Import progress is locked by another process. If it stopped, remove the .lock file before resuming with the same command.",
    );
  });
  try {
    let progress: Progress;
    try {
      progress = progressInput.parse(JSON.parse(await readFile(path, "utf8")));
      if (progress.fingerprint !== fingerprint)
        throw new Error(
          "Progress file belongs to different input. Resume with the original preview, selection, version, key, and server.",
        );
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      progress = {
        schemaVersion: 1,
        fingerprint,
        batches: batches.map((body, index) => ({
          key: index === 0 ? options.key : options.key + ":" + (index + 1),
          body,
        })),
      };
      await saveProgress(path, progress);
    }
    // Validate saved requests against the original selection before trusting retry state.
    if (
      progress.batches.length !== batches.length ||
      progress.batches.some(
        (batch, index) =>
          batch.key !==
            (index === 0 ? options.key : options.key + ":" + (index + 1)) ||
          JSON.stringify({ ...batch.body, version: options.version }) !==
            JSON.stringify(batches[index]),
      )
    )
      throw new Error(
        "Import progress requests do not match the original preview.",
      );
    let version = options.version;
    for (let index = 0; index < progress.batches.length; index++) {
      const batch = progress.batches[index];
      if (batch.result) {
        version = batch.result.version;
        continue;
      }
      batch.body.version = version;
      // Persist the exact request and key before sending; an uncertain response replays it.
      await saveProgress(path, progress);
      try {
        batch.result = sessionImportResultInput.parse(
          await api(
            `projects/${encodeURIComponent(options.projectId)}/sessions/import`,
            "POST",
            batch.body,
            batch.key,
          ),
        );
      } catch (error) {
        const completed = progress.batches.filter((b) => b.result).length;
        console.error(
          `Import stopped: ${completed}/${progress.batches.length} batches completed; ${progress.batches.length - completed} pending. Progress: ${path}`,
        );
        if (error instanceof ApiFailure && error.status === 409)
          console.error(
            "Conflict: reload and deliberately reconcile. No newer project version was guessed.",
          );
        throw error;
      }
      version = batch.result.version;
      await saveProgress(path, progress);
    }
    const results = progress.batches.map((b) => b.result!);
    return {
      imported: results.reduce((n, r) => n + r.imported, 0),
      skipped: results.reduce((n, r) => n + r.skipped, 0),
      importedIds: results.flatMap((r) => r.importedIds),
      skippedIds: results.flatMap((r) => r.skippedIds),
      reconciliation: results.flatMap((r) => r.reconciliation),
      version,
      completedBatches: results.length,
      pendingBatches: 0,
      progressPath: path,
    };
  } finally {
    await lock.close();
    await unlink(path + ".lock");
  }
}

export async function sessionCommand(
  args: string[],
  api: RequestApi,
  server: string,
) {
  const has = (name: string) => args.includes(name);
  const opt = (name: string) => {
    const index = args.indexOf(name);
    return index < 0 ? undefined : args[index + 1];
  };
  const [, command, projectId] = args;
  if (!projectId || projectId.startsWith("--"))
    throw new Error("Supply an existing project ID.");
  if (command === "discover") {
    const copyId = opt("--copy"),
      provider = opt("--provider") ?? "Codex";
    if (!copyId || !["Codex", "OpenCode", "T3 Code"].includes(provider))
      throw new Error(
        'Supply --copy COPY_ID and --provider Codex, OpenCode, or "T3 Code".',
      );
    const context = (await api(
      `projects/${encodeURIComponent(projectId)}/context`,
    )) as {
      version: number;
      workingCopies: Array<{ id: string; path: string; locationId: string }>;
      developmentLocations: Array<{ id: string; name: string }>;
    };
    const copy = context.workingCopies.find((w) => w.id === copyId);
    const location = context.developmentLocations.find(
      (l) => l.id === copy?.locationId,
    );
    if (!copy || !location)
      throw new Error(
        "Select a saved working copy and development location from this project.",
      );
    const preview = discoveryPreviewInput.parse(
      await discover(
        {
          projectId,
          projectVersion: context.version,
          location: { id: location.id, name: location.name },
          workingCopy: { id: copy.id, path: copy.path },
        },
        {
          provider: provider as "Codex" | "OpenCode" | "T3 Code",
          profile: opt("--profile"),
          includeArchived: has("--include-archived"),
        },
      ),
    );
    console.error(
      `Target: ${location.name}: ${copy.path}\nProvider: ${provider}; profile: ${preview.providerProfile}\nCoverage: ${preview.coverage.status}; ${preview.sessions.length} matching sessions`,
    );
    for (const gap of preview.coverage.gaps) console.error("Coverage: " + gap);
    console.log(JSON.stringify(preview, null, has("--json") ? 0 : 2));
    return preview.coverage.status === "complete" ? 0 : 2;
  }
  const from = opt("--from"),
    key = opt("--key"),
    version = opt("--version");
  if (!from || !key || !version)
    throw new Error(
      "Supply --from preview.json, --version VERSION, --key RETRY_KEY, and --all or --ids.",
    );
  const preview = discoveryPreviewInput.parse(
    JSON.parse(await readFile(from, "utf8")),
  );
  const suffix = createHash("sha256").update(key).digest("hex").slice(0, 16);
  const result = await importPreview(
    {
      projectId,
      preview,
      all: has("--all"),
      ids: has("--ids")
        ? (opt("--ids") ?? "").split(",").filter(Boolean)
        : undefined,
      key,
      version: Number(version),
      progressPath: opt("--progress") ?? from + ".import-" + suffix + ".json",
      server,
    },
    api,
  );
  console.log(JSON.stringify(result, null, has("--json") ? 0 : 2));
  return 0;
}
