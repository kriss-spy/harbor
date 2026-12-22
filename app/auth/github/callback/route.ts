import {
  baseUrl,
  cookie,
  cookieValue,
  githubConfig,
  sameSecret,
  sessionToken,
  memberSessionToken,
  hash,
  encrypt,
} from "@/lib/auth";
import { githubRequest } from "@/lib/github";
import { mutate, readRegistry } from "@/lib/store";
export async function GET(req: Request) {
  try {
    const url = new URL(req.url),
      state = url.searchParams.get("state"),
      saved = cookieValue(req, "harbor_oauth_state"),
      code = url.searchParams.get("code");
    if (!state || !saved || !sameSecret(state, saved) || !code)
      throw new Error("Invalid or expired GitHub sign-in state.");
    const config = await githubConfig();
    if (!config?.ownerId)
      throw new Error("Configure the stable owner GitHub ID first.");
    const response = await fetch(
      "https://github.com/login/oauth/access_token",
      {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          client_id: config.clientId,
          client_secret: config.clientSecret,
          code,
          redirect_uri: baseUrl(req) + "/auth/github/callback",
        }),
        signal: AbortSignal.timeout(20000),
      },
    );
    const result = await response.json();
    if (!result.access_token)
      throw new Error("GitHub did not grant an access token.");
    const user = await githubRequest<{ id: number }>(
      "/user",
      result.access_token,
    );
    const owner = String(user.id) === config.ownerId;
    const registry = await readRegistry();
    const invitation = cookieValue(req, "harbor_invite");
    const member = !owner
      ? registry.members?.find(
          (m) =>
            m.githubId === String(user.id) &&
            !m.revokedAt &&
            (m.acceptedAt ||
              (invitation &&
                sameSecret(m.inviteHash, hash(invitation)) &&
                Date.parse(m.expiresAt) > Date.now())),
        )
      : undefined;
    if (!owner && !member)
      throw new Error(
        "Only the configured GitHub owner or an explicitly invited member can access Harbor.",
      );
    if (member) {
      const repositories = registry.projects
        .filter((p) => member.projectIds.includes(p.id))
        .flatMap((p) => p.repositories);
      const accessible: number[] = [];
      for (const repo of repositories) {
        try {
          const repositoryInfo = await githubRequest<{ id: number }>(
            `/repos/${repo.fullName}`,
            result.access_token,
          );
          if (repositoryInfo.id === repo.githubId)
            accessible.push(repo.githubId);
        } catch {}
      }
      await mutate((r) => {
        const current = r.members?.find(
          (m) => m.id === member.id && !m.revokedAt,
        );
        if (!current) throw new Error("Membership was revoked.");
        current.acceptedAt ??= new Date().toISOString();
        current.repositoryIds = [...new Set(accessible)];
        current.verifiedAt = new Date().toISOString();
        current.accessToken = encrypt({ token: result.access_token });
        current.version++;
      });
      const headers = new Headers({
        Location: baseUrl(req),
        "Cache-Control": "no-store",
      });
      headers.append(
        "Set-Cookie",
        cookie(
          "harbor_session",
          await memberSessionToken(
            member.id,
            String(user.id),
            registry.sessionEpoch,
          ),
          604800,
        ),
      );
      headers.append("Set-Cookie", cookie("harbor_oauth_state", "", 0));
      headers.append("Set-Cookie", cookie("harbor_invite", "", 0));
      return new Response(null, { status: 302, headers });
    }
    const ids: number[] = [];
    for (let page = 1; page <= 20; page++) {
      const installations = await githubRequest<{
        installations: Array<{ id: number; app_id: number }>;
      }>(`/user/installations?per_page=100&page=${page}`, result.access_token);
      ids.push(
        ...installations.installations
          .filter((i) => String(i.app_id) === config.appId)
          .map((i) => i.id),
      );
      if (installations.installations.length < 100) break;
    }
    await mutate((r) => {
      r.installations = ids;
    });
    const r = await readRegistry();
    const headers = new Headers({
      Location: baseUrl(req),
      "Cache-Control": "no-store",
    });
    headers.append(
      "Set-Cookie",
      cookie(
        "harbor_session",
        await sessionToken(String(user.id), r.sessionEpoch),
        604800,
      ),
    );
    headers.append("Set-Cookie", cookie("harbor_oauth_state", "", 0));
    return new Response(null, { status: 302, headers });
  } catch (error) {
    return Response.redirect(
      baseUrl(req) + "/?error=" + encodeURIComponent((error as Error).message),
    );
  }
}
