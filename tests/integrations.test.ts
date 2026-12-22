import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { handleApi } from "../lib/api";
import { closeStore, mutate, readRegistry } from "../lib/store";
import { encrypt } from "../lib/auth";
import { discoverDestinations, type Integration } from "../lib/integrations";
test("provider pagination and unknown coverage never imply an empty or complete account", async () => {
  process.env.HARBOR_SESSION_SECRET =
    "integration-test-secret-with-more-than-32";
  const base: Integration = {
    id: "i",
    version: 1,
    name: "Vercel",
    provider: "Vercel",
    accountId: "team_123",
    accountSlug: "owner-team",
    mapping: {},
    credential: encrypt({ token: "private-token" }),
    lastSync: null,
    status: "never",
    error: null,
    destinations: [],
  };
  let pages = 0;
  const result = await discoverDestinations(base, async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin, "https://api.vercel.com");
    assert.equal(
      (init?.headers as Record<string, string>).Authorization,
      "Bearer private-token",
    );
    pages++;
    return Response.json({
      projects: [{ id: "p" + pages, name: "Project " + pages }],
      pagination: { next: pages === 1 ? 123 : null },
    });
  });
  assert.equal(pages, 2);
  assert.equal(result.destinations.length, 2);
  assert.equal(result.status, "ok");
  assert.match(result.destinations[0].url, /owner-team/);
  const partial = await discoverDestinations(
    { ...base, provider: "Neon" },
    async () =>
      Response.json({
        projects: [],
        unavailable: ["unavailable-project"],
        pagination: { cursor: null },
      }),
  );
  assert.equal(partial.status, "incomplete");
});
test("provider sync protects manual overrides, exclusions, credentials and data on failures", async () => {
  const dir = await mkdtemp(join(tmpdir(), "harbor-integration-"));
  process.env.DATABASE_URL = "";
  process.env.LIBSQL_URL = "";
  process.env.HARBOR_DATABASE_PATH = join(dir, "db");
  process.env.HARBOR_BOOTSTRAP_SECRET = "integration-owner";
  process.env.HARBOR_SESSION_SECRET =
    "integration-session-secret-with-more-than-32";
  let cookie = "";
  const call = async (path: string, method = "GET", input?: unknown) => {
    const res = await handleApi(
      new Request("http://localhost/api/" + path, {
        method,
        headers: {
          Cookie: cookie,
          "Content-Type": "application/json",
          "Idempotency-Key": "integration-create",
        },
        body: input === undefined ? undefined : JSON.stringify(input),
      }),
      path.split("/"),
    );
    return { status: res.status, data: await res.json(), res };
  };
  const original = global.fetch;
  let failed = false;
  global.fetch = async () =>
    failed
      ? new Response("no", { status: 403 })
      : Response.json([
          {
            id: "provider-project",
            name: "Database",
            ref: "provider-project",
            status: "ACTIVE_HEALTHY",
          },
        ]);
  try {
    cookie = (
      await call("auth/bootstrap", "POST", { secret: "integration-owner" })
    ).res.headers
      .get("set-cookie")!
      .split(";")[0];
    let p = (await call("projects", "POST", { name: "Harbor" })).data;
    let integration = (
      await call("integrations", "POST", {
        name: "Supabase",
        provider: "Supabase",
        token: "super-secret-provider-token",
        mapping: { "provider-project": p.id },
      })
    ).data;
    assert.equal(integration.credential, undefined);
    integration = (
      await call("integrations/" + integration.id + "/sync", "POST", {
        version: integration.version,
      })
    ).data;
    p = (await call("projects/" + p.id)).data;
    assert.equal(p.resources.length, 1);
    const resource = p.resources[0];
    p = (
      await call("projects/" + p.id + "/resources/" + resource.id, "PATCH", {
        version: p.version,
        name: "Owner name",
        url: "https://example.com/",
      })
    ).data;
    integration = (
      await call("integrations/" + integration.id + "/sync", "POST", {
        version: integration.version,
      })
    ).data;
    p = (await call("projects/" + p.id)).data;
    assert.equal(p.resources[0].name, "Owner name");
    assert.equal(p.resources[0].url, "https://example.com/");
    await call("projects/" + p.id + "/resources/" + resource.id, "DELETE", {
      version: p.version,
    });
    integration = (
      await call("integrations/" + integration.id + "/sync", "POST", {
        version: integration.version,
      })
    ).data;
    assert.equal((await call("projects/" + p.id)).data.resources.length, 0);
    failed = true;
    assert.equal(
      (
        await call("integrations/" + integration.id + "/sync", "POST", {
          version: integration.version,
        })
      ).status,
      403,
    );
    const after = (await call("integrations")).data[0];
    assert.equal(after.status, "failed");
    assert.equal(after.destinations.length, 1);
    assert.ok(after.lastSync);
    const exported = JSON.stringify((await call("export")).data);
    assert.equal(exported.includes("super-secret-provider-token"), false);
    assert.equal(exported.includes("credential"), false);
  } finally {
    global.fetch = original;
    await closeStore();
    await rm(dir, { recursive: true, force: true });
  }
});
