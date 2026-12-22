import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHmac } from "node:crypto";
import { handleApi } from "../lib/api";
import { closeStore, mutate, readRegistry } from "../lib/store";
import {
  emptyObservation,
  derived,
  freshRegistry,
  makeProject,
  projectInput,
} from "../lib/domain";
import { assertRepositoryAssociation } from "../lib/repository-scope";
test("beta2 APIs preserve edits across bulk conflicts, finance import retries, custom properties, portable replay and offline capture", async () => {
  const dir = await mkdtemp(join(tmpdir(), "harbor-beta2-"));
  process.env.DATABASE_URL = "";
  process.env.LIBSQL_URL = "";
  process.env.HARBOR_DATABASE_PATH = join(dir, "db");
  process.env.HARBOR_BOOTSTRAP_SECRET = "beta2-owner";
  process.env.HARBOR_SESSION_SECRET = "beta2-owner-session-secret-at-least-32";
  let cookie = "";
  const call = async (
    path: string,
    method = "GET",
    input?: unknown,
    key = "beta2-create",
  ) => {
    const res = await handleApi(
      new Request("http://localhost/api/" + path, {
        method,
        headers: {
          Cookie: cookie,
          "Content-Type": "application/json",
          "Idempotency-Key": key,
        },
        body: input === undefined ? undefined : JSON.stringify(input),
      }),
      path.split("?")[0].split("/"),
    );
    return { status: res.status, data: await res.json(), res };
  };
  try {
    cookie = (
      await call("auth/bootstrap", "POST", { secret: "beta2-owner" })
    ).res.headers
      .get("set-cookie")!
      .split(";")[0];
    const a = (
        await call("projects", "POST", {
          name: "A",
          description: "Keep me",
          languages: ["Rust"],
        })
      ).data,
      b = (await call("projects", "POST", { name: "B" }, "create-b")).data;
    const def = (
      await call("property-definitions", "POST", {
        name: "Priority",
        type: "number",
      })
    ).data;
    assert.equal(
      (
        await call("projects/" + a.id, "PATCH", {
          version: 1,
          properties: { [def.id]: "wrong" },
        })
      ).status,
      422,
    );
    assert.equal(
      (
        await call("projects/" + a.id, "PATCH", {
          version: 1,
          properties: { [def.id]: 5 },
        })
      ).status,
      200,
    );
    const bulk = (
      await call("projects/bulk", "PATCH", {
        items: [
          { id: a.id, version: 1, patch: { manualIntent: "Finished" } },
          { id: b.id, version: 1, patch: { manualIntent: "Finished" } },
        ],
      })
    ).data;
    assert.deepEqual(
      bulk.results.map((v: { status: number }) => v.status),
      [409, 200],
    );
    const reread = (await call("projects/" + a.id)).data;
    assert.equal(reread.description, "Keep me");
    assert.deepEqual(reread.languages, ["Rust"]);
    assert.equal(
      (await call("property-definitions/" + def.id, "DELETE", { version: 1 }))
        .status,
      409,
    );
    const entry = {
      kind: "cost",
      amount: 12000,
      currency: "USD",
      date: "2026-10-01",
      source: "AWS",
      origin: "provider",
      externalId: "account/project/2026-10",
      estimated: true,
    };
    const request = { version: 2, entries: [entry] };
    const first = await call(
      "projects/" + a.id + "/finance/import",
      "POST",
      request,
      "finance-import",
    );
    assert.equal(first.status, 200);
    assert.equal(first.data.version, 3);
    assert.deepEqual(
      (
        await call(
          "projects/" + a.id + "/finance/import",
          "POST",
          request,
          "finance-import",
        )
      ).data,
      first.data,
    );
    assert.equal(
      (
        await call(
          "projects/" + a.id + "/finance/import",
          "POST",
          {
            version: 3,
            entries: [{ ...entry, amount: 13000, estimated: false }],
          },
          "finance-revision",
        )
      ).data.updated,
      1,
    );
    const summary = await call("projects/" + a.id + "/finance?period=2026-10");
    assert.equal(summary.status, 200);
    assert.equal(summary.data.summary[0].costs, null);
    assert.equal(summary.data.summary[0].knownCosts, 13000);
    const snapshot = (await call("export")).data;
    assert.equal(
      (await call("import", "POST", snapshot, "portable")).status,
      200,
    );
    const captured = await call(
      "capture",
      "POST",
      {
        name: "Offline idea",
        description: "Saved safely",
        url: "https://example.com/",
      },
      "capture-key",
    );
    assert.equal(captured.status, 201);
    assert.equal(captured.data.resources.length, 1);
    assert.equal(
      (
        await call(
          "capture",
          "POST",
          {
            name: "Offline idea",
            description: "Saved safely",
            url: "https://example.com/",
          },
          "capture-key",
        )
      ).data.id,
      captured.data.id,
    );
    assert.equal(
      (
        await call(
          "capture",
          "POST",
          { name: "changed", url: "" },
          "capture-key",
        )
      ).status,
      409,
    );
    const location = (
      await call("development-locations", "POST", {
        name: "Scan host",
        hostname: "scan-host",
      })
    ).data;
    let current = (await call("projects/" + a.id)).data;
    current = (
      await call(`projects/${a.id}/working-copies`, "POST", {
        version: current.version,
        locationId: location.id,
        path: "/root/app",
      })
    ).data;
    const report = {
      locationId: location.id,
      host: "scan-host",
      platform: "linux",
      scannedAt: "2026-10-07T00:00:00Z",
      status: "complete",
      gaps: [],
      copies: [],
    };
    current = (
      await call(`projects/${a.id}/companion-reports`, "POST", {
        ...report,
        version: current.version,
      })
    ).data;
    assert.equal(
      current.companionReports[0].lastSuccessfulScanAt,
      report.scannedAt,
    );
    current = (
      await call(`projects/${a.id}/companion-reports`, "POST", {
        ...report,
        version: current.version,
        status: "failed",
        scannedAt: "2026-10-08T00:00:00Z",
        lastSuccessfulScanAt: "2099-01-01T00:00:00Z",
        gaps: ["Offline"],
      })
    ).data;
    assert.equal(
      current.companionReports[0].lastSuccessfulScanAt,
      report.scannedAt,
    );
    assert.equal(current.companionReports[0].status, "failed");
    current = (
      await call(`projects/${a.id}/folder-links`, "POST", {
        version: current.version,
        workingCopyId: current.workingCopies[0].id,
        provider: "Codex",
        providerProfile: "/root/.codex",
      })
    ).data;
    const linkId = current.folderLinks[0].id;
    for (const status of ["complete", "unavailable"]) {
      current = (
        await call(`projects/${a.id}/folder-links/${linkId}/scan`, "POST", {
          version: current.version,
          scannedAt:
            status === "complete" ? report.scannedAt : "2026-10-08T00:00:00Z",
          status,
          gaps: status === "complete" ? [] : ["Source offline"],
        })
      ).data;
    }
    assert.equal(current.folderLinks[0].coverage, "unavailable");
    assert.equal(current.folderLinks[0].lastSuccessfulScanAt, report.scannedAt);
    current = (
      await call(`projects/${a.id}/folder-links/${linkId}`, "DELETE", {
        version: current.version,
      })
    ).data;
    assert.equal(current.folderLinks.length, 0);
  } finally {
    await closeStore();
    await rm(dir, { recursive: true, force: true });
  }
});
test("explicit monorepo scopes allow disjoint ownership and require deliberate overlap", () => {
  const r = freshRegistry();
  const p = makeProject(projectInput.parse({ name: "App" }));
  const repo = {
    id: "r",
    githubId: 1,
    fullName: "owner/mono",
    url: "https://github.com/owner/mono",
    role: "",
    observation: emptyObservation(),
    scope: {
      path: "apps/a",
      sharedPaths: ["packages/shared"],
      allowOverlap: false,
    },
  };
  p.repositories.push(repo);
  r.projects.push(p);
  assert.doesNotThrow(() =>
    assertRepositoryAssociation(r, "b", {
      githubId: 1,
      scope: {
        path: "apps/b",
        sharedPaths: ["packages/shared"],
        allowOverlap: false,
      },
    }),
  );
  assert.throws(() => assertRepositoryAssociation(r, "b", { githubId: 1 }));
  assert.throws(() =>
    assertRepositoryAssociation(r, "b", {
      githubId: 1,
      scope: { path: "apps/a/nested", sharedPaths: [], allowOverlap: false },
    }),
  );
});
test("signed GitHub webhooks reject invalid signatures, deduplicate deliveries and preserve last successful observations", async () => {
  const dir = await mkdtemp(join(tmpdir(), "harbor-webhook-"));
  process.env.DATABASE_URL = "";
  process.env.LIBSQL_URL = "";
  process.env.HARBOR_DATABASE_PATH = join(dir, "db");
  process.env.HARBOR_GITHUB_WEBHOOK_SECRET = "webhook-secret";
  const raw = JSON.stringify({ repository: { id: 42 } });
  const request = (sig: string) =>
    handleApi(
      new Request("http://localhost/api/github/webhook", {
        method: "POST",
        headers: {
          "x-hub-signature-256": sig,
          "x-github-delivery": "delivery",
          "x-github-event": "push",
        },
        body: raw,
      }),
      ["github", "webhook"],
    );
  try {
    const p = makeProject(projectInput.parse({ name: "Webhook" }));
    p.repositories.push({
      id: "repo",
      githubId: 42,
      fullName: "owner/repo",
      url: "https://github.com/owner/repo",
      role: "",
      observation: {
        ...emptyObservation(),
        observedAt: "2026-10-01T00:00:00Z",
      },
    });
    await mutate((r) => r.projects.push(p));
    assert.equal((await request("invalid")).status, 401);
    const sig =
      "sha256=" +
      createHmac("sha256", "webhook-secret").update(raw).digest("hex");
    assert.equal((await request(sig)).status, 202);
    assert.equal((await (await request(sig)).json()).replayed, true);
    const repo = (await readRegistry()).projects[0].repositories[0];
    assert.equal(repo.refreshQueued, true);
    assert.equal(repo.observation.observedAt, "2026-10-01T00:00:00Z");
  } finally {
    await closeStore();
    await rm(dir, { recursive: true, force: true });
  }
});

test("provider financial edits and deletions remain owner overrides across imports", async () => {
  const dir = await mkdtemp(join(tmpdir(), "harbor-finance-override-"));
  process.env.DATABASE_URL = "";
  process.env.LIBSQL_URL = "";
  process.env.HARBOR_DATABASE_PATH = join(dir, "db");
  process.env.HARBOR_SESSION_SECRET =
    "finance-overrides-long-test-session-secret";
  process.env.HARBOR_BOOTSTRAP_SECRET = "owner";
  let cookie = "";
  const call = async (
    path: string,
    method = "GET",
    input?: unknown,
    key = "key",
  ) => {
    const res = await handleApi(
      new Request("http://localhost/api/" + path, {
        method,
        headers: {
          Cookie: cookie,
          "Content-Type": "application/json",
          "Idempotency-Key": key,
        },
        body: input === undefined ? undefined : JSON.stringify(input),
      }),
      path.split("/"),
    );
    return { status: res.status, data: await res.json(), res };
  };
  try {
    cookie = (
      await call("auth/bootstrap", "POST", { secret: "owner" })
    ).res.headers
      .get("set-cookie")!
      .split(";")[0];
    const p = (
      await call("projects", "POST", { name: "Finance overrides" }, "create")
    ).data;
    const entry = {
      kind: "cost",
      amount: 100,
      currency: "USD",
      date: "2026-10-01",
      source: "AWS:account",
      externalId: "period",
      origin: "provider",
    };
    assert.equal(
      (
        await call(
          `projects/${p.id}/finance/import`,
          "POST",
          { version: 1, entries: [entry] },
          "import",
        )
      ).status,
      200,
    );
    let current = (await call("projects/" + p.id)).data;
    const id = current.finance.entries[0].id;
    assert.equal(
      (
        await call(`projects/${p.id}/finance/entries/${id}`, "PATCH", {
          version: current.version,
          amount: 150,
          notes: "Owner reconciled",
        })
      ).status,
      200,
    );
    current = (await call("projects/" + p.id)).data;
    assert.equal(current.finance.entries[0].origin, "manual");
    await call(
      `projects/${p.id}/finance/import`,
      "POST",
      { version: current.version, entries: [{ ...entry, amount: 200 }] },
      "refresh",
    );
    current = (await call("projects/" + p.id)).data;
    assert.equal(current.finance.entries[0].amount, 150);
    await call(`projects/${p.id}/finance/entries/${id}`, "DELETE", {
      version: current.version,
    });
    current = (await call("projects/" + p.id)).data;
    const r = await call(
      `projects/${p.id}/finance/import`,
      "POST",
      { version: current.version, entries: [entry] },
      "deleted-refresh",
    );
    assert.equal(r.data.skipped, 1);
    assert.equal(
      (await call("projects/" + p.id)).data.finance.entries.length,
      0,
    );
  } finally {
    await closeStore();
    await rm(dir, { recursive: true, force: true });
  }
});
