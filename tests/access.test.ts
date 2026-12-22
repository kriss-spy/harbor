import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { handleApi } from "../lib/api";
import { mutate, closeStore, readRegistry } from "../lib/store";
import { memberSessionToken, hash, newSecret } from "../lib/auth";
test("project-scoped tokens and invited members cannot read or modify unshared data; revocation takes effect", async () => {
  const dir = await mkdtemp(join(tmpdir(), "harbor-access-"));
  process.env.DATABASE_URL = "";
  process.env.LIBSQL_URL = "";
  process.env.HARBOR_DATABASE_PATH = join(dir, "db");
  process.env.HARBOR_SESSION_SECRET =
    "access-session-secret-with-more-than-32-chars";
  process.env.HARBOR_BOOTSTRAP_SECRET = "access-owner";
  let cookie = "",
    bearer = "";
  const call = async (
    path: string,
    method = "GET",
    input?: unknown,
    key = "access-create",
  ) => {
    const res = await handleApi(
      new Request("http://localhost/api/" + path, {
        method,
        headers: {
          ...(bearer
            ? { Authorization: "Bearer " + bearer }
            : { Cookie: cookie }),
          "Idempotency-Key": key,
          "Content-Type": "application/json",
        },
        body: input === undefined ? undefined : JSON.stringify(input),
      }),
      path.split("?")[0].split("/"),
    );
    return { status: res.status, data: await res.json(), res };
  };
  try {
    cookie = (
      await call("auth/bootstrap", "POST", { secret: "access-owner" })
    ).res.headers
      .get("set-cookie")!
      .split(";")[0];
    const ownerCookie = cookie;
    const a = (await call("projects", "POST", { name: "Shared" }, "a")).data,
      b = (await call("projects", "POST", { name: "Private" }, "b")).data;
    const loc = (
      await call("development-locations", "POST", { name: "Hidden host" })
    ).data;
    await call("projects/" + b.id + "/working-copies", "POST", {
      version: 1,
      locationId: loc.id,
      path: "/private",
    });
    await call("views", "POST", { name: "Private saved view" });
    bearer = (
      await call("tokens", "POST", {
        name: "Scoped",
        scope: "write",
        projectIds: [a.id],
      })
    ).data.token;
    const visible = (await call("registry")).data;
    assert.deepEqual(
      visible.projects.map((p: { id: string }) => p.id),
      [a.id],
    );
    assert.deepEqual(visible.locations, []);
    assert.equal(visible.profile, undefined);
    const profile = { displayName: "Only me", version: 0 };
    assert.equal((await call("profile", "PATCH", profile)).status, 403);
    assert.deepEqual(visible.views, []);
    assert.equal((await call("projects/" + b.id)).status, 404);
    assert.equal((await call("projects/" + b.id + "/finance")).status, 404);
    assert.equal(
      (await call("projects", "POST", { name: "Forbidden" }, "forbidden"))
        .status,
      403,
    );
    assert.equal(
      (
        await call("projects/" + a.id, "PATCH", {
          version: 1,
          description: "Scoped update",
        })
      ).status,
      200,
    );
    const mixed = (
      await call("projects/bulk", "PATCH", {
        items: [
          { id: b.id, version: 2, patch: { description: "leak" } },
          { id: a.id, version: 2, patch: { description: "Allowed" } },
        ],
      })
    ).data;
    assert.deepEqual(
      mixed.results.map((v: { status: number }) => v.status),
      [404, 200],
    );
    bearer = "";
    cookie = ownerCookie;
    const invited = (
      await call("members", "POST", {
        name: "Viewer",
        githubId: "12345",
        role: "viewer",
        projectIds: [a.id],
      })
    ).data;
    assert.match(invited.invitationUrl, /invite=/);
    assert.equal(invited.member.inviteHash, undefined);
    await mutate((r) => {
      const m = r.members![0];
      m.acceptedAt = new Date().toISOString();
      m.verifiedAt = new Date().toISOString();
    });
    cookie =
      "harbor_session=" +
      (await memberSessionToken(
        invited.member.id,
        "12345",
        (await readRegistry()).sessionEpoch,
      ));
    assert.equal((await call("projects/" + a.id)).status, 200);
    assert.equal((await call("projects/" + b.id)).status, 404);
    assert.equal(
      (
        await call("projects/" + a.id, "PATCH", {
          version: 3,
          name: "Forbidden",
        })
      ).status,
      403,
    );
    assert.equal((await call("profile", "PATCH", profile)).status, 200);
    assert.equal(
      (await call("registry")).data.profile.displayName,
      profile.displayName,
    );
    assert.equal(
      (
        await call("settings", "PATCH", {
          portfolioName: "Rename",
          nameVersion: 0,
        })
      ).status,
      403,
    );
    assert.equal((await call("members")).status, 403);
    assert.equal((await call("tokens")).status, 403);
    cookie = ownerCookie;
    assert.equal((await call("registry")).data.profile.displayName, "Owner");
    const members = (await call("members")).data;
    assert.equal(members[0].accessToken, undefined);
    await call("members/" + invited.member.id, "PATCH", {
      version: members[0].version,
      revoke: true,
    });
    cookie =
      "harbor_session=" +
      (await memberSessionToken(
        invited.member.id,
        "12345",
        (await readRegistry()).sessionEpoch,
      ));
    assert.equal((await call("registry")).status, 401);
    assert.equal((await call("profile", "PATCH", profile)).status, 401);
  } finally {
    await closeStore();
    await rm(dir, { recursive: true, force: true });
  }
});
