import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { stat, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { connect } from "node:net";
import WebSocket from "ws";
import { discoverT3Code } from "./t3-discovery.js";

import {
  codexSources,
  type DiscoveryPreview,
  type Provider,
  type SessionMetadata,
} from "./session-contract.js";
export type {
  DiscoveryPreview,
  Provider,
  SessionMetadata,
} from "./session-contract.js";
export function sameNativePath(a: string, b: string) {
  return isAbsolute(a) && isAbsolute(b) && resolve(a) === resolve(b);
}
function timestamp(value: unknown): string | null {
  if (typeof value !== "number" || !Number.isFinite(value))
    throw new Error("Invalid provider timestamp.");
  return new Date(value * 1000).toISOString();
}
// Never copy preview, turns, prompts, Git data, model settings, or arbitrary source objects.
export function codexMetadata(
  input: unknown,
  archived: boolean,
): SessionMetadata {
  const t = input as Record<string, unknown>;
  if (
    !t ||
    typeof t.id !== "string" ||
    !t.id ||
    typeof t.cwd !== "string" ||
    !isAbsolute(t.cwd) ||
    (t.name !== null && t.name !== undefined && typeof t.name !== "string") ||
    !codexSources.includes(t.source as (typeof codexSources)[number])
  )
    throw new Error("Unsupported Codex metadata response.");
  return {
    reference: t.id,
    title: typeof t.name === "string" ? t.name.slice(0, 300) : "",
    recordedDirectory: t.cwd,
    createdAt: timestamp(t.createdAt),
    lastUsedAt: timestamp(t.updatedAt),
    source: t.source as SessionMetadata["source"],
    archived,
  };
}

type ThreadList = (params: Record<string, unknown>) => Promise<unknown>;
export async function scanCodex(
  preview: DiscoveryPreview,
  list: ThreadList,
  pageSize = 100,
) {
  const seen = new Set<string>();
  try {
    for (const archived of preview.includeArchived ? [false, true] : [false]) {
      let cursor: string | null = null;
      const cursors = new Set<string>();
      do {
        const raw = await list({
          cursor,
          limit: pageSize,
          sourceKinds: [...codexSources],
          archived,
          useStateDbOnly: true,
        });
        const page = raw as { data: unknown[]; nextCursor: string | null };
        if (
          !page ||
          !Array.isArray(page.data) ||
          !(page.nextCursor === null || typeof page.nextCursor === "string")
        )
          throw new Error("Unsupported Codex pagination response.");
        preview.coverage.pages++;
        for (const item of page.data) {
          const metadata = codexMetadata(item, archived);
          preview.coverage.scanned++;
          if (
            (sameNativePath(
              metadata.recordedDirectory,
              preview.workingCopy.path,
            ) ||
              (preview.includeDescendants &&
                resolve(metadata.recordedDirectory).startsWith(
                  resolve(preview.workingCopy.path) + "/",
                ))) &&
            !seen.has(metadata.reference)
          ) {
            preview.sessions.push(metadata);
            seen.add(metadata.reference);
          }
        }
        cursor = page.nextCursor;
        if (cursor !== null && cursors.has(cursor))
          throw new Error("Codex repeated a pagination cursor.");
        if (cursor !== null) cursors.add(cursor);
      } while (cursor !== null);
    }
    preview.coverage.status = "complete";
  } catch {
    preview.coverage.status = preview.coverage.pages ? "incomplete" : "failed";
    preview.coverage.gaps.push(
      "Codex index query or metadata validation failed. Only listed matches are available; rerun discovery after checking the provider.",
    );
  }
  return preview;
}

async function openCodexSocket(socketPath: string) {
  const ws = new WebSocket("ws://localhost", {
    createConnection: () => connect(socketPath),
    maxPayload: 16 * 1024 * 1024,
    handshakeTimeout: 10000,
  });
  let nextId = 0;
  const pending = new Map<
    number,
    {
      resolve: (value: unknown) => void;
      reject: (error: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  const fail = () => {
    for (const request of pending.values()) {
      clearTimeout(request.timer);
      request.reject(new Error("Codex connection closed."));
    }
    pending.clear();
  };
  ws.on("error", fail);
  ws.on("close", fail);
  ws.on("message", (raw) => {
    try {
      const message = JSON.parse(raw.toString());
      const request = pending.get(message.id);
      if (!request) return;
      pending.delete(message.id);
      clearTimeout(request.timer);
      if (message.error)
        request.reject(new Error("Codex rejected the metadata query."));
      else request.resolve(message.result);
    } catch {
      fail();
      ws.terminate();
    }
  });
  await new Promise<void>((resolve, reject) => {
    ws.once("open", resolve);
    ws.once("error", () =>
      reject(new Error("Codex control socket is unavailable.")),
    );
    ws.once("close", () => reject(new Error("Codex control socket closed.")));
  });
  return {
    request(
      method: "initialize" | "thread/list",
      params: Record<string, unknown>,
    ) {
      return new Promise<unknown>((resolve, reject) => {
        const id = ++nextId;
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error("Codex metadata query timed out."));
        }, 30000);
        pending.set(id, { resolve, reject, timer });
        ws.send(JSON.stringify({ id, method, params }), (error) => {
          if (error) {
            clearTimeout(timer);
            pending.delete(id);
            reject(new Error("Codex metadata query could not be sent."));
          }
        });
      });
    },
    initialized() {
      ws.send(JSON.stringify({ method: "initialized" }));
    },
    close() {
      fail();
      ws.terminate();
    },
  };
}

export async function discover(
  target: Pick<
    DiscoveryPreview,
    | "projectId"
    | "projectVersion"
    | "location"
    | "workingCopy"
    | "folderLinkId"
    | "includeDescendants"
  >,
  options: { provider: Provider; profile?: string; includeArchived: boolean },
): Promise<DiscoveryPreview> {
  if (process.platform !== "linux")
    throw new Error("Session discovery is tested on Linux only in this beta.");
  if (
    !isAbsolute(target.workingCopy.path) ||
    !(await stat(target.workingCopy.path)).isDirectory()
  )
    throw new Error(
      "The saved working-copy path must be an existing absolute local directory. Run this command on its source machine.",
    );
  const profile =
    options.provider === "Codex"
      ? await realpath(
          resolve(
            options.profile ??
              process.env.CODEX_HOME ??
              join(homedir(), ".codex"),
          ),
        ).catch(() =>
          resolve(
            options.profile ??
              process.env.CODEX_HOME ??
              join(homedir(), ".codex"),
          ),
        )
      : (options.profile ?? "unsupported");
  const preview: DiscoveryPreview = {
    format: "harbor-session-preview",
    schemaVersion: 1,
    ...target,
    platform: "linux",
    provider: options.provider,
    providerProfile: profile,
    providerVersion: "unknown",
    scannedAt: new Date().toISOString(),
    includeArchived: options.includeArchived,
    coverage: {
      status: "unavailable",
      sources: [...codexSources],
      pages: 0,
      scanned: 0,
      gaps: [],
    },
    sessions: [],
  };
  const exec = promisify(execFile);
  if (options.provider === "T3 Code")
    return discoverT3Code(preview, options.profile);
  if (options.provider === "OpenCode")
    return discoverOpenCode(preview, options.profile);
  let socket: Awaited<ReturnType<typeof openCodexSocket>> | undefined;
  try {
    await stat(join(profile, "state_5.sqlite"));
    const info = JSON.parse(
      (
        await exec("codex", ["app-server", "daemon", "version"], {
          timeout: 10000,
          env: { ...process.env, CODEX_HOME: profile },
        })
      ).stdout,
    );
    preview.providerVersion = info.appServerVersion ?? "unknown";
    if (info.status !== "running") throw new Error("unavailable");
    if (info.cliVersion !== "0.160.0" || info.appServerVersion !== "0.161.0") {
      preview.coverage.status = "unsupported";
      preview.coverage.gaps.push(
        "Only Codex CLI 0.160.0 with app-server 0.161.0 has been verified for this beta.",
      );
      return preview;
    }
    // Derive the selected profile's socket; never use another profile's daemon.
    socket = await openCodexSocket(
      join(profile, "app-server-control", "app-server-control.sock"),
    );
    const initialized = (await socket.request("initialize", {
      clientInfo: {
        name: "harbor_discovery",
        title: "Harbor discovery",
        version: "2.0.0-beta.2",
      },
      capabilities: { experimentalApi: true },
    })) as { codexHome?: string; platformOs?: string };
    if (
      !initialized.codexHome ||
      (await realpath(initialized.codexHome)) !== profile ||
      initialized.platformOs !== "linux"
    )
      throw new Error("profile mismatch");
    socket.initialized();
    preview.coverage.gaps.push(
      "Coverage is the selected profile's existing index only. Unindexed conversation files, other profiles, cloud/remote machines, and subagents are excluded. Titles are saved names only; message previews are discarded.",
    );
    return await scanCodex(preview, (params) =>
      socket!.request("thread/list", params),
    );
  } catch {
    preview.coverage.status = "unavailable";
    preview.coverage.gaps.push(
      "The selected Codex profile needs an existing state index and running app-server daemon. Discovery did not start or repair the provider; check Codex on this machine, then rerun.",
    );
    return preview;
  } finally {
    socket?.close();
  }
}

export function openCodeMetadata(input: unknown): SessionMetadata {
  const s = input as {
    id: string;
    title?: string;
    location: { directory: string };
    time: { created: number; updated: number; archived?: number };
  };
  if (
    !s ||
    typeof s.id !== "string" ||
    !/^ses[a-zA-Z0-9_-]+$/.test(s.id) ||
    typeof s.location?.directory !== "string" ||
    !isAbsolute(s.location.directory) ||
    !Number.isFinite(s.time?.created) ||
    !Number.isFinite(s.time?.updated) ||
    (s.title !== undefined && typeof s.title !== "string") ||
    (s.time.archived !== undefined && !Number.isFinite(s.time.archived))
  )
    throw new Error("Unsupported OpenCode metadata.");
  return {
    reference: s.id,
    title: (s.title ?? "").slice(0, 300),
    recordedDirectory: s.location.directory,
    createdAt: new Date(s.time.created).toISOString(),
    lastUsedAt: new Date(s.time.updated).toISOString(),
    source: "unknown",
    archived: s.time.archived !== undefined,
  };
}
export async function scanOpenCode(
  preview: DiscoveryPreview,
  list: (params: Record<string, string>) => Promise<unknown>,
) {
  const cursors = new Set<string>(),
    ids = new Set<string>();
  let cursor: string | undefined;
  try {
    for (let page = 0; page < 1000; page++) {
      const raw = (await list({
        limit: "100",
        parentID: "null",
        ...(cursor ? { cursor } : { order: "desc" }),
      })) as { data: unknown[]; cursor: { next: string | null } };
      if (
        !raw ||
        !Array.isArray(raw.data) ||
        !(raw.cursor?.next === null || typeof raw.cursor?.next === "string")
      )
        throw new Error("Unsupported OpenCode pagination.");
      preview.coverage.pages++;
      for (const value of raw.data) {
        const s = openCodeMetadata(value);
        preview.coverage.scanned++;
        const matches =
          sameNativePath(s.recordedDirectory, preview.workingCopy.path) ||
          (preview.includeDescendants &&
            resolve(s.recordedDirectory).startsWith(
              resolve(preview.workingCopy.path).replace(/\/$/, "") + "/",
            ));
        if (
          matches &&
          !ids.has(s.reference) &&
          (preview.includeArchived || !s.archived)
        ) {
          ids.add(s.reference);
          preview.sessions.push(s);
        }
      }
      if (raw.cursor.next === null || !raw.data.length) {
        preview.coverage.status = "complete";
        return preview;
      }
      if (cursors.has(raw.cursor.next))
        throw new Error("Repeated OpenCode cursor.");
      cursors.add(raw.cursor.next);
      cursor = raw.cursor.next;
    }
    preview.coverage.status = "incomplete";
    preview.coverage.gaps.push("OpenCode scan reached its 1,000-page limit.");
  } catch {
    preview.coverage.status = preview.coverage.pages ? "incomplete" : "failed";
    preview.coverage.gaps.push(
      "OpenCode index or metadata query failed. Listed matches remain available; no messages were queried.",
    );
  }
  return preview;
}
async function discoverOpenCode(
  preview: DiscoveryPreview,
  requestedProfile?: string,
) {
  const exec = promisify(execFile);
  try {
    const version = (
      await exec("opencode", ["--version"], { timeout: 10000 })
    ).stdout.trim();
    preview.providerVersion = version;
    if (version !== "opencode v2.0.22") {
      preview.coverage.status = "unsupported";
      preview.coverage.gaps.push(
        "OpenCode metadata discovery is verified with v2.0.22 only.",
      );
      return preview;
    }
    const paths = (
      await exec("opencode", ["debug", "paths"], { timeout: 10000 })
    ).stdout;
    const data = paths
      .split("\n")
      .find((l) => /^data\s+/.test(l))
      ?.replace(/^data\s+/, "")
      .trim();
    if (!data || !isAbsolute(data))
      throw new Error("Unknown OpenCode profile.");
    const profile = await realpath(data);
    preview.providerProfile = profile;
    if (requestedProfile && (await realpath(requestedProfile)) !== profile) {
      preview.coverage.status = "unsupported";
      preview.coverage.gaps.push(
        "The requested profile is not the installed CLI's active data directory; no profile was switched.",
      );
      return preview;
    }
    const address = (
      await exec("opencode", ["service", "status"], { timeout: 10000 })
    ).stdout.trim();
    const url = new URL(address);
    if (url.protocol !== "http:" || url.hostname !== "127.0.0.1" || !url.port)
      throw new Error("No verified local service.");
    // Status and a live socket preflight prevent discovery deliberately starting a provider service.
    await new Promise<void>((ok, fail) => {
      const socket = connect(Number(url.port), "127.0.0.1");
      socket.setTimeout(3000);
      socket.once("connect", () => {
        socket.destroy();
        ok();
      });
      socket.once("error", fail);
      socket.once("timeout", () => {
        socket.destroy();
        fail(new Error("unavailable"));
      });
    });
    preview.coverage.sources = ["OpenCode session.list root metadata"];
    preview.coverage.gaps.push(
      "Coverage is the installed CLI's existing local data profile and root sessions only. Child agents, other servers/profiles and transcripts are excluded. Recorded directory is the current location, not a history of every folder used.",
    );
    return await scanOpenCode(preview, async (params) =>
      JSON.parse(
        (
          await exec(
            "opencode",
            [
              "api",
              "session.list",
              ...Object.entries(params).flatMap(([k, v]) => [
                "--param",
                k + "=" + v,
              ]),
            ],
            { timeout: 30000, maxBuffer: 8 * 1024 * 1024 },
          )
        ).stdout,
      ),
    );
  } catch {
    preview.coverage.status = "unavailable";
    preview.coverage.gaps.push(
      "OpenCode needs its existing local service and active data profile. No service was installed or deliberately started.",
    );
    return preview;
  }
}
