import { z } from "zod";
import type { Project } from "./domain";

export const distributionProviders = [
  "obsidian",
  "vscode",
  "npm",
  "pypi",
  "userstyles",
] as const;
export const providerNames = {
  obsidian: "Obsidian Community",
  vscode: "VS Marketplace",
  npm: "npm",
  pypi: "PyPI",
  userstyles: "UserStyles.world",
} as const;
export const sourceInput = z
  .object({
    provider: z.enum(distributionProviders),
    identifier: z.string().trim().min(1).max(214),
  })
  .superRefine((source, ctx) => {
    const patterns = {
      obsidian: /^[a-z0-9][a-z0-9-]*$/,
      vscode: /^[a-z0-9][a-z0-9-]*\.[a-z0-9][a-z0-9-]*$/i,
      npm: /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/,
      pypi: /^[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?$/i,
      userstyles: /^[1-9]\d*$/,
    };
    if (!patterns[source.provider].test(source.identifier))
      ctx.addIssue({
        code: "custom",
        path: ["identifier"],
        message:
          "Enter a valid plugin ID, publisher.extension, package name, or style ID, without a URL.",
      });
  })
  .transform((s) => ({
    ...s,
    identifier:
      s.provider === "pypi"
        ? s.identifier.toLowerCase().replace(/[-_.]+/g, "-")
        : s.provider === "vscode"
          ? s.identifier.toLowerCase()
          : s.identifier,
  }));
export const sourcesInput = z
  .array(sourceInput)
  .max(20)
  .refine(
    (s) => new Set(s.map(sourceKey)).size === s.length,
    "This source is already connected.",
  );
export type DistributionSource = z.infer<typeof sourceInput>;
export function sourceKey(source: DistributionSource) {
  return `${source.provider}:${source.identifier}`;
}
export const discoveredSourceSchema = z.object({
  provider: z.literal("obsidian"),
  identifier: z.string(),
  repository: z.string(),
});
const count = z.number().int().nonnegative();
const day = z.iso.date();
const counts = z.record(z.string(), count);
export const distributionObservationSchema = z.object({
  provider: z.enum(distributionProviders),
  identifier: z.string(),
  status: z.enum(["ok", "failed"]),
  observedAt: z.iso.datetime().nullable(),
  attemptedAt: z.iso.datetime(),
  error: z.string().optional(),
  unit: z.enum(["downloads", "installs"]),
  total: count.nullable(),
  installs: count.nullable(),
  period: z.object({ start: day, end: day, count }).nullable(),
  latestVersion: z.string().nullable(),
  versions: counts,
  versionPeriod: z.enum(["lifetime", "last-week"]).nullable(),
  platforms: z
    .object({ Windows: count, Linux: count, macOS: count, Other: count })
    .nullable(),
  platformPeriod: z.object({ start: day, end: day }).nullable(),
  daily: z.array(z.object({ date: day, count })).max(366),
  history: z
    .array(
      z.object({
        at: z.iso.datetime(),
        total: count.nullable(),
        versions: counts,
      }),
    )
    .max(366),
});
export type DistributionObservation = z.infer<
  typeof distributionObservationSchema
>;

export function sourceUrl(s: DistributionSource) {
  const id = encodeURIComponent(s.identifier);
  switch (s.provider) {
    case "obsidian":
      return `https://obsidian.md/plugins?id=${id}`;
    case "vscode":
      return `https://marketplace.visualstudio.com/items?itemName=${id}`;
    case "npm":
      return `https://www.npmjs.com/package/${s.identifier}`;
    case "pypi":
      return `https://pypi.org/project/${id}/`;
    case "userstyles":
      return `https://userstyles.world/style/${id}`;
  }
}
export function sourceFromUrl(raw: string): DistributionSource | undefined {
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:") return;
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    const path = decodeURIComponent(u.pathname).replace(/\/$/, "");
    let candidate: unknown;
    if (host === "obsidian.md" && path === "/plugins")
      candidate = {
        provider: "obsidian",
        identifier: u.searchParams.get("id"),
      };
    if (host === "marketplace.visualstudio.com" && path === "/items")
      candidate = {
        provider: "vscode",
        identifier: u.searchParams.get("itemName"),
      };
    if (host === "npmjs.com" && path.startsWith("/package/"))
      candidate = { provider: "npm", identifier: path.slice(9) };
    if (host === "pypi.org" && /^\/project\/[^/]+$/.test(path))
      candidate = { provider: "pypi", identifier: path.slice(9) };
    if (host === "userstyles.world") {
      const styleMatch =
        path.match(/^\/style\/([1-9]\d*)(?:\/[^/]+)?$/) ??
        path.match(/^\/api\/style\/([1-9]\d*)\.user\.css$/);
      if (styleMatch)
        candidate = { provider: "userstyles", identifier: styleMatch[1] };
    }
    const result = sourceInput.safeParse(candidate);
    return result.success ? result.data : undefined;
  } catch {
    return;
  }
}
export function downloadSourcesFor(
  project: Pick<
    Project,
    | "downloadSources"
    | "discoveredDownloadSources"
    | "resources"
    | "repositories"
  >,
): DistributionSource[] {
  const found = [
    ...(project.downloadSources ?? []),
    ...(project.discoveredDownloadSources ?? []).filter((s) =>
      project.repositories.some(
        (r) => r.fullName.toLowerCase() === s.repository.toLowerCase(),
      ),
    ),
    ...project.resources.flatMap((r) => {
      const s = sourceFromUrl(r.url);
      return s ? [s] : [];
    }),
  ];
  return [
    ...new Map(
      found.map((s) => [
        sourceKey(s),
        { provider: s.provider, identifier: s.identifier },
      ]),
    ).values(),
  ].slice(0, 20);
}
