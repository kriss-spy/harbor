import { previewBoardMove } from "../lib/board-move";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  boardColumns,
  derived,
  freshRegistry,
  makeProject,
  portableExport,
  projectInput,
  queryProjects,
  states,
  viewInput,
} from "../lib/domain";
import { handleApi } from "../lib/api";
import { closeStore, readRegistry } from "../lib/store";

test("board partitions the same sorted query once with manual precedence, empty columns and legacy layout", () => {
  const registry = freshRegistry();
  registry.projects = Array.from({ length: 100 }, (_, i) =>
    makeProject(
      projectInput.parse({
        name: `Project ${i}`,
        manualIntent: states[i % 5],
        labels: ["one", "two"],
      }),
    ),
  );
  const view = viewInput.parse({ name: "legacy", groupBy: "labels" });
  assert.equal(view.layout, "table");
  const table = queryProjects(registry, view);
  const board = queryProjects(registry, { ...view, layout: "board" });
  assert.deepEqual(
    board.map((p) => p.id),
    table.map((p) => p.id),
  );
  const columns = boardColumns(board);
  assert.equal(columns.length, 5);
  assert.equal(
    new Set(columns.flatMap((c) => c.projects.map((p) => p.id))).size,
    100,
  );
  assert.equal(
    columns.reduce((n, c) => n + c.projects.length, 0),
    100,
  );
  for (const c of columns)
    assert.deepEqual(
      c.projects,
      table.filter((p) => derived(p).displayed === c.state),
    );
  assert.equal(derived(table[0]).computed, "Inbox");
  assert.deepEqual(
    boardColumns([]).map((c) => c.projects.length),
    [0, 0, 0, 0, 0],
  );
  registry.views.push({ ...view, id: "view", version: 1 });
  delete registry.views[0].layout;
  assert.equal(portableExport(registry).views[0].layout, "table");
  assert.equal(
    viewInput.safeParse({ name: "invalid", layout: "kanban" }).success,
    false,
  );
});

test("batch session API is atomic, scoped, replayable, profile-aware and preserves activity", async () => {
  const dir = await mkdtemp(join(tmpdir(), "harbor-v2-"));
  process.env.HARBOR_DATABASE_PATH = join(dir, "registry.db");
  delete process.env.DATABASE_URL;
  delete process.env.LIBSQL_URL;
  process.env.HARBOR_SESSION_SECRET =
    "v2-test-session-secret-longer-than-thirty-two";
  process.env.HARBOR_BOOTSTRAP_SECRET = "v2-test-owner";
  let cookie = "";
  const call = async (
    path: string,
    method = "GET",
    body?: unknown,
    headers: Record<string, string> = {},
  ) => {
    const response = await handleApi(
      new Request("http://localhost:3210/api/" + path, {
        method,
        headers: {
          Cookie: cookie,
          "Content-Type": "application/json",
          ...headers,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
      path.split("/"),
    );
    return { status: response.status, data: await response.json(), response };
  };
  try {
    const login = await call("auth/bootstrap", "POST", {
      secret: "v2-test-owner",
    });
    cookie = login.response.headers.get("set-cookie")!.split(";")[0];
    const project = (
      await call(
        "projects",
        "POST",
        { name: "Real folder", manualIntent: "Finished" },
        { "Idempotency-Key": "create" },
      )
    ).data;
    const location = (
      await call("development-locations", "POST", { name: "Linux" })
    ).data;
    const withCopy = await call(
      `projects/${project.id}/working-copies`,
      "POST",
      { version: 1, locationId: location.id, path: "/home/owner/project" },
    );
    assert.equal(withCopy.status, 201);
    const copy = withCopy.data.workingCopies[0];
    const session = {
      reference: "provider-session",
      title: "Saved title",
      recordedDirectory: copy.path,
      createdAt: "2026-01-01T00:00:00Z",
      lastUsedAt: "2026-01-02T00:00:00Z",
      source: "cli",
      archived: false,
    };
    const input = {
      version: 2,
      locationId: location.id,
      workingCopyId: copy.id,
      workingCopyPath: copy.path,
      platform: "linux",
      provider: "Codex",
      providerProfile: "/home/owner/.codex",
      providerVersion: "0.161.0",
      scannedAt: "2026-10-08T00:00:00Z",
      sessions: [session, session],
    };
    const route = `projects/${project.id}/sessions/import`;
    assert.equal((await call(route, "POST", input)).status, 428);
    const key = { "Idempotency-Key": "batch" };
    const first = await call(route, "POST", input, key);
    assert.equal(first.status, 200, JSON.stringify(first.data));
    assert.equal(first.data.imported, 1);
    assert.equal(first.data.skipped, 1);
    assert.equal(first.data.version, 3);
    assert.deepEqual((await call(route, "POST", input, key)).data, first.data);
    assert.equal(
      (
        await call(
          route,
          "POST",
          { ...input, sessions: [{ ...session, title: "changed" }] },
          key,
        )
      ).status,
      409,
    );
    assert.equal(
      (await call(route, "POST", input, { "Idempotency-Key": "stale" })).status,
      409,
    );
    const duplicate = await call(
      route,
      "POST",
      { ...input, version: 3 },
      { "Idempotency-Key": "duplicate" },
    );
    assert.equal(duplicate.data.version, 3);
    assert.equal(duplicate.data.imported, 0);
    const persisted = (await call(`projects/${project.id}/context`)).data;
    assert.equal(persisted.derived.displayed, "Finished");
    assert.equal(persisted.derived.lastWorked, null);
    assert.equal(persisted.sessions[0].provenance.recordedDirectory, copy.path);
    const renamed = await call(
      `projects/${project.id}/sessions/${persisted.sessions[0].id}`,
      "PATCH",
      { version: 3, title: "Owner title" },
    );
    assert.equal(renamed.status, 200);
    const edited = await call(`projects/${project.id}`, "PATCH", {
      version: 4,
      description: "Owner annotation",
    });
    assert.equal(edited.status, 200);
    const profile2 = await call(
      route,
      "POST",
      { ...input, version: 5, providerProfile: "/home/owner/profile2" },
      { "Idempotency-Key": "profile2" },
    );
    assert.equal(profile2.data.imported, 1);
    assert.equal(profile2.data.version, 6);
    assert.deepEqual(
      (await call(route, "POST", input, key)).data,
      first.data,
      "Replay survives later owner edits",
    );
    const current = (await call(`projects/${project.id}/context`)).data;
    assert.equal(current.description, "Owner annotation");
    assert.equal(current.sessions[0].title, "Owner title");
    assert.equal(current.sessions.length, 2);
    const manual = await call(`projects/${project.id}/sessions`, "POST", {
      version: 6,
      locationId: location.id,
      workingCopyId: copy.id,
      provider: "Codex",
      reference: "legacy",
    });
    assert.equal(manual.status, 201);
    const legacy = await call(
      route,
      "POST",
      { ...input, version: 7, sessions: [{ ...session, reference: "legacy" }] },
      { "Idempotency-Key": "legacy" },
    );
    assert.equal(legacy.data.imported, 0);
    assert.equal(legacy.data.version, 7);
    assert.equal(legacy.data.reconciliation.length, 1);
    const before = JSON.stringify((await readRegistry()).projects);
    for (const bad of [
      { ...input, version: 7, locationId: "wrong" },
      { ...input, version: 7, workingCopyId: "wrong" },
      { ...input, version: 7, workingCopyPath: "/moved" },
      {
        ...input,
        version: 7,
        sessions: [
          session,
          { ...session, reference: "bad", lastUsedAt: "yesterday" },
        ],
      },
      {
        ...input,
        version: 7,
        sessions: [{ ...session, preview: "conversation" }],
      },
      {
        ...input,
        version: 7,
        sessions: [{ ...session, recordedDirectory: "/elsewhere" }],
      },
      {
        ...input,
        version: 7,
        sessions: Array.from({ length: 101 }, () => session),
      },
    ]) {
      assert.equal(
        (await call(route, "POST", bad, { "Idempotency-Key": "bad" })).status,
        422,
      );
      assert.equal(JSON.stringify((await readRegistry()).projects), before);
    }
    assert.equal(
      (await call(route, "POST", { ...input, extra: "a".repeat(262144) }, key))
        .status,
      413,
    );
    const reader = (
      await call("tokens", "POST", { name: "reader", scope: "read" })
    ).data;
    const writer = (
      await call("tokens", "POST", { name: "writer", scope: "write" })
    ).data;
    const ownerCookie = cookie;
    cookie = "";
    assert.equal(
      (
        await call(
          route,
          "POST",
          { ...input, version: 7 },
          { Authorization: "Bearer " + reader.token, ...key },
        )
      ).status,
      403,
    );
    const tokenBatch = await call(
      route,
      "POST",
      { ...input, version: 7, sessions: [{ ...session, reference: "token" }] },
      { Authorization: "Bearer " + writer.token, ...key },
    );
    assert.equal(tokenBatch.status, 200);
    assert.equal(
      tokenBatch.data.imported,
      1,
      "Same retry key is scoped to its principal",
    );
    cookie = ownerCookie;
    await call(`tokens/${writer.id}`, "DELETE");
    cookie = "";
    assert.equal(
      (
        await call(
          route,
          "POST",
          { ...input, version: 7 },
          { Authorization: "Bearer " + writer.token, ...key },
        )
      ).status,
      401,
    );
    cookie = ownerCookie;
    const archived = await call(
      route,
      "POST",
      {
        ...input,
        version: 8,
        sessions: [{ ...session, reference: "archived", archived: true }],
      },
      { "Idempotency-Key": "archived" },
    );
    assert.equal(archived.data.imported, 1);
    const saved = (await call(`projects/${project.id}/sessions`)).data;
    assert.ok(
      saved.some((s: { reference: string }) => s.reference === "archived"),
    );
    const view = (
      await call("views", "POST", {
        name: "Board",
        layout: "board",
        columns: ["languages", "issues"],
        groupBy: "labels",
      })
    ).data;
    const updated = (
      await call(`views/${view.id}`, "PATCH", { version: 1, name: "Renamed" })
    ).data;
    assert.equal(updated.layout, "board");
    assert.deepEqual(updated.columns, ["languages", "issues"]);
    assert.equal(updated.groupBy, "labels");
    await closeStore();
    assert.equal((await call("views")).data[0].layout, "board");
    assert.equal((await call("export")).data.views[0].layout, "board");
    assert.equal(
      (await call(`projects/${project.id}/context`)).data.sessions.length,
      saved.length,
    );
  } finally {
    await closeStore();
    await rm(dir, { recursive: true, force: true });
  }
});

test("a pending board move updates the sorted query, counts and details without changing confirmed data", () => {
  const registry = freshRegistry();
  const project = makeProject(
    projectInput.parse({ name: "Moving", manualIntent: null }),
  );
  registry.projects = [project];
  const move = {
    id: project.id,
    version: project.version,
    manualIntent: "Paused" as const,
  };
  const pending = previewBoardMove(project, move);
  const columns = boardColumns(
    queryProjects(
      { ...registry, projects: [pending] },
      viewInput.parse({ name: "Board", layout: "board" }),
    ),
  );
  assert.equal(columns.find((c) => c.state === "Inbox")!.projects.length, 0);
  assert.deepEqual(columns.find((c) => c.state === "Paused")!.projects, [
    pending,
  ]);
  assert.equal(derived(pending).displayed, "Paused");
  assert.equal(project.manualIntent, null);
  assert.equal(previewBoardMove(project, null), project);
  const saved = { ...pending, version: project.version + 1 };
  assert.equal(
    derived(
      previewBoardMove(saved, {
        ...move,
        version: saved.version,
        manualIntent: null,
      }),
    ).displayed,
    "Inbox",
  );
  const newer = { ...saved, manualIntent: "Finished" as const };
  assert.equal(previewBoardMove(newer, move), newer);
});
