import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, copyFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { handleApi } from "../lib/api";
import { closeStore, mutate, readRegistry } from "../lib/store";
import { emptyObservation } from "../lib/domain";
import { decrypt, encrypt } from "../lib/auth";

const execFileAsync = promisify(execFile);
test("AC-07/08/09/14/22/28: backup and restore recover device-qualified context, both providers, resources, views, Trash, and installation credentials", async () => {
  const dir = await mkdtemp(join(tmpdir(), "harbor-restore-"));
  const database = join(dir, "live.db"),
    backup = join(dir, "backup.db"),
    restored = join(dir, "restored.db");
  process.env.HARBOR_DATABASE_PATH = database;
  process.env.DATABASE_URL = "";
  process.env.LIBSQL_URL = "";
  process.env.HARBOR_SESSION_SECRET =
    "recovery-test-encryption-secret-with-thirty-two-characters";
  process.env.HARBOR_BOOTSTRAP_SECRET = "recovery-test-owner-key";
  process.env.HARBOR_OWNER_GITHUB_ID = "161604749";
  let cookie = "";
  async function request(
    path: string,
    method = "GET",
    input?: unknown,
    headers: Record<string, string> = {},
  ) {
    const response = await handleApi(
      new Request("http://localhost:3210/api/" + path, {
        method,
        headers: {
          Cookie: cookie,
          "Content-Type": "application/json",
          ...headers,
        },
        body: input === undefined ? undefined : JSON.stringify(input),
      }),
      path.split("/"),
    );
    const data = await response.json();
    assert.ok(response.ok, `${method} ${path}: ${JSON.stringify(data)}`);
    return { data, response };
  }
  try {
    const login = await request("auth/bootstrap", "POST", {
      secret: process.env.HARBOR_BOOTSTRAP_SECRET,
    });
    cookie = login.response.headers.get("set-cookie")!.split(";")[0];
    const windows = (
      await request("development-locations", "POST", {
        name: "Laptop Windows",
        type: "Device",
        hostname: "laptop",
        os: "Windows",
      })
    ).data;
    const wsl = (
      await request("development-locations", "POST", {
        name: "Laptop WSL",
        type: "WSL",
        hostname: "laptop-wsl",
        os: "Linux",
      })
    ).data;
    const devbox = (
      await request("development-locations", "POST", {
        name: "Devbox",
        type: "Remote VPS",
        hostname: "remote",
        os: "Linux",
      })
    ).data;
    let project = (
      await request(
        "projects",
        "POST",
        {
          name: "Resume work",
          manualIntent: "Finished",
          languages: ["Rust", "Markdown"],
          databases: ["Postgres"],
          labels: ["personal", "backup-check"],
        },
        { "Idempotency-Key": "recovery-project" },
      )
    ).data;
    for (const [location, path] of [
      [windows, "C:\\Projects\\harbor"],
      [wsl, "/home/owner/harbor"],
      [devbox, "/srv/harbor"],
    ] as const) {
      project = (
        await request(`projects/${project.id}/working-copies`, "POST", {
          version: project.version,
          locationId: location.id,
          path,
          branch: "main",
        })
      ).data;
    }
    for (const provider of ["Codex", "OpenCode", "T3 Code"] as const) {
      const copy = project.workingCopies.find(
        (w: { locationId: string }) =>
          w.locationId === (provider === "Codex" ? wsl.id : devbox.id),
      );
      project = (
        await request(`projects/${project.id}/sessions`, "POST", {
          version: project.version,
          locationId: copy.locationId,
          workingCopyId: copy.id,
          provider,
          reference: provider.toLowerCase() + "-session-reference",
          title: "Continue " + provider,
          lastUsedAt: "2026-10-07T10:00:00.000Z",
        })
      ).data;
    }
    for (const resource of [
      {
        name: "Vercel Overview",
        provider: "Vercel",
        url: "https://vercel.com/dashboard",
        pinned: true,
        hidden: false,
      },
      {
        name: "Cloudflare Dashboard",
        provider: "Cloudflare",
        url: "https://dash.cloudflare.com",
        pinned: false,
        hidden: true,
      },
    ]) {
      project = (
        await request(`projects/${project.id}/resources`, "POST", {
          ...resource,
          version: project.version,
          role: "Dashboard",
        })
      ).data;
    }
    await request("development-locations/" + wsl.id, "PATCH", {
      version: wsl.version,
      name: "Laptop Linux context",
    });
    const view = (
      await request("views", "POST", {
        name: "Rust + Postgres on Devbox",
        filters: [
          { field: "languages", operator: "contains", value: "Rust" },
          { field: "databases", operator: "contains", value: "Postgres" },
          { field: "workingCopy", operator: "present", value: devbox.id },
        ],
        sort: "name",
        direction: "asc",
        group: true,
        columns: [
          "languages",
          "databases",
          "locations",
          "closedIssues",
          "ratio",
        ],
      })
    ).data;
    const captured = (
      await request(
        "projects",
        "POST",
        { name: "Trashed idea" },
        { "Idempotency-Key": "recovery-trash" },
      )
    ).data;
    await request("projects/" + captured.id, "DELETE", {
      version: captured.version,
    });
    const client = (
      await request("tokens", "POST", {
        name: "Recovered read-only client",
        scope: "read",
      })
    ).data;
    const github = {
      appId: "123",
      clientId: "test-client",
      clientSecret: "test-client-secret",
      privateKey: "test-private-key",
      slug: "test-harbor",
      ownerId: "161604749",
    };
    await mutate((r) => {
      r.github = encrypt(github);
      r.installations = [1];
      r.projects
        .find((p) => p.id === project.id)!
        .repositories.push({
          id: "recovery-repo",
          githubId: 1234,
          fullName: "owner/harbor",
          url: "https://github.com/owner/harbor",
          role: "Main",
          observation: {
            ...emptyObservation(),
            status: "ok",
            archived: false,
            lastCommit: new Date().toISOString(),
            observedAt: new Date().toISOString(),
            open: 8,
            closed: 23,
          },
        });
    });
    const original = (await request("export")).data;
    assert.equal(original.projects.length, 2);
    assert.equal(
      original.projects.find((p: { name: string }) => p.name === "Trashed idea")
        .trashedAt !== null,
      true,
    );
    assert.equal("github" in original, false);
    assert.equal("tokens" in original, false);
    // Exercise the actual documented online-backup script while the store remains open.
    await execFileAsync(
      "bash",
      ["scripts/backup-sqlite.sh", database, backup],
      { cwd: process.cwd() },
    );
    await closeStore();
    await copyFile(backup, restored);
    process.env.HARBOR_DATABASE_PATH = restored;
    const recovered = (await request("export")).data;
    assert.deepEqual(recovered.projects, original.projects);
    assert.deepEqual(recovered.locations, original.locations);
    assert.deepEqual(recovered.views, original.views);
    assert.deepEqual(recovered.settings, original.settings);
    const context = (await request(`projects/${project.id}/context`)).data;
    assert.equal(context.derived.displayed, "Finished");
    assert.equal(context.derived.computed, "Active");
    assert.equal(context.workingCopies.length, 3);
    assert.equal(
      context.developmentLocations.find((l: { id: string }) => l.id === wsl.id)
        .name,
      "Laptop Linux context",
    );
    assert.deepEqual(
      context.sessions.map((s: { provider: string }) => s.provider),
      ["Codex", "OpenCode", "T3 Code"],
    );
    assert.equal(
      context.resources.find(
        (r: { provider: string }) => r.provider === "Cloudflare",
      ).hidden,
      true,
    );
    assert.equal(
      context.resources.find(
        (r: { provider: string }) => r.provider === "Vercel",
      ).pinned,
      true,
    );
    assert.equal(context.derived.issues.total, 31);
    assert.equal((await request("views")).data[0].id, view.id);
    const installation = await readRegistry();
    assert.deepEqual(decrypt(installation.github!), github);
    assert.deepEqual(installation.installations, [1]);
    const ownerCookie = cookie;
    cookie = "";
    const tokenRead = await request(
      `projects/${project.id}/context`,
      "GET",
      undefined,
      { Authorization: "Bearer " + client.token },
    );
    assert.equal(tokenRead.data.id, project.id);
    cookie = ownerCookie;
    const cloudflare = context.resources.find(
      (r: { provider: string }) => r.provider === "Cloudflare",
    );
    const visible = (
      await request(
        `projects/${project.id}/resources/${cloudflare.id}`,
        "PATCH",
        { version: context.version, hidden: false },
      )
    ).data;
    assert.equal(
      visible.resources.find((r: { id: string }) => r.id === cloudflare.id)
        .hidden,
      false,
    );
  } finally {
    await closeStore();
    await rm(dir, { recursive: true, force: true });
  }
});
