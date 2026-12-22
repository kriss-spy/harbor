import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateKeyPairSync } from "node:crypto";
import { handleApi } from "../lib/api";
import { closeStore, mutate, readRegistry } from "../lib/store";
import { refreshRepository, botAttribution } from "../lib/github";
test("API registry, auth, concurrency, persistence, GitHub observations, and recovery", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "harbor-test-"));
  process.env.HARBOR_DATABASE_PATH = join(dir, "registry.db");
  delete process.env.DATABASE_URL;
  delete process.env.LIBSQL_URL;
  process.env.HARBOR_SESSION_SECRET =
    "test-session-secret-that-is-longer-than-thirty-two";
  process.env.HARBOR_BOOTSTRAP_SECRET = "test-owner-secret";
  process.env.HARBOR_OWNER_GITHUB_ID = "161604749";
  const scheduled: Array<() => Promise<void>> = [];
  let cookie = "";
  let token = "";
  let projectId = "";
  let version = 1;
  let locationId = "";
  const call = async (
    path: string,
    method = "GET",
    input?: unknown,
    extra: Record<string, string> = {},
  ) => {
    const url = "http://localhost:3210/api/" + path;
    const req = new Request(url, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(cookie ? { Cookie: cookie } : {}),
        ...extra,
      },
      body: input === undefined ? undefined : JSON.stringify(input),
    });
    const res = await handleApi(req, path.split("?")[0].split("/"), (work) =>
      scheduled.push(work),
    );
    return { status: res.status, body: await res.json(), res };
  };
  try {
    await t.test(
      "Private registry rejects anonymous access; owner bootstrap authenticates",
      async () => {
        assert.equal((await call("projects")).status, 401);
        assert.equal(
          (await call("bilibili/part?bvid=BV1xx411c7mD")).status,
          401,
        );
        assert.equal(
          (await call("auth/bootstrap", "POST", { secret: "wrong" })).status,
          401,
        );
        const login = await call("auth/bootstrap", "POST", {
          secret: "test-owner-secret",
        });
        assert.equal(login.status, 200);
        cookie = login.res.headers.get("set-cookie")!.split(";")[0];
        assert.equal((await call("registry")).status, 200);
      },
    );
    await t.test(
      "Bilibili previews resolve the requested part without forwarding browser input",
      async (t) => {
        const endpoint = "bilibili/part?bvid=BV1xx411c7mD";
        const requests: string[] = [];
        t.mock.method(
          global,
          "fetch",
          async (input: URL, init: RequestInit) => {
            requests.push(String(input));
            assert.equal(init.redirect, "error");
            return Response.json({
              code: 0,
              data: {
                aid: 42,
                bvid: "BV1xx411c7mD",
                pages: [
                  { page: 1, cid: 100 },
                  { page: 2, cid: 43656872781 },
                ],
              },
            });
          },
        );
        assert.equal((await call("bilibili/part?bvid=invalid")).status, 422);
        assert.equal((await call(endpoint + "&p=0")).status, 422);
        assert.equal(requests.length, 0);
        assert.deepEqual((await call(endpoint + "&p=2&redirect=foo")).body, {
          aid: 42,
          cid: 43656872781,
        });
        assert.deepEqual((await call("bilibili/part?aid=42")).body, {
          aid: 42,
          cid: 100,
        });
        assert.deepEqual(requests, [
          "https://api.bilibili.com/x/web-interface/view?bvid=BV1xx411c7mD",
          "https://api.bilibili.com/x/web-interface/view?aid=42",
        ]);
        assert.equal((await call(endpoint + "&p=3")).status, 404);
        let partsAvailable = true;
        t.mock.method(global, "fetch", async (input: URL) => {
          if (
            partsAvailable &&
            String(input) ===
              "https://api.bilibili.com/x/player/pagelist?bvid=BV1xx411c7mD"
          )
            return Response.json({ code: 0, data: [{ page: 2, cid: 321 }] });
          return new Response(null, { status: 412 });
        });
        assert.deepEqual((await call(endpoint + "&p=2")).body, { cid: 321 });
        partsAvailable = false;
        assert.equal((await call(endpoint)).status, 502);
      },
    );
    await t.test(
      "Profile changes stay private and portfolio renames preserve settings",
      async () => {
        const initial = (await call("registry")).body;
        assert.deepEqual(initial.profile, { displayName: "Owner", version: 0 });
        const profile = { displayName: "Personal name", version: 0 };
        assert.equal(
          (
            await call("profile", "PATCH", profile, {
              Origin: "https://outside.example",
            })
          ).status,
          403,
        );
        assert.equal((await call("profile", "PATCH", profile)).status, 200);
        assert.equal((await call("profile", "PATCH", profile)).status, 409);
        const rename = { portfolioName: "Studio", nameVersion: 0 };
        const named = await call("settings", "PATCH", rename);
        assert.equal(named.body.activityDays, initial.settings.activityDays);
        assert.equal((await call("settings", "PATCH", rename)).status, 409);
        await call("settings", "PATCH", {
          activityDays: initial.settings.activityDays,
        });
        const current = (await call("registry")).body;
        assert.equal(current.settings.portfolioName, "Studio");
        assert.equal(current.settings.nameVersion, 1);
        assert.deepEqual(current.profile, {
          displayName: profile.displayName,
          version: 1,
        });
        assert.equal(current.profiles, undefined);
        const exported = (await call("export")).body;
        assert.equal(exported.profile, undefined);
        assert.equal(exported.profiles, undefined);
        assert.deepEqual((await call("github/repositories?cursor=0")).body, {
          items: [],
          next: null,
        });
        assert.equal((await call("github/repositories?cursor=-1")).status, 422);
      },
    );
    await t.test(
      "GitHub installation uses the setup URL to establish state before OAuth",
      async () => {
        const setup = await call("github/manifest");
        assert.equal(setup.status, 200);
        assert.equal(setup.body.manifest.request_oauth_on_install, false);
        assert.equal(setup.body.manifest.setup_on_update, true);
        assert.equal(
          new URL(setup.body.manifest.setup_url).pathname,
          "/auth/github",
        );
        assert.deepEqual(setup.body.manifest.default_permissions, {
          contents: "read",
          issues: "read",
          metadata: "read",
          pull_requests: "read",
          actions: "read",
        });
        assert.equal(
          new URL(setup.body.action).searchParams.get("state"),
          setup.body.state,
        );
        assert.match(
          setup.res.headers.get("set-cookie")!,
          /harbor_manifest_state=.+; Path=\/; HttpOnly; SameSite=Lax/,
        );
      },
    );
    await t.test(
      "Capture idempotency is scoped and rejects changed input",
      async () => {
        const headers = { "Idempotency-Key": "capture-1" };
        assert.equal(
          (await call("projects", "POST", { name: "Idea" })).status,
          428,
        );
        const created = await call(
          "projects",
          "POST",
          { name: "Idea" },
          headers,
        );
        assert.equal(created.status, 201);
        projectId = created.body.id;
        assert.equal(created.body.manualIntent, "Inbox");
        const retry = await call("projects", "POST", { name: "Idea" }, headers);
        assert.equal(retry.body.id, projectId);
        assert.equal(
          (await call("projects", "POST", { name: "Different" }, headers))
            .status,
          409,
        );
        assert.equal((await call("projects")).body.total, 1);
      },
    );
    await t.test(
      "Current versions required and stale edits preserve newer data",
      async () => {
        assert.equal(
          (await call("projects/" + projectId, "PATCH", { name: "New" }))
            .status,
          428,
        );
        const changed = await call("projects/" + projectId, "PATCH", {
          name: "Harbor",
          version: 1,
          languages: ["Rust"],
          databases: ["Postgres"],
          manualIntent: null,
        });
        assert.equal(changed.status, 200);
        version = changed.body.version;
        assert.deepEqual(changed.body.databases, ["PostgreSQL"]);
        assert.equal(
          (
            await call("projects/" + projectId, "PATCH", {
              name: "Stale",
              version: 1,
            })
          ).status,
          409,
        );
        assert.equal((await call("projects/" + projectId)).body.name, "Harbor");
      },
    );
    await t.test(
      "Concurrent clients writing the same version have exactly one winner",
      async () => {
        const results = await Promise.all([
          call("projects/" + projectId, "PATCH", { version, name: "Harbor A" }),
          call("projects/" + projectId, "PATCH", { version, name: "Harbor B" }),
        ]);
        assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
        version = (await call("projects/" + projectId)).body.version;
      },
    );
    await t.test(
      "Locations, worktrees, sessions, paths, resources and rename preserve relationships",
      async () => {
        const location = await call("development-locations", "POST", {
          name: "Devbox",
          t3EnvironmentId: "devbox-t3",
          type: "Remote",
          os: "Linux",
        });
        assert.equal(location.status, 201);
        assert.equal(location.body.t3EnvironmentId, "devbox-t3");
        locationId = location.body.id;
        let r = await call(`projects/${projectId}/working-copies`, "POST", {
          version,
          locationId,
          path: "/srv/harbor",
          kind: "copy",
        });
        assert.equal(r.status, 201);
        version = r.body.version;
        const parentId = r.body.workingCopies[0].id;
        r = await call(`projects/${projectId}/working-copies`, "POST", {
          version,
          locationId,
          path: "/srv/harbor-worktree",
          kind: "worktree",
          parentId,
          branch: "feature",
        });
        assert.equal(r.status, 201);
        version = r.body.version;
        r = await call(`projects/${projectId}/sessions`, "POST", {
          version,
          locationId,
          provider: "Codex",
          reference: "session-1",
          workingCopyId: parentId,
        });
        assert.equal(r.status, 201);
        version = r.body.version;
        assert.equal(
          (
            await call(
              `projects/${projectId}/working-copies/${parentId}`,
              "DELETE",
              { version },
            )
          ).status,
          409,
        );
        r = await call(`projects/${projectId}/resources`, "POST", {
          version,
          name: "Vercel Overview",
          url: "https://vercel.com/dashboard",
          provider: "Vercel",
          pinned: true,
        });
        assert.equal(r.status, 201);
        version = r.body.version;
        const rid = r.body.resources[0].id;
        r = await call(`projects/${projectId}/resources/${rid}`, "PATCH", {
          version,
          hidden: true,
        });
        assert.equal(r.body.resources[0].hidden, true);
        version = r.body.version;
        r = await call(`projects/${projectId}/resources/${rid}`, "PATCH", {
          version,
          hidden: false,
        });
        assert.equal(r.body.resources[0].hidden, false);
        version = r.body.version;
        const resourcesPath = `projects/${projectId}/resources`;
        const added = await call(resourcesPath, "POST", {
          version,
          name: "Guide",
          url: "https://example.com/guide",
        });
        const guideId = added.body.resources[1].id;
        version = added.body.version;
        for (const ids of [[rid], [rid, rid], [rid, "missing"]]) {
          assert.equal(
            (await call(resourcesPath, "PATCH", { version, ids })).status,
            422,
          );
        }
        const ordered = await call(resourcesPath, "PATCH", {
          version,
          ids: [guideId, rid],
        });
        assert.equal(ordered.status, 200);
        assert.equal(
          (await call(resourcesPath, "PATCH", { version, ids: [rid, guideId] }))
            .status,
          409,
        );
        assert.deepEqual((await call(resourcesPath)).body, [
          added.body.resources[1],
          added.body.resources[0],
        ]);
        const removed = await call(resourcesPath + "/" + guideId, "DELETE", {
          version: ordered.body.version,
        });
        version = removed.body.version;
        assert.equal(
          (
            await call(`projects/${projectId}/resources`, "POST", {
              version,
              name: "bad",
              url: "javascript:alert(1)",
            })
          ).status,
          422,
        );
        assert.equal(
          (
            await call("development-locations/" + locationId, "PATCH", {
              version: 1,
              name: "Remote WSL",
            })
          ).status,
          200,
        );
        assert.equal(
          (await call(`projects/${projectId}/context`)).body
            .developmentLocations[0].name,
          "Remote WSL",
        );
        assert.equal(
          (
            await call("development-locations/" + locationId, "DELETE", {
              version: 2,
            })
          ).status,
          409,
        );
      },
    );
    await t.test(
      "Saved views preserve all fields and API filters normalize aliases",
      async () => {
        const filters = [
          { field: "languages", operator: "contains", value: "Rust" },
          { field: "databases", operator: "contains", value: "Postgres" },
          { field: "workingCopy", operator: "present", value: locationId },
        ];
        const saved = await call("views", "POST", {
          name: "Rust on WSL",
          filters,
          sort: "name",
          direction: "asc",
          group: false,
          columns: ["languages", "databases", "locations"],
        });
        assert.equal(saved.status, 201);
        assert.deepEqual(saved.body.filters, filters);
        assert.equal(saved.body.groupBy, "lifecycle");
        assert.deepEqual(saved.body.cardFields, []);
        const reordered = ["locations", "databases", "languages"];
        const patched = await call("views/" + saved.body.id, "PATCH", {
          version: saved.body.version,
          group: true,
          groupBy: "labels",
          columns: reordered,
        });
        assert.equal(patched.status, 200);
        assert.equal(patched.body.groupBy, "labels");
        assert.deepEqual(patched.body.columns, reordered);
        const readBack = (await call("views")).body.find(
          (view: { id: string }) => view.id === saved.body.id,
        );
        assert.equal(readBack.groupBy, "labels");
        assert.deepEqual(readBack.cardFields, []);
        assert.deepEqual(readBack.columns, reordered);
        assert.equal(
          (
            await call("views/" + saved.body.id, "PATCH", {
              version: patched.body.version,
              groupBy: "invalid",
            })
          ).status,
          422,
        );

        assert.equal(
          (
            await call(
              "projects?filters=" + encodeURIComponent(JSON.stringify(filters)),
            )
          ).body.total,
          1,
        );
        assert.equal((await call("projects?filters=broken")).status, 422);
      },
    );
    await t.test(
      "Client scopes and immediate token revocation are enforced",
      async () => {
        const ro = await call("tokens", "POST", {
          name: "Reader",
          scope: "read",
        });
        token = ro.body.token;
        const anonymous = cookie;
        cookie = "";
        assert.equal(
          (
            await call("projects", "GET", undefined, {
              Authorization: "Bearer " + token,
            })
          ).status,
          200,
        );
        assert.equal(
          (
            await call(
              "projects",
              "POST",
              { name: "Denied" },
              { Authorization: "Bearer " + token, "Idempotency-Key": "denied" },
            )
          ).status,
          403,
        );
        assert.equal(
          (
            await call("tokens", "GET", undefined, {
              Authorization: "Bearer " + token,
            })
          ).status,
          403,
        );
        cookie = anonymous;
        assert.equal(
          (await call("tokens/" + ro.body.id, "DELETE")).status,
          200,
        );
        cookie = "";
        assert.equal(
          (
            await call("projects", "GET", undefined, {
              Authorization: "Bearer " + token,
            })
          ).status,
          401,
        );
        cookie = anonymous;
      },
    );
    await t.test(
      "GitHub branch history, human attribution, counts, coalescing, uniqueness, and failure retention",
      async () => {
        const { privateKey } = generateKeyPairSync("rsa", {
          modulusLength: 2048,
          privateKeyEncoding: { type: "pkcs8", format: "pem" },
          publicKeyEncoding: { type: "spki", format: "pem" },
        });
        process.env.GITHUB_APP_ID = "123";
        process.env.GITHUB_CLIENT_ID = "id";
        process.env.GITHUB_CLIENT_SECRET = "secret";
        process.env.GITHUB_APP_PRIVATE_KEY = privateKey;
        await mutate((r) => {
          r.installations = [1];
        });
        const originalFetch = global.fetch;
        let fail = false;
        let graphFailure = false;
        let requests = 0;
        const now = Date.now(),
          humanOld = new Date(now - 8 * 86400000).toISOString(),
          rebased = new Date(now - 1000).toISOString();
        const commit = (bot: boolean, date: string) => ({
          sha: bot ? "bot" : "human",
          html_url: "https://github.com/example/repo/commit/" + date,
          author: {
            login: bot ? "dependabot[bot]" : "owner",
            type: bot ? "Bot" : "User",
          },
          commit: {
            author: {
              name: bot ? "dependabot[bot]" : "Owner",
              email: bot
                ? "dependabot[bot]@users.noreply.github.com"
                : "owner@example.com",
            },
            committer: { date, name: "Owner", email: "owner@example.com" },
          },
        });
        global.fetch = async (input, init) => {
          requests++;
          const u = new URL(String(input));
          if (fail)
            return Response.json({ message: "Unavailable" }, { status: 503 });
          if (u.pathname.endsWith("/access_tokens"))
            return Response.json({ token: "installation-token" });
          if (u.pathname === "/installation/repositories")
            return Response.json({
              repositories: [
                {
                  id: 42,
                  full_name: "example/repo",
                  html_url: "https://github.com/example/repo",
                  description: "repo",
                },
              ],
            });
          if (u.pathname === "/repositories/42")
            return Response.json({
              full_name: "example/repo",
              html_url: "https://github.com/example/repo",
              archived: false,
            });
          if (u.pathname === "/graphql") {
            if (graphFailure)
              return Response.json({
                data: { repository: null },
                errors: [{ message: "Access unavailable" }],
              });
            const request = JSON.parse(String(init?.body));
            assert.deepEqual(request.variables, {
              owner: "example",
              name: "repo",
            });
            return Response.json({
              data: {
                repository: {
                  open: { totalCount: 8 },
                  closed: { totalCount: 23 },
                },
              },
            });
          }
          if (u.pathname.endsWith("/languages"))
            return Response.json({ TypeScript: 100 });
          if (u.pathname.endsWith("/branches"))
            return Response.json([{ name: "main" }, { name: "feature" }]);
          if (u.pathname.endsWith("/commits"))
            return Response.json(
              u.searchParams.get("sha") === "main"
                ? [
                    commit(true, new Date(now).toISOString()),
                    commit(false, humanOld),
                  ]
                : [commit(false, rebased)],
            );
          throw new Error("Unexpected GitHub URL " + u);
        };
        try {
          await mutate((r) => {
            r.installations = [1, 2];
          });
          const first = (await call("github/repositories?cursor=0")).body;
          assert.equal(first.items[0].fullName, "example/repo");
          assert.equal(first.items[0].installationId, 1);
          assert.equal(first.next, 20);
          const last = (await call("github/repositories?cursor=" + first.next))
            .body;
          assert.equal(last.items[0].installationId, 2);
          assert.equal(last.next, null);
          await mutate((r) => {
            r.installations = [1];
          });
          const attached = await call(
            `projects/${projectId}/repositories`,
            "POST",
            { version, repository: "example/repo" },
          );
          assert.equal(attached.status, 201);
          version = attached.body.version;
          assert.equal(
            scheduled.length,
            1,
            "repository attachment schedules initial observation",
          );
          const repoId = attached.body.repositories[0].id;
          assert.equal(
            (
              await call(`projects/${projectId}/repositories`, "POST", {
                version,
                repository: "example/repo",
              })
            ).status,
            409,
          );
          assert.equal(
            (
              await call(
                "register",
                "POST",
                { repository: "example/repo", name: "Duplicate" },
                { "Idempotency-Key": "register-dup" },
              )
            ).status,
            409,
          );
          assert.equal(
            scheduled.length,
            1,
            "failed duplicate attaches do not schedule",
          );
          const before = requests;
          const results = await Promise.all([
            refreshRepository(repoId),
            refreshRepository(repoId),
          ]);
          assert.deepEqual(results[0], results[1]);
          assert.ok(requests - before < 15);
          const context = (await call(`projects/${projectId}/context`)).body;
          assert.equal(context.derived.lastWorked, rebased);
          assert.equal(context.derived.issues.open, 8);
          assert.equal(context.derived.issues.total, 31);
          assert.equal(context.derived.computed, "Active");
          assert.deepEqual(context.languages, ["Rust"]);
          assert.deepEqual(context.repositories[0].observation.languages, [
            "TypeScript",
          ]);
          graphFailure = true;
          await refreshRepository(repoId);
          const graphRetained = (await call(`projects/${projectId}/context`))
            .body;
          assert.equal(graphRetained.derived.lastWorked, rebased);
          assert.equal(graphRetained.derived.issues.total, 31);
          assert.equal(
            graphRetained.repositories[0].observation.status,
            "failed",
          );
          graphFailure = false;
          fail = true;
          await refreshRepository(repoId);
          const retained = (await call(`projects/${projectId}/context`)).body;
          assert.equal(retained.derived.lastWorked, rebased);
          assert.equal(retained.derived.issues.total, 31);
          assert.equal(retained.repositories[0].observation.status, "failed");
          assert.equal(botAttribution(commit(true, rebased)).bot, true);
        } finally {
          global.fetch = originalFetch;
        }
      },
    );
    await t.test(
      "All manual statuses persist without GitHub repositories; Automatic restores computed activity",
      async () => {
        const created = await call(
          "projects",
          "POST",
          { name: "Unity game", projectType: "Game", manualIntent: "Active" },
          { "Idempotency-Key": "unity-manual-status" },
        );
        assert.equal(created.status, 201);
        const id = created.body.id;
        let v = created.body.version;
        for (const manualIntent of [
          "Active",
          "Paused",
          "Finished",
          "Archived",
          "Inbox",
        ] as const) {
          const changed = await call(`projects/${id}`, "PATCH", {
            version: v,
            manualIntent,
          });
          assert.equal(changed.status, 200);
          v = changed.body.version;
          await closeStore();
          const saved = (await call(`projects/${id}/context`)).body;
          assert.equal(saved.manualIntent, manualIntent);
          assert.equal(saved.derived.displayed, manualIntent);
          assert.equal(saved.derived.computed, "Inbox");
          assert.equal(saved.derived.lastWorked, null);
          assert.deepEqual(saved.repositories, []);
          assert.equal(
            (await call("export")).body.projects.find(
              (p: { id: string }) => p.id === id,
            ).manualIntent,
            manualIntent,
          );
        }
        assert.equal(
          (
            await call(`projects/${id}`, "PATCH", {
              version: v,
              manualIntent: "Invalid",
            })
          ).status,
          422,
        );
        const automatic = await call(`projects/${id}`, "PATCH", {
          version: v,
          manualIntent: null,
        });
        assert.equal(automatic.status, 200);
        const saved = (await call(`projects/${id}`)).body;
        assert.equal(saved.manualIntent, null);
        assert.equal(saved.derived.displayed, "Inbox");
        const trash = await call(`projects/${id}`, "DELETE", {
          version: automatic.body.version,
        });
        assert.equal(
          (
            await call(`projects/${id}/purge`, "DELETE", {
              version: trash.body.version,
              confirm: "Unity game",
            })
          ).status,
          200,
        );
      },
    );
    await t.test(
      "SQLite persists through reconnect; Trash retains relationships; export is credential-free; restore and purge",
      async () => {
        await closeStore();
        assert.equal((await call("projects/" + projectId)).status, 200);
        const deleted = await call("projects/" + projectId, "DELETE", {
          version,
        });
        version = deleted.body.version;
        assert.equal((await call("projects")).body.total, 0);
        assert.equal((await call("projects?trash=true")).body.total, 1);
        const exported = (await call("export")).body;
        assert.equal(exported.projects[0].repositories.length, 1);
        assert.equal(exported.projects[0].resources.length, 1);
        assert.equal(exported.projects[0].sessions.length, 1);
        assert.equal(exported.locations.length, 1);
        assert.equal(exported.views.length, 1);
        assert.equal("tokens" in exported, false);
        assert.equal("github" in exported, false);
        const restored = await call(`projects/${projectId}/restore`, "POST", {
          version,
        });
        version = restored.body.version;
        assert.equal((await call("projects")).body.total, 1);
        assert.equal(
          (
            await call(`projects/${projectId}/purge`, "DELETE", {
              version,
              confirm: restored.body.name,
            })
          ).status,
          409,
        );
        const trash = await call("projects/" + projectId, "DELETE", {
          version,
        });
        version = trash.body.version;
        assert.equal(
          (
            await call(`projects/${projectId}/purge`, "DELETE", {
              version,
              confirm: "wrong",
            })
          ).status,
          422,
        );
        assert.equal(
          (
            await call(`projects/${projectId}/purge`, "DELETE", {
              version,
              confirm: trash.body.name,
            })
          ).status,
          200,
        );
        assert.equal((await call("projects/" + projectId)).status, 404);
        assert.equal(
          (
            await call(
              "projects",
              "POST",
              { name: "Idea" },
              { "Idempotency-Key": "capture-1" },
            )
          ).status,
          410,
        );
      },
    );
    await t.test("Browser cross-origin writes rejected", async () => {
      assert.equal(
        (
          await call(
            "projects",
            "POST",
            { name: "x" },
            { Origin: "https://untrusted.example", "Idempotency-Key": "csrf" },
          )
        ).status,
        403,
      );
    });
  } finally {
    await closeStore();
    await rm(dir, { recursive: true, force: true });
  }
});
