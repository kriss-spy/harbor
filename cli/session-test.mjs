import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
  mkdir,
} from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  discover,
  codexMetadata,
  scanCodex,
  sameNativePath,
  scanOpenCode,
  openCodeMetadata,
} from "./dist/discovery.js";
import {
  discoveryPreviewInput,
  sessionImportBytes,
  sessionImportLimit,
} from "./dist/session-contract.js";
import {
  ApiFailure,
  importPreview,
  planBatches,
} from "./dist/session-commands.js";

const metadata = (id) => ({
  reference: id,
  title: "Saved name",
  recordedDirectory: "/owner/project",
  createdAt: "2026-01-01T00:00:00Z",
  lastUsedAt: "2026-01-02T00:00:00Z",
  source: "cli",
  archived: false,
});
const preview = (count = 1) => ({
  format: "harbor-session-preview",
  schemaVersion: 1,
  projectId: "project",
  projectVersion: 7,
  location: { id: "location", name: "Linux" },
  workingCopy: { id: "copy", path: "/owner/project" },
  platform: "linux",
  provider: "Codex",
  providerProfile: "/owner/.codex",
  providerVersion: "0.161.0",
  scannedAt: "2026-10-08T00:00:00Z",
  includeArchived: false,
  coverage: {
    status: "complete",
    sources: ["cli", "vscode", "exec", "appServer", "unknown"],
    pages: 1,
    scanned: count,
    gaps: [],
  },
  sessions: Array.from({ length: count }, (_, i) => metadata("id-" + i)),
});
const thread = (id, cwd = "/owner/project", source = "cli") => ({
  id,
  cwd,
  source,
  name: null,
  createdAt: 1767225600,
  updatedAt: 1767312000,
  preview: "secret prompt",
  turns: [{ messages: "secret transcript" }],
  model: "discard",
});

test("Codex adapter paginates all declared sources, exact paths and opt-in archives without retaining conversations", async () => {
  const p = preview(0);
  p.includeArchived = true;
  p.coverage.pages = 0;
  p.coverage.scanned = 0;
  const calls = [];
  await scanCodex(
    p,
    async (params) => {
      calls.push(params);
      assert.equal(params.useStateDbOnly, true);
      assert.deepEqual(params.sourceKinds, [
        "cli",
        "vscode",
        "exec",
        "appServer",
        "unknown",
      ]);
      assert.equal(params.cwd, undefined, "Scan the entire declared profile");
      if (params.archived)
        return {
          data: [thread("archived", "/owner/project", "appServer")],
          nextCursor: null,
        };
      if (params.cursor === null)
        return {
          data: [
            thread("one"),
            thread("subfolder", "/owner/project/subfolder"),
            thread("other-copy", "/owner/project-other"),
          ],
          nextCursor: "page-2",
        };
      return {
        data: [thread("two", "/owner/project/", "vscode"), thread("one")],
        nextCursor: null,
      };
    },
    3,
  );
  assert.equal(p.coverage.status, "complete");
  assert.equal(calls.length, 3);
  assert.deepEqual(
    p.sessions.map((s) => s.reference),
    ["one", "two", "archived"],
  );
  assert.equal(p.sessions[2].archived, true);
  assert.equal(
    p.sessions[0].title,
    "",
    "Never infer a title from a prompt preview",
  );
  assert.doesNotMatch(
    JSON.stringify(p),
    /secret|transcript|turns|messages|model/,
  );
  assert.equal(
    sameNativePath("/owner/project/../project", "/owner/project"),
    true,
  );
  assert.equal(sameNativePath("relative", "/owner/project"), false);
  assert.throws(() =>
    codexMetadata({ ...thread("bad"), updatedAt: "bad" }, false),
  );
  assert.throws(() =>
    discoveryPreviewInput.parse({
      ...p,
      sessions: [{ ...p.sessions[0], preview: "secret" }],
    }),
  );
});

test("empty, incomplete, failed and cyclic scans remain distinct", async () => {
  const empty = preview(0);
  empty.coverage.pages = 0;
  await scanCodex(empty, async () => ({ data: [], nextCursor: null }));
  assert.equal(empty.coverage.status, "complete");
  assert.equal(empty.sessions.length, 0);
  const failed = preview(0);
  failed.coverage.pages = 0;
  await scanCodex(failed, async () => {
    throw new Error("index unavailable");
  });
  assert.equal(failed.coverage.status, "failed");
  const incomplete = preview(0);
  incomplete.coverage.pages = 0;
  await scanCodex(incomplete, async ({ cursor }) => {
    if (cursor) throw new Error("lost page");
    return { data: [thread("known")], nextCursor: "page" };
  });
  assert.equal(incomplete.coverage.status, "incomplete");
  assert.equal(incomplete.sessions.length, 1);
  const cycle = preview(0);
  cycle.coverage.pages = 0;
  await scanCodex(cycle, async () => ({
    data: [thread("known")],
    nextCursor: "repeated",
  }));
  assert.equal(cycle.coverage.status, "incomplete");
  assert.equal(cycle.coverage.pages, 2);
});

test("large import resumes the exact uncertain batch and version, preserving local progress", async () => {
  const dir = await mkdtemp(join(tmpdir(), "harbor-import-"));
  const p = preview(205),
    path = join(dir, "progress.json");
  const options = {
    projectId: p.projectId,
    preview: p,
    all: true,
    version: 7,
    key: "stable",
    progressPath: path,
    server: "https://harbor.example",
  };
  const seen = new Map(),
    calls = [];
  let lost = false;
  const api = async (route, method, body, key) => {
    if (route === "health")
      return {
        features: {
          sessionImport: {
            maxSessions: sessionImportLimit,
            maxBytes: sessionImportBytes,
          },
        },
      };
    assert.equal(route, "projects/project/sessions/import");
    assert.equal(method, "POST");
    assert.ok(body.sessions.length <= 100);
    assert.ok(Buffer.byteLength(JSON.stringify(body)) <= sessionImportBytes);
    calls.push({ key, body: structuredClone(body) });
    const previous = seen.get(key);
    if (previous) {
      assert.deepEqual(body, previous.body);
      return previous.result;
    }
    const result = {
      imported: body.sessions.length,
      skipped: 0,
      importedIds: body.sessions.map((s) => s.reference),
      skippedIds: [],
      reconciliation: [],
      version: body.version + 1,
    };
    seen.set(key, { body: structuredClone(body), result });
    if (key === "stable:2" && !lost) {
      lost = true;
      throw new Error("uncertain response");
    }
    return result;
  };
  try {
    await assert.rejects(importPreview(options, api), /uncertain/);
    const progress = JSON.parse(await readFile(path, "utf8"));
    assert.equal(progress.batches[0].result.version, 8);
    assert.equal(progress.batches[1].body.version, 8);
    assert.equal(progress.batches[1].result, undefined);
    assert.equal((await stat(path)).mode & 0o777, 0o600);
    const result = await importPreview(options, api);
    assert.equal(result.imported, 205);
    assert.equal(result.completedBatches, 3);
    assert.equal(result.pendingBatches, 0);
    assert.equal(result.version, 10);
    assert.deepEqual(
      calls.map((c) => [c.key, c.body.version]),
      [
        ["stable", 7],
        ["stable:2", 8],
        ["stable:2", 8],
        ["stable:3", 9],
      ],
    );
    const rerun = await importPreview(options, api);
    assert.deepEqual(rerun, result);
    assert.equal(calls.length, 4);
    await assert.rejects(
      importPreview({ ...options, version: 8 }, api),
      /different input/,
    );
    await assert.rejects(
      importPreview({ ...options, all: false }, api),
      /exactly one/,
    );
    await assert.rejects(
      importPreview({ ...options, all: false, ids: ["missing"] }, api),
      /Every selected/,
    );
    await assert.rejects(
      importPreview(options, async () => ({ ok: true })),
      /does not support/,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("selection and genuine conflicts stop pending batches without guessing a version", async () => {
  const dir = await mkdtemp(join(tmpdir(), "harbor-conflict-"));
  try {
    const p = preview(205),
      options = {
        projectId: p.projectId,
        preview: p,
        all: true,
        version: 7,
        key: "conflict",
        progressPath: join(dir, "conflict.json"),
        server: "https://harbor.example",
      };
    let writes = 0;
    const api = async (route, method, body) => {
      if (route === "health")
        return {
          features: {
            sessionImport: {
              maxSessions: sessionImportLimit,
              maxBytes: sessionImportBytes,
            },
          },
        };
      if (++writes > 1) throw new ApiFailure(409, "Owner edited project");
      return {
        imported: body.sessions.length,
        skipped: 0,
        importedIds: body.sessions.map((s) => s.reference),
        skippedIds: [],
        reconciliation: [],
        version: 8,
      };
    };
    await assert.rejects(importPreview(options, api), /Owner edited/);
    assert.equal(writes, 2);
    const state = JSON.parse(await readFile(options.progressPath, "utf8"));
    assert.equal(state.batches.filter((b) => b.result).length, 1);
    assert.equal(state.batches[1].body.version, 8);
    assert.equal(state.batches[2].result, undefined);
    const selected = await importPreview(
      {
        ...options,
        key: "selection",
        progressPath: join(dir, "selected.json"),
        all: false,
        ids: ["id-2", "id-4"],
      },
      async (route, method, body) => {
        if (route === "health")
          return {
            features: {
              sessionImport: {
                maxSessions: sessionImportLimit,
                maxBytes: sessionImportBytes,
              },
            },
          };
        assert.deepEqual(
          body.sessions.map((s) => s.reference),
          ["id-2", "id-4"],
        );
        return {
          imported: 2,
          skipped: 0,
          importedIds: ["2", "4"],
          skippedIds: [],
          reconciliation: [],
          version: 8,
        };
      },
    );
    assert.equal(selected.imported, 2);
    assert.equal(planBatches(p, p.sessions, 7).length, 3);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("missing indexes and unsupported installed versions produce explicit previews", async () => {
  if (process.platform !== "linux") return;
  const dir = await mkdtemp(join(tmpdir(), "harbor-provider-"));
  const originalPath = process.env.PATH;
  try {
    const target = {
      projectId: "project",
      projectVersion: 1,
      location: { id: "local", name: "Local" },
      workingCopy: { id: "copy", path: dir },
    };
    const unavailable = await discover(target, {
      provider: "Codex",
      profile: join(dir, "missing"),
      includeArchived: false,
    });
    assert.equal(unavailable.coverage.status, "unavailable");
    assert.equal(unavailable.sessions.length, 0);
    const home = join(dir, "profile"),
      bin = join(dir, "bin");
    await mkdir(home);
    await mkdir(bin);
    await writeFile(join(home, "state_5.sqlite"), "");
    await writeFile(
      join(bin, "codex"),
      '#!/usr/bin/env node\nconsole.log(JSON.stringify({status:"running",cliVersion:"0.200.0",appServerVersion:"0.200.0"}));\n',
      { mode: 0o700 },
    );
    process.env.PATH = bin + ":" + originalPath;
    const unsupported = await discover(target, {
      provider: "Codex",
      profile: home,
      includeArchived: false,
    });
    assert.equal(unsupported.coverage.status, "unsupported");
    assert.equal(unsupported.providerVersion, "0.200.0");
    assert.equal(unsupported.coverage.pages, 0);
    assert.equal(unsupported.sessions.length, 0);
    assert.equal(discoveryPreviewInput.safeParse(unsupported).success, true);
    await writeFile(
      join(bin, "opencode"),
      '#!/usr/bin/env node\nconsole.log("opencode v2.0.22");\n',
      { mode: 0o700 },
    );
    const openCode = await discover(target, {
      provider: "OpenCode",
      includeArchived: false,
    });
    assert.equal(openCode.coverage.status, "unavailable");
    assert.match(openCode.coverage.gaps[0], /existing local service/);
    await writeFile(
      join(bin, "opencode"),
      '#!/usr/bin/env node\nconsole.log("opencode v2.0.23");\n',
      { mode: 0o700 },
    );
    const newer = await discover(target, {
      provider: "OpenCode",
      includeArchived: false,
    });
    assert.equal(newer.coverage.status, "unsupported");
  } finally {
    process.env.PATH = originalPath;
    await rm(dir, { recursive: true, force: true });
  }
});

test("OpenCode verified metadata paginates root sessions with directory boundaries and optional archive coverage", async () => {
  const p = preview(0);
  p.coverage.pages = 0;
  p.provider = "OpenCode";
  p.providerProfile = "/data/opencode";
  p.includeDescendants = true;
  const item = (id, directory, archived = false) => ({
    id: "ses_" + id,
    title: "Saved title",
    location: { directory },
    time: {
      created: 1000,
      updated: 2000,
      ...(archived ? { archived: 3000 } : {}),
    },
    model: { secret: "discard" },
    messages: ["never retain"],
  });
  let calls = 0;
  await scanOpenCode(p, async (params) => {
    assert.equal(params.parentID, "null");
    calls++;
    return calls === 1
      ? {
          data: [
            item("root", "/owner/project"),
            item("archive", "/owner/project/sub", true),
            item("other", "/owner/project-other"),
          ],
          cursor: { next: "next" },
        }
      : { data: [item("child", "/owner/project/sub")], cursor: { next: null } };
  });
  assert.equal(p.coverage.status, "complete");
  assert.equal(p.coverage.pages, 2);
  assert.deepEqual(
    p.sessions.map((s) => s.reference),
    ["ses_root", "ses_child"],
  );
  assert.ok(!JSON.stringify(p.sessions).includes("secret"));
  const archived = preview(0);
  archived.provider = "OpenCode";
  archived.includeArchived = true;
  await scanOpenCode(archived, async () => ({
    data: [item("archive", "/owner/project", true)],
    cursor: { next: null },
  }));
  assert.equal(archived.sessions[0].archived, true);
  assert.throws(
    () =>
      openCodeMetadata({
        id: "ses_bad",
        location: { directory: "relative" },
        time: { created: 0, updated: 0 },
      }),
    /Unsupported/,
  );
});

test("T3 Code discovery reads only metadata, matches worktrees, and excludes child/deleted threads", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const dir = await mkdtemp(join(tmpdir(), "harbor-t3-"));
  const work = join(dir, "project");
  await mkdir(work);
  const database = join(dir, "statev2.sqlite");
  const db = new DatabaseSync(database);
  db.exec(`
    CREATE TABLE projection_projects (project_id TEXT, workspace_root TEXT, deleted_at TEXT);
    CREATE TABLE orchestration_v2_projection_threads (thread_id TEXT, project_id TEXT, title TEXT, created_at TEXT, updated_at TEXT, archived_at TEXT, deleted_at TEXT, payload_json TEXT);
    CREATE TABLE orchestration_v2_projection_subagents (child_thread_id TEXT);
  `);
  db.prepare("INSERT INTO projection_projects VALUES (?, ?, NULL)").run(
    "p",
    work,
  );
  db.prepare("INSERT INTO projection_projects VALUES (?, ?, ?)").run(
    "deleted",
    work,
    "2026-01-01T00:00:00Z",
  );
  const insert = (
    id,
    path = null,
    archived = false,
    relationship = null,
    project = "p",
  ) =>
    db
      .prepare(
        "INSERT INTO orchestration_v2_projection_threads VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .run(
        id,
        project,
        "Saved thread",
        "2026-01-01T00:00:00Z",
        "2026-01-02T00:00:00Z",
        archived ? "2026-01-03T00:00:00Z" : null,
        id === "deleted" ? "2026-01-03T00:00:00Z" : null,
        JSON.stringify({
          worktreePath: path,
          lineage: { relationshipToParent: relationship },
          messages: ["secret transcript"],
          model: "discard",
        }),
      );
  insert("root");
  insert("worktree", work + "-worktree");
  insert("child-folder", work + "/sub");
  insert("archived", null, true);
  insert("subagent", null, false, "subagent");
  insert("child-agent");
  db.prepare(
    "INSERT INTO orchestration_v2_projection_subagents VALUES (?)",
  ).run("child-agent");
  insert("deleted");
  insert("deleted-project", null, false, null, "deleted");
  // Force pagination without retaining unrelated project folders.
  for (let i = 0; i < 102; i++) insert("other-" + i, work + "-other");
  db.close();
  const before = await readFile(database);
  const target = {
    projectId: "project",
    projectVersion: 1,
    location: { id: "loc", name: "Linux" },
    workingCopy: { id: "copy", path: work },
  };
  const options = { provider: "T3 Code", profile: dir, includeArchived: false };
  try {
    const exact = await discover(target, options);
    assert.equal(exact.coverage.status, "complete");
    assert.equal(exact.coverage.pages, 2);
    assert.deepEqual(
      exact.sessions.map((s) => s.reference),
      ["root"],
    );
    discoveryPreviewInput.parse(exact);
    assert.doesNotMatch(
      JSON.stringify(exact.sessions),
      /secret|messages|model/,
    );
    assert.equal(exact.sessions[0].recordedDirectory, work);
    const descendants = await discover(
      { ...target, includeDescendants: true },
      { ...options, includeArchived: true },
    );
    assert.deepEqual(
      descendants.sessions.map((s) => s.reference),
      ["archived", "child-folder", "root"],
    );
    assert.equal(descendants.sessions[0].archived, true);
    const worktree = await discover(
      { ...target, workingCopy: { id: "tree", path: work } },
      options,
    );
    assert.ok(!worktree.sessions.some((s) => s.reference === "worktree"));
    await mkdir(work + "-worktree");
    const tree = await discover(
      { ...target, workingCopy: { id: "tree", path: work + "-worktree" } },
      options,
    );
    assert.deepEqual(
      tree.sessions.map((s) => s.reference),
      ["worktree"],
    );
    assert.deepEqual(
      await readFile(database),
      before,
      "Discovery changes no provider data",
    );
    const missing = await discover(target, {
      ...options,
      profile: join(dir, "missing"),
    });
    assert.equal(missing.coverage.status, "unavailable");
    assert.equal(await stat(join(dir, "missing")).catch(() => null), null);
    const badDir = join(dir, "bad");
    await mkdir(badDir);
    const bad = new DatabaseSync(join(badDir, "statev2.sqlite"));
    bad.exec("CREATE TABLE unsupported (id TEXT)");
    bad.close();
    assert.equal(
      (await discover(target, { ...options, profile: badDir })).coverage.status,
      "unsupported",
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
