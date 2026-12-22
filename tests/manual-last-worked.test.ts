import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { handleApi } from "../lib/api";
import { closeStore } from "../lib/store";
import {
  derived,
  emptyObservation,
  freshRegistry,
  makeProject,
  projectInput,
  queryProjects,
} from "../lib/domain";
import { importPortable } from "../lib/portable";

test("Manual activity combines with detected commits and drives lifecycle, sorting, and filters", () => {
  const now = Date.parse("2026-10-09T12:00:00Z");
  const manual = "2026-10-08T12:00:00.000Z";
  const p = makeProject(
    projectInput.parse({
      name: "Manual work",
      manualIntent: null,
      manualLastWorkedAt: manual,
    }),
  );
  assert.equal(derived(p, 7, now).lastWorked, manual);
  assert.equal(derived(p, 7, now).lastWorkedSource, "manual");
  assert.equal(derived(p, 7, now).computed, "Active");
  assert.equal(derived(p, 7, now + 8 * 86400000).computed, "Paused");
  const older = makeProject(
    projectInput.parse({
      name: "Older",
      manualLastWorkedAt: "2026-10-01T00:00:00Z",
    }),
  );
  assert.equal(
    queryProjects(
      { ...freshRegistry(), projects: [older, p] },
      { sort: "lastWorked", direction: "desc" },
      false,
    )[0].id,
    p.id,
  );
  assert.equal(
    queryProjects(
      { ...freshRegistry(), projects: [older, p] },
      {
        filters: [
          { field: "lastWorked", operator: "after", value: "2026-10-07" },
        ],
      },
      false,
    ).length,
    1,
  );
  p.repositories.push({
    id: "repo",
    githubId: 1,
    fullName: "owner/repo",
    url: "https://github.com/owner/repo",
    role: "",
    observation: {
      ...emptyObservation(),
      status: "ok",
      archived: false,
      lastCommit: "2026-10-07T12:00:00.000Z",
    },
  });
  assert.equal(derived(p, 7, now).lastWorked, manual);
  p.repositories[0].observation.lastCommit = "2026-10-09T10:00:00.000Z";
  assert.equal(derived(p, 7, now).lastWorkedSource, "github");
  assert.equal(
    derived(p, 7, now).lastWorked,
    p.repositories[0].observation.lastCommit,
  );
  assert.equal(p.manualLastWorkedAt, manual);
  p.manualLastWorkedAt = null;
  assert.equal(derived(p, 7, now).lastWorkedSource, "github");
  p.repositories = [];
  assert.equal(derived(p, 7, now).lastWorked, null);
  assert.equal(derived(p, 7, now).computed, "Inbox");
});

test("Agents can version-edit manual Last worked; permissions, validation, persistence and portability apply", async () => {
  const dir = await mkdtemp(join(tmpdir(), "harbor-manual-work-"));
  process.env.HARBOR_DATABASE_PATH = join(dir, "registry.db");
  delete process.env.DATABASE_URL;
  delete process.env.LIBSQL_URL;
  process.env.HARBOR_SESSION_SECRET =
    "manual-last-worked-session-secret-32-chars";
  process.env.HARBOR_BOOTSTRAP_SECRET = "manual-work-owner";
  let cookie = "";
  async function call(
    path: string,
    method = "GET",
    body?: unknown,
    token?: string,
  ) {
    const req = new Request("http://localhost:3210/api/" + path, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(token
          ? { Authorization: "Bearer " + token }
          : cookie
            ? { Cookie: cookie }
            : {}),
        ...(method === "POST" && path === "projects"
          ? { "Idempotency-Key": "manual-work-project" }
          : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const res = await handleApi(req, path.split("/").filter(Boolean));
    return { status: res.status, body: await res.json(), res };
  }
  try {
    const login = await call("auth/bootstrap", "POST", {
      secret: "manual-work-owner",
    });
    assert.equal(login.status, 200);
    cookie = login.res.headers.get("set-cookie")!.split(";")[0];
    assert.equal((await call("health")).body.features.manualLastWorked, true);
    const created = await call("projects", "POST", {
      name: "Non-code project",
      manualIntent: null,
    });
    assert.equal(created.status, 201);
    const id = created.body.id;
    const write = await call("tokens", "POST", {
      name: "Coding agent",
      scope: "write",
    });
    const read = await call("tokens", "POST", {
      name: "Viewer",
      scope: "read",
    });
    const stamp = new Date(Date.now() - 86400000 + 8 * 3600000)
      .toISOString()
      .replace("Z", "+08:00");
    const changed = await call(
      "projects/" + id,
      "PATCH",
      { version: 1, manualLastWorkedAt: stamp },
      write.body.token,
    );
    assert.equal(changed.status, 200);
    assert.equal(
      changed.body.manualLastWorkedAt,
      new Date(stamp).toISOString(),
    );
    assert.equal(changed.body.version, 2);
    assert.equal(
      (
        await call(
          "projects/" + id,
          "PATCH",
          { version: 1, manualLastWorkedAt: null },
          write.body.token,
        )
      ).status,
      409,
    );
    assert.equal(
      (
        await call(
          "projects/" + id,
          "PATCH",
          { version: 2, manualLastWorkedAt: null },
          read.body.token,
        )
      ).status,
      403,
    );
    for (const date of [
      "garbage",
      "2026-02-30T00:00:00Z",
      "2999-01-01T00:00:00Z",
    ])
      assert.equal(
        (
          await call(
            "projects/" + id,
            "PATCH",
            { version: 2, manualLastWorkedAt: date },
            write.body.token,
          )
        ).status,
        422,
      );
    const renamed = await call(
      "projects/" + id,
      "PATCH",
      { version: 2, description: "Actual work" },
      write.body.token,
    );
    assert.equal(
      renamed.body.manualLastWorkedAt,
      changed.body.manualLastWorkedAt,
    );
    await closeStore();
    const context = (
      await call(
        "projects/" + id + "/context",
        "GET",
        undefined,
        write.body.token,
      )
    ).body;
    assert.equal(context.manualLastWorkedAt, changed.body.manualLastWorkedAt);
    assert.equal(context.derived.lastWorkedSource, "manual");
    assert.equal(context.derived.computed, "Active");
    assert.equal(context.derived.observedLastWorked, null);
    const exported = (await call("export")).body;
    const imported = freshRegistry();
    importPortable(imported, exported);
    assert.equal(
      imported.projects[0].manualLastWorkedAt,
      changed.body.manualLastWorkedAt,
    );
    const legacy = structuredClone(exported);
    delete legacy.projects[0].manualLastWorkedAt;
    const legacyRegistry = freshRegistry();
    importPortable(legacyRegistry, legacy);
    assert.equal(derived(legacyRegistry.projects[0]).lastWorked, null);
    const cleared = await call(
      "projects/" + id,
      "PATCH",
      { version: renamed.body.version, manualLastWorkedAt: null },
      write.body.token,
    );
    assert.equal(cleared.status, 200);
    assert.equal(
      (await call("projects/" + id + "/context")).body.derived.lastWorked,
      null,
    );
  } finally {
    await closeStore();
    await rm(dir, { recursive: true, force: true });
  }
});
