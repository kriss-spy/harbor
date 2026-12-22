import { z } from "zod";

const id = z.string().regex(/^[\w:-]+$/);
const descriptor = z.object({
  environmentId: id,
  orchestrationProtocolVersion: z.literal(2),
});
const shell = z.object({
  projects: z.array(
    z.object({
      id,
      workspaceRoot: z.string(),
      archivedAt: z.string().nullish(),
    }),
  ),
  threads: z.array(z.unknown()),
});
// T3 thread IDs are opaque. Encode them once when building the desktop link.
const thread = z.object({
  id: z
    .string()
    .min(1)
    .refine((value) => value !== "." && value !== ".."),
  projectId: id,
  updatedAt: z.string(),
  archivedAt: z.string().nullish(),
  lineage: z.object({ parentThreadId: z.string().nullish() }).nullish(),
});
export type Connection = {
  origin: string;
  token: string;
  environmentId: string;
};

export function serverOrigin(input: string) {
  const url = new URL(input);
  if (
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash ||
    (url.protocol !== "https:" &&
      !(
        url.protocol === "http:" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
      ))
  )
    throw new Error(
      "Enter an HTTPS server address or a local HTTP address without a path.",
    );
  return url.origin;
}
async function request(
  origin: string,
  path: string,
  token?: string,
  body?: URLSearchParams,
) {
  const response = await fetch(origin + path, {
    method: body ? "POST" : "GET",
    body,
    headers: token
      ? { Authorization: "Bearer " + token, "x-t3-orchestration-protocol": "2" }
      : {},
    credentials: "omit",
    referrerPolicy: "no-referrer",
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(12000),
  }).catch(() => {
    throw new Error(
      "Cannot reach T3 Code. Check the server address and browser network permissions.",
    );
  });
  if (!response.ok)
    throw new Error(
      path === "/oauth/token"
        ? "Pairing failed. Generate a fresh T3 Code pairing token."
        : [401, 403].includes(response.status)
          ? "Reconnect in Settings with read permission."
          : "T3 Code request failed (HTTP " + response.status + ").",
    );
  return response.json();
}
async function identify(origin: string, expected?: string) {
  const result = descriptor.safeParse(
    await request(origin, "/.well-known/t3/environment"),
  );
  if (!result.success)
    throw new Error("Expected a T3 Code server with orchestration protocol 2.");
  if (expected && result.data.environmentId !== expected)
    throw new Error(
      "T3 Code environment mismatch. Check the address and environment ID.",
    );
  return result.data.environmentId;
}
export async function pair(
  address: string,
  credential: string,
  expected?: string,
): Promise<Connection> {
  const origin = serverOrigin(address);
  const environmentId = await identify(origin, expected);
  const result = await request(
    origin,
    "/oauth/token",
    undefined,
    new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:token-exchange",
      subject_token: credential.trim(),
      subject_token_type:
        "urn:t3:params:oauth:token-type:environment-bootstrap",
      requested_token_type: "urn:ietf:params:oauth:token-type:access_token",
      client_label: "Harbor",
      scope: "orchestration:read",
    }),
  );
  const token = z
    .object({
      access_token: z.string().min(1),
      token_type: z.literal("Bearer"),
    })
    .parse(result).access_token;
  return { origin, token, environmentId };
}

function directoryKey(path: string) {
  // A backslash can be part of a POSIX directory name.
  const windows = /^[A-Za-z]:[\\/]/.test(path) || path.startsWith("\\\\");
  const value = windows ? path.replaceAll("\\", "/") : path;
  if (/^[A-Za-z]:\/+$/.test(value)) return value.slice(0, 3);
  return value.replace(/\/+$/, "") || value;
}

export function resolveProject(input: unknown, path: string) {
  const result = shell.safeParse(input);
  if (!result.success)
    throw new Error("T3 Code returned an unexpected project or thread list.");
  const data = result.data;
  const key = directoryKey(path);
  const matches = data.projects.filter(
    (p) => !p.archivedAt && directoryKey(p.workspaceRoot) === key,
  );
  if (matches.length !== 1)
    throw new Error(
      "Expected one active T3 Code project with this exact working directory. Check the path in both apps.",
    );
  const project = matches[0];
  let latest: z.infer<typeof thread> | undefined;
  for (const row of data.threads) {
    if (
      !row ||
      typeof row !== "object" ||
      !("projectId" in row) ||
      row.projectId !== project.id
    )
      continue;
    const parsed = thread.safeParse(row);
    if (!parsed.success)
      throw new Error(
        "T3 Code returned invalid thread metadata for this project.",
      );
    const current = parsed.data;
    if (current.archivedAt || current.lineage?.parentThreadId) continue;
    if (!latest || Date.parse(current.updatedAt) > Date.parse(latest.updatedAt))
      latest = current;
  }
  return { project, latest };
}

export async function threadLink(c: Connection, path: string) {
  await identify(c.origin, c.environmentId);
  const { latest } = resolveProject(
    await request(c.origin, "/api/orchestration/shell", c.token),
    path,
  );
  if (!latest) throw new Error("No previous thread in this project.");
  return `t3code://threads/${encodeURIComponent(c.environmentId)}/${encodeURIComponent(latest.id)}`;
}
