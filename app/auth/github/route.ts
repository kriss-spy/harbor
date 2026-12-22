import {
  githubConfig,
  baseUrl,
  requestOrigin,
  cookie,
  newSecret,
} from "@/lib/auth";
export async function GET(req: Request) {
  const canonicalOrigin = new URL(baseUrl(req)).origin;
  const invitation = new URL(req.url).searchParams.get("invite");
  if (requestOrigin(req) !== canonicalOrigin) {
    const canonicalSignIn = new URL("/auth/github", canonicalOrigin);
    if (invitation && /^[A-Za-z0-9_-]{43}$/.test(invitation))
      canonicalSignIn.searchParams.set("invite", invitation);
    return new Response(null, {
      status: 302,
      headers: {
        Location: canonicalSignIn.toString(),
        "Cache-Control": "no-store",
      },
    });
  }
  const config = await githubConfig();
  if (!config)
    return Response.redirect(baseUrl(req) + "/?error=github-not-configured");
  const state = newSecret();
  const url = new URL("https://github.com/login/oauth/authorize");
  url.searchParams.set("client_id", config.clientId);
  url.searchParams.set("redirect_uri", baseUrl(req) + "/auth/github/callback");
  url.searchParams.set("state", state);
  const headers = new Headers({
    Location: url.toString(),
    "Cache-Control": "no-store",
  });
  headers.append("Set-Cookie", cookie("harbor_oauth_state", state, 600));
  headers.append(
    "Set-Cookie",
    cookie(
      "harbor_invite",
      invitation && /^[A-Za-z0-9_-]{43}$/.test(invitation) ? invitation : "",
      invitation ? 600 : 0,
    ),
  );
  return new Response(null, { status: 302, headers });
}
