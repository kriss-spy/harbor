import { z } from "zod";
import { mutate, readRegistry } from "./store";
import { DomainError } from "./errors";
import {
  downloadSourcesFor,
  sourceKey,
  distributionObservationSchema,
  type DistributionSource,
  type DistributionObservation,
} from "./distribution-downloads";

const count = z.number().int().nonnegative();
const dailyRow = z.object({
  category: z.string(),
  date: z.iso.date(),
  downloads: count,
});
const pypiResponse = z.object({ package: z.string(), data: z.array(dailyRow) });
const OBSIDIAN =
  "https://raw.githubusercontent.com/obsidianmd/obsidian-releases/master/";
type Directory = { id: string; repo: string }[];
const shared = new Map<string, { expires: number; data: Promise<unknown> }>();
async function publicJson(
  url: string,
  request: typeof fetch,
  init: RequestInit = {},
) {
  const response = await request(url, {
    ...init,
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(20000),
    headers: {
      Accept: "application/json",
      "User-Agent": "Harbor-downloads",
      ...init.headers,
    },
  });
  if (!response.ok)
    throw new Error(
      response.status === 404
        ? "Package or plugin not found in this directory."
        : `Source returned HTTP ${response.status}. Try again after the provider's daily update.`,
    );
  return response.json();
}
const USERSTYLES_ORIGIN = "https://userstyles.world";
async function publicUserstylesHtml(id: string, request: typeof fetch) {
  const fetchPage = (url: string, redirect: RequestRedirect) =>
    request(url, {
      redirect,
      cache: "no-store",
      signal: AbortSignal.timeout(20000),
      headers: {
        Accept: "text/html",
        "User-Agent": "Harbor-downloads",
      },
    });
  let response = await fetchPage(`${USERSTYLES_ORIGIN}/style/${id}`, "manual");
  if (response.status >= 300 && response.status < 400) {
    const location = response.headers.get("location");
    if (!location)
      throw new Error(
        "UserStyles.world returned a redirect without a destination.",
      );
    const next = new URL(location, USERSTYLES_ORIGIN);
    if (
      next.origin !== USERSTYLES_ORIGIN ||
      !next.pathname.startsWith(`/style/${id}/`)
    )
      throw new Error(
        "UserStyles.world redirected outside the expected style page.",
      );
    response = await fetchPage(next.toString(), "error");
  }
  if (!response.ok)
    throw new Error(
      response.status === 404
        ? "Style not found on UserStyles.world."
        : `Source returned HTTP ${response.status}. Try again after the provider's daily update.`,
    );
  return response.text();
}
function parseUserstylesStats(html: string) {
  const section = html.match(
    /<section\b[^>]*\bid=["']stats["'][^>]*>([\s\S]*?)<\/section>/i,
  )?.[1];
  const stat = (cls: string) => {
    const match = section?.match(
      new RegExp(
        `<p\\b[^>]*\\bclass=["'][^"']*\\b${cls}\\b[^"']*["'][^>]*>(?:<span\\b[^>]*>[\\s\\S]*?<\\/span>)?\\s*([0-9][0-9,]*)\\s*<\\/p>`,
        "i",
      ),
    );
    return match ? count.parse(Number(match[1].replace(/,/g, ""))) : null;
  };
  const totalInstalls = stat("total-installs");
  if (totalInstalls === null)
    throw new Error(
      "Style not found or statistics unavailable on UserStyles.world.",
    );
  return {
    totalInstalls,
    weeklyInstalls: stat("weekly-installs"),
  };
}
async function sharedJson(url: string, request: typeof fetch) {
  // Only the two fixed, public Obsidian directory files are cached here.
  const existing = shared.get(url);
  if (existing && existing.expires > Date.now()) return existing.data;
  const data = publicJson(url, request).catch((e) => {
    shared.delete(url);
    throw e;
  });
  shared.set(url, { expires: Date.now() + 86400000, data });
  return data;
}
export function clearDistributionCache() {
  shared.clear();
}
function latestStable(versions: Record<string, number>) {
  return (
    Object.keys(versions)
      .filter((v) => /^v?\d+\.\d+\.\d+$/.test(v))
      .sort((a, b) => {
        const av = a.replace(/^v/, "").split(".").map(Number),
          bv = b.replace(/^v/, "").split(".").map(Number);
        return bv[0] - av[0] || bv[1] - av[1] || bv[2] - av[2];
      })[0] ?? null
  );
}
function topVersions(versions: Record<string, number>, latest: string | null) {
  const keys = Object.keys(versions)
    .sort((a, b) => versions[b] - versions[a])
    .slice(0, 20);
  if (latest && Object.hasOwn(versions, latest) && !keys.includes(latest))
    keys.splice(19, 1, latest);
  return Object.fromEntries(keys.map((k) => [k, versions[k]]));
}
function mergeDaily(
  previous: DistributionObservation["daily"],
  current: DistributionObservation["daily"],
) {
  return [
    ...new Map([...previous, ...current].map((d) => [d.date, d])).values(),
  ]
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-366);
}
function identity(
  a: string,
  b: string,
  provider: DistributionSource["provider"],
) {
  const norm = (v: string) =>
    provider === "pypi"
      ? v.toLowerCase().replace(/[-_.]+/g, "-")
      : v.toLowerCase();
  if (norm(a) !== norm(b))
    throw new Error("Provider response did not match the connected package.");
}
export async function collectDistribution(
  source: DistributionSource,
  previous?: DistributionObservation,
  request: typeof fetch = fetch,
  at = new Date().toISOString(),
): Promise<DistributionObservation> {
  const blank: DistributionObservation = {
    ...source,
    attemptedAt: at,
    observedAt: null,
    status: "ok",
    unit: "downloads",
    total: null,
    installs: null,
    period: null,
    latestVersion: null,
    versions: {},
    versionPeriod: null,
    platforms: null,
    platformPeriod: null,
    daily: [],
    history: [],
  };
  try {
    const data = { ...blank };
    const id = encodeURIComponent(source.identifier);
    if (source.provider === "obsidian") {
      const all = z
        .record(z.string(), z.unknown())
        .parse(
          await sharedJson(OBSIDIAN + "community-plugin-stats.json", request),
        );
      const raw = z.record(z.string(), count).parse(all[source.identifier]);
      data.total = count.parse(raw.downloads);
      const versions = Object.fromEntries(
        Object.entries(raw).filter(
          ([k]) => k !== "downloads" && k !== "updated",
        ),
      );
      data.latestVersion = latestStable(versions);
      data.versions = topVersions(versions, data.latestVersion);
      data.versionPeriod = "lifetime";
    } else if (source.provider === "vscode") {
      const result = z
        .object({
          results: z.array(
            z.object({
              extensions: z.array(
                z.object({
                  publisher: z.object({ publisherName: z.string() }),
                  extensionName: z.string(),
                  versions: z
                    .array(z.object({ version: z.string() }))
                    .optional(),
                  statistics: z.array(
                    z.object({ statisticName: z.string(), value: z.number() }),
                  ),
                }),
              ),
            }),
          ),
        })
        .parse(
          await publicJson(
            "https://marketplace.visualstudio.com/_apis/public/gallery/extensionquery",
            request,
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Accept: "application/json;api-version=7.2-preview.1",
              },
              body: JSON.stringify({
                filters: [
                  {
                    criteria: [
                      { filterType: 7, value: source.identifier },
                      { filterType: 8, value: "Microsoft.VisualStudio.Code" },
                    ],
                    pageNumber: 1,
                    pageSize: 1,
                  },
                ],
                flags: 784,
              }),
            },
          ),
        );
      const extension = result.results
        .flatMap((r) => r.extensions)
        .find(
          (e) =>
            `${e.publisher.publisherName}.${e.extensionName}`.toLowerCase() ===
            source.identifier.toLowerCase(),
        );
      if (!extension)
        throw new Error(
          "VS Code extension not found in Visual Studio Marketplace.",
        );
      const stats = Object.fromEntries(
        extension.statistics.map((s) => [s.statisticName, s.value]),
      );
      data.installs =
        stats.install === undefined ? null : count.parse(stats.install);
      data.total =
        stats.downloadCount === undefined
          ? data.installs
          : count.parse(stats.downloadCount);
      data.unit = stats.downloadCount === undefined ? "installs" : "downloads";
      if (data.total === null)
        throw new Error(
          "Marketplace did not return download or install statistics.",
        );
      data.latestVersion = extension.versions?.[0]?.version ?? null;
    } else if (source.provider === "npm") {
      const [daily, versions, metadata] = await Promise.all([
        publicJson(
          `https://api.npmjs.org/downloads/range/last-month/${id}`,
          request,
        ),
        publicJson(`https://api.npmjs.org/versions/${id}/last-week`, request),
        publicJson(`https://registry.npmjs.org/${id}/latest`, request),
      ]);
      const range = z
        .object({
          package: z.string(),
          start: z.iso.date(),
          end: z.iso.date(),
          downloads: z.array(z.object({ day: z.iso.date(), downloads: count })),
        })
        .parse(daily);
      const byVersion = z
        .object({ package: z.string(), downloads: z.record(z.string(), count) })
        .parse(versions);
      const meta = z
        .object({ name: z.string(), version: z.string() })
        .parse(metadata);
      for (const name of [range.package, byVersion.package, meta.name])
        identity(name, source.identifier, source.provider);
      const currentDaily = range.downloads
        .map((d) => ({ date: d.day, count: d.downloads }))
        .sort((a, b) => a.date.localeCompare(b.date));
      data.period = {
        start: range.start,
        end: range.end,
        count: currentDaily.reduce((s, d) => s + d.count, 0),
      };
      data.daily = mergeDaily(previous?.daily ?? [], currentDaily);
      data.latestVersion = meta.version;
      data.versions = topVersions(byVersion.downloads, meta.version);
      data.versionPeriod = "last-week";
    } else if (source.provider === "userstyles") {
      const html = await publicUserstylesHtml(id, request);
      const { totalInstalls, weeklyInstalls } = parseUserstylesStats(html);
      data.unit = "installs";
      data.total = totalInstalls;
      data.installs = totalInstalls;
      if (weeklyInstalls !== null) {
        const end = at.slice(0, 10);
        const start = new Date(Date.parse(`${end}T00:00:00Z`) - 6 * 86400000)
          .toISOString()
          .slice(0, 10);
        data.period = { start, end, count: weeklyInstalls };
      }
    } else {
      const [overall, system, metadata] = await Promise.all([
        publicJson(
          `https://pypistats.org/api/packages/${id}/overall?mirrors=false`,
          request,
        ),
        publicJson(`https://pypistats.org/api/packages/${id}/system`, request),
        publicJson(`https://pypi.org/pypi/${id}/json`, request),
      ]);
      const all = pypiResponse.parse(overall),
        os = pypiResponse.parse(system);
      const meta = z
        .object({ info: z.object({ name: z.string(), version: z.string() }) })
        .parse(metadata);
      for (const name of [all.package, os.package, meta.info.name])
        identity(name, source.identifier, source.provider);
      const rows = all.data
        .filter((r) => r.category === "without_mirrors")
        .sort((a, b) => a.date.localeCompare(b.date));
      if (!rows.length)
        throw new Error(
          "PyPI Stats has no reported download history for this package.",
        );
      const end = rows.at(-1)!.date,
        cutoff = new Date(Date.parse(end) - 29 * 86400000)
          .toISOString()
          .slice(0, 10);
      const periodDaily = rows
        .filter((r) => r.date >= cutoff)
        .map((r) => ({ date: r.date, count: r.downloads }));
      data.period = {
        start: periodDaily[0].date,
        end,
        count: periodDaily.reduce((s, d) => s + d.count, 0),
      };
      data.daily = mergeDaily(
        previous?.daily ?? [],
        rows.map((r) => ({ date: r.date, count: r.downloads })),
      );
      data.latestVersion = meta.info.version;
      const osRows = os.data.filter(
        (r) => r.date >= data.period!.start && r.date <= end,
      );
      // Different upstream endpoints can be delayed independently. Never present
      // mismatched OS totals as a breakdown of the displayed download period.
      if (
        osRows.length &&
        osRows.reduce((s, r) => s + r.downloads, 0) === data.period.count
      ) {
        data.platforms = { Windows: 0, Linux: 0, macOS: 0, Other: 0 };
        for (const r of osRows)
          data.platforms[
            r.category === "Windows"
              ? "Windows"
              : r.category === "Linux"
                ? "Linux"
                : r.category === "Darwin"
                  ? "macOS"
                  : "Other"
          ] += r.downloads;
        data.platformPeriod = { start: data.period.start, end };
      }
    }
    data.observedAt = at;
    data.history = [
      ...(previous?.unit === data.unit ? previous.history : []).filter(
        (h) => h.at.slice(0, 10) !== at.slice(0, 10),
      ),
      { at, total: data.total, versions: data.versions },
    ]
      .sort((a, b) => a.at.localeCompare(b.at))
      .slice(-366);
    return distributionObservationSchema.parse(data);
  } catch (e) {
    return {
      ...blank,
      ...previous,
      ...source,
      status: "failed",
      attemptedAt: at,
      error: (e as Error).message,
    };
  }
}

const pending = new Map<string, Promise<unknown>>();
export function refreshProjectDistributions(projectId: string) {
  const existing = pending.get(projectId);
  if (existing) return existing;
  const work = observeProject(projectId).finally(() =>
    pending.delete(projectId),
  );
  pending.set(projectId, work);
  return work;
}
async function observeProject(projectId: string) {
  let registry = await readRegistry(),
    project = registry.projects.find((p) => p.id === projectId && !p.trashedAt);
  if (!project) throw new DomainError(404, "Project not found.");
  // Directory matching uses exact repository identity rather than a project name.
  const repositoryNames = project.repositories
    .map((r) => r.fullName.toLowerCase())
    .sort();
  if (
    project.repositories.length &&
    (!project.downloadDiscovery ||
      Date.now() - Date.parse(project.downloadDiscovery.attemptedAt) >
        (project.downloadDiscovery.failed ? 3600000 : 86400000) ||
      JSON.stringify(repositoryNames) !==
        JSON.stringify(project.downloadDiscovery.repositories))
  ) {
    try {
      await mutate((r) => {
        const p = r.projects.find((p) => p.id === projectId);
        if (p && !p.trashedAt)
          p.downloadDiscovery = {
            attemptedAt: new Date().toISOString(),
            repositories: repositoryNames,
          };
      });
      const directory: Directory = z
        .array(z.object({ id: z.string(), repo: z.string() }))
        .parse(await sharedJson(OBSIDIAN + "community-plugins.json", fetch));
      const repositories = new Set(
        project.repositories.map((r) => r.fullName.toLowerCase()),
      );
      const matches = directory
        .filter((d) => repositories.has(d.repo.toLowerCase()))
        .map((d) => ({
          provider: "obsidian" as const,
          identifier: d.id,
          repository: d.repo,
        }));
      await mutate((r) => {
        const p = r.projects.find((p) => p.id === projectId);
        if (p && !p.trashedAt) p.discoveredDownloadSources = matches;
      });
    } catch {
      // Explicit sources still refresh if directory discovery is unavailable.
      await mutate((r) => {
        const p = r.projects.find((p) => p.id === projectId);
        if (p?.downloadDiscovery) p.downloadDiscovery.failed = true;
      });
    }
  }
  registry = await readRegistry();
  project = registry.projects.find((p) => p.id === projectId && !p.trashedAt);
  if (!project) return;
  const results = [];
  const deadline = Date.now() + 60000;
  for (const source of downloadSourcesFor(project)) {
    if (Date.now() >= deadline) break;
    const key = sourceKey(source);
    const before = project.downloadObservations?.[key];
    // Public registries update daily; failed attempts back off for an hour.
    const due =
      !before ||
      Date.now() - Date.parse(before.attemptedAt) >=
        (before.status === "failed" ? 3600000 : 86400000);
    if (!due) continue;
    const claimed = await mutate((r) => {
      const p = r.projects.find((p) => p.id === projectId && !p.trashedAt);
      if (!p || !downloadSourcesFor(p).some((s) => sourceKey(s) === key))
        return false;
      const lease = p.downloadLeases?.[key];
      if (lease && Date.parse(lease) > Date.now()) return false;
      const current = p.downloadObservations?.[key];
      if (
        current &&
        Date.now() - Date.parse(current.attemptedAt) <
          (current.status === "failed" ? 3600000 : 86400000)
      )
        return false;
      (p.downloadLeases ??= {})[key] = new Date(
        Date.now() + 90000,
      ).toISOString();
      return true;
    });
    if (!claimed) continue;
    const observation = await collectDistribution(source, before);
    await mutate((r) => {
      const p = r.projects.find((p) => p.id === projectId && !p.trashedAt);
      if (!p) return;
      if (downloadSourcesFor(p).some((s) => sourceKey(s) === key))
        (p.downloadObservations ??= {})[key] = observation;
      delete p.downloadLeases?.[key];
    });
    results.push({ source: key, status: observation.status });
  }
  return results;
}
export async function refreshDueDistributions() {
  const registry = await readRegistry();
  const projects = registry.projects.filter(
    (p) =>
      !p.trashedAt && (p.repositories.length || downloadSourcesFor(p).length),
  );
  let index = 0;
  const deadline = Date.now() + 190000;
  await Promise.all(
    Array.from({ length: Math.min(3, projects.length) }, async () => {
      while (index < projects.length && Date.now() < deadline)
        await refreshProjectDistributions(projects[index++].id);
    }),
  );
  return { checked: index };
}
