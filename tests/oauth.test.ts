import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { GET as callback } from "../app/auth/github/callback/route";
import { GET as startSignIn } from "../app/auth/github/route";
import { authorize } from "../lib/auth";
import { closeStore, readRegistry } from "../lib/store";

test("GitHub App OAuth state, stable owner identity, session, and installation grants", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "harbor-oauth-"));
  process.env.HARBOR_DATABASE_PATH = join(dir, "oauth.db");
  delete process.env.DATABASE_URL;
  delete process.env.LIBSQL_URL;
  process.env.HARBOR_SESSION_SECRET =
    "oauth-test-private-session-key-with-adequate-entropy";
  process.env.HARBOR_OWNER_GITHUB_ID = "161604749";
  process.env.HARBOR_BASE_URL = "http://localhost:3210";
  process.env.GITHUB_APP_ID = "123";
  process.env.GITHUB_CLIENT_ID = "client";
  process.env.GITHUB_CLIENT_SECRET = "client-secret";
  process.env.GITHUB_APP_PRIVATE_KEY = "configured-key";
  let userId = 999;
  let requests = 0;
  const original = global.fetch;
  global.fetch = async (input) => {
    requests++;
    const url = new URL(String(input));
    if (url.pathname === "/login/oauth/access_token")
      return Response.json({ access_token: "ephemeral-user-token" });
    if (url.pathname === "/user") return Response.json({ id: userId });
    if (url.pathname === "/user/installations")
      return Response.json({
        installations: [
          { id: 1, app_id: 123 },
          { id: 2, app_id: 456 },
        ],
      });
    throw new Error("Unexpected OAuth request");
  };
  try {
    await t.test(
      "Sign-in on an alternate host moves to the canonical host before setting state",
      async () => {
        const invitation = "A".repeat(43);
        const response = await startSignIn(
          new Request(
            `https://harbor-staged.vercel.app/auth/github?invite=${invitation}`,
          ),
        );
        assert.equal(response.status, 302);
        assert.equal(
          response.headers.get("location"),
          `http://localhost:3210/auth/github?invite=${invitation}`,
        );
        assert.equal(response.headers.get("set-cookie"), null);
        assert.equal(response.headers.get("cache-control"), "no-store");
        assert.equal(requests, 0);
      },
    );
    await t.test(
      "Canonical sign-in respects the forwarded host and does not carry arbitrary redirect parameters",
      async () => {
        const alias = await startSignIn(
          new Request(
            "https://other.example/auth/github?invite=invalid&next=https://attacker.example&state=forged",
          ),
        );
        assert.equal(
          alias.headers.get("location"),
          "http://localhost:3210/auth/github",
        );
        const canonical = await startSignIn(
          new Request("http://internal-next/auth/github", {
            headers: { host: "localhost:3210", "x-forwarded-proto": "http" },
          }),
        );
        const authorizeUrl = new URL(canonical.headers.get("location")!);
        assert.equal(authorizeUrl.origin, "https://github.com");
        assert.equal(
          authorizeUrl.searchParams.get("redirect_uri"),
          "http://localhost:3210/auth/github/callback",
        );
        const stateCookie = canonical.headers
          .getSetCookie()
          .find((c) => c.startsWith("harbor_oauth_state="))!
          .split(";")[0];
        assert.equal(
          stateCookie.slice("harbor_oauth_state=".length),
          authorizeUrl.searchParams.get("state"),
        );
        assert.match(canonical.headers.get("set-cookie")!, /HttpOnly/);
        assert.match(canonical.headers.get("set-cookie")!, /SameSite=Lax/);
        assert.equal(requests, 0);
      },
    );
    await t.test(
      "Missing or incorrect state is rejected before token exchange",
      async () => {
        const res = await callback(
          new Request(
            "http://localhost:3210/auth/github/callback?code=code&state=wrong",
            { headers: { Cookie: "harbor_oauth_state=expected" } },
          ),
        );
        assert.equal(res.status, 302);
        assert.match(res.headers.get("location")!, /error=/);
        assert.equal(res.headers.get("set-cookie"), null);
        assert.equal(requests, 0);
      },
    );
    await t.test(
      "Another GitHub account cannot obtain a Harbor session",
      async () => {
        const res = await callback(
          new Request(
            "http://localhost:3210/auth/github/callback?code=code&state=expected",
            { headers: { Cookie: "harbor_oauth_state=expected" } },
          ),
        );
        assert.equal(res.status, 302);
        assert.match(
          decodeURIComponent(res.headers.get("location")!),
          /Only the configured GitHub owner/,
        );
        assert.equal(res.headers.get("set-cookie"), null);
        assert.deepEqual((await readRegistry()).installations, []);
      },
    );
    await t.test(
      "Stable owner gets a signed session and only this App’s grants; ephemeral token is not persisted",
      async () => {
        userId = 161604749;
        const res = await callback(
          new Request(
            "http://localhost:3210/auth/github/callback?code=code&state=expected",
            { headers: { Cookie: "harbor_oauth_state=expected" } },
          ),
        );
        assert.equal(res.headers.get("location"), "http://localhost:3210");
        const setCookie = res.headers.get("set-cookie")!;
        assert.match(setCookie, /HttpOnly/);
        assert.match(setCookie, /SameSite=Lax/);
        const principal = await authorize(
          new Request("http://localhost:3210/api/registry", {
            headers: { Cookie: setCookie.split(";")[0] },
          }),
        );
        assert.equal(principal.owner, true);
        assert.deepEqual((await readRegistry()).installations, [1]);
        assert.equal(
          JSON.stringify(await readRegistry()).includes("ephemeral-user-token"),
          false,
        );
      },
    );
    await t.test(
      "Canonical state cookie completes the owner callback round trip",
      async () => {
        const start = await startSignIn(
          new Request("http://localhost:3210/auth/github"),
        );
        const authorizeUrl = new URL(start.headers.get("location")!);
        const cookie = start.headers
          .getSetCookie()
          .find((c) => c.startsWith("harbor_oauth_state="))!
          .split(";")[0];
        const callbackUrl = new URL(
          authorizeUrl.searchParams.get("redirect_uri")!,
        );
        callbackUrl.searchParams.set(
          "state",
          authorizeUrl.searchParams.get("state")!,
        );
        callbackUrl.searchParams.set("code", "test-code");
        const result = await callback(
          new Request(callbackUrl, { headers: { Cookie: cookie } }),
        );
        assert.equal(result.headers.get("location"), "http://localhost:3210");
        assert.ok(
          result.headers
            .getSetCookie()
            .some((c) => c.startsWith("harbor_session=")),
        );
      },
    );
  } finally {
    global.fetch = original;
    await closeStore();
    await rm(dir, { recursive: true, force: true });
  }
});
