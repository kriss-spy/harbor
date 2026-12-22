import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { gzipSync } from "node:zlib";
import { createHash, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
// @ts-ignore standalone deployment module
import {
  configuration,
  createUpdater,
  extractArchive,
  downloadRelease,
} from "../deployment/updater.mjs";

function archive(entries: Record<string, string>, type = "0") {
  const blocks: Buffer[] = [];
  for (const [name, content] of Object.entries(entries)) {
    const h = Buffer.alloc(512),
      b = Buffer.from(content);
    h.write(name);
    h.write("0000644\0", 100);
    h.write("0000000\0", 108);
    h.write("0000000\0", 116);
    h.write(b.length.toString(8).padStart(11, "0") + "\0", 124);
    h.write("00000000000\0", 136);
    h.fill(32, 148, 156);
    h.write(type, 156);
    h.write("ustar\0", 257);
    h.write(
      h
        .reduce((a, v) => a + v, 0)
        .toString(8)
        .padStart(6, "0") + "\0 ",
      148,
    );
    blocks.push(h, b, Buffer.alloc((512 - (b.length % 512)) % 512));
  }
  return gzipSync(Buffer.concat([...blocks, Buffer.alloc(1024)]));
}
async function fixture(
  options: {
    buildFails?: boolean;
    newHealthFails?: boolean;
    allHealthFails?: boolean;
    realHealth?: "match" | "mismatch";
  } = {},
) {
  const root = await fs.mkdtemp(path.join(tmpdir(), "harbor-updater-test-"));
  const releases = path.join(root, "releases"),
    old = path.join(releases, "old");
  await fs.mkdir(old, { recursive: true });
  await fs.writeFile(
    path.join(old, "package.json"),
    JSON.stringify({ name: "harbor", version: "1.0.0" }),
  );
  const current = path.join(root, "current");
  await fs.symlink(old, current);
  const database = path.join(root, "live.db"),
    envFile = path.join(root, "live.env");
  const db = new DatabaseSync(database);
  db.exec(
    "PRAGMA journal_mode=WAL; CREATE TABLE harbor_registry(id INTEGER PRIMARY KEY,revision INTEGER,data TEXT);",
  );
  db.prepare("INSERT INTO harbor_registry VALUES (1,1,?)").run(
    JSON.stringify({ schemaVersion: 1, projects: ["retained"] }),
  );
  await fs.writeFile(
    envFile,
    `HARBOR_DATABASE_PATH=${database}\nHARBOR_SESSION_SECRET=private-secret\n`,
    { mode: 0o600 },
  );
  const config = configuration({
    NODE_ENV: "production",
    HARBOR_UPDATER_TOKEN: "a".repeat(40),
    HARBOR_RELEASES_DIR: releases,
    HARBOR_CURRENT_LINK: current,
    HARBOR_DATABASE_PATH: database,
    HARBOR_ENV_FILE: envFile,
    HARBOR_POLL_SERVICE: "harbor-poll.service",
    HARBOR_POLL_TIMER: "harbor-poll.timer",
  });
  const manifest = {
    format: 1,
    version: "2.0.0",
    commit: "a".repeat(40),
    schemaVersion: 1,
  };
  const bytes = archive({
    "harbor/release.json": JSON.stringify(manifest),
    "harbor/package.json": JSON.stringify({
      name: "harbor",
      version: manifest.version,
    }),
    "harbor/package-lock.json": "{}",
  });
  const calls: { executable: string; args: string[]; options: any }[] = [];
  let activeBuilds = 0,
    maximumBuilds = 0;
  const deps = {
    healthDelay: 0,
    download: async (url: string) => {
      assert.equal(
        url,
        "https://api.github.com/repos/kriss-spy/harbor/releases/assets/1",
      );
      return bytes;
    },
    health: async () =>
      !options.allHealthFails &&
      !(options.newHealthFails && (await fs.realpath(current)) !== old),
    command: async (
      executable: string,
      args: string[],
      commandOptions: any,
    ) => {
      calls.push({ executable, args, options: commandOptions });
      if (executable === "npm") {
        activeBuilds++;
        maximumBuilds = Math.max(maximumBuilds, activeBuilds);
        assert.equal(
          commandOptions.env.HARBOR_SESSION_SECRET.includes("private-secret"),
          false,
        );
        assert.notEqual(commandOptions.env.HARBOR_DATABASE_PATH, database);
        assert.equal(commandOptions.env.DATABASE_URL, undefined);
        assert.notEqual(
          commandOptions.env.npm_config_userconfig,
          commandOptions.env.npm_config_globalconfig,
        );
        assert.equal(
          await fs.readFile(commandOptions.env.npm_config_userconfig, "utf8"),
          "",
        );
        assert.equal(
          await fs.readFile(commandOptions.env.npm_config_globalconfig, "utf8"),
          "",
        );
        await new Promise((resolve) => setTimeout(resolve, 10));
        activeBuilds--;
        if (options.buildFails) throw new Error("secret from command output");
      }
    },
  };
  let healthServer: ReturnType<typeof http.createServer> | undefined;
  if (options.realHealth) {
    healthServer = http.createServer(async (_req, res) => {
      const isOld = (await fs.realpath(current)) === old;
      res.setHeader("content-type", "application/json");
      res.end(
        JSON.stringify(
          isOld
            ? { ok: true, version: "1.0.0", storage: "sqlite" }
            : {
                ok: true,
                version: "2.0.0",
                storage: "sqlite",
                schemaVersion: 1,
                commit: (options.realHealth === "match" ? "a" : "b").repeat(40),
              },
        ),
      );
    });
    await new Promise<void>((resolve) =>
      healthServer!.listen(0, "127.0.0.1", resolve),
    );
    config.healthUrl = `http://127.0.0.1:${(healthServer.address() as AddressInfo).port}/api/health`;
    delete (deps as any).health;
  }
  let updater = await createUpdater(config, deps);
  await new Promise<void>((resolve) =>
    updater.server.listen(0, "127.0.0.1", resolve),
  );
  let base = `http://127.0.0.1:${(updater.server.address() as AddressInfo).port}`;
  const request = (id = randomUUID()) => ({
    id,
    release: {
      ...manifest,
      archive: {
        name: "harbor-2.0.0.tar.gz",
        size: bytes.length,
        sha256: createHash("sha256").update(bytes).digest("hex"),
      },
    },
    assetId: 1,
    repository: config.repository,
  });
  const api = (url: string, body?: unknown, token = config.token) =>
    fetch(base + url, {
      method: body ? "POST" : "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  return {
    root,
    releases,
    current,
    old,
    db,
    database,
    envFile,
    bytes,
    calls,
    config,
    deps,
    request,
    api,
    idle: () => updater.idle(),
    maximumBuilds: () => maximumBuilds,
    restart: async () => {
      await updater.close();
      updater = await createUpdater(config, deps);
      await new Promise<void>((resolve) =>
        updater.server.listen(0, "127.0.0.1", resolve),
      );
      base = `http://127.0.0.1:${(updater.server.address() as AddressInfo).port}`;
    },
    close: async () => {
      await updater.close();
      if (healthServer)
        await new Promise<void>((resolve) =>
          healthServer!.close(() => resolve()),
        );
      db.close();
      await fs.rm(root, { recursive: true, force: true });
    },
  };
}

test("auth on every route; durable idempotency, conflict and configured repository", async () => {
  const f = await fixture();
  try {
    for (const route of ["/health", "/jobs/" + randomUUID(), "/unknown"])
      assert.equal((await f.api(route, undefined, "bad")).status, 401);
    assert.equal((await f.api("/jobs", f.request(), "bad")).status, 401);
    assert.deepEqual(await (await f.api("/health")).json(), {
      ok: true,
      format: 1,
      storage: "sqlite",
    });
    const request = f.request();
    assert.equal(
      (await f.api("/jobs", { ...request, repository: "evil/repo" })).status,
      400,
    );
    assert.equal((await f.api("/jobs", request)).status, 202);
    assert.equal((await f.api("/jobs", request)).status, 202);
    assert.equal(
      (await f.api("/jobs", { ...request, assetId: 2 })).status,
      409,
    );
    await f.idle();
    await f.restart();
    assert.equal((await f.api("/jobs", request)).status, 202);
    assert.equal(
      (await (await f.api("/jobs/" + request.id)).json()).status,
      "complete",
    );
    assert.equal(f.calls.filter((x) => x.executable === "npm").length, 2);
  } finally {
    await f.close();
  }
});

test("real fixture extraction, serialized build, online SQLite and matching env backup", async () => {
  const f = await fixture();
  try {
    const a = f.request(),
      b = f.request();
    await Promise.all([f.api("/jobs", a), f.api("/jobs", b)]);
    await f.idle();
    assert.equal(f.maximumBuilds(), 1);
    const job = await (await f.api("/jobs/" + a.id)).json();
    assert.equal(job.status, "complete");
    const backup = new DatabaseSync(path.join(job.backupPath, "harbor.db"), {
      readOnly: true,
    });
    assert.deepEqual(
      JSON.parse(
        backup.prepare("SELECT data FROM harbor_registry").get()!
          .data as string,
      ).projects,
      ["retained"],
    );
    backup.close();
    assert.equal(
      await fs.readFile(path.join(job.backupPath, "harbor.env"), "utf8"),
      await fs.readFile(f.envFile, "utf8"),
    );
    assert.equal(
      (await fs.stat(path.join(job.backupPath, "harbor.env"))).mode & 0o777,
      0o600,
    );
    assert.equal(
      await fs.readFile(
        path.join(await fs.realpath(f.current), "release.json"),
        "utf8",
      ),
      JSON.stringify({
        format: 1,
        version: "2.0.0",
        commit: "a".repeat(40),
        schemaVersion: 1,
      }),
    );
  } finally {
    await f.close();
  }
});

test("build failure leaves production running and sanitizes errors", async () => {
  const f = await fixture({ buildFails: true });
  try {
    const r = f.request();
    await f.api("/jobs", r);
    await f.idle();
    const job = await (await f.api("/jobs/" + r.id)).json();
    assert.equal(job.status, "failed");
    assert.match(job.message, /Build failed/);
    assert.doesNotMatch(JSON.stringify(job), /secret from/);
    assert.equal(await fs.realpath(f.current), f.old);
    assert.equal(
      f.calls.some((x) => x.executable.includes("systemctl")),
      false,
    );
  } finally {
    await f.close();
  }
});

test("failed new health rolls back current link and retains original database/env", async () => {
  const f = await fixture({ newHealthFails: true });
  try {
    const r = f.request();
    await f.api("/jobs", r);
    await f.idle();
    assert.equal(
      (await (await f.api("/jobs/" + r.id)).json()).status,
      "rolled-back",
    );
    assert.equal(await fs.realpath(f.current), f.old);
    assert.match(await fs.readFile(f.envFile, "utf8"), /private-secret/);
    assert.equal(
      JSON.parse(
        f.db.prepare("SELECT data FROM harbor_registry").get()!.data as string,
      ).schemaVersion,
      1,
    );
  } finally {
    await f.close();
  }
});

test("recovery restores previous link after a crash during activation; never retries build", async () => {
  const f = await fixture();
  try {
    const r = f.request();
    await f.api("/jobs", r);
    await f.idle();
    const file = path.join(f.releases, ".updater", r.id + ".json");
    const job = JSON.parse(await fs.readFile(file, "utf8"));
    job.status = "checking";
    await fs.writeFile(file, JSON.stringify(job));
    const before = f.calls.filter((x) => x.executable === "npm").length;
    await f.restart();
    assert.equal(await fs.realpath(f.current), f.old);
    assert.equal(
      (await (await f.api("/jobs/" + r.id)).json()).status,
      "rolled-back",
    );
    assert.equal(f.calls.filter((x) => x.executable === "npm").length, before);
  } finally {
    await f.close();
  }
});

test("reject checksum mismatch, unsupported storage and schema without stopping production", async () => {
  for (const mode of ["checksum", "remote", "schema"]) {
    const f = await fixture();
    try {
      const r = f.request();
      if (mode === "checksum") r.release.archive.sha256 = "0".repeat(64);
      if (mode === "remote")
        await fs.appendFile(f.envFile, "DATABASE_URL=postgres://private\n");
      if (mode === "schema")
        f.db
          .prepare("UPDATE harbor_registry SET data=?")
          .run('{"schemaVersion":2}');
      await f.api("/jobs", r);
      await f.idle();
      assert.equal(
        (await (await f.api("/jobs/" + r.id)).json()).status,
        "failed",
      );
      assert.equal(f.calls.length, 0);
      assert.equal(await fs.realpath(f.current), f.old);
    } finally {
      await f.close();
    }
  }
});

test("strict archive parser rejects escape, links, env and generated files", async () => {
  const dir = await fs.mkdtemp(path.join(tmpdir(), "harbor-tar-test-"));
  try {
    for (const name of [
      "harbor/../escape",
      "/harbor/x",
      "harbor/.env.local",
      "harbor/node_modules/x",
      "other/file",
    ])
      await assert.rejects(extractArchive(archive({ [name]: "x" }), dir));
    for (const type of ["1", "2", "x", "g", "3"])
      await assert.rejects(
        extractArchive(archive({ "harbor/link": "x" }, type), dir),
      );
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("real health HTTP verifies candidate version/commit and permits pre-updater rollback health", async () => {
  for (const realHealth of ["match", "mismatch"] as const) {
    const f = await fixture({ realHealth });
    try {
      const r = f.request();
      await f.api("/jobs", r);
      await f.idle();
      const job = await (await f.api("/jobs/" + r.id)).json();
      assert.equal(
        job.status,
        realHealth === "match" ? "complete" : "rolled-back",
      );
    } finally {
      await f.close();
    }
  }
});

test("one process owns installation and interrupted pre-switch build fails without activation", async () => {
  const f = await fixture();
  try {
    await assert.rejects(createUpdater(f.config, f.deps), /already running/);
    const r = f.request();
    await f.api("/jobs", r);
    await f.idle();
    const file = path.join(f.releases, ".updater", r.id + ".json");
    const job = JSON.parse(await fs.readFile(file, "utf8"));
    job.status = "building";
    delete job.switchIntent;
    await fs.writeFile(file, JSON.stringify(job));
    await f.restart();
    assert.equal(
      (await (await f.api("/jobs/" + r.id)).json()).status,
      "failed",
    );
  } finally {
    await f.close();
  }
});

test("private release token stays on GitHub API origin across redirects", async () => {
  const original = globalThis.fetch,
    seen: any[] = [];
  try {
    globalThis.fetch = (async (url: URL, init: RequestInit) => {
      seen.push({ url: String(url), headers: init.headers });
      if (seen.length === 1)
        return new Response(null, {
          status: 302,
          headers: {
            location:
              "https://release-assets.githubusercontent.com/asset?signature=private",
          },
        });
      return new Response("archive");
    }) as typeof fetch;
    assert.equal(
      (
        await downloadRelease(
          "https://api.github.com/repos/kriss-spy/harbor/releases/assets/1",
          "private-token",
        )
      ).toString(),
      "archive",
    );
    assert.equal(seen[0].headers.Authorization, "Bearer private-token");
    assert.equal(seen[1].headers.Authorization, undefined);
    globalThis.fetch = (async () =>
      new Response(null, {
        status: 302,
        headers: { location: "https://evil.example/steal" },
      })) as typeof fetch;
    await assert.rejects(
      downloadRelease(
        "https://api.github.com/repos/kriss-spy/harbor/releases/assets/1",
        "private-token",
      ),
      /Unsupported release redirect/,
    );
  } finally {
    globalThis.fetch = original;
  }
});

test("failed rollback blocks new jobs durably until operator recovery", async () => {
  const f = await fixture({ allHealthFails: true });
  try {
    const r = f.request();
    await f.api("/jobs", r);
    await f.idle();
    const job = await (await f.api("/jobs/" + r.id)).json();
    assert.equal(job.status, "failed");
    assert.match(job.message, /manual recovery/);
    assert.equal((await f.api("/jobs", f.request())).status, 503);
    await f.restart();
    assert.equal((await f.api("/jobs", f.request())).status, 503);
    assert.equal((await f.api("/jobs", r)).status, 202);
  } finally {
    await f.close();
  }
});

test("durably queued job resumes once after helper restart", async () => {
  const f = await fixture();
  try {
    const request = f.request();
    await fs.writeFile(
      path.join(f.releases, ".updater", request.id + ".json"),
      JSON.stringify({
        id: request.id,
        request,
        version: request.release.version,
        status: "queued",
        message: "Update queued",
        updatedAt: new Date().toISOString(),
      }),
    );
    await f.restart();
    await f.idle();
    assert.equal(
      (await (await f.api("/jobs/" + request.id)).json()).status,
      "complete",
    );
    assert.equal(f.calls.filter((x) => x.executable === "npm").length, 2);
  } finally {
    await f.close();
  }
});
