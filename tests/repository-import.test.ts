import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { handleApi } from "../lib/api";
import { closeStore, mutate, readRegistry } from "../lib/store";

test("Bulk repository import validates grants, commits atomically, and safely retries", async () => {
  const dir = await mkdtemp(join(tmpdir(), "harbor-import-"));
  process.env.HARBOR_DATABASE_PATH = join(dir, "registry.db");
  delete process.env.DATABASE_URL;
  delete process.env.LIBSQL_URL;
  process.env.HARBOR_SESSION_SECRET =
    "bulk-import-test-session-secret-longer-than-32";
  process.env.HARBOR_BOOTSTRAP_SECRET = "test-owner-secret";
  process.env.GITHUB_APP_ID = "123";
  process.env.GITHUB_CLIENT_ID = "id";
  process.env.GITHUB_CLIENT_SECRET = "secret";
  process.env.GITHUB_APP_PRIVATE_KEY = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
    publicKeyEncoding: { type: "spki", format: "pem" },
  }).privateKey;
  let cookie = "";
  const scheduled: Array<() => Promise<void>> = [];
  const call = async (
    path: string,
    input: unknown,
    headers: Record<string, string> = {},
  ) => {
    const response = await handleApi(
      new Request("http://localhost:3210/api/" + path, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: cookie,
          ...headers,
        },
        body: JSON.stringify(input),
      }),
      path.split("/"),
      (work) => scheduled.push(work),
    );
    return { status: response.status, body: await response.json(), response };
  };
  const repositories = Array.from({ length: 88 }, (_, i) => ({
    id: i + 1,
    full_name: `example/repo-${i + 1}`,
    html_url: `https://github.com/example/repo-${i + 1}`,
    description: `Description ${i + 1}`,
  }));
  const originalFetch = global.fetch;
  let requests = 0;
  let unavailable = false;
  global.fetch = async (input) => {
    requests++;
    if (unavailable) return Response.json({}, { status: 503 });
    const url = new URL(String(input));
    if (url.pathname.endsWith("/access_tokens"))
      return Response.json({ token: "test-installation-token" });
    if (url.pathname === "/installation/repositories")
      return Response.json({ repositories });
    if (url.pathname.startsWith("/repositories/")) {
      const id = Number(url.pathname.split("/").pop());
      const repo = repositories.find((r) => r.id === id)!;
      return Response.json({
        full_name: repo.full_name,
        html_url: repo.html_url,
        archived: false,
      });
    }
    if (url.pathname === "/graphql")
      return Response.json({
        data: {
          repository: { open: { totalCount: 2 }, closed: { totalCount: 3 } },
        },
      });
    if (url.pathname.endsWith("/languages"))
      return Response.json({ TypeScript: 100 });
    if (url.pathname.endsWith("/branches"))
      return Response.json([{ name: "main" }, { name: "feature" }]);
    if (url.pathname.endsWith("/commits"))
      return Response.json([
        {
          sha: "human-" + url.searchParams.get("sha"),
          html_url: "https://github.com/example/commit/human",
          author: { login: "owner", type: "User" },
          commit: {
            author: { name: "Owner", email: "owner@example.com" },
            committer: {
              date:
                url.searchParams.get("sha") === "feature"
                  ? "2026-10-07T10:00:00Z"
                  : "2026-10-01T10:00:00Z",
              name: "Owner",
              email: "owner@example.com",
            },
          },
        },
      ]);
    throw new Error("Unexpected GitHub URL " + url);
  };
  try {
    assert.equal(
      (await call("register/bulk", { repositories: ["example/repo-1"] }))
        .status,
      401,
    );
    const login = await call("auth/bootstrap", { secret: "test-owner-secret" });
    cookie = login.response.headers.get("set-cookie")!.split(";")[0];
    await mutate((r) => {
      r.installations = [1];
    });
    const readOnly = await call("tokens", { name: "Read only", scope: "read" });
    const ownerCookie = cookie;
    cookie = "";
    assert.equal(
      (
        await call(
          "register/bulk",
          { repositories: ["example/repo-1"] },
          { Authorization: "Bearer " + readOnly.body.token },
        )
      ).status,
      403,
    );
    cookie = ownerCookie;
    for (const input of [
      { repositories: [] },
      { repositories: ["invalid"] },
      { repositories: Array(2001).fill("example/repo-1") },
    ]) {
      assert.equal((await call("register/bulk", input)).status, 422);
    }
    assert.equal(
      (
        await call("register/bulk", {
          repositories: ["example/repo-1", "example/not-granted"],
        })
      ).status,
      422,
    );
    assert.equal(
      (await readRegistry()).projects.length,
      0,
      "invalid grant must not partially import",
    );
    unavailable = true;
    assert.equal(
      (await call("register/bulk", { repositories: ["example/repo-1"] }))
        .status,
      502,
    );
    assert.equal((await readRegistry()).projects.length, 0);
    unavailable = false;
    assert.equal(scheduled.length, 0, "failed imports must not schedule work");
    const before = requests;
    const selection = repositories.map((r) => r.full_name);
    const imported = await call("register/bulk", {
      repositories: [...selection, " EXAMPLE/REPO-1 "],
    });
    assert.equal(imported.status, 200);
    assert.equal(imported.body.imported.length, 88);
    assert.equal(imported.body.skipped.length, 0);
    assert.equal(
      requests - before,
      2,
      "resolve one GitHub list for the entire batch",
    );
    assert.equal(imported.body.imported[0].name, "repo-1");
    assert.equal(imported.body.imported[0].description, "Description 1");
    assert.equal(imported.body.imported[0].manualIntent, null);
    assert.equal(imported.body.imported[0].repositories[0].installationId, 1);
    assert.equal(
      imported.body.imported[0].repositories[0].observation.status,
      "never",
    );
    assert.equal(
      scheduled.length,
      1,
      "one deferred initial sync per committed batch",
    );
    await scheduled[0]();
    const synced = await readRegistry();
    assert.equal(synced.projects.length, 88);
    for (const project of synced.projects) {
      assert.equal(
        project.version,
        1,
        "observations do not change manual versions",
      );
      assert.equal(project.repositories[0].observation.status, "ok");
      assert.equal(
        project.repositories[0].observation.lastCommit,
        "2026-10-07T10:00:00Z",
      );
      assert.equal(project.repositories[0].observation.open, 2);
      assert.equal(project.repositories[0].observation.closed, 3);
    }
    await mutate((r) => {
      r.projects[0].trashedAt = new Date().toISOString();
    });
    const retry = await call("register/bulk", { repositories: selection });
    assert.equal(retry.body.imported.length, 0);
    assert.equal(retry.body.skipped.length, 88);
    assert.equal(
      scheduled.length,
      1,
      "skipped retries do not start another sync",
    );
    assert.equal(retry.body.skipped[0].trashed, true);
    assert.equal((await readRegistry()).projects.length, 88);
    repositories.push({
      id: 89,
      full_name: "example/new-repo",
      html_url: "https://github.com/example/new-repo",
      description: "New",
    });
    const concurrent = await Promise.all([
      call("register/bulk", {
        repositories: ["example/new-repo", "example/repo-1"],
      }),
      call("register/bulk", { repositories: ["example/new-repo"] }),
    ]);
    assert.ok(concurrent.every((result) => result.status === 200));
    assert.equal(
      concurrent.reduce((n, result) => n + result.body.imported.length, 0),
      1,
    );
    const registry = await readRegistry();
    assert.equal(registry.projects.length, 89);
    assert.equal(
      new Set(
        registry.projects.flatMap((p) =>
          p.repositories.map((repo) => repo.githubId),
        ),
      ).size,
      89,
    );
  } finally {
    global.fetch = originalFetch;
    await closeStore();
    await rm(dir, { recursive: true, force: true });
  }
});
