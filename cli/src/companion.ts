import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { createServer } from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import {
  readFile,
  writeFile,
  mkdir,
  realpath,
  readdir,
  lstat,
} from "node:fs/promises";
import { homedir, hostname } from "node:os";
import { resolve, join, relative, isAbsolute } from "node:path";
import { z } from "zod";
import { discover } from "./discovery.js";
import {
  discoveryPreviewInput,
  type DiscoveryPreview,
} from "./session-contract.js";
import { importPreview, type RequestApi } from "./session-commands.js";
import type { CompanionReport, FolderLink } from "./companion-contract.js";
const exec = promisify(execFile);
export const companionConfigInput = z
  .object({
    schemaVersion: z.literal(1),
    host: z.string().min(1).max(300),
    locationId: z.string().min(1),
    roots: z.array(z.string().min(1)).min(1).max(100),
    excludedDirectories: z.array(z.string().min(1)).max(100).default([]),
    origins: z
      .array(
        z
          .url()
          .refine(
            (v) =>
              new URL(v).origin === v &&
              ["http:", "https:"].includes(new URL(v).protocol),
          ),
      )
      .min(1),
    pairingKey: z.string().regex(/^[a-f0-9]{64}$/),
    port: z.number().int().min(1024).max(65535).default(4318),
    capabilities: z
      .array(
        z.enum(["folder", "editor", "terminal", "Codex", "OpenCode", "t3"]),
      )
      .default([]),
  })
  .strict();
type Config = z.infer<typeof companionConfigInput>;
const configPath = () =>
  process.env.HARBOR_COMPANION_CONFIG ??
  join(homedir(), ".config", "harbor", "companion.json");
export async function boundedPath(path: string, roots: string[]) {
  if (!isAbsolute(path))
    throw new Error("Use an absolute path on this machine.");
  const canonical = await realpath(path);
  for (const root of roots) {
    const rel = relative(await realpath(root), canonical);
    if (
      !rel.startsWith(".." + (process.platform === "win32" ? "\\" : "/")) &&
      rel !== ".." &&
      !isAbsolute(rel)
    )
      return canonical;
  }
  throw new Error("Path is outside the configured companion roots.");
}
function remoteIdentity(remote: string) {
  const match = remote.match(
    /^(?:https:\/\/(?:[^/@]+@)?github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([^/]+\/[^/]+?)(?:\.git)?$/i,
  );
  return match ? match[1].toLowerCase() : null;
}
export async function scanRoots(
  config: Pick<Config, "roots" | "excludedDirectories" | "host" | "locationId">,
  version: number,
): Promise<CompanionReport> {
  const report: CompanionReport = {
    version,
    locationId: config.locationId,
    host: config.host,
    platform: process.platform as CompanionReport["platform"],
    scannedAt: new Date().toISOString(),
    status: "complete",
    copies: [],
    gaps: [],
  };
  const skipped = new Set([
    "node_modules",
    ".git",
    ".next",
    ".venv",
    "vendor",
    ...config.excludedDirectories,
  ]);
  const seen = new Set<string>();
  let visited = 0;
  async function walk(path: string, depth: number) {
    if (depth > 12 || ++visited > 20000) {
      report.status = "incomplete";
      return;
    }
    try {
      const canonical = await boundedPath(path, config.roots);
      if (seen.has(canonical)) return;
      seen.add(canonical);
      const entries = await readdir(canonical, { withFileTypes: true });
      if (entries.some((e) => e.name === ".git")) {
        const git = async (args: string[]) =>
          (
            await exec("git", ["-C", canonical, ...args], {
              timeout: 10000,
              maxBuffer: 1048576,
              env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
            })
          ).stdout.trim();
        const remote = await git(["remote", "get-url", "origin"]).catch(
          () => "",
        );
        // Drop credential-bearing and unsupported remote URLs.
        const safeRemote = remoteIdentity(remote);
        const branch = await git(["symbolic-ref", "--short", "HEAD"]).catch(
          () => "detached",
        );
        const dirty = await git(["status", "--porcelain"])
          .then((v) => !!v)
          .catch(() => null);
        const ahead = await git(["rev-list", "--count", "@{upstream}..HEAD"])
          .then((v) => Number(v))
          .catch(() => null);
        const gitDir = await git(["rev-parse", "--absolute-git-dir"]);
        const commonDir = await git([
          "rev-parse",
          "--path-format=absolute",
          "--git-common-dir",
        ]);
        let parentPath: string | null = null;
        const worktree = gitDir !== commonDir;
        if (worktree) {
          const list = await git(["worktree", "list", "--porcelain"]);
          parentPath =
            list
              .split("\n")
              .find((l) => l.startsWith("worktree "))
              ?.slice(9) ?? null;
          if (parentPath)
            parentPath = await boundedPath(parentPath, config.roots).catch(
              () => null,
            );
        }
        report.copies.push({
          path: canonical,
          remote: safeRemote ? "https://github.com/" + safeRemote : "",
          branch: branch.slice(0, 200),
          dirty,
          ahead: Number.isSafeInteger(ahead) ? ahead : null,
          kind: worktree ? "worktree" : "copy",
          parentPath,
        });
      }
      for (const entry of entries)
        if (
          entry.isDirectory() &&
          !entry.isSymbolicLink() &&
          !skipped.has(entry.name) &&
          !entry.name.startsWith(".")
        )
          await walk(join(canonical, entry.name), depth + 1);
    } catch {
      report.status = "incomplete";
      if (report.gaps.length < 100)
        report.gaps.push(
          "A configured directory could not be scanned: " + path,
        );
    }
  }
  for (const root of config.roots) await walk(root, 0);
  if (visited > 20000)
    report.gaps.push(
      "Scan reached its 20,000-directory limit; use narrower roots.",
    );
  report.gaps.push(
    "Symlink directories, hidden descendants and excluded directories were not traversed. Local dirty/ahead observations do not change Last worked.",
  );
  return report;
}
async function context(api: RequestApi, id: string) {
  return (await api(`projects/${encodeURIComponent(id)}/context`)) as {
    id: string;
    version: number;
    repositories: { id: string; fullName: string }[];
    workingCopies: { id: string; locationId: string; path: string }[];
    folderLinks?: FolderLink[];
    sessions: {
      reference: string;
      provider: string;
      workingCopyId: string | null;
      locationId: string;
      providerProfile?: string;
    }[];
    developmentLocations: {
      id: string;
      hostname: string;
      name: string;
      t3EnvironmentId?: string;
    }[];
  };
}
async function previewFor(
  api: RequestApi,
  config: Config,
  id: string,
  copyId: string,
  linkId?: string,
  options?: {
    provider?: "Codex" | "OpenCode" | "T3 Code";
    includeArchived?: boolean;
  },
) {
  if (config.host !== hostname())
    throw new Error("Companion configuration belongs to another host.");
  const p = await context(api, id),
    copy = p.workingCopies.find(
      (c) => c.id === copyId && c.locationId === config.locationId,
    ),
    location = p.developmentLocations.find((l) => l.id === config.locationId);
  if (
    !copy ||
    !location ||
    (location.hostname && location.hostname !== config.host)
  )
    throw new Error(
      "Working copy belongs to another development location or host.",
    );
  await boundedPath(copy.path, config.roots);
  const link = linkId
    ? p.folderLinks?.find((l) => l.id === linkId && l.workingCopyId === copyId)
    : undefined;
  if (linkId && !link) throw new Error("Folder link no longer exists.");
  const preview = discoveryPreviewInput.parse(
    await discover(
      {
        projectId: id,
        projectVersion: p.version,
        location: { id: location.id, name: location.name },
        workingCopy: { id: copy.id, path: copy.path },
        ...(link
          ? {
              folderLinkId: link.id,
              includeDescendants: link.includeDescendants,
            }
          : {}),
      },
      {
        provider: link?.provider ?? options?.provider ?? "Codex",
        profile: link?.providerProfile,
        includeArchived:
          link?.includeArchived ?? options?.includeArchived ?? false,
      },
    ),
  );
  // A provider may record symlink paths or directories no longer on this device; do not silently import them.
  const checked: DiscoveryPreview["sessions"] = [];
  for (const session of preview.sessions) {
    try {
      await boundedPath(session.recordedDirectory, config.roots);
      if (!link?.excludedReferences.includes(session.reference))
        checked.push(session);
    } catch {
      preview.coverage.status = "incomplete";
    }
  }
  preview.sessions = checked;
  return preview;
}
async function localT3Environment() {
  const base = process.env.T3CODE_HOME || join(homedir(), ".t3");
  const id = await readFile(
    join(base, "userdata", "environment-id"),
    "utf8",
  ).catch(() => "");
  return id.trim();
}

export async function launch(
  config: Config,
  path: string,
  capability: string,
  sessionId?: string,
  t3EnvironmentId?: string,
) {
  if (
    config.host !== hostname() ||
    !config.capabilities.includes(capability as Config["capabilities"][number])
  )
    throw new Error("This host has not registered that launch capability.");
  const cwd = await boundedPath(path, config.roots);
  if (!(await lstat(cwd)).isDirectory())
    throw new Error("Launch path must be a directory.");
  if (sessionId && !/^[a-zA-Z0-9_-]{1,200}$/.test(sessionId))
    throw new Error("Unsupported session reference for launching.");
  if (capability === "t3") {
    if (t3EnvironmentId && t3EnvironmentId !== (await localT3Environment()))
      throw new Error(
        "The local T3 Code environment does not match Harbor. Check the companion's T3CODE_HOME.",
      );
    if (sessionId)
      throw new Error("T3 project launch does not resume sessions.");
    try {
      await exec("t3", ["app", cwd], { timeout: 15000, shell: false });
    } catch {
      throw new Error(
        "Could not open this checkout. Check that T3 Code is running and t3 app is available.",
      );
    }
    return { launched: true, host: config.host, capability, path: cwd };
  }
  const command =
    capability === "folder"
      ? process.platform === "darwin"
        ? "open"
        : "xdg-open"
      : capability === "editor"
        ? "code"
        : capability === "terminal"
          ? "x-terminal-emulator"
          : capability === "Codex"
            ? "codex"
            : "opencode";
  const args =
    capability === "folder" || capability === "editor"
      ? [cwd]
      : capability === "terminal"
        ? []
        : capability === "Codex"
          ? sessionId
            ? ["resume", sessionId]
            : []
          : sessionId
            ? ["--session", sessionId]
            : [];
  // Provider CLIs require an interactive terminal; keep their shell free from user input.
  const cmd = ["Codex", "OpenCode"].includes(capability)
    ? "x-terminal-emulator"
    : command;
  const argv =
    cmd === "x-terminal-emulator" && capability !== "terminal"
      ? ["-e", command, ...args]
      : args;
  const child = spawn(cmd, argv, {
    cwd,
    detached: true,
    stdio: "ignore",
    shell: false,
  });
  await new Promise<void>((ok, fail) => {
    child.once("spawn", ok);
    child.once("error", () =>
      fail(
        new Error("Registered launch application is unavailable on this host."),
      ),
    );
  });
  child.unref();
  return { launched: true, host: config.host, capability, path: cwd };
}
function keyMatches(actual: string, expected: string) {
  const a = Buffer.from(actual),
    b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
export async function companionCommand(
  args: string[],
  api: RequestApi,
  serverUrl: string,
) {
  const opt = (name: string) => {
    const i = args.indexOf(name);
    return i < 0 ? undefined : args[i + 1];
  };
  const command = args[1];
  if (command === "init") {
    const roots = (opt("--roots") ?? "").split(",").filter(Boolean),
      locationId = opt("--location");
    if (!roots.length || !locationId)
      throw new Error(
        "Supply --roots /absolute/root,/another/root and --location LOCATION_ID.",
      );
    const existing = await readFile(configPath(), "utf8")
      .then(() => true)
      .catch((e) => {
        if (e.code !== "ENOENT") throw e;
        return false;
      });
    if (existing)
      throw new Error(
        "Companion already configured. Edit its private JSON file to change roots or capabilities.",
      );
    const config = companionConfigInput.parse({
      schemaVersion: 1,
      host: hostname(),
      locationId,
      roots: await Promise.all(roots.map((r) => realpath(r))),
      origins: [new URL(serverUrl).origin],
      pairingKey: randomBytes(32).toString("hex"),
      capabilities: (opt("--capabilities") ?? "").split(",").filter(Boolean),
      excludedDirectories: (opt("--exclude") ?? "").split(",").filter(Boolean),
    });
    await mkdir(resolve(configPath(), ".."), { recursive: true, mode: 0o700 });
    await writeFile(configPath(), JSON.stringify(config, null, 2), {
      mode: 0o600,
      flag: "wx",
    });
    console.log(
      JSON.stringify(
        {
          configured: true,
          path: configPath(),
          host: config.host,
          pairingKey: config.pairingKey,
          port: config.port,
        },
        null,
        2,
      ),
    );
    return 0;
  }
  const config = companionConfigInput.parse(
    JSON.parse(await readFile(configPath(), "utf8")),
  );
  if (config.host !== hostname())
    throw new Error("Run this companion on its registered host.");
  if (command === "status") {
    console.log(
      JSON.stringify({ ...config, pairingKey: "[private]" }, null, 2),
    );
    return 0;
  }
  if (command === "scan") {
    const report = await scanRoots(config, 1);
    console.log(JSON.stringify(report, null, 2));
    return report.status === "complete" ? 0 : 2;
  }
  if (command === "sync") {
    const registry = (await api("registry")) as {
      projects: {
        id: string;
        workingCopies: { locationId: string }[];
        folderLinks?: FolderLink[];
      }[];
    };
    const results = [];
    for (const item of registry.projects.filter((p) =>
      p.workingCopies.some((w) => w.locationId === config.locationId),
    )) {
      try {
        let p = await context(api, item.id);
        const report = await scanRoots(config, p.version);
        report.copies = report.copies.filter(
          (c) =>
            p.workingCopies.some(
              (w) => w.path === c.path && w.locationId === config.locationId,
            ) ||
            p.repositories.some(
              (r) =>
                c.remote.toLowerCase() ===
                `https://github.com/${r.fullName.toLowerCase()}`,
            ),
        );
        report.gaps = report.gaps.filter(
          (g) => !g.startsWith("A configured directory"),
        );
        await api(`projects/${p.id}/companion-reports`, "POST", report);
        for (const link of item.folderLinks ?? []) {
          p = await context(api, item.id);
          if (
            !p.workingCopies.some(
              (c) =>
                c.id === link.workingCopyId &&
                c.locationId === config.locationId,
            )
          )
            continue;
          const preview = await previewFor(
            api,
            config,
            p.id,
            link.workingCopyId,
            link.id,
          );
          if (
            preview.sessions.length &&
            ["complete", "incomplete"].includes(preview.coverage.status)
          )
            await importPreview(
              {
                projectId: p.id,
                preview,
                all: true,
                version: preview.projectVersion,
                key: randomBytes(16).toString("hex"),
                progressPath:
                  configPath() +
                  ".sync-" +
                  link.id +
                  "-" +
                  Date.now() +
                  ".json",
                server: serverUrl,
              },
              api,
            );
          p = await context(api, p.id);
          await api(`projects/${p.id}/folder-links/${link.id}/scan`, "POST", {
            version: p.version,
            scannedAt: preview.scannedAt,
            ...preview.coverage,
          });
          results.push({
            projectId: p.id,
            linkId: link.id,
            coverage: preview.coverage,
          });
        }
      } catch (e) {
        results.push({ projectId: item.id, error: (e as Error).message });
      }
    }
    console.log(JSON.stringify(results, null, 2));
    return results.some((r) => "error" in r) ? 2 : 0;
  }
  if (command === "launch") {
    console.log(
      JSON.stringify(
        await launch(
          config,
          opt("--path") ?? "",
          opt("--capability") ?? "",
          opt("--session"),
        ),
        null,
        2,
      ),
    );
    return 0;
  }
  if (command === "ssh") {
    const host = opt("--host"),
      remotePath = opt("--config");
    if (
      !host ||
      !/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,199}$/.test(host) ||
      !remotePath ||
      !/^\/[a-zA-Z0-9/_.-]+$/.test(remotePath)
    )
      throw new Error(
        "Use an owner-configured SSH alias and an absolute remote companion config path without shell characters.",
      );
    const result = await exec(
      "ssh",
      [
        "-o",
        "BatchMode=yes",
        host,
        "env HARBOR_COMPANION_CONFIG=" +
          remotePath +
          " harbor companion scan --json",
      ],
      { timeout: 120000, maxBuffer: 4 * 1024 * 1024 },
    );
    console.log(result.stdout);
    return 0;
  }
  if (command !== "serve")
    throw new Error(
      "Use companion init, status, scan, sync, launch, ssh or serve.",
    );
  const previews = new Map<
    string,
    { preview: DiscoveryPreview; expires: number }
  >();
  const server = createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Vary", "Origin");
    const origin = req.headers.origin ?? "",
      host = req.headers.host;
    if (
      host !== `127.0.0.1:${config.port}` ||
      !config.origins.includes(origin)
    ) {
      res.writeHead(403);
      res.end("Forbidden origin or host");
      return;
    }
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Methods", "POST, GET, OPTIONS");
    res.setHeader(
      "Access-Control-Allow-Headers",
      "Authorization, Content-Type",
    );
    res.setHeader("Access-Control-Allow-Private-Network", "true");
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }
    if (
      !keyMatches(
        req.headers.authorization ?? "",
        "Bearer " + config.pairingKey,
      )
    ) {
      res.writeHead(401);
      res.end("Pairing required");
      return;
    }
    try {
      const chunks: Buffer[] = [];
      let bytes = 0;
      for await (const chunk of req) {
        bytes += chunk.length;
        if (bytes > 4 * 1024 * 1024) throw new Error("Request too large.");
        chunks.push(Buffer.from(chunk));
      }
      const raw = Buffer.concat(chunks).toString("utf8"),
        data = raw ? JSON.parse(raw) : {};
      let result: unknown;
      if (req.url === "/status" && req.method === "GET")
        result = {
          host: config.host,
          locationId: config.locationId,
          platform: process.platform,
          capabilities: config.capabilities,
          t3EnvironmentId: config.capabilities.includes("t3")
            ? await localT3Environment()
            : undefined,
          roots: config.roots,
        };
      else if (req.url === "/scan" && req.method === "POST")
        result = await scanRoots(config, 1);
      else if (req.url === "/discover" && req.method === "POST") {
        const preview = await previewFor(
          api,
          config,
          z.string().parse(data.projectId),
          z.string().parse(data.copyId),
          data.linkId,
          {
            provider: z
              .enum(["Codex", "OpenCode", "T3 Code"])
              .optional()
              .parse(data.provider),
            includeArchived: z.boolean().optional().parse(data.includeArchived),
          },
        );
        for (const [id, value] of previews)
          if (value.expires < Date.now()) previews.delete(id);
        if (previews.size >= 8) previews.delete(previews.keys().next().value!);
        const previewId = randomBytes(24).toString("hex");
        previews.set(previewId, { preview, expires: Date.now() + 3600000 });
        result = { preview, previewId };
      } else if (req.url === "/import" && req.method === "POST") {
        const cached = previews.get(z.string().parse(data.previewId));
        if (!cached || cached.expires < Date.now())
          throw new Error("Discovery preview expired. Find sessions again.");
        const preview = cached.preview,
          p = await context(api, preview.projectId),
          copy = p.workingCopies.find(
            (c) =>
              c.id === preview.workingCopy.id &&
              c.locationId === config.locationId,
          );
        if (!copy || copy.path !== preview.workingCopy.path)
          throw new Error("Discovery target changed.");
        await boundedPath(copy.path, config.roots);
        result = await importPreview(
          {
            projectId: p.id,
            preview,
            all: !!data.all,
            ids: z
              .array(z.string().max(2000))
              .max(100000)
              .optional()
              .parse(data.ids),
            version: z.number().int().positive().parse(data.version),
            key: z
              .string()
              .regex(/^[a-zA-Z0-9_-]{1,100}$/)
              .parse(data.key),
            progressPath: configPath() + ".import-" + data.key + ".json",
            server: serverUrl,
          },
          api,
        );
      } else if (req.url === "/launch" && req.method === "POST") {
        const p = await context(api, z.string().parse(data.projectId)),
          copy = p.workingCopies.find(
            (c) => c.id === data.copyId && c.locationId === config.locationId,
          );
        if (!copy) throw new Error("Copy does not belong to this host.");
        const location = p.developmentLocations.find(
          (l) => l.id === config.locationId,
        );
        if (
          !location ||
          (location.hostname && location.hostname !== config.host)
        )
          throw new Error(
            "The registered environment does not match this host.",
          );
        if (data.sessionId) {
          const session = p.sessions.find(
            (s) =>
              s.reference === data.sessionId &&
              s.provider === data.capability &&
              s.workingCopyId === copy.id &&
              s.locationId === config.locationId,
          );
          if (!session)
            throw new Error(
              "Session does not belong to this project, copy and host.",
            );
          if (session.provider === "Codex" && session.providerProfile) {
            const active = await realpath(
              process.env.CODEX_HOME ?? join(homedir(), ".codex"),
            );
            if ((await realpath(session.providerProfile)) !== active)
              throw new Error(
                "This session belongs to another Codex profile. Resume it with the CLI on that profile.",
              );
          }
        }
        result = await launch(
          config,
          copy.path,
          data.capability,
          data.sessionId,
          location.t3EnvironmentId,
        );
      } else {
        res.writeHead(404);
        res.end();
        return;
      }
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(result));
    } catch (e) {
      res.writeHead(422, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: (e as Error).message }));
    }
  });
  await new Promise<void>((ok, fail) => {
    server.once("error", fail);
    server.listen(config.port, "127.0.0.1", ok);
  });
  console.error(
    `Harbor companion on ${config.host}: http://127.0.0.1:${config.port}. Pair only from ${config.origins.join(", ")}.`,
  );
  if (opt("--interval")) {
    const seconds = Number(opt("--interval"));
    if (!Number.isFinite(seconds) || seconds < 60)
      throw new Error("Sync interval must be at least 60 seconds.");
    let syncing = false;
    setInterval(async () => {
      if (syncing) return;
      syncing = true;
      try {
        await companionCommand(["companion", "sync"], api, serverUrl);
      } catch (e) {
        console.error((e as Error).message);
      } finally {
        syncing = false;
      }
    }, seconds * 1000).unref();
  }
  await new Promise<void>((ok) => {
    process.once("SIGINT", () => server.close(() => ok()));
    process.once("SIGTERM", () => server.close(() => ok()));
  });
  return 0;
}
