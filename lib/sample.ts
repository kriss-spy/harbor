import {
  sourceKey,
  type DistributionSource,
  type DistributionObservation,
} from "./distribution-downloads";
import {
  recordDownloads,
  type DownloadObservation,
  type DownloadRelease,
} from "./downloads";
import { metadataIcon, projectColors } from "./appearance";
import type { Project, Location, Lifecycle } from "./domain";
const now = new Date();
const ago = (days: number) =>
  new Date(now.getTime() - days * 86400000).toISOString();
// Demonstration data only; never written to the private registry.
function sampleDownloads(): DownloadObservation {
  const definitions = [
    { id: 4, tag: "v2.4.0", age: 8, counts: [4260, 2410, 1530, 220] },
    { id: 3, tag: "v2.3.0", age: 21, counts: [6210, 3680, 2480, 390] },
    { id: 2, tag: "v2.2.0", age: 45, counts: [3010, 1890, 1230, 180] },
  ];
  let observation: DownloadObservation | undefined;
  for (let day = 29; day >= 0; day--) {
    const releases: DownloadRelease[] = definitions
      .filter((r) => r.age >= day)
      .map((r) => ({
        id: r.id,
        tag: r.tag,
        publishedAt: ago(r.age),
        url: "https://github.com/example/harbor/releases",
        prerelease: false,
        assets: r.counts.map((n, i) => ({
          id: r.id * 10 + i,
          name: [
            "Harbor-setup.exe",
            "Harbor-linux.AppImage",
            "Harbor.dmg",
            "Harbor-portable.zip",
          ][i],
          platform: (["Windows", "Linux", "macOS", "Other"] as const)[i],
          downloads: Math.round((n * (r.age - day + 1)) / (r.age + 1)),
        })),
      }));
    observation = recordDownloads(
      observation,
      releases,
      releases[0]?.id ?? null,
      false,
      ago(day),
    );
  }
  return observation!;
}
// Synthetic directory examples for the explicitly labeled sample portfolio.
function sampleDistribution(
  source: DistributionSource,
): DistributionObservation {
  const pypi = source.provider === "pypi",
    npm = source.provider === "npm",
    vscode = source.provider === "vscode";
  const daily = Array.from({ length: 30 }, (_, i) => ({
    date: ago(30 - i).slice(0, 10),
    count: 150 + (i % 7) * 24 + i * 3,
  }));
  const periodTotal = daily.reduce((s, d) => s + d.count, 0);
  const versions: Record<string, number> =
    vscode || pypi
      ? {}
      : {
          "2.4.0": npm ? 1840 : 8040,
          "2.3.0": npm ? 820 : 3600,
          "2.2.0": npm ? 210 : 1200,
        };
  const total = npm || pypi ? null : vscode ? 36210 : 12840;
  return {
    ...source,
    status: "ok",
    observedAt: ago(0),
    attemptedAt: ago(0),
    unit: "downloads",
    total,
    installs: vscode ? 118240 : null,
    period:
      npm || pypi
        ? { start: daily[0].date, end: daily.at(-1)!.date, count: periodTotal }
        : null,
    latestVersion: "2.4.0",
    versions,
    versionPeriod: npm ? "last-week" : vscode || pypi ? null : "lifetime",
    platforms: pypi
      ? {
          Windows: Math.floor(periodTotal * 0.25),
          Linux: Math.floor(periodTotal * 0.55),
          macOS: Math.floor(periodTotal * 0.15),
          Other:
            periodTotal -
            Math.floor(periodTotal * 0.25) -
            Math.floor(periodTotal * 0.55) -
            Math.floor(periodTotal * 0.15),
        }
      : null,
    platformPeriod: pypi
      ? { start: daily[0].date, end: daily.at(-1)!.date }
      : null,
    daily: npm || pypi ? daily : [],
    history: Array.from({ length: 30 }, (_, i) => ({
      at: ago(29 - i),
      total: total === null ? null : Math.round(total * (0.3 + (0.7 * i) / 29)),
      versions: Object.fromEntries(
        Object.entries(versions).map(([v, n]) => [
          v,
          Math.round(n * (0.3 + (0.7 * i) / 29)),
        ]),
      ),
    })),
  };
}
export const sampleLocations: Location[] = [
  {
    id: "daily",
    version: 1,
    name: "Daily driver",
    type: "Desktop",
    hostname: "workstation",
    os: "Linux",
    connection: "",
  },
  {
    id: "devbox",
    version: 1,
    name: "Devbox",
    type: "Remote",
    hostname: "devbox",
    os: "Linux",
    connection: "",
  },
  {
    id: "laptop",
    version: 1,
    name: "Laptop",
    type: "Laptop",
    hostname: "macbook",
    os: "macOS",
    connection: "",
  },
  {
    id: "pi",
    version: 1,
    name: "Workshop Pi",
    type: "Remote",
    hostname: "workshop-pi",
    os: "Raspberry Pi OS",
    connection: "",
  },
  {
    id: "studio",
    version: 1,
    name: "Studio workstation",
    type: "Desktop",
    hostname: "studio",
    os: "Linux",
    connection: "",
  },
];
type Sample = {
  name: string;
  description: string;
  languages: string[];
  databases: string[];
  platforms: string[];
  projectType: string;
  labels: string[];
  days?: number;
  intent?: Lifecycle;
  locations: string[];
  open?: number;
  closed?: number;
  session?: string;
};

const samples: Sample[] = [
  {
    name: "Harbor",
    description:
      "A home for software projects and everything needed to resume them.",
    languages: ["TypeScript"],
    databases: ["SQLite"],
    platforms: ["Web"],
    projectType: "Web app",
    labels: ["personal", "developer tools"],
    days: 0,
    locations: ["daily", "devbox"],
    open: 8,
    closed: 23,
  },
  {
    name: "Fieldnotes",
    description:
      "Capture the things worth remembering. A small Obsidian companion for research and daily notes.",
    languages: ["Rust", "TypeScript"],
    databases: ["PostgreSQL"],
    platforms: ["Obsidian"],
    projectType: "Plugin",
    labels: ["writing"],
    days: 2,
    locations: ["daily"],
    open: 3,
    closed: 17,
  },
  {
    name: "Signal garden",
    description:
      "A calmer place to read. Collect, deduplicate, and explore a personal stream of sources.",
    languages: ["Python"],
    databases: ["PostgreSQL"],
    platforms: ["Web"],
    projectType: "Web app",
    labels: ["personal", "research"],
    days: 5,
    locations: ["devbox"],
    open: 2,
    closed: 7,
  },
  {
    name: "Little atlas",
    description:
      "An idea for mapping places, memories, and the connections between them.",
    languages: [],
    databases: [],
    platforms: [],
    projectType: "",
    labels: ["idea"],
    intent: "Inbox",
    locations: [],
  },
  {
    name: "Tidepool",
    description:
      "Small tools for a quieter terminal, written one useful command at a time.",
    languages: ["Rust"],
    databases: ["SQLite"],
    platforms: ["Linux"],
    projectType: "CLI",
    labels: ["developer tools"],
    days: 22,
    locations: ["daily", "laptop"],
    open: 4,
    closed: 12,
  },
  {
    name: "Mosaic",
    description:
      "A personal photo archive with searchable collections and a lightweight gallery.",
    languages: ["TypeScript"],
    databases: ["PostgreSQL"],
    platforms: ["Web"],
    projectType: "Web app",
    labels: ["personal"],
    days: 37,
    locations: ["devbox"],
    open: 1,
    closed: 31,
  },
  {
    name: "Pocket radio",
    description: "A tiny desktop radio player. It does what it needs to do.",
    languages: ["Rust"],
    databases: [],
    platforms: ["Linux"],
    projectType: "Desktop app",
    labels: ["audio"],
    days: 48,
    intent: "Finished",
    locations: ["daily"],
    open: 0,
    closed: 14,
  },
  {
    name: "Paper trail",
    description:
      "An earlier experiment in bookmarking. Retired after moving to Fieldnotes.",
    languages: ["Python"],
    databases: ["SQLite"],
    platforms: ["Web"],
    projectType: "Web app",
    labels: ["experiment"],
    days: 95,
    intent: "Archived",
    locations: ["devbox"],
    open: 0,
    closed: 9,
  },
  {
    name: "Splice deck",
    description:
      "Trim field recordings at zero crossings and export seamless loops.",
    languages: ["Rust"],
    databases: ["SQLite"],
    platforms: ["Linux"],
    projectType: "Desktop app",
    labels: ["audio"],
    locations: ["daily", "laptop"],
    days: 1,
    open: 5,
    closed: 42,
    session: "Compare loop boundaries on the rain recording",
  },
  {
    name: "Platform clock",
    description:
      "Show train departures on an e-paper display over the kitchen door.",
    languages: ["Python"],
    databases: [],
    platforms: ["Linux"],
    projectType: "Widget",
    labels: ["transit"],
    locations: ["pi", "daily"],
    days: 3,
    open: 2,
    closed: 19,
    session: "Cache the last timetable during network outages",
  },
  {
    name: "Proof sheet",
    description:
      "Lay out contact sheets from a roll of film and annotate each exposure.",
    languages: ["Swift"],
    databases: ["SQLite"],
    platforms: ["macOS"],
    projectType: "Desktop app",
    labels: ["photography"],
    locations: ["laptop"],
    days: 4,
    open: 3,
    closed: 28,
    session: "Keep frame numbers aligned on printouts",
  },
  {
    name: "Parcel lens",
    description: "Compare compressed package sizes across release tags.",
    languages: ["TypeScript"],
    databases: [],
    platforms: ["npm"],
    projectType: "CLI",
    labels: ["developer tools"],
    locations: ["daily", "devbox"],
    days: 7,
    open: 6,
    closed: 34,
    session: "Summarize size changes by entry point",
  },
  {
    name: "Kiln log",
    description:
      "Plot firing curves and match glaze samples to their kiln schedules.",
    languages: ["Python"],
    databases: ["PostgreSQL"],
    platforms: ["Web"],
    projectType: "Web app",
    labels: ["ceramics"],
    locations: ["studio", "devbox"],
    days: 9,
    open: 4,
    closed: 16,
    session: "Overlay target and measured temperatures",
  },
  {
    name: "Footpath",
    description: "Record walking routes offline and export the track as GPX.",
    languages: ["Kotlin"],
    databases: ["SQLite"],
    platforms: ["Android"],
    projectType: "Mobile app",
    labels: ["maps"],
    locations: ["daily"],
    days: 11,
    open: 7,
    closed: 53,
    session: "Recover a recording after a device restart",
  },
  {
    name: "Room tone",
    description: "Index studio recordings by microphone, room, and take.",
    languages: ["Go"],
    databases: ["SQLite"],
    platforms: ["Linux"],
    projectType: "CLI",
    labels: ["audio"],
    locations: ["studio"],
    days: 24,
    open: 1,
    closed: 12,
    session: "Read embedded microphone tags",
  },
  {
    name: "Night shift",
    description:
      "Balance volunteer shifts against availability and training requirements.",
    languages: ["TypeScript"],
    databases: ["PostgreSQL"],
    platforms: ["Web"],
    projectType: "Web app",
    labels: ["community"],
    locations: ["devbox", "laptop"],
    days: 32,
    open: 5,
    closed: 21,
    session: "Explain uncovered shifts in the weekly roster",
  },
  {
    name: "Type case",
    description:
      "Preview local variable fonts against a multilingual specimen.",
    languages: ["Swift"],
    databases: [],
    platforms: ["macOS"],
    projectType: "Desktop app",
    labels: ["typography"],
    locations: ["laptop"],
    days: 47,
    open: 2,
    closed: 13,
    session: "Retain axis settings between specimens",
  },
  {
    name: "Seed shelf",
    description:
      "Print seed packet labels with planting windows and germination notes.",
    languages: ["Python"],
    databases: ["SQLite"],
    platforms: ["Linux"],
    projectType: "CLI",
    labels: ["gardening"],
    locations: ["pi"],
    days: 68,
    open: 0,
    closed: 26,
    session: "Fit sowing notes on the small label stock",
    intent: "Finished",
  },
  {
    name: "Margin marks",
    description: "Export reading highlights as linked Markdown notes.",
    languages: ["TypeScript"],
    databases: [],
    platforms: ["Obsidian"],
    projectType: "Plugin",
    labels: ["writing"],
    locations: ["laptop", "daily"],
    days: 79,
    open: 0,
    closed: 20,
    session: "Check footnote links in exported chapters",
    intent: "Finished",
  },
  {
    name: "Tape counter",
    description: "Estimate remaining reel time from tape speed and diameter.",
    languages: ["Rust"],
    databases: [],
    platforms: ["Linux"],
    projectType: "CLI",
    labels: ["audio"],
    locations: ["studio"],
    days: 112,
    open: 0,
    closed: 8,
    session: "Check estimates against the studio reels",
    intent: "Finished",
  },
  {
    name: "Beacon board",
    description: "An early status display for the studio build machines.",
    languages: ["Go"],
    databases: ["SQLite"],
    platforms: ["Web"],
    projectType: "Web app",
    labels: ["developer tools"],
    locations: ["studio"],
    days: 156,
    open: 0,
    closed: 11,
    session: "Document the final display wiring",
    intent: "Archived",
  },
  {
    name: "Trail tiles",
    description: "An offline tile cache superseded by the Footpath mobile app.",
    languages: ["Kotlin"],
    databases: ["SQLite"],
    platforms: ["Android"],
    projectType: "Library",
    labels: ["maps"],
    locations: ["daily"],
    days: 195,
    open: 0,
    closed: 23,
    session: "Record the tile format for old exports",
    intent: "Archived",
  },
  {
    name: "Index cards",
    description:
      "Sketch a spaced repetition tool for handwritten vocabulary cards.",
    languages: [],
    databases: [],
    platforms: ["Web"],
    projectType: "Web app",
    labels: ["learning"],
    locations: [],
    intent: "Inbox",
  },
  {
    name: "Listening room",
    description: "Plan a shared listening queue for the studio speakers.",
    languages: [],
    databases: [],
    platforms: ["Web"],
    projectType: "Web app",
    labels: ["audio"],
    locations: [],
    intent: "Inbox",
  },
];
const languageGuides: Record<string, string> = {
  Python: "https://docs.python.org/3/",
  TypeScript: "https://www.typescriptlang.org/docs/",
  Rust: "https://doc.rust-lang.org/book/",
  Go: "https://go.dev/doc/",
  Swift: "https://docs.swift.org/swift-book/",
  Kotlin: "https://kotlinlang.org/docs/home.html",
};
export const sampleProjects: Project[] = samples.map((x, index) => {
  const id = "sample-" + index;
  return {
    id,
    version: 1,
    name: x.name,
    description: x.description,
    slug: "",
    appearance: {
      icon: metadataIcon(x.projectType, true),
      color: projectColors[index % projectColors.length],
    },
    manualIntent: x.intent ?? null,
    languages: [...x.languages],
    databases: [...x.databases],
    platforms: [...x.platforms],
    projectType: x.projectType,
    labels: [...x.labels],
    ...(index === 0
      ? (() => {
          const sources: DistributionSource[] = [
            { provider: "npm", identifier: "@example/harbor-cli" },
            { provider: "vscode", identifier: "example.harbor" },
            { provider: "pypi", identifier: "harbor-tools" },
          ];
          return {
            downloadSources: sources,
            downloadObservations: Object.fromEntries(
              sources.map((source) => [
                sourceKey(source),
                sampleDistribution(source),
              ]),
            ),
          };
        })()
      : index === 1
        ? (() => {
            const source: DistributionSource = {
              provider: "obsidian",
              identifier: "fieldnotes",
            };
            return {
              downloadSources: [source],
              downloadObservations: {
                [sourceKey(source)]: sampleDistribution(source),
              },
            };
          })()
        : {}),
    createdAt: ago((x.days ?? 0) + 100),
    updatedAt: ago(x.days ?? 0),
    trashedAt: null,
    repositories:
      x.days === undefined
        ? []
        : [
            {
              id: id + "-repo",
              githubId: 100 + index,
              fullName: "example/" + x.name.toLowerCase().replaceAll(" ", "-"),
              url: "https://github.com",
              role: "Main",
              ...(index === 0 ? { downloads: sampleDownloads() } : {}),
              observation: {
                observedAt: ago(0),
                status: "ok",
                archived: x.intent === "Archived",
                open: x.open ?? null,
                closed: x.closed ?? null,
                lastCommit: ago(x.days),
                commitUrl: null,
                commitSha: "7ca934f",
                languages: [...x.languages],
                partial: false,
                uncertainAttribution: false,
              },
            },
          ],
    resources:
      index === 0
        ? [
            {
              id: "r1",
              name: "Vercel Overview",
              provider: "Vercel",
              role: "Dashboard",
              url: "https://vercel.com/dashboard",
              externalId: "",
              pinned: true,
              hidden: false,
            },
            {
              id: "r2",
              name: "Project documentation",
              provider: "Custom",
              role: "Documentation",
              url: "https://github.com",
              externalId: "",
              pinned: false,
              hidden: false,
            },
          ]
        : x.languages.flatMap((language) => {
            const url = languageGuides[language];
            return url
              ? [
                  {
                    id: id + "-" + language,
                    name: language + " documentation",
                    provider: "Custom",
                    role: "Documentation",
                    url,
                    externalId: "",
                    pinned: true,
                    hidden: false,
                  },
                ]
              : [];
          }),
    workingCopies: x.locations.map((locationId, i) => ({
      id: id + "copy" + i,
      locationId,
      path:
        locationId === "devbox"
          ? "/srv/projects/" + x.name.toLowerCase().replaceAll(" ", "-")
          : "~/Projects/" + x.name.toLowerCase().replaceAll(" ", "-"),
      repositoryId: id + "-repo",
      branch: "main",
      kind: "copy",
      parentId: null,
      createdAt: ago((x.days ?? 0) + 70),
    })),
    sessions:
      index === 0
        ? [
            {
              id: "s1",
              provider: "Codex",
              reference: "01a11610-8787-7cf1-8572-48b07996a6cf",
              title: "Build the first release",
              locationId: "daily",
              workingCopyId: id + "copy0",
              createdAt: ago(0),
              lastUsedAt: ago(0),
            },
          ]
        : x.session && x.locations.length
          ? [
              {
                id: id + "-session",
                provider: (["OpenCode", "Codex", "T3 Code"] as const)[
                  index % 3
                ],
                reference: id + "-review",
                title: x.session,
                locationId: x.locations[0],
                workingCopyId: id + "copy0",
                createdAt: ago((x.days ?? 0) + 1),
                lastUsedAt: ago(x.days ?? 0),
              },
            ]
          : [],
  };
});
