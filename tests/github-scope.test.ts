import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { closeStore, mutate, readRegistry } from "../lib/store";
import { handleApi } from "../lib/api";
import { refreshRepository, projectGitHubSummary } from "../lib/github";
import { emptyObservation } from "../lib/domain";

test("shared registration retains appearance, scopes activity, and discards observations after a scope edit", async () => {
  const dir = await mkdtemp(join(tmpdir(), "harbor-scope-"));
  Object.assign(process.env, {
    DATABASE_URL: "",
    LIBSQL_URL: "",
    HARBOR_DATABASE_PATH: join(dir, "db"),
    HARBOR_SESSION_SECRET: "scope-test-secret-at-least-thirty-two-characters",
    HARBOR_BOOTSTRAP_SECRET: "scope-owner",
    GITHUB_APP_ID: "123",
    GITHUB_CLIENT_ID: "id",
    GITHUB_CLIENT_SECRET: "secret",
    GITHUB_APP_PRIVATE_KEY: generateKeyPairSync("rsa", {
      modulusLength: 2048,
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
      publicKeyEncoding: { type: "spki", format: "pem" },
    }).privateKey,
  });
  let cookie = "",
    block = false,
    entered!: () => void,
    resume!: () => void;
  const originalFetch = global.fetch;
  const paths: string[] = [],
    permissions: unknown[] = [];
  const gate = new Promise<void>((resolve) => {
    resume = resolve;
  });
  const waiting = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const call = async (path: string, input: unknown, key: string) => {
    const response = await handleApi(
      new Request("http://localhost/api/" + path, {
        method: "POST",
        headers: {
          Cookie: cookie,
          "Content-Type": "application/json",
          "Idempotency-Key": key,
        },
        body: JSON.stringify(input),
      }),
      path.split("/"),
      () => {},
    );
    return { response, data: await response.json() };
  };
  global.fetch = async (input, init) => {
    const u = new URL(String(input));
    if (u.pathname.endsWith("/access_tokens")) {
      permissions.push(JSON.parse(String(init?.body)));
      return Response.json({ token: "fixture" });
    }
    if (u.pathname === "/installation/repositories")
      return Response.json({
        repositories: [
          {
            id: 1,
            full_name: "owner/mono",
            html_url: "https://github.com/owner/mono",
            description: "",
          },
        ],
      });
    if (u.pathname === "/repositories/1")
      return Response.json({
        full_name: "owner/mono",
        html_url: "https://github.com/owner/mono",
        archived: false,
      });
    if (u.pathname === "/graphql")
      return Response.json({
        data: {
          repository: { open: { totalCount: 7 }, closed: { totalCount: 9 } },
        },
      });
    if (u.pathname.endsWith("/languages"))
      return Response.json({ TypeScript: 1 });
    if (u.pathname.endsWith("/branches"))
      return Response.json([{ name: "main" }]);
    if (u.pathname.endsWith("/commits")) {
      const path = u.searchParams.get("path")!;
      paths.push(path);
      if (block) {
        entered();
        await gate;
      }
      return Response.json([
        {
          sha: path,
          html_url: "https://github.com/owner/mono/commit/fixture",
          author: { login: "owner", type: "User" },
          commit: {
            author: { name: "Owner", email: "owner@example.test" },
            committer: {
              name: "Owner",
              email: "owner@example.test",
              date:
                path === "packages/shared"
                  ? "2026-10-07T00:00:00Z"
                  : "2026-10-01T00:00:00Z",
            },
          },
        },
      ]);
    }
    if (u.pathname.endsWith("/pulls")) return Response.json([{ number: 1 }]);
    if (u.pathname.endsWith("/releases")) return Response.json([]);
    if (u.pathname.endsWith("/actions/runs"))
      return Response.json({ workflow_runs: [] });
    throw Error("Unexpected path: " + u.pathname);
  };
  try {
    cookie = (
      await call("auth/bootstrap", { secret: "scope-owner" }, "login")
    ).response.headers
      .get("set-cookie")!
      .split(";")[0];
    await mutate((r) => {
      r.installations = [1];
    });
    const appearance = { color: "blue", icon: "tabler:folder" };
    const a = await call(
      "register",
      {
        name: "Web",
        repository: "owner/mono",
        scope: {
          path: "apps/web",
          sharedPaths: ["packages/shared"],
          allowOverlap: true,
        },
        appearance,
      },
      "web",
    );
    assert.equal(a.response.status, 201, JSON.stringify(a.data));
    assert.deepEqual(a.data.appearance, appearance);
    const b = await call(
      "register",
      {
        name: "API",
        repository: "owner/mono",
        scope: {
          path: "apps/api",
          sharedPaths: ["packages/shared"],
          allowOverlap: true,
        },
      },
      "api",
    );
    assert.equal(b.response.status, 201, JSON.stringify(b.data));
    const repositoryId = a.data.repositories[0].id;
    await refreshRepository(repositoryId);
    assert.deepEqual(paths, ["apps/web", "packages/shared"]);
    let p = (await readRegistry()).projects.find((p) => p.id === a.data.id)!;
    assert.equal(p.repositories[0].observation.commitSha, "packages/shared");
    assert.equal(p.repositories[0].observation.open, 7);
    const summary = await projectGitHubSummary(p.id);
    assert.equal(summary[0].pullRequests?.count, 1);
    assert.deepEqual(
      permissions.at(-1),
      {},
      "Optional summaries inherit the App's configured grants",
    );
    block = true;
    const pending = refreshRepository(repositoryId);
    await waiting;
    await mutate((r) => {
      const repo = r.projects.find((p) => p.id === a.data.id)!.repositories[0];
      repo.scope = { path: "apps/new", sharedPaths: [], allowOverlap: false };
      repo.observation = emptyObservation();
      delete repo.leaseUntil;
    });
    resume();
    await pending;
    p = (await readRegistry()).projects.find((p) => p.id === a.data.id)!;
    assert.equal(p.repositories[0].observation.lastCommit, null);
    assert.equal(p.repositories[0].scope?.path, "apps/new");
  } finally {
    resume();
    global.fetch = originalFetch;
    await closeStore();
    await rm(dir, { recursive: true, force: true });
  }
});
