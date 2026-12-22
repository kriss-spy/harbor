import { z } from "zod";

export const downloadPlatforms = [
  "Windows",
  "Linux",
  "macOS",
  "Other",
] as const;
export type DownloadPlatform = (typeof downloadPlatforms)[number];
const count = z.number().int().nonnegative();
const assetSchema = z.object({
  id: count,
  name: z.string(),
  downloads: count,
  platform: z.enum(downloadPlatforms),
});
const releaseSchema = z.object({
  id: count,
  tag: z.string(),
  publishedAt: z.string(),
  url: z.string(),
  prerelease: z.boolean(),
  assets: z.array(assetSchema),
});
export const downloadObservationSchema = z.object({
  observedAt: z.iso.datetime().nullable(),
  status: z.enum(["ok", "failed"]),
  error: z.string().optional(),
  partial: z.boolean(),
  latestId: count.nullable(),
  releases: z.array(releaseSchema),
  history: z
    .array(
      z.object({ at: z.iso.datetime(), counts: z.record(z.string(), count) }),
    )
    .max(366),
});
export type DownloadObservation = z.infer<typeof downloadObservationSchema>;
export type DownloadRelease = z.infer<typeof releaseSchema>;
export type GitHubRelease = {
  id: number;
  tag_name: string;
  published_at: string;
  html_url: string;
  draft: boolean;
  prerelease: boolean;
};
export type GitHubAsset = { id: number; name: string; download_count: number };

// Use explicit OS tokens before extensions; Darwin must never match Windows.
export function assetPlatform(name: string): DownloadPlatform {
  const n = name.toLowerCase();
  if (
    /(?:^|[._\s-])(darwin|macos|mac|osx|apple)(?:[._\s-]|$)|\.(dmg|pkg)$/.test(
      n,
    )
  )
    return "macOS";
  if (
    /(?:^|[._\s-])(windows|win(?:32|64)?)(?:[._\s-]|$)|\.(exe|msi|msix)$/.test(
      n,
    )
  )
    return "Windows";
  if (
    /(?:^|[._\s-])(linux|ubuntu|debian|fedora|appimage)(?:[._\s-]|$)|\.(appimage|deb|rpm)$/.test(
      n,
    )
  )
    return "Linux";
  return "Other";
}
// Obsidian fetches these files together. Extra uploads, such as checksums,
// are not part of the plugin and must not cap its estimated download count.
export function pluginDownloads({ assets }: DownloadRelease) {
  const main = assets.find((a) => a.name === "main.js");
  const manifest = assets.find((a) => a.name === "manifest.json");
  if (!main || !manifest) return undefined;
  const styles = assets.find((a) => a.name === "styles.css");
  return Math.min(
    main.downloads,
    manifest.downloads,
    styles?.downloads ?? Infinity,
  );
}

export function releaseDownloads(release: DownloadRelease) {
  const plugin = pluginDownloads(release);
  if (plugin !== undefined) return plugin;
  return release.assets.reduce((sum, a) => sum + a.downloads, 0);
}
export function platformDownloads(releases: DownloadRelease[]) {
  const totals: Record<DownloadPlatform, number> = {
    Windows: 0,
    Linux: 0,
    macOS: 0,
    Other: 0,
  };
  for (const r of releases) {
    const plugin = pluginDownloads(r);
    if (plugin !== undefined) totals.Other += plugin;
    else for (const a of r.assets) totals[a.platform] += a.downloads;
  }
  return totals;
}
export function recordDownloads(
  previous: DownloadObservation | undefined,
  releases: DownloadRelease[],
  latestId: number | null,
  partial: boolean,
  at = new Date().toISOString(),
): DownloadObservation {
  const counts = Object.fromEntries(
    releases.map((r) => [String(r.id), releaseDownloads(r)]),
  );
  const day = at.slice(0, 10);
  const history = [
    ...(previous?.history ?? []).filter((s) => s.at.slice(0, 10) !== day),
    { at, counts },
  ]
    .sort((a, b) => a.at.localeCompare(b.at))
    .slice(-366);
  return { observedAt: at, status: "ok", releases, latestId, partial, history };
}

type Request = <T>(path: string) => Promise<T>;
export async function collectDownloads(
  request: Request,
  previous?: DownloadObservation,
): Promise<DownloadObservation> {
  try {
    const deadline = Date.now() + 45000;
    let partial = false;
    const raw: GitHubRelease[] = [];
    for (let page = 1; page <= 10; page++) {
      const batch = await request<GitHubRelease[]>(
        `/releases?per_page=100&page=${page}`,
      );
      raw.push(...batch.filter((r) => !r.draft));
      if (batch.length < 100) break;
      if (page === 10 || Date.now() > deadline) {
        partial = true;
        break;
      }
    }
    // /latest honors GitHub's designated latest stable release (including make_latest).
    let latestId: number | null = null;
    if (raw.some((r) => !r.prerelease)) {
      const latest = await request<GitHubRelease>("/releases/latest");
      latestId = latest.id;
      if (!raw.some((r) => r.id === latest.id)) raw.unshift(latest);
    }
    const releases: DownloadRelease[] = [];
    for (const r of raw) {
      if (Date.now() > deadline) {
        partial = true;
        break;
      }
      const assets: GitHubAsset[] = [];
      for (let page = 1; page <= 10; page++) {
        const batch = await request<GitHubAsset[]>(
          `/releases/${r.id}/assets?per_page=100&page=${page}`,
        );
        assets.push(...batch);
        if (batch.length < 100) break;
        if (page === 10 || Date.now() > deadline) {
          partial = true;
          break;
        }
      }
      releases.push({
        id: r.id,
        tag: r.tag_name,
        publishedAt: r.published_at,
        url: r.html_url,
        prerelease: r.prerelease,
        assets: assets.map((a) => ({
          id: a.id,
          name: a.name,
          downloads: a.download_count,
          platform: assetPlatform(a.name),
        })),
      });
    }
    // Incomplete scans must not replace known counts or create misleading history.
    if (partial)
      throw new Error(
        "Download scan reached its limit. Last successful counts are retained; try again later.",
      );
    return recordDownloads(
      previous,
      releases.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)),
      latestId,
      false,
    );
  } catch (error) {
    return {
      observedAt: null,
      partial: false,
      latestId: null,
      releases: [],
      history: [],
      ...previous,
      status: "failed",
      error: (error as Error).message,
    };
  }
}
