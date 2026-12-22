import {
  createHash,
  randomBytes,
  timingSafeEqual,
  createCipheriv,
  createDecipheriv,
} from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import type { AccessPrincipal } from "./access";
import { readRegistry, mutate } from "./store";
import { DomainError, type GitHubConfig } from "./domain";
export const hash = (v: string) => createHash("sha256").update(v).digest("hex");
export const newSecret = () => randomBytes(32).toString("base64url");
export function sameSecret(a: string, b: string) {
  return timingSafeEqual(Buffer.from(hash(a)), Buffer.from(hash(b)));
}
function key() {
  const secret = process.env.HARBOR_SESSION_SECRET;
  if (!secret || secret.length < 32)
    throw new DomainError(
      503,
      "Configure a session secret of at least 32 characters.",
    );
  return Buffer.from(hash(secret), "hex");
}
export function encrypt(input: unknown) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([
    cipher.update(JSON.stringify(input), "utf8"),
    cipher.final(),
  ]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64");
}
export function decrypt<T>(input: string): T {
  const buf = Buffer.from(input, "base64");
  const cipher = createDecipheriv("aes-256-gcm", key(), buf.subarray(0, 12));
  cipher.setAuthTag(buf.subarray(12, 28));
  return JSON.parse(
    Buffer.concat([cipher.update(buf.subarray(28)), cipher.final()]).toString(),
  );
}
export async function sessionToken(ownerId: string, epoch: number) {
  return new SignJWT({ ownerId, epoch })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject("owner")
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(key());
}
export async function memberSessionToken(
  memberId: string,
  githubId: string,
  epoch: number,
) {
  return new SignJWT({ ownerId: githubId, epoch })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject("member:" + memberId)
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(key());
}
export function cookieValue(req: Request, name: string) {
  return (req.headers.get("cookie") ?? "")
    .split(";")
    .map((s) => s.trim())
    .find((s) => s.startsWith(name + "="))
    ?.slice(name.length + 1);
}
export function cookie(name: string, value: string, maxAge: number) {
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${process.env.NODE_ENV === "production" ? "; Secure" : ""}`;
}
export type Principal = AccessPrincipal;
async function refreshMemberAccess(
  member: NonNullable<
    Awaited<ReturnType<typeof readRegistry>>["members"]
  >[number],
) {
  const registry = await readRegistry();
  const repositories = [
    ...new Set(
      registry.projects
        .filter((p) => member.projectIds.includes(p.id))
        .flatMap((p) => p.repositories.map((repo) => repo.githubId)),
    ),
  ];
  if (
    !repositories.length ||
    (member.verifiedAt && Date.now() - Date.parse(member.verifiedAt) < 900000)
  )
    return member;
  if (!member.accessToken)
    throw new DomainError(
      401,
      "Sign in with GitHub again to verify shared repository access.",
    );
  const token = decrypt<{ token: string }>(member.accessToken).token;
  const accessible: number[] = [];
  for (const id of repositories) {
    let response: Response;
    try {
      response = await fetch("https://api.github.com/repositories/" + id, {
        headers: {
          Authorization: "Bearer " + token,
          Accept: "application/vnd.github+json",
        },
        signal: AbortSignal.timeout(15000),
      });
    } catch {
      throw new DomainError(
        503,
        "GitHub access verification is unavailable. Try again later.",
      );
    }
    if (response.status === 401 || response.status === 403)
      throw new DomainError(
        401,
        "Sign in with GitHub again to verify shared repository access.",
      );
    if (response.status === 404) continue;
    if (!response.ok)
      throw new DomainError(
        503,
        "GitHub access verification is unavailable. Try again later.",
      );
    accessible.push(id);
  }
  return await mutate((r) => {
    const current = r.members?.find((m) => m.id === member.id && !m.revokedAt);
    if (!current) throw new DomainError(401, "Membership was revoked.");
    current.repositoryIds = accessible;
    current.verifiedAt = new Date().toISOString();
    return current;
  });
}
export async function authorize(
  req: Request,
  write = false,
  ownerOnly = false,
): Promise<Principal> {
  const r = await readRegistry();
  let principal: Principal | undefined;
  const bearer = req.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
  if (bearer) {
    const token = r.tokens.find(
      (t) => !t.revokedAt && sameSecret(t.hash, hash(bearer)),
    );
    if (token)
      principal = {
        id: token.id,
        scope: token.scope,
        owner: false,
        projectIds: token.projectIds,
      };
  } else {
    const session = cookieValue(req, "harbor_session");
    if (session) {
      try {
        const { payload } = await jwtVerify(session, key(), {
          algorithms: ["HS256"],
        });
        if (payload.epoch === r.sessionEpoch && payload.sub === "owner")
          principal = { id: "owner", scope: "write", owner: true };
        if (
          payload.epoch === r.sessionEpoch &&
          typeof payload.sub === "string" &&
          payload.sub.startsWith("member:")
        ) {
          let member = r.members?.find(
            (m) =>
              m.id === payload.sub!.slice(7) &&
              m.acceptedAt &&
              !m.revokedAt &&
              m.githubId === payload.ownerId,
          );
          if (member) member = await refreshMemberAccess(member);
          if (member)
            principal = {
              id: "member:" + member.id,
              memberId: member.id,
              scope: member.role === "editor" ? "write" : "read",
              owner: false,
              canCreate: member.canCreate,
              projectIds: member.projectIds.filter((id) => {
                const project = r.projects.find((p) => p.id === id);
                return (
                  project &&
                  project.repositories.every((repo) =>
                    member.repositoryIds.includes(repo.githubId),
                  )
                );
              }),
              repositoryIds: member.repositoryIds,
            };
        }
      } catch (error) {
        if (error instanceof DomainError) throw error;
        /* invalid session */
      }
    }
  }
  if (!principal)
    throw new DomainError(401, "Sign in or supply a valid client token.");
  if (write && principal.scope !== "write")
    throw new DomainError(403, "This client token is read-only.");
  if (ownerOnly && !principal.owner)
    throw new DomainError(403, "Only the owner can manage this setting.");
  if (write && !bearer) {
    const origin = req.headers.get("origin");
    if (origin && origin !== requestOrigin(req))
      throw new DomainError(403, "Cross-origin writes are not allowed.");
  }
  return principal;
}
export async function githubConfig(): Promise<GitHubConfig | null> {
  const r = await readRegistry();
  if (r.github) return decrypt<GitHubConfig>(r.github);
  const e = process.env;
  if (
    !e.GITHUB_APP_ID ||
    !e.GITHUB_CLIENT_ID ||
    !e.GITHUB_CLIENT_SECRET ||
    !e.GITHUB_APP_PRIVATE_KEY
  )
    return null;
  return {
    appId: e.GITHUB_APP_ID,
    clientId: e.GITHUB_CLIENT_ID,
    clientSecret: e.GITHUB_CLIENT_SECRET,
    privateKey: e.GITHUB_APP_PRIVATE_KEY.replace(/\\n/g, "\n"),
    slug: e.GITHUB_APP_SLUG ?? "",
    ownerId: e.HARBOR_OWNER_GITHUB_ID ?? "",
  };
}
export function requestOrigin(req: Request) {
  const url = new URL(req.url);
  const host = req.headers.get("host");
  const forwarded = req.headers.get("x-forwarded-proto");
  const scheme =
    forwarded === "http" || forwarded === "https"
      ? forwarded + ":"
      : url.protocol;
  return host ? new URL(scheme + "//" + host).origin : url.origin;
}
export const baseUrl = (req: Request) =>
  process.env.HARBOR_BASE_URL ?? requestOrigin(req);
