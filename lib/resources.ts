export type ResourceKind = "video" | "launch" | "discussion" | "link";
export type ResourceLink = {
  provider: string;
  role: string;
  kind: ResourceKind;
  name: string;
  destination: string;
  url: string;
  preview?: { type: "embed" | "video"; url: string };
};
export const resourceProviders = [
  "YouTube",
  "Bilibili",
  "Vimeo",
  "Loom",
  "Product Hunt",
  "Reddit",
  "GitHub",
  "Vercel",
  "Cloudflare",
  "Railway",
  "npm",
  "crates.io",
  "Custom",
];
export const resourceRoles = [
  "Demo",
  "Devlog",
  "Video",
  "Launch",
  "Discussion",
  "Dashboard",
  "Documentation",
  "Deployment",
  "Package",
  "Monitoring",
  "Other",
];

/** Inspect the URL locally; never fetch an arbitrary destination for metadata. */
export function detectResourceLink(value: string): ResourceLink | null {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password
  )
    return null;
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const is = (domain: string) => host === domain || host.endsWith("." + domain);
  const path = url.pathname.split("/").filter(Boolean);
  const result: ResourceLink = {
    provider: host.length <= 100 ? host : "Custom",
    role: "Other",
    kind: "link",
    name: host,
    destination: host + (url.pathname === "/" ? "" : url.pathname),
    url: url.href,
  };
  if (is("youtube.com") || is("youtu.be") || is("youtube-nocookie.com")) {
    result.provider = "YouTube";
    const id = is("youtu.be")
      ? path[0]
      : path[0] === "watch"
        ? url.searchParams.get("v")
        : ["shorts", "live", "embed"].includes(path[0])
          ? path[1]
          : null;
    if (id && /^[\w-]{11}$/.test(id)) {
      result.kind = "video";
      const embed = new URL(`https://www.youtube-nocookie.com/embed/${id}`);
      const time = url.searchParams.get("start") ?? url.searchParams.get("t");
      if (time && /^\d+$/.test(time)) embed.searchParams.set("start", time);
      result.preview = { type: "embed", url: embed.href };
    }
  } else if (is("vimeo.com")) {
    result.provider = "Vimeo";
    const match = url.pathname.match(
      /^\/(?:video\/)?(\d+)(?:\/([a-zA-Z0-9]+))?\/?$/,
    );
    if (match) {
      result.kind = "video";
      const embed = new URL(`https://player.vimeo.com/video/${match[1]}`);
      const hash = match[2] ?? url.searchParams.get("h");
      if (hash && /^[a-zA-Z0-9]+$/.test(hash))
        embed.searchParams.set("h", hash);
      result.preview = { type: "embed", url: embed.href };
    }
  } else if (is("bilibili.com") || is("b23.tv")) {
    result.provider = "Bilibili";
    const video = /^\/video\/(BV[a-zA-Z0-9]{10}|av[1-9]\d{0,18})\/?$/.exec(
      url.pathname,
    )?.[1];
    if (is("bilibili.com") && video) {
      const embed = new URL("https://player.bilibili.com/player.html");
      if (video.startsWith("BV")) embed.searchParams.set("bvid", video);
      else embed.searchParams.set("aid", video.slice(2));
      const part = url.searchParams.get("p");
      if (part && /^[1-9]\d{0,3}$/.test(part))
        embed.searchParams.set("p", part);
      embed.searchParams.set("autoplay", "0");
      result.preview = { type: "embed", url: embed.href };
    }
    if (is("b23.tv") || path[0] === "video") result.kind = "video";
  } else if (is("loom.com")) {
    result.provider = "Loom";
    if (
      ["share", "embed"].includes(path[0]) &&
      /^[a-f0-9]{32}$/i.test(path[1] ?? "")
    )
      result.kind = "video";
  } else if (is("producthunt.com")) {
    result.provider = "Product Hunt";
    if (["posts", "products", "r"].includes(path[0])) result.kind = "launch";
  } else if (is("reddit.com") || is("redd.it")) {
    result.provider = "Reddit";
    if (
      path.includes("comments") ||
      path.includes("s") ||
      (is("redd.it") && path.length)
    )
      result.kind = "discussion";
    if (path[0] === "r" && path[1]) result.destination = `r/${path[1]}`;
  } else {
    for (const [domain, provider, role] of [
      ["github.com", "GitHub", "Other"],
      ["gist.github.com", "GitHub", "Other"],
      ["vercel.com", "Vercel", "Dashboard"],
      ["vercel.app", "Vercel", "Deployment"],
      ["cloudflare.com", "Cloudflare", "Dashboard"],
      ["railway.com", "Railway", "Dashboard"],
      ["railway.app", "Railway", "Deployment"],
      ["npmjs.com", "npm", "Package"],
      ["crates.io", "crates.io", "Package"],
    ]) {
      if (is(domain)) {
        result.provider = provider;
        result.role = role;
        break;
      }
    }
  }
  if (/\.(mp4|webm|ogv|mov)$/i.test(url.pathname)) {
    result.kind = "video";
    result.preview = { type: "video", url: url.href };
  }
  if (result.kind !== "link") {
    result.role = {
      video: "Video",
      launch: "Launch",
      discussion: "Discussion",
    }[result.kind];
    result.name = `${result.provider} ${{ video: "video", launch: "launch", discussion: "post" }[result.kind]}`;
  } else if (result.provider !== host) result.name = result.provider;
  return result;
}

export function resourceKind(url: string, role: string): ResourceKind {
  const detected = detectResourceLink(url)?.kind ?? "link";
  if (detected !== "link") return detected;
  if (/^(video|demo|devlog)$/i.test(role.trim())) return "video";
  if (/^launch$/i.test(role.trim())) return "launch";
  if (/^(discussion|reddit post)$/i.test(role.trim())) return "discussion";
  return "link";
}

const providerIcons: Record<string, string> = {
  github: "brand-github",
  youtube: "brand-youtube",
  bilibili: "brand-bilibili",
  vimeo: "brand-vimeo",
  loom: "brand-loom",
  producthunt: "brand-producthunt",
  reddit: "brand-reddit",
  vercel: "brand-vercel",
  cloudflare: "brand-cloudflare",
  npm: "brand-npm",
  cratesio: "package",
  railway: "train",
  pluginmarketplace: "building-store",
  marketplace: "building-store",
  pkmer: "book-2",
  grokbot: "robot",
};
const roleIcons: Record<string, string> = {
  demo: "presentation",
  devlog: "movie",
  video: "video",
  launch: "rocket",
  discussion: "messages",
  documentation: "book-2",
  package: "package",
  dashboard: "layout-dashboard",
  deployment: "rocket",
  monitoring: "activity",
};

export function resourceIcon(resource: {
  url: string;
  provider: string;
  role: string;
}): string {
  const key = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");
  const detected = detectResourceLink(resource.url);
  let icon =
    providerIcons[key(resource.provider)] ??
    providerIcons[key(detected?.provider ?? "")];
  if (!icon && detected) {
    const host = new URL(detected.url).hostname;
    if (host === "community.obsidian.md") icon = "building-store";
    else if (host === "pkmer.cn" || host.endsWith(".pkmer.cn")) icon = "book-2";
    else if (host === "grok.bot" || host.endsWith(".grok.bot")) icon = "robot";
  }
  icon ??= roleIcons[key(resource.role)];
  icon ??= {
    video: "video",
    launch: "rocket",
    discussion: "messages",
    link: "link",
  }[resourceKind(resource.url, resource.role)];
  return `tabler:${icon}`;
}
