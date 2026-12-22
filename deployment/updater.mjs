#!/usr/bin/env node
// Standalone Node 24 service. Deliberately has no application imports.
import http from "node:http";
import { createHash, timingSafeEqual } from "node:crypto";
import { spawn } from "node:child_process";
import { DatabaseSync, backup } from "node:sqlite";
import { constants } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { pathToFileURL } from "node:url";

const MAX_ARCHIVE = 128 * 1024 * 1024,
  MAX_SOURCE = 512 * 1024 * 1024;
const terminal = new Set(["complete", "rolled-back", "failed"]);
const fail = (message) => {
  throw new Error(message);
};
const json = async (file) => JSON.parse(await fs.readFile(file, "utf8"));
const exists = async (file) => !!(await fs.stat(file).catch(() => null));
const within = (base, value) => value.startsWith(base + path.sep);
const semver =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

export function configuration(env = process.env) {
  const required = (key) => env[key] || fail(`Missing ${key}`);
  const absolute = (key) => {
    const v = required(key);
    if (!path.isAbsolute(v)) fail(`${key} must be absolute`);
    return path.resolve(v);
  };
  const service = (key, fallback) => {
    const v = env[key] || fallback;
    if (v && !/^[a-zA-Z0-9][a-zA-Z0-9_.@-]*\.(service|timer)$/.test(v))
      fail(`Invalid ${key}`);
    return v;
  };
  const c = {
    token: required("HARBOR_UPDATER_TOKEN"),
    port: Number(env.HARBOR_UPDATER_PORT || 3211),
    releases: absolute("HARBOR_RELEASES_DIR"),
    current: absolute("HARBOR_CURRENT_LINK"),
    database: absolute("HARBOR_DATABASE_PATH"),
    envFile: absolute("HARBOR_ENV_FILE"),
    service: service("HARBOR_SERVICE", "harbor.service"),
    pollService: service("HARBOR_POLL_SERVICE"),
    pollTimer: service("HARBOR_POLL_TIMER"),
    healthUrl: env.HARBOR_HEALTH_URL || "http://127.0.0.1:3210/api/health",
    repository: env.HARBOR_RELEASE_REPOSITORY || "kriss-spy/harbor",
    releaseToken: env.HARBOR_RELEASE_TOKEN,
  };
  if (
    c.token.length < 32 ||
    !Number.isInteger(c.port) ||
    c.port < 1 ||
    c.port > 65535
  )
    fail("Invalid updater token or port");
  if (!/^[\w.-]+\/[\w.-]+$/.test(c.repository))
    fail("Invalid release repository");
  const health = new URL(c.healthUrl);
  if (
    health.protocol !== "http:" ||
    health.hostname !== "127.0.0.1" ||
    health.username ||
    health.password
  )
    fail("Health URL must use loopback HTTP");
  if (within(c.releases, c.database) || within(c.releases, c.envFile))
    fail("Production data must be outside releases");
  return c;
}

export function validateRequest(input, repository) {
  const { id, release: r, assetId } = input || {};
  const exactKeys = (value, keys) =>
    value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.keys(value).sort().join(",") === keys.sort().join(",");
  if (
    !exactKeys(input, ["id", "release", "assetId", "repository"]) ||
    !exactKeys(r, [
      "format",
      "version",
      "commit",
      "schemaVersion",
      "archive",
    ]) ||
    !exactKeys(r.archive, ["name", "sha256", "size"])
  )
    fail("Invalid release request");
  if (
    typeof r.version !== "string" ||
    r.version.length > 128 ||
    r.version
      .split("+")[0]
      .split("-")
      .slice(1)
      .join("-")
      .split(".")
      .some((part) => /^0[0-9]+$/.test(part))
  )
    fail("Invalid release version");
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      id || "",
    ) ||
    !r ||
    r.format !== 1 ||
    r.schemaVersion !== 1 ||
    !semver.test(r.version || "") ||
    !/^[0-9a-f]{40}$/i.test(r.commit || "") ||
    input.repository !== repository ||
    !Number.isSafeInteger(assetId) ||
    assetId <= 0
  )
    fail("Invalid release request");
  if (
    r.archive?.name !== `harbor-${r.version}.tar.gz` ||
    !/^[0-9a-f]{64}$/i.test(r.archive?.sha256 || "") ||
    !Number.isSafeInteger(r.archive?.size) ||
    r.archive.size < 1 ||
    r.archive.size > MAX_ARCHIVE
  )
    fail("Invalid release archive");
  return {
    id: id.toLowerCase(),
    release: {
      format: 1,
      version: r.version,
      commit: r.commit.toLowerCase(),
      schemaVersion: 1,
      archive: {
        name: r.archive.name,
        sha256: r.archive.sha256.toLowerCase(),
        size: r.archive.size,
      },
    },
    assetId,
    repository,
  };
}

// Small strict ustar reader: no platform tar process, links, extensions, or traversal.
export async function extractArchive(compressed, destination) {
  if (compressed.length > MAX_ARCHIVE) fail("Archive too large");
  let data;
  try {
    data = gunzipSync(compressed, { maxOutputLength: MAX_SOURCE });
  } catch {
    fail("Invalid or oversized gzip archive");
  }
  const names = new Set();
  let count = 0,
    ended = false;
  const field = (b) => b.toString("utf8").replace(/\0.*$/s, "");
  for (let offset = 0; offset + 512 <= data.length;) {
    const h = data.subarray(offset, offset + 512);
    offset += 512;
    if (h.every((v) => v === 0)) {
      ended = true;
      if (data.subarray(offset).some((v) => v !== 0))
        fail("Invalid tar trailer");
      break;
    }
    if (++count > 30000) fail("Too many archive entries");
    const octal = (b) => {
      const s = field(b).trim();
      if (!/^[0-7]+$/.test(s)) fail("Invalid tar number");
      return parseInt(s, 8);
    };
    const checksum = octal(h.subarray(148, 156));
    if (
      h.reduce((sum, v, i) => sum + (i >= 148 && i < 156 ? 32 : v), 0) !==
      checksum
    )
      fail("Invalid tar checksum");
    const prefix = field(h.subarray(345, 500));
    const name = (prefix ? prefix + "/" : "") + field(h.subarray(0, 100));
    const parts = name.replace(/\/$/, "").split("/");
    const type = h[156];
    const size = octal(h.subarray(124, 136));
    if (
      parts[0] !== "harbor" ||
      parts.some(
        (p) =>
          !p ||
          p === "." ||
          p === ".." ||
          p.includes("\\") ||
          /[\x00-\x1f]/.test(p),
      ) ||
      ![0, 48, 53].includes(type) ||
      names.has(name) ||
      offset + size > data.length ||
      (type === 53 && size !== 0)
    )
      fail("Unsafe archive entry");
    if (
      parts.some(
        (p) =>
          p === "node_modules" ||
          p === ".git" ||
          p === ".next" ||
          p === ".npmrc" ||
          p === "data" ||
          p === ".env" ||
          (p.startsWith(".env.") && p !== ".env.example"),
      )
    )
      fail("Archive contains runtime configuration or generated files");
    names.add(name);
    const target = path.join(destination, ...parts.slice(1));
    if (type === 53) await fs.mkdir(target, { recursive: true, mode: 0o700 });
    else {
      if (parts.length < 2) fail("Invalid archive root");
      await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
      await fs.writeFile(target, data.subarray(offset, offset + size), {
        flag: "wx",
        mode: octal(h.subarray(100, 108)) & 0o111 ? 0o700 : 0o600,
      });
    }
    offset += Math.ceil(size / 512) * 512;
  }
  if (!ended || !count) fail("Truncated tar archive");
}

async function command(executable, args, options = {}) {
  await new Promise((resolve, reject) => {
    const child = spawn(executable, args, {
      ...options,
      stdio: "ignore",
      shell: false,
      detached: true,
    });
    const timer = setTimeout(
      () => {
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch {}
        reject(new Error("Command timed out"));
      },
      20 * 60 * 1000,
    );
    child.once("error", () => {
      clearTimeout(timer);
      reject(new Error("Command could not start"));
    });
    child.once("exit", (code) => {
      clearTimeout(timer);
      code === 0
        ? resolve()
        : reject(
            new Error(`${path.basename(executable)} failed (exit ${code})`),
          );
    });
  });
}

export async function downloadRelease(url, token) {
  const origin = new URL(url).origin;
  let response;
  for (let redirects = 0; redirects <= 5; redirects++) {
    const target = new URL(url);
    if (
      target.protocol !== "https:" ||
      ![
        "api.github.com",
        "github.com",
        "release-assets.githubusercontent.com",
        "objects.githubusercontent.com",
      ].includes(target.hostname) ||
      target.username ||
      target.password
    )
      fail("Unsupported release redirect");
    response = await fetch(target, {
      redirect: "manual",
      headers: {
        Accept: "application/octet-stream",
        "X-GitHub-Api-Version": "2022-11-28",
        ...(token && target.origin === origin
          ? { Authorization: `Bearer ${token}` }
          : {}),
      },
      signal: AbortSignal.timeout(120000),
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      await response.body?.cancel();
      if (!location || redirects === 5) fail("Release redirect failed");
      url = new URL(location, target).href;
      continue;
    }
    break;
  }
  if (!response?.ok) fail("Release download failed");
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > MAX_ARCHIVE) fail("Release download too large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function durable(file, value) {
  const temp = file + ".tmp";
  const handle = await fs.open(temp, "w", 0o600);
  try {
    await handle.writeFile(JSON.stringify(value));
    await handle.sync();
  } finally {
    await handle.close();
  }
  await fs.rename(temp, file);
  const dir = await fs.open(path.dirname(file), "r");
  try {
    await dir.sync();
  } finally {
    await dir.close();
  }
}
async function switchLink(link, target) {
  const temp = link + ".updater-new";
  await fs.rm(temp, { force: true });
  await fs.symlink(target, temp);
  await fs.rename(temp, link);
  const dir = await fs.open(path.dirname(link), "r");
  try {
    await dir.sync();
  } finally {
    await dir.close();
  }
}
async function checkStorage(c) {
  const source = await fs.readFile(c.envFile, "utf8");
  // Reject ambiguous shell/dotenv configuration; updater never sources the file.
  const env = {};
  for (const line of source.split(/\r?\n/)) {
    if (!line.trim() || line.trimStart().startsWith("#")) continue;
    const match = line.match(/^([A-Z_][A-Z0-9_]*)=(.*)$/);
    if (!match) fail("Unsupported environment file syntax");
    let value = match[2].trim();
    if (/^(['"]).*\1$/.test(value)) value = value.slice(1, -1);
    env[match[1]] = value;
  }
  if (
    env.DATABASE_URL ||
    env.LIBSQL_URL ||
    env.VERCEL ||
    env.HARBOR_DATABASE_PATH !== c.database
  )
    fail("Only configured local SQLite storage is supported");
  const db = new DatabaseSync(c.database, { readOnly: true });
  try {
    const row = db.prepare("SELECT data FROM harbor_registry WHERE id=1").get();
    if (
      !row ||
      JSON.parse(row.data).schemaVersion !== 1 ||
      db.prepare("PRAGMA user_version").get().user_version > 1
    )
      fail("Unsupported database schema");
    if (Object.values(db.prepare("PRAGMA quick_check").get())[0] !== "ok")
      fail("Database integrity check failed");
  } finally {
    db.close();
  }
}

export async function createUpdater(c, dependencies = {}) {
  const run = dependencies.command || command,
    getArchive = dependencies.download || downloadRelease;
  const health =
    dependencies.health ||
    (async (expected) => {
      const r = await fetch(c.healthUrl, {
        signal: AbortSignal.timeout(3000),
        redirect: "error",
        cache: "no-store",
      });
      const b = await r.json();
      return (
        r.ok &&
        b.ok === true &&
        b.storage === "sqlite" &&
        b.version === expected.version &&
        (expected.commit
          ? b.commit === expected.commit && b.schemaVersion === 1
          : b.schemaVersion === undefined || b.schemaVersion === 1)
      );
    });
  await fs.mkdir(c.releases, { recursive: true, mode: 0o700 });
  const state = path.join(c.releases, ".updater");
  await fs.mkdir(state, { recursive: true, mode: 0o700 });
  // Kernel-owned advisory socket prevents two updater processes from controlling one installation.
  const lock = http.createServer();
  const socket = path.join(state, "lock.sock");
  try {
    await new Promise((resolve, reject) => {
      lock.once("error", reject);
      lock.listen(socket, resolve);
    });
  } catch (error) {
    if (error.code !== "EADDRINUSE") throw error;
    const net = await import("node:net");
    const active = await new Promise((resolve) => {
      const s = net.connect(socket);
      s.once("connect", () => {
        s.destroy();
        resolve(true);
      });
      s.once("error", () => resolve(false));
    });
    if (active) fail("Updater already running");
    await fs.unlink(socket);
    await new Promise((resolve, reject) => {
      lock.once("error", reject);
      lock.listen(socket, resolve);
    });
  }
  const jobs = new Map();
  let chain = Promise.resolve(),
    blocked = false;
  const save = async (job, status, message) => {
    Object.assign(job, {
      status,
      message,
      updatedAt: new Date().toISOString(),
    });
    await durable(path.join(state, job.id + ".json"), job);
  };
  const systemctl = (action, unit) =>
    unit ? run("/usr/bin/systemctl", [action, unit]) : Promise.resolve();
  const start = async (job) => {
    await systemctl("start", c.service);
    if (job.timerActive) await systemctl("start", c.pollTimer);
  };
  const stop = async () => {
    await systemctl("stop", c.pollTimer);
    await systemctl("stop", c.pollService);
    await systemctl("stop", c.service);
  };
  const healthy = async (expected) => {
    for (let i = 0; i < 30; i++) {
      if (await health(expected).catch(() => false)) return;
      await new Promise((r) => setTimeout(r, dependencies.healthDelay ?? 1000));
    }
    fail("Health verification failed");
  };
  const rollback = async (job) => {
    await stop();
    if (
      !job.previousPath ||
      !within(c.releases, job.previousPath) ||
      !(await exists(job.previousPath))
    )
      fail("Previous release unavailable");
    await switchLink(c.current, job.previousPath);
    // Same-schema releases retain the live database and env; no data is discarded on rollback.
    await start(job);
    await healthy({ version: job.previousVersion });
    await save(job, "rolled-back", "Previous release restored and healthy");
  };
  const execute = async (job) => {
    let phase = "download";
    try {
      if (blocked) fail("Updates blocked: manual recovery required");
      await save(job, "building", "Downloading and validating release");
      await checkStorage(c);
      job.previousPath = await fs.realpath(c.current);
      if (!within(c.releases, job.previousPath))
        fail("Current release is outside release directory");
      job.previousVersion = (
        await json(path.join(job.previousPath, "package.json"))
      ).version;
      const target = path.join(c.releases, job.version + "-" + job.id);
      job.target = target;
      const stage = target + ".staging";
      await fs.mkdir(stage, { mode: 0o700 });
      const bytes = await getArchive(
        `https://api.github.com/repos/${c.repository}/releases/assets/${job.request.assetId}`,
        c.releaseToken,
      );
      const archive = job.request.release.archive;
      if (
        bytes.length !== archive.size ||
        createHash("sha256").update(bytes).digest("hex") !== archive.sha256
      )
        fail("Archive size or checksum mismatch");
      await extractArchive(bytes, stage);
      const manifest = await json(path.join(stage, "release.json")),
        pkg = await json(path.join(stage, "package.json"));
      for (const key of ["format", "version", "commit", "schemaVersion"])
        if (manifest[key] !== job.request.release[key])
          fail("Release manifest mismatch");
      if (pkg.version !== job.version || pkg.name !== "harbor")
        fail("Package version mismatch");
      phase = "build";
      await save(
        job,
        "building",
        "Building release with isolated configuration",
      );
      const buildHome = path.join(state, job.id + "-build");
      await fs.mkdir(buildHome, { mode: 0o700 });
      const buildEnv = {
        PATH: path.dirname(process.execPath) + ":/usr/bin:/bin",
        HOME: buildHome,
        TMPDIR: buildHome,
        NODE_ENV: "production",
        NEXT_TELEMETRY_DISABLED: "1",
        HARBOR_DATABASE_PATH: path.join(buildHome, "build.db"),
        HARBOR_SESSION_SECRET: "build-only-isolated-secret-with-32-characters",
        HARBOR_BOOTSTRAP_SECRET: "build-only-bootstrap",
        HARBOR_OWNER_GITHUB_ID: "1",
        npm_config_cache: path.join(buildHome, "npm-cache"),
        npm_config_userconfig: path.join(buildHome, "npm-user.config"),
        npm_config_globalconfig: path.join(buildHome, "npm-global.config"),
      };
      await fs.writeFile(buildEnv.npm_config_userconfig, "", { mode: 0o600 });
      await fs.writeFile(buildEnv.npm_config_globalconfig, "", { mode: 0o600 });
      await run("npm", ["ci", "--include=dev"], { cwd: stage, env: buildEnv });
      await run("npm", ["run", "build"], { cwd: stage, env: buildEnv });
      await fs.rm(buildHome, { recursive: true, force: true });
      await fs.rename(stage, target);
      phase = "backup";
      await save(
        job,
        "backing-up",
        "Preparing consistent database and environment backup",
      );
      await checkStorage(c);
      job.backupPath = path.join(state, job.id + "-backup");
      await fs.mkdir(job.backupPath, { mode: 0o700 });
      // Persist intent before stopping anything, so startup always reconciles partial stops/switches.
      job.switchIntent = true;
      if (c.pollTimer) {
        try {
          await systemctl("is-active", c.pollTimer);
          job.timerActive = true;
        } catch {
          job.timerActive = false;
        }
      }
      await save(
        job,
        "backing-up",
        "Stopping services for final backup and activation",
      );
      await stop();
      const db = new DatabaseSync(c.database, { readOnly: true });
      try {
        await backup(db, path.join(job.backupPath, "harbor.db"));
      } finally {
        db.close();
      }
      await fs.chmod(path.join(job.backupPath, "harbor.db"), 0o600);
      await fs.copyFile(
        c.envFile,
        path.join(job.backupPath, "harbor.env"),
        constants.COPYFILE_EXCL,
      );
      await fs.chmod(path.join(job.backupPath, "harbor.env"), 0o600);
      for (const name of ["harbor.db", "harbor.env"]) {
        const handle = await fs.open(path.join(job.backupPath, name), "r");
        try {
          await handle.sync();
        } finally {
          await handle.close();
        }
      }
      const backupDir = await fs.open(job.backupPath, "r");
      try {
        await backupDir.sync();
      } finally {
        await backupDir.close();
      }
      await save(
        job,
        "restarting",
        "Activating release and restarting service",
      );
      await switchLink(c.current, target);
      await start(job);
      await save(job, "checking", "Checking new release health");
      await healthy({
        version: job.version,
        commit: job.request.release.commit,
      });
      await save(job, "complete", "Release activated and healthy");
    } catch {
      if (job.switchIntent) {
        try {
          await rollback(job);
        } catch {
          blocked = true;
          await save(
            job,
            "failed",
            "Rollback failed; manual recovery required before further updates",
          );
        }
      } else
        await save(
          job,
          "failed",
          `${phase === "build" ? "Build failed; check release dependencies and Next.js security requirements" : phase === "backup" ? "Backup preparation failed" : "Release validation or download failed"}; previous service unchanged`,
        );
    }
  };
  try {
    for (const file of (await fs.readdir(state))
      .filter((name) => /^[0-9a-f-]{36}\.json$/.test(name))
      .sort()) {
      const job = await json(path.join(state, file));
      jobs.set(job.id, job);
      if (!terminal.has(job.status)) {
        if (job.switchIntent) {
          try {
            await rollback(job);
          } catch {
            blocked = true;
            await save(
              job,
              "failed",
              "Interrupted update recovery failed; manual recovery required",
            );
          }
        } else if (job.status !== "queued")
          await save(
            job,
            "failed",
            "Interrupted before activation; previous release retained",
          );
      } else if (job.status === "failed" && job.switchIntent) blocked = true;
    }
  } catch (error) {
    lock.close();
    throw error;
  }
  for (const job of jobs.values())
    if (job.status === "queued")
      chain = chain
        .then(() => execute(job))
        .catch(() => {
          blocked = true;
        });
  const publicJob = ({
    id,
    status,
    message,
    version,
    previousVersion,
    backupPath,
    updatedAt,
  }) => ({
    id,
    status,
    message,
    version,
    ...(previousVersion ? { previousVersion } : {}),
    ...(backupPath ? { backupPath } : {}),
    updatedAt,
  });
  const server = http.createServer(async (req, res) => {
    const reply = (code, body) => {
      res.writeHead(code, {
        "content-type": "application/json",
        "cache-control": "no-store",
      });
      res.end(JSON.stringify(body));
    };
    const supplied = Buffer.from(req.headers.authorization || ""),
      expected = Buffer.from(`Bearer ${c.token}`);
    if (
      supplied.length !== expected.length ||
      !timingSafeEqual(supplied, expected)
    ) {
      req.resume();
      reply(401, { error: "Unauthorized" });
      return;
    }
    try {
      if (req.method === "GET" && req.url === "/health")
        return reply(200, { ok: true, format: 1, storage: "sqlite" });
      if (req.method === "GET" && /^\/jobs\/[0-9a-f-]{36}$/i.test(req.url)) {
        const job = jobs.get(req.url.slice(6).toLowerCase());
        return reply(
          job ? 200 : 404,
          job ? publicJob(job) : { error: "Job not found" },
        );
      }
      if (req.method !== "POST" || req.url !== "/jobs")
        return reply(404, { error: "Not found" });
      let body = "";
      for await (const chunk of req) {
        body += chunk;
        if (Buffer.byteLength(body) > 16384)
          return reply(413, { error: "Request too large" });
      }
      let request;
      try {
        request = validateRequest(JSON.parse(body), c.repository);
      } catch {
        return reply(400, { error: "Invalid release request" });
      }
      // Serialize admission too: persistence must finish before a duplicate is returned.
      await admission(async () => {
        const previous = jobs.get(request.id);
        if (previous)
          return reply(
            JSON.stringify(previous.request) === JSON.stringify(request)
              ? 202
              : 409,
            JSON.stringify(previous.request) === JSON.stringify(request)
              ? publicJob(previous)
              : { error: "Job ID already has another payload" },
          );
        if (blocked) return reply(503, { error: "Manual recovery required" });
        const job = {
          id: request.id,
          request,
          version: request.release.version,
        };
        await save(job, "queued", "Update queued");
        jobs.set(job.id, job);
        reply(202, publicJob(job));
        chain = chain
          .then(() => execute(job))
          .catch(() => {
            blocked = true;
          });
      });
    } catch {
      if (!res.headersSent) reply(500, { error: "Updater operation failed" });
    }
  });
  let admissions = Promise.resolve();
  const admission = (fn) => {
    const result = admissions.then(fn);
    admissions = result.catch(() => {});
    return result;
  };
  server.requestTimeout = 15000;
  server.headersTimeout = 10000;
  return {
    server,
    idle: async () => {
      await admissions;
      await chain;
    },
    close: async () => {
      await admissions;
      await chain;
      await new Promise((r) => server.close(r));
      await new Promise((r) => lock.close(r));
    },
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    const config = configuration();
    const updater = await createUpdater(config);
    updater.server.listen(config.port, "127.0.0.1");
  } catch {
    console.error(
      "Harbor updater startup failed; check private configuration and recovery state",
    );
    process.exitCode = 1;
  }
}
