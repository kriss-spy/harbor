import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { handleApi } from "../lib/api";
import { sessionToken, hash } from "../lib/auth";
import { readRegistry, mutate, closeStore } from "../lib/store";
import { advanceUpdate, updateStatus } from "../lib/updates";
import { compareVersions } from "../lib/update-contract";

const commit = "a".repeat(40),
  previousCommit = "b".repeat(40);
const release = {
  id: 9,
  draft: false,
  prerelease: true,
  tag_name: "v2.0.0-beta.3",
  body: "A tested release.",
  assets: [
    { id: 10, name: "harbor-release.json", size: 200 },
    { id: 11, name: "harbor-2.0.0-beta.3.tar.gz", size: 1024 },
  ],
};
const manifest = {
  format: 1,
  version: "2.0.0-beta.3",
  commit,
  schemaVersion: 1,
  archive: {
    name: "harbor-2.0.0-beta.3.tar.gz",
    sha256: "c".repeat(64),
    size: 1024,
  },
};

test("release ordering handles previews and numeric prerelease identifiers", () => {
  assert.equal(compareVersions("2.0.0-beta.10", "2.0.0-beta.2"), 1);
  assert.equal(compareVersions("2.0.0", "2.0.0-rc.9"), 1);
  assert.equal(compareVersions("2.0.0-beta.2", "2.0.0-beta.2"), 0);
  assert.equal(compareVersions("10.0.0", "9.9.9"), 1);
});
test("owner update API stages, verifies, switches, recovers and rejects unsafe requests", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "harbor-update-test-"));
  const originalFetch = globalThis.fetch,
    originalEnv = { ...process.env },
    originalNow = Date.now;
  process.env.HARBOR_DATABASE_PATH = join(dir, "registry.db");
  delete process.env.DATABASE_URL;
  delete process.env.LIBSQL_URL;
  delete process.env.VERCEL;
  process.env.HARBOR_SESSION_SECRET = "update-test-secret-".repeat(4);
  process.env.HARBOR_BASE_URL = "https://harbor.example";
  let cookie = "";
  let creates = 0,
    promotions = 0,
    rollbacks = 0,
    production = "dpl_previous",
    failStage = false,
    failLive = false,
    unknownCreate = false,
    creatingError = 0,
    tagCommit = commit,
    schemaVersion = 1;
  let helperStatus = "building";
  let helperJobs = 0;
  let helperReject = 0;
  const requests: { url: string; body: any; authorization: string | null }[] =
    [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    const payload = init?.body ? JSON.parse(String(init.body)) : undefined;
    requests.push({
      url: url.toString(),
      body: payload,
      authorization: new Headers(init?.headers).get("authorization"),
    });
    if (url.hostname === "api.github.com") {
      if (url.pathname.endsWith("/releases")) return Response.json([release]);
      if (url.pathname.endsWith("/releases/assets/10"))
        return Response.json({ ...manifest, schemaVersion });
      if (url.pathname.includes("/git/ref/"))
        return Response.json({ object: { type: "commit", sha: tagCommit } });
      if (url.pathname.endsWith("/harbor")) return Response.json({ id: 123 });
    }
    if (url.hostname === "api.vercel.com") {
      if (url.pathname === "/v9/projects/prj_test")
        return Response.json({
          id: "prj_test",
          name: "harbor",
          targets: { production: { id: production } },
        });
      if (url.pathname === "/v13/deployments") {
        creates++;
        if (creatingError) return Response.json({}, { status: creatingError });
        if (unknownCreate) throw Error("connection dropped");
        return Response.json({ id: "dpl_new" });
      }
      if (url.pathname === "/v7/deployments") {
        const j = (await readRegistry()).updateState!.job!;
        return Response.json({
          deployments: [{ uid: "dpl_new", meta: { harborUpdateId: j.id } }],
        });
      }
      if (url.pathname === "/v13/deployments/dpl_new") {
        const j = (await readRegistry()).updateState!.job!;
        return Response.json({
          id: "dpl_new",
          projectId: "prj_test",
          readyState: "READY",
          url: "staged.vercel.app",
          meta: { harborUpdateId: j.id },
        });
      }
      if (url.pathname.includes("/promote/")) {
        promotions++;
        production = "dpl_new";
        return Response.json({});
      }
      if (url.pathname.includes("/rollback/")) {
        rollbacks++;
        production = "dpl_previous";
        return Response.json({});
      }
    }
    if (url.pathname === "/api/health") {
      const r = await readRegistry();
      const old =
        url.hostname === "harbor.example" && production === "dpl_previous";
      return Response.json({
        ok: !(url.hostname === "staged.vercel.app" ? failStage : failLive),
        version: old ? "2.0.0-beta.2" : manifest.version,
        commit: old ? previousCommit : commit,
        schemaVersion: 1,
        installationId: r.installationId,
        storage: "sqlite",
      });
    }
    if (url.hostname === "127.0.0.1") {
      if (url.pathname === "/health")
        return Response.json({ ok: true, format: 1, storage: "sqlite" });
      if (url.pathname === "/jobs") {
        if (helperReject) return Response.json({}, { status: helperReject });
        helperJobs++;
        assert.equal(payload.release.commit, commit);
        return Response.json(
          { id: payload.id, status: "queued", version: manifest.version },
          { status: 202 },
        );
      }
      if (url.pathname.startsWith("/jobs/"))
        return Response.json({
          id: url.pathname.split("/").pop(),
          status: helperStatus,
          version: manifest.version,
        });
    }
    throw Error("Unexpected network request: " + url);
  };
  async function call(
    path: string,
    method = "GET",
    body?: unknown,
    headers: Record<string, string> = {},
  ) {
    const response = await handleApi(
      new Request("https://harbor.example/api/" + path, {
        method,
        headers: {
          cookie,
          origin: "https://harbor.example",
          "content-type": "application/json",
          ...headers,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
      path.split("/"),
    );
    return { status: response.status, data: await response.json() };
  }
  const config = (
    version: number,
    provider: "vercel" | "self-hosted" = "vercel",
  ) => ({
    version,
    provider,
    repository: "kriss-spy/harbor",
    channel: "preview",
    projectId: "prj_test",
    teamId: "",
    updaterUrl: "http://127.0.0.1:3211",
    releaseToken: "release-private-token",
    vercelToken: "vercel-private-token",
    updaterToken: "helper-private-token",
  });
  const expected = { releaseId: release.id, commit };
  async function resetJob() {
    Date.now = originalNow;
    await mutate((r) => {
      if (r.updateState) delete r.updateState.job;
    });
    production = "dpl_previous";
    failStage = false;
    failLive = false;
    unknownCreate = false;
    creatingError = 0;
  }
  try {
    assert.equal((await call("updates")).status, 401);
    cookie = `harbor_session=${await sessionToken("owner", 0)}`;
    await t.test(
      "owner-only access, CSRF and encrypted credentials",
      async () => {
        await mutate((r) => {
          r.tokens.push({
            id: "client",
            name: "Agent",
            hash: hash("write-client"),
            scope: "write",
            createdAt: new Date().toISOString(),
            revokedAt: null,
          });
        });
        assert.equal(
          (
            await call("updates", "GET", undefined, {
              authorization: "Bearer write-client",
            })
          ).status,
          403,
        );
        assert.equal(
          (
            await call("updates/check", "POST", undefined, {
              origin: "https://evil.example",
            })
          ).status,
          403,
        );
        const result = await call("updates/config", "PATCH", config(0));
        assert.equal(result.status, 200);
        assert.equal(result.data.config.version, 1);
        assert.equal(result.data.config.vercelTokenConfigured, true);
        assert.ok(!JSON.stringify(result.data).includes("private-token"));
        assert.ok(
          !(await readRegistry()).updateConfig!.includes("private-token"),
        );
        assert.equal(
          (await call("updates/config", "PATCH", config(0))).status,
          409,
        );
        for (const path of ["registry", "export"])
          assert.ok(
            !JSON.stringify((await call(path)).data).includes("updateConfig"),
          );
      },
    );
    await t.test(
      "release checks validate manifest, tag, channel, and compatibility",
      async () => {
        let s = await call("updates/check", "POST");
        assert.equal(s.status, 200);
        assert.equal(s.data.release.version, manifest.version);
        tagCommit = previousCommit;
        s = await call("updates/check", "POST");
        assert.equal(s.data.release, null);
        assert.match(s.data.checkError, /tag/);
        tagCommit = commit;
        schemaVersion = 2;
        s = await call("updates/check", "POST");
        assert.match(s.data.checkError, /migration/);
        schemaVersion = 1;
        s = await call("updates/config", "PATCH", {
          ...config(1),
          channel: "stable",
        });
        assert.equal(s.status, 200);
        assert.equal((await call("updates/check", "POST")).data.release, null);
        assert.equal(
          (await call("updates/config", "PATCH", config(2))).status,
          200,
        );
      },
    );
    await t.test(
      "a backed-up pinned release is staged before production is switched",
      async () => {
        const s = await call("updates/start", "POST", expected);
        assert.equal(s.status, 202);
        assert.equal(s.data.job.backupReady, true);
        const backup = await call("updates/backups/" + s.data.job.backupId);
        assert.equal(backup.status, 200);
        assert.equal(backup.data.registry.schemaVersion, 1);
        assert.equal(backup.data.registry.updateState, undefined);
        assert.equal(
          (await call("updates/start", "POST", expected)).data.job.id,
          s.data.job.id,
        );
        assert.equal(
          (await call("updates/config", "PATCH", config(3))).status,
          409,
        );
        assert.equal(creates, 0);
        await advanceUpdate();
        assert.equal(creates, 1);
        assert.equal(promotions, 0);
        const payload = requests.find(
          (r) => r.url.includes("/v13/deployments") && r.body,
        )?.body;
        assert.equal(payload.autoAssignCustomDomains, false);
        assert.equal(payload.target, "production");
        assert.equal(payload.gitSource.sha, commit);
        await advanceUpdate();
        assert.equal((await updateStatus()).job!.phase, "promoting");
        assert.equal(promotions, 0);
        await advanceUpdate();
        await advanceUpdate();
        await advanceUpdate();
        assert.equal((await updateStatus()).job!.phase, "complete");
        assert.equal(promotions, 1);
        assert.ok(
          !JSON.stringify((await call("updates")).data).includes(
            "private-token",
          ),
        );
        assert.equal((await call("updates/rollback", "POST")).status, 202);
        await advanceUpdate();
        await advanceUpdate();
        assert.equal(rollbacks, 1);
        assert.equal((await updateStatus()).job!.phase, "rolled-back");
      },
    );
    await t.test("bad staging health never switches production", async () => {
      await resetJob();
      failStage = true;
      const before = promotions;
      await call("updates/start", "POST", expected);
      await advanceUpdate();
      await advanceUpdate();
      assert.equal((await updateStatus()).job!.phase, "failed");
      assert.equal(promotions, before);
      assert.equal(production, "dpl_previous");
    });
    await t.test(
      "unknown create outcomes reconcile without a second deployment",
      async () => {
        await resetJob();
        unknownCreate = true;
        const before = creates;
        await call("updates/start", "POST", expected);
        await advanceUpdate();
        assert.equal((await updateStatus()).job!.phase, "creating");
        await advanceUpdate();
        assert.equal((await updateStatus()).job!.phase, "deploying");
        assert.equal(creates, before + 1);
      },
    );
    await t.test(
      "confirmed rejected requests fail without trapping configuration",
      async () => {
        await resetJob();
        creatingError = 403;
        await call("updates/start", "POST", expected);
        await advanceUpdate();
        assert.equal((await updateStatus()).job!.phase, "failed");
      },
    );
    await t.test(
      "live health failure rolls back after its grace period",
      async () => {
        await resetJob();
        await call("updates/start", "POST", expected);
        await advanceUpdate();
        await advanceUpdate();
        await advanceUpdate();
        await advanceUpdate();
        assert.equal((await updateStatus()).job!.phase, "verifying");
        failLive = true;
        Date.now = () => originalNow() + 121000;
        await advanceUpdate();
        assert.equal((await updateStatus()).job!.phase, "rolling-back");
        failLive = false;
        await advanceUpdate();
        await advanceUpdate();
        assert.equal((await updateStatus()).job!.phase, "rolled-back");
      },
    );
    await t.test(
      "self-hosted helper is loopback-only and resumes its durable job",
      async () => {
        await resetJob();
        let s = await call("updates/config", "PATCH", {
          ...config(3, "self-hosted"),
          updaterUrl: "https://evil.example",
        });
        assert.equal(s.status, 422);
        s = await call("updates/config", "PATCH", config(3, "self-hosted"));
        assert.equal(s.status, 200);
        s = await call("updates/start", "POST", expected);
        assert.equal(s.status, 202);
        const id = s.data.job.id;
        await advanceUpdate();
        assert.equal(helperJobs, 1);
        await closeStore();
        await advanceUpdate();
        assert.equal((await updateStatus()).job!.id, id);
        helperStatus = "complete";
        await advanceUpdate();
        assert.equal((await updateStatus()).job!.phase, "complete");
        assert.equal(
          requests.filter(
            (r) =>
              r.url.includes("127.0.0.1") &&
              r.authorization !== "Bearer helper-private-token",
          ).length,
          0,
        );
      },
    );
    await t.test(
      "permanent helper admission rejection lets the owner repair its connection",
      async () => {
        await resetJob();
        helperReject = 400;
        await call("updates/start", "POST", expected);
        await advanceUpdate();
        assert.equal((await updateStatus()).job!.phase, "failed");
        helperReject = 0;
      },
    );
    await t.test(
      "disconnecting invalidates rollback instead of targeting a different connection",
      async () => {
        await resetJob();
        helperReject = 0;
        const version = (await updateStatus()).config.version;
        assert.equal(
          (await call("updates/config", "PATCH", config(version))).status,
          200,
        );
        await call("updates/start", "POST", expected);
        for (let i = 0; i < 5; i++) await advanceUpdate();
        assert.equal((await updateStatus()).job!.phase, "complete");
        assert.equal((await updateStatus()).canRollback, true);
        const currentVersion = (await updateStatus()).config.version;
        assert.equal(
          (
            await call("updates/config", "PATCH", {
              ...config(currentVersion),
              projectId: "prj_other",
            })
          ).status,
          200,
        );
        assert.equal((await updateStatus()).canRollback, false);
        assert.equal((await call("updates/rollback", "POST")).status, 409);
        assert.equal((await call("updates/config", "DELETE")).status, 200);
        assert.equal((await call("updates/rollback", "POST")).status, 409);
        assert.equal((await updateStatus()).job!.phase, "complete");
      },
    );
  } finally {
    Date.now = originalNow;
    globalThis.fetch = originalFetch;
    await closeStore();
    for (const k of Object.keys(process.env))
      if (!(k in originalEnv)) delete process.env[k];
    Object.assign(process.env, originalEnv);
    await rm(dir, { recursive: true, force: true });
  }
});
