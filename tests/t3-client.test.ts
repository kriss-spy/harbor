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
  await assert.rejects(threadLink(connection, "/work", true), /mismatch/);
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
    await threadLink(connection, "/work", false),
    "t3code://threads/env/latest",
  );
  threads = [{ ...latest, id: "v2:import:repo.name%2Ftopic" }];
  assert.equal(
    await threadLink(connection, "/work", false),
    "t3code://threads/env/v2%3Aimport%3Arepo.name%252Ftopic",
  );
  threads = [];
  await assert.rejects(
    threadLink(connection, "/work", false),
    /No previous thread/,
  );
});

test("New thread targets the matched project without a prompt or agent run", async (t) => {
  const selection = { instanceId: "test", model: "test-model" };
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (url.endsWith("environment"))
      return Response.json({
        environmentId: "env",
        orchestrationProtocolVersion: 2,
      });
    if (url.endsWith("shell"))
      return Response.json({
        projects: [{ ...project, defaultModelSelection: selection }],
        threads: [],
      });
    assert.equal(url, "https://t3.example/api/auth/websocket-ticket/rpc");
    return Response.json({ ticket: "one-use" });
  });
  const original = globalThis.WebSocket;
  t.after(() => {
    globalThis.WebSocket = original;
  });
  let request;
  class FakeSocket {
    onopen?: () => void;
    onmessage?: (message: { data: string }) => void;
    constructor(url: URL) {
      assert.equal(url.origin, "wss://t3.example");
      assert.equal(url.searchParams.get("wsTicket"), "one-use");
      queueMicrotask(() => this.onopen?.());
    }
    send(data: string) {
      request = JSON.parse(data);
      this.onmessage?.({
        data: JSON.stringify({
          _tag: "Exit",
          requestId: "1",
          exit: { _tag: "Success", value: { sequence: 2 } },
        }),
      });
    }
    close() {}
  }
  globalThis.WebSocket = FakeSocket as unknown as typeof WebSocket;
  const link = await threadLink(connection, "/work", true);
  const { tag, payload } = request as unknown as {
    tag: string;
    payload: Record<string, unknown>;
  };
  assert.equal(tag, "orchestration.dispatchCommand");
  assert.equal(payload.type, "thread.create");
  assert.equal(payload.projectId, project.id);
  assert.equal(payload.runtimeMode, "approval-required");
  assert.deepEqual(payload.modelSelection, selection);
  assert.ok(!("initialMessage" in payload));
  assert.equal(link, "t3code://threads/env/" + payload.threadId);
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
