import { openDraft } from "../components/t3Draft";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  pair,
  resolveProject,
  serverOrigin,
  threadLink,
} from "../lib/t3-client";

const project = { id: "project", workspaceRoot: "/work" };
const latest = {
  id: "latest",
  projectId: project.id,
  updatedAt: "2026-12-22T05:00:00Z",
};
const connection = {
  origin: "https://t3.example",
  token: "test",
  environmentId: "env",
};
test("T3 matches exact active roots and only top-level unarchived threads", () => {
  const newer = { ...latest, updatedAt: "2026-12-23T00:00:00Z" };
  const input = {
    projects: [project],
    threads: [
      { ...latest, id: "older", updatedAt: "2026-12-20T00:00:00Z" },
      latest,
      { ...newer, id: "child", lineage: { parentThreadId: "latest" } },
      { ...newer, id: "archived", archivedAt: newer.updatedAt },
      { ...newer, id: "foreign", projectId: "other" },
    ],
  };
  assert.equal(resolveProject(input, "/work").latest?.id, "latest");
  assert.throws(() => resolveProject(input, "/work/subdir"), /exact/);
  assert.throws(
    () => resolveProject({ ...input, projects: [project, project] }, "/work"),
    /exact/,
  );
  assert.throws(
    () =>
      resolveProject(
        { ...input, projects: [{ ...project, archivedAt: newer.updatedAt }] },
        "/work",
      ),
    /exact/,
  );
});
test("T3 only accepts secure or loopback origins", () => {
  assert.equal(serverOrigin("http://127.0.0.1:3478/"), "http://127.0.0.1:3478");
  for (const url of [
    "http://remote.example",
    "https://user:pass@host",
    "https://host/pair#token=test",
    "file:///tmp/example",
  ])
    assert.throws(() => serverOrigin(url));
});
test("a different T3 environment never receives the pairing credential or bearer", async (t) => {
  const mock = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ environmentId: "wrong", orchestrationProtocolVersion: 2 }),
  );
  await assert.rejects(pair(connection.origin, "temporary", "env"), /mismatch/);
  await assert.rejects(threadLink(connection, "/work"), /mismatch/);
  assert.equal(mock.mock.callCount(), 2);
  for (const call of mock.mock.calls) {
    const [url, options] = call.arguments as unknown as [string, RequestInit];
    assert.equal(url, connection.origin + "/.well-known/t3/environment");
    assert.equal(
      options.headers && new Headers(options.headers).get("Authorization"),
      null,
    );
    assert.equal(options.body, undefined);
    assert.equal(options.redirect, "error");
  }
});
test("Continue reads the existing thread without a mutation and never creates a missing one", async (t) => {
  let threads = [latest];
  t.mock.method(
    globalThis,
    "fetch",
    async (url: string, options: RequestInit) => {
      assert.equal(options.method, "GET");
      if (url.endsWith("environment"))
        return Response.json({
          environmentId: "env",
          orchestrationProtocolVersion: 2,
        });
      return Response.json({ projects: [project], threads });
    },
  );
  assert.equal(
    await threadLink(connection, "/work"),
    "t3code://threads/env/latest",
  );
  threads = [{ ...latest, id: "v2:import:repo.name%2Ftopic" }];
  assert.equal(
    await threadLink(connection, "/work"),
    "t3code://threads/env/v2%3Aimport%3Arepo.name%252Ftopic",
  );
  threads = [];
  await assert.rejects(threadLink(connection, "/work"), /No previous thread/);
});

test("unrelated T3 records cannot block the selected project", () => {
  const input = {
    projects: [project],
    threads: [
      {
        id: "x.y%23",
        projectId: "other",
        modelSelection: {},
        updatedAt: latest.updatedAt,
      },
      latest,
    ],
  };
  assert.equal(resolveProject(input, "/work").latest?.id, latest.id);
  assert.throws(
    () =>
      resolveProject(
        { projects: [project], threads: [{ ...latest, id: ".." }] },
        "/work",
      ),
    /invalid thread metadata/,
  );
});

test("T3 matches trailing directory separators without guessing between roots", () => {
  const root = "/work/BA/apps/blue-covenant";
  const lookup = (path: string, ...roots: string[]) =>
    resolveProject(
      {
        projects: roots.map((workspaceRoot, i) => ({
          ...project,
          id: String(i),
          workspaceRoot,
        })),
        threads: [],
      },
      path,
    );
  assert.equal(lookup(root + "/", root).project.workspaceRoot, root);
  assert.equal(lookup(root, root + "//").project.id, "0");
  assert.equal(
    lookup("C:\\Projects\\app\\", "C:/Projects/app").project.id,
    "0",
  );
  assert.throws(() => lookup("C:", "C:\\"), /exact/);
  assert.throws(() => lookup(root, root, root + "/"), /exact/);
  assert.throws(() => lookup(root + "\\", root), /exact/);
  assert.throws(() => lookup(root + "/", root.toLowerCase()), /exact/);
});

test("Native drafts only launch the registered working copy on the matching companion", async (t) => {
  const local = { port: "4318", key: "dummy" };
  let status = {
    locationId: "host",
    t3EnvironmentId: "env",
    capabilities: ["t3"],
  };
  const launches: unknown[] = [];
  t.mock.method(
    globalThis,
    "fetch",
    async (url: string, options: RequestInit) => {
      if (url === "http://127.0.0.1:4318/status") return Response.json(status);
      assert.equal(url, "http://127.0.0.1:4318/launch");
      launches.push(JSON.parse(String(options.body)));
      return Response.json({ launched: true });
    },
  );
  const run = () => openDraft(local, "host", "env", "project", "copy");
  await run();
  status.t3EnvironmentId = "remote";
  await assert.rejects(run(), /another environment/);
  status = { ...status, t3EnvironmentId: "env", locationId: "other" };
  await assert.rejects(run(), /another environment/);
  status = { ...status, locationId: "host", capabilities: [] };
  await assert.rejects(run(), /capability/);
  assert.deepEqual(launches, [
    { projectId: "project", copyId: "copy", capability: "t3" },
  ]);
});
