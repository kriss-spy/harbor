import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GET as callback } from "../app/auth/github/callback/route";
import { authorize, hash, decrypt } from "../lib/auth";
import { closeStore, mutate, readRegistry } from "../lib/store";
import { makeProject, projectInput, emptyObservation } from "../lib/domain";
test("member OAuth requires the invited stable account, checks repository access, retains only encrypted credentials and revokes immediately", async () => {
  const dir = await mkdtemp(join(tmpdir(), "harbor-member-oauth-"));
  process.env.HARBOR_DATABASE_PATH = join(dir, "db");
  process.env.DATABASE_URL = "";
  process.env.LIBSQL_URL = "";
  process.env.HARBOR_SESSION_SECRET = "member-oauth-test-secret-more-than-32";
  process.env.HARBOR_OWNER_GITHUB_ID = "1";
  process.env.HARBOR_BASE_URL = "http://localhost:3210";
  process.env.GITHUB_APP_ID = "123";
  process.env.GITHUB_CLIENT_ID = "client";
  process.env.GITHUB_CLIENT_SECRET = "secret";
  process.env.GITHUB_APP_PRIVATE_KEY = "configured";
  let userId = 99,
    access = true,
    unavailable = false;
  const original = global.fetch;
  global.fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname === "/login/oauth/access_token")
      return Response.json({ access_token: "ephemeral-member-secret" });
    if (url.pathname === "/user") return Response.json({ id: userId });
    if (
      url.pathname === "/repos/owner/private" ||
      url.pathname === "/repositories/12"
    )
      return unavailable
        ? new Response("", { status: 503 })
        : access
          ? Response.json({ id: 12 })
          : new Response("", { status: 404 });
    throw new Error("Unexpected member OAuth request: " + url.pathname);
  };
  try {
    const p = makeProject(projectInput.parse({ name: "Private" }));
    p.repositories.push({
      id: "repo",
      githubId: 12,
      fullName: "owner/private",
      url: "https://github.com/owner/private",
      role: "",
      installationId: 1,
      observation: emptyObservation(),
    });
    await mutate((r) => {
      r.projects.push(p);
      r.installations = [22];
      r.members = [
        {
          id: "member",
          version: 1,
          name: "Invited",
          githubId: "2",
          role: "editor",
          canCreate: false,
          projectIds: [p.id],
          inviteHash: hash("invitation"),
          expiresAt: new Date(Date.now() + 60000).toISOString(),
          acceptedAt: null,
          revokedAt: null,
          repositoryIds: [],
          verifiedAt: null,
        },
      ];
    });
    const request = () =>
      new Request(
        "http://localhost:3210/auth/github/callback?code=code&state=state",
        {
          headers: {
            Cookie: "harbor_oauth_state=state; harbor_invite=invitation",
          },
        },
      );
    const rejected = await callback(request());
    assert.match(rejected.headers.get("location")!, /error=/);
    assert.equal((await readRegistry()).members![0].acceptedAt, null);
    userId = 2;
    const accepted = await callback(request());
    assert.equal(accepted.headers.get("location"), "http://localhost:3210");
    const cookie = accepted.headers
      .getSetCookie()
      .find((v) => v.startsWith("harbor_session="))!
      .split(";")[0];
    const member = (await readRegistry()).members![0];
    assert.ok(member.acceptedAt);
    assert.equal(
      decrypt<{ token: string }>(member.accessToken!).token,
      "ephemeral-member-secret",
    );
    assert.ok(!member.accessToken!.includes("ephemeral-member-secret"));
    assert.deepEqual((await readRegistry()).installations, [22]);
    const req = () =>
      new Request("http://localhost:3210/api/registry", {
        headers: { Cookie: cookie },
      });
    assert.deepEqual((await authorize(req())).projectIds, [p.id]);
    await mutate((r) => {
      r.members![0].verifiedAt = "2000-01-01T00:00:00Z";
    });
    unavailable = true;
    await assert.rejects(authorize(req()), /verification is unavailable/);
    unavailable = false;
    access = false;
    assert.deepEqual((await authorize(req())).projectIds, []);
    await mutate((r) => {
      r.members![0].revokedAt = new Date().toISOString();
    });
    await assert.rejects(authorize(req()), /Sign in|revoked/);
  } finally {
    global.fetch = original;
    await closeStore();
    await rm(dir, { recursive: true, force: true });
  }
});
