import type { UpdateState } from "./update-contract";
import { sourcesInput } from "./distribution-downloads";
import { z } from "zod";
import type {
  FolderLink,
  CompanionReport,
} from "../cli/src/companion-contract";
import type { Integration } from "./integrations";
import type { Member } from "./access";
import type { RepositoryScope } from "./repository-scope";
import {
  propertyValuesInput,
  type PropertyDefinition,
  type PropertyValue,
  type Finance,
  type ReviewState,
} from "./project-features";
import supportedIcons from "./icons/supported.json";
import { appearanceOf, legacyAppearance, projectColors } from "./appearance";
const supportedIconSet = new Set(supportedIcons);
export const appearanceInput = z.object({
  icon: z
    .string()
    .max(100)
    .refine(
      (value) => supportedIconSet.has(value),
      "Choose a supported project icon.",
    ),
  color: z.enum(projectColors),
});
export const states = [
  "Inbox",
  "Active",
  "Paused",
  "Finished",
  "Archived",
] as const;
export type Lifecycle = (typeof states)[number];
export type Intent = Lifecycle | null;
const text = z.string().trim().min(1).max(300);
const values = z.array(text).max(100);
export const projectInput = z.object({
  name: text,
  appearance: appearanceInput.optional(),
  downloadSources: sourcesInput.optional(),
  description: z.string().max(10000).default(""),
  slug: z.string().trim().max(200).default(""),
  manualIntent: z.enum(states).nullable().default("Inbox"),
  manualLastWorkedAt: z.iso
    .datetime({ offset: true })
    .refine(
      (value) => Date.parse(value) <= Date.now(),
      "Last worked cannot be in the future.",
    )
    .transform((value) => new Date(value).toISOString())
    .nullable()
    .optional(),
  labels: values.default([]),
  languages: values.default([]),
  databases: values.default([]),
  platforms: values.default([]),
  properties: propertyValuesInput.optional(),
  projectType: z.string().trim().max(100).default(""),
});
export type ProjectFields = z.infer<typeof projectInput>;
export type Observation = {
  observedAt: string | null;
  status: "never" | "ok" | "failed" | "refreshing";
  error?: string;
  retryAt?: string;
  archived: boolean | null;
  open: number | null;
  closed: number | null;
  lastCommit: string | null;
  commitUrl: string | null;
  commitSha: string | null;
  languages: string[];
  partial: boolean;
  uncertainAttribution: boolean;
};
export type Repository = {
  id: string;
  githubId: number;
  fullName: string;
  url: string;
  role: string;
  installationId?: number;
  observation: Observation;
  downloads?: import("./downloads").DownloadObservation;
  refreshQueued?: boolean;
  scope?: RepositoryScope;
  leaseUntil?: string;
  unarchivedAt?: string;
};
export type Resource = {
  id: string;
  name: string;
  provider: string;
  role: string;
  url: string;
  externalId: string;
  pinned: boolean;
  hidden: boolean;
  provenance?: {
    integrationId: string;
    observedAt: string;
    status: string;
    ownerEdited: boolean;
  };
};
export type WorkingCopy = {
  id: string;
  locationId: string;
  path: string;
  repositoryId: string | null;
  branch: string;
  kind: "copy" | "worktree";
  parentId: string | null;
  createdAt: string;
};
export type Session = {
  id: string;
  provider: "Codex" | "OpenCode" | "T3 Code";
  reference: string;
  title: string;
  locationId: string;
  workingCopyId: string | null;
  createdAt: string;
  lastUsedAt: string | null;
  providerProfile?: string;
  provenance?: {
    scannedAt: string;
    importedAt: string;
    providerVersion: string;
    source: string;
    recordedDirectory: string;
    providerCreatedAt: string | null;
    archived: boolean | null;
  };
};
import type { SessionImportResult } from "../cli/src/session-contract";
export type { SessionImportResult } from "../cli/src/session-contract";
export type Project = ProjectFields & {
  id: string;
  version: number;
  createdAt: string;
  updatedAt: string;
  trashedAt: string | null;
  repositories: Repository[];
  resources: Resource[];
  workingCopies: WorkingCopy[];
  sessions: Session[];
  intentSetAt?: string;
  finance?: Finance;
  downloadObservations?: Record<
    string,
    import("./distribution-downloads").DistributionObservation
  >;
  discoveredDownloadSources?: import("zod").infer<
    typeof import("./distribution-downloads").discoveredSourceSchema
  >[];
  downloadLeases?: Record<string, string>;
  downloadDiscovery?: {
    attemptedAt: string;
    repositories: string[];
    failed?: boolean;
  };
  resourceExclusions?: string[];
  folderLinks?: FolderLink[];
  companionReports?: CompanionReport[];
};
export type Location = {
  id: string;
  version: number;
  name: string;
  type: string;
  hostname: string;
  os: string;
  connection: string;
  t3EnvironmentId?: string;
};
export type Filter = {
  field: string;
  negated?: boolean;
  operator:
    | "contains"
    | "equals"
    | "empty"
    | "notEmpty"
    | "gte"
    | "lte"
    | "before"
    | "after"
    | "present"
    | "absent";
  value: string;
};
export const columnKeys = [
  "lifecycle",
  "lastWorked",
  "issues",
  "closedIssues",
  "ratio",
  "languages",
  "databases",
  "platforms",
  "projectType",
  "labels",
  "locations",
  "resources",
] as const;
export type ColumnKey = (typeof columnKeys)[number] | `property:${string}`;
export type ViewConfig = {
  layout?: "table" | "board" | "timeline";
  search: string;
  scopeLifecycle?: Lifecycle | null;
  fuzzy?: boolean;
  filterMode?: "all" | "any";
  cardFields?: string[];
  filters: Filter[];
  sort: string;
  direction: "asc" | "desc";
  group: boolean;
  groupBy?: ColumnKey;
  columns: string[];
};
export type SavedView = ViewConfig & {
  id: string;
  version: number;
  name: string;
};
export type ClientToken = {
  id: string;
  name: string;
  hash: string;
  scope: "read" | "write";
  projectIds?: string[];
  createdAt: string;
  revokedAt: string | null;
};
export type GitHubConfig = {
  appId: string;
  clientId: string;
  clientSecret: string;
  privateKey: string;
  slug: string;
  ownerId: string;
  webhookSecret?: string;
};
export type Registry = {
  schemaVersion: 1;
  installationId?: string;
  updateConfig?: string;
  updateState?: UpdateState;
  propertyDefinitions?: PropertyDefinition[];
  reviews?: Record<string, ReviewState>;
  webhookDeliveries?: Record<string, string>;
  members?: Member[];
  integrations?: Integration[];
  projects: Project[];
  locations: Location[];
  views: SavedView[];
  tokens: ClientToken[];
  idempotency: Record<
    string,
    {
      input: string;
      projectId: string;
      createdAt: string;
      result?: SessionImportResult;
      response?: unknown;
    }
  >;
  settings: {
    activityDays: number;
    portfolioName?: string;
    nameVersion?: number;
  };
  profiles?: Record<string, { displayName: string; version: number }>;
  github?: string;
  installations: number[];
  sessionEpoch: number;
};
export const freshRegistry = (): Registry => ({
  schemaVersion: 1,
  projects: [],
  locations: [],
  views: [],
  tokens: [],
  idempotency: {},
  settings: { activityDays: 7 },
  installations: [],
  sessionEpoch: 0,
});
export const emptyObservation = (): Observation => ({
  observedAt: null,
  status: "never",
  archived: null,
  open: null,
  closed: null,
  lastCommit: null,
  commitUrl: null,
  commitSha: null,
  languages: [],
  partial: false,
  uncertainAttribution: false,
});
export function normalize(value: string) {
  const clean = value.trim();
  const aliases: Record<string, string> = {
    postgres: "PostgreSQL",
    postgresql: "PostgreSQL",
    ts: "TypeScript",
    typescript: "TypeScript",
    js: "JavaScript",
    javascript: "JavaScript",
    sqlite: "SQLite",
    rust: "Rust",
    python: "Python",
    nodejs: "Node.js",
    "node.js": "Node.js",
  };
  return aliases[clean.toLowerCase()] ?? clean;
}
export function normalizeFields<T extends Partial<ProjectFields>>(input: T): T {
  for (const field of [
    "labels",
    "languages",
    "databases",
    "platforms",
  ] as const)
    if (input[field])
      input[field] = Array.from(
        new Set(
          input[field]!.map((value) =>
            field === "labels" ? value.trim() : normalize(value),
          ),
        ),
      ) as T[typeof field];
  return input;
}
export function makeProject(input: ProjectFields): Project {
  const now = new Date().toISOString();
  return {
    ...normalizeFields(input),
    appearance: input.appearance ?? legacyAppearance(input.name),
    intentSetAt: now,
    id: crypto.randomUUID(),
    version: 1,
    createdAt: now,
    updatedAt: now,
    trashedAt: null,
    repositories: [],
    resources: [],
    workingCopies: [],
    sessions: [],
  };
}
export function derived(project: Project, activityDays = 7, now = Date.now()) {
  const observations = project.repositories.map((r) => r.observation);
  const commits = observations
    .map((o) => o.lastCommit)
    .filter((v): v is string => !!v)
    .sort((a, b) => Date.parse(b) - Date.parse(a));
  const observedLastWorked = commits[0] ?? null;
  const manualLastWorkedAt = project.manualLastWorkedAt ?? null;
  const lastWorkedSource =
    manualLastWorkedAt &&
    (!observedLastWorked ||
      Date.parse(manualLastWorkedAt) >= Date.parse(observedLastWorked))
      ? "manual"
      : observedLastWorked
        ? "github"
        : null;
  const lastWorked =
    lastWorkedSource === "manual" ? manualLastWorkedAt : observedLastWorked;
  const partialActivity = observations.some(
    (o) => o.partial || o.status === "never" || o.status === "failed",
  );
  let computed: Lifecycle = "Inbox";
  let reason = "Activity unknown. No eligible human commit has been observed.";
  if (
    observations.length > 0 &&
    observations.every((o) => o.archived === true)
  ) {
    computed = "Archived";
    reason = "All attached repositories are confirmed archived.";
  } else if (lastWorked) {
    const age = Math.max(0, now - Date.parse(lastWorked));
    computed = age <= activityDays * 86400000 ? "Active" : "Paused";
    reason = `${lastWorkedSource === "manual" ? "Manually recorded activity" : "Latest observed human commit"} is ${computed === "Active" ? "within" : "older than"} the ${activityDays}-day activity threshold.${partialActivity ? " GitHub activity is partial." : ""}`;
  }
  const known = observations.filter(
    (o) => o.open !== null && o.closed !== null,
  );
  const open = known.length ? known.reduce((n, o) => n + o.open!, 0) : null;
  const closed = known.length ? known.reduce((n, o) => n + o.closed!, 0) : null;
  const total = open === null ? null : open + closed!;
  return {
    displayed: project.manualIntent ?? computed,
    computed,
    reason: project.manualIntent
      ? `Manual ${project.manualIntent} intent is set. Computed ${computed}: ${reason}`
      : reason,
    lastWorked,
    lastWorkedSource,
    observedLastWorked,
    partialActivity,
    issues: {
      open,
      closed,
      total,
      ratio: total ? open! / total : null,
      partial: known.length < observations.length && known.length > 0,
      missing: project.repositories
        .filter(
          (r) => r.observation.open === null || r.observation.closed === null,
        )
        .map((r) => r.fullName),
    },
  };
}
export const filterSchema = z
  .object({
    negated: z.boolean().optional(),
    field: z.union([
      z.string().regex(/^property:[a-zA-Z0-9-]+$/),
      z.enum([
        "lifecycle",
        "labels",
        "languages",
        "databases",
        "platforms",
        "projectType",
        "location",
        "workingCopy",
        "provider",
        "open",
        "closed",
        "ratio",
        "lastWorked",
      ]),
    ]),
    operator: z.enum([
      "contains",
      "equals",
      "empty",
      "notEmpty",
      "gte",
      "lte",
      "before",
      "after",
      "present",
      "absent",
    ]),
    value: z.string().max(300).default(""),
  })
  .superRefine((rule, ctx) => {
    const operators =
      rule.field === "workingCopy"
        ? ["present", "absent"]
        : ["open", "closed", "ratio"].includes(rule.field)
          ? ["gte", "lte", "empty", "notEmpty"]
          : rule.field === "lastWorked"
            ? ["before", "after", "empty", "notEmpty"]
            : rule.field.startsWith("property:")
              ? [
                  "contains",
                  "equals",
                  "empty",
                  "notEmpty",
                  "gte",
                  "lte",
                  "before",
                  "after",
                ]
              : ["contains", "equals", "empty", "notEmpty"];
    if (!operators.includes(rule.operator))
      ctx.addIssue({
        code: "custom",
        message: "This operator does not apply to the selected field.",
      });
    if (!["empty", "notEmpty"].includes(rule.operator) && !rule.value.trim())
      ctx.addIssue({ code: "custom", message: "A filter value is required." });
    if (
      ["gte", "lte"].includes(rule.operator) &&
      !Number.isFinite(Number(rule.value))
    )
      ctx.addIssue({
        code: "custom",
        message: "A finite numeric filter value is required.",
      });
    if (
      ["before", "after"].includes(rule.operator) &&
      !Number.isFinite(Date.parse(rule.value))
    )
      ctx.addIssue({
        code: "custom",
        message: "An ISO date filter value is required.",
      });
  });
export const viewInput = z.object({
  layout: z.enum(["table", "board", "timeline"]).default("table"),
  name: text,
  scopeLifecycle: z.enum(states).nullable().default(null),
  fuzzy: z.boolean().default(false),
  filterMode: z.enum(["all", "any"]).default("all"),
  cardFields: z
    .array(
      z.enum([
        "description",
        "lifecycle",
        "lastWorked",
        "projectType",
        "languages",
        "issues",
        "locations",
      ]),
    )
    .default([]),
  search: z.string().max(300).default(""),
  filters: z.array(filterSchema).max(30).default([]),
  sort: z
    .union([
      z.enum([
        "name",
        "lastWorked",
        "updatedAt",
        "lifecycle",
        "open",
        "closed",
        "ratio",
      ]),
      z.string().regex(/^property:[a-zA-Z0-9-]+$/),
    ])
    .default("lastWorked"),
  direction: z.enum(["asc", "desc"]).default("desc"),
  group: z.boolean().default(true),
  groupBy: z
    .union([z.enum(columnKeys), z.string().regex(/^property:[a-zA-Z0-9-]+$/)])
    .transform((v) => v as ColumnKey)
    .default("lifecycle"),
  columns: z
    .array(
      z.union([
        z.enum(columnKeys),
        z.string().regex(/^property:[a-zA-Z0-9-]+$/),
      ]),
    )
    .max(100)
    .default(["lifecycle", "lastWorked", "issues", "languages", "locations"]),
});
export function matches(
  project: Project,
  filter: Filter,
  locations: Location[],
  activityDays: number,
) {
  const d = derived(project, activityDays);
  let val: unknown;
  switch (filter.field) {
    case "lifecycle":
      val = d.displayed;
      break;
    case "lastWorked":
      val = d.lastWorked;
      break;
    case "open":
    case "closed":
      val = d.issues[filter.field];
      break;
    case "ratio":
      val = d.issues.ratio === null ? null : d.issues.ratio * 100;
      break;
    case "location":
      val = project.workingCopies.map(
        (w) =>
          locations.find((l) => l.id === w.locationId)?.name ?? w.locationId,
      );
      break;
    case "workingCopy":
      return filter.operator === "absent"
        ? !project.workingCopies.some((w) => w.locationId === filter.value)
        : project.workingCopies.some((w) => w.locationId === filter.value);
    case "provider":
      val = [
        ...project.resources.map((r) => r.provider),
        ...project.sessions.map((s) => s.provider),
        ...(project.repositories.length ? ["GitHub"] : []),
      ];
      break;
    default:
      val = filter.field.startsWith("property:")
        ? project.properties?.[filter.field.slice(9)]
        : project[filter.field as keyof Project];
  }
  const empty =
    val === null ||
    val === undefined ||
    val === "" ||
    (Array.isArray(val) && val.length === 0);
  if (filter.operator === "empty") return empty;
  if (filter.operator === "notEmpty") return !empty;
  if (empty) return false;
  if (["gte", "lte"].includes(filter.operator)) {
    const n = Number(filter.value);
    return (
      Number.isFinite(n) &&
      (filter.operator === "gte" ? Number(val) >= n : Number(val) <= n)
    );
  }
  if (["before", "after"].includes(filter.operator)) {
    const v = Date.parse(String(val)),
      target = Date.parse(filter.value);
    return (
      Number.isFinite(v) &&
      Number.isFinite(target) &&
      (filter.operator === "before" ? v < target : v > target)
    );
  }
  const canonical = (value: string) =>
    filter.field === "labels" ? value.trim() : normalize(value);
  const target = canonical(filter.value).toLowerCase();
  return Array.isArray(val)
    ? val.some((v) => canonical(String(v)).toLowerCase() === target)
    : filter.operator === "contains"
      ? String(val).toLowerCase().includes(target)
      : String(val).toLowerCase() === target;
}
export function searchMatches(p: Project, search: string, fuzzy: boolean) {
  const needle = search.trim().toLowerCase();
  if (!needle) return true;
  const haystack = [
    p.name,
    p.description,
    ...p.labels,
    ...p.languages,
    ...p.databases,
    ...p.platforms,
    p.projectType,
    ...Object.values(p.properties ?? {}).flat(),
  ]
    .join(" ")
    .toLowerCase();
  if (haystack.includes(needle)) return true;
  if (!fuzzy) return false;
  let index = 0;
  for (const char of p.name.toLowerCase()) if (char === needle[index]) index++;
  return index === needle.length;
}
export function leaveSavedView(view: ViewConfig | SavedView): ViewConfig {
  if (!("id" in view)) return view;
  const { id, version, name, ...config } = view;
  return { ...config, filters: [], search: "", scopeLifecycle: null };
}

export function queryProjects(
  registry: Registry,
  config: Partial<ViewConfig>,
  trash = false,
) {
  const result = registry.projects.filter(
    (p) =>
      !!p.trashedAt === trash &&
      (!config.scopeLifecycle ||
        derived(p, registry.settings.activityDays).displayed ===
          config.scopeLifecycle) &&
      searchMatches(p, config.search ?? "", config.fuzzy ?? false) &&
      (!config.filters?.length ||
        (config.filterMode === "any"
          ? config.filters.some(
              (f) =>
                !!f.negated !==
                matches(
                  p,
                  f,
                  registry.locations,
                  registry.settings.activityDays,
                ),
            )
          : config.filters.every(
              (f) =>
                !!f.negated !==
                matches(
                  p,
                  f,
                  registry.locations,
                  registry.settings.activityDays,
                ),
            ))),
  );
  const sort = config.sort ?? "lastWorked";
  return result.sort((a, b) => {
    const da = derived(a, registry.settings.activityDays),
      db = derived(b, registry.settings.activityDays);
    const av = sort.startsWith("property:")
      ? a.properties?.[sort.slice(9)]
      : sort === "lastWorked"
        ? da.lastWorked
        : sort === "lifecycle"
          ? da.displayed
          : ["open", "closed", "ratio"].includes(sort)
            ? da.issues[sort as "open" | "closed" | "ratio"]
            : a[sort as "name" | "updatedAt"];
    const bv = sort.startsWith("property:")
      ? b.properties?.[sort.slice(9)]
      : sort === "lastWorked"
        ? db.lastWorked
        : sort === "lifecycle"
          ? db.displayed
          : ["open", "closed", "ratio"].includes(sort)
            ? db.issues[sort as "open" | "closed" | "ratio"]
            : b[sort as "name" | "updatedAt"];
    if (av == null) return bv == null ? 0 : 1;
    if (bv == null) return -1;
    const cmp =
      typeof av === "number"
        ? av - Number(bv)
        : String(av).localeCompare(String(bv), undefined, {
            numeric: true,
            sensitivity: "base",
          });
    return config.direction === "asc" ? cmp : -cmp;
  });
}
export type ProjectGroup = {
  key: string;
  label: string | null;
  state: Lifecycle | null;
  projects: Project[];
};

// Receives the already filtered/sorted list so each group's rows keep that order.
export function groupProjects(
  projects: Project[],
  config: Pick<ViewConfig, "group" | "groupBy">,
  locations: Location[],
  activityDays = 7,
  now = Date.now(),
): ProjectGroup[] {
  if (!config.group)
    return [{ key: "all", label: null, state: null, projects }];
  const field = config.groupBy ?? "lifecycle";
  const groups = new Map<string, ProjectGroup>();
  const missing = { key: "missing", label: "Not specified" };
  for (const project of projects) {
    const d = derived(project, activityDays, now);
    let values: Array<{ key: string; label: string }>;
    if (field.startsWith("property:")) {
      const raw = project.properties?.[field.slice(9)];
      values = (
        raw === null || raw === undefined
          ? []
          : Array.isArray(raw)
            ? raw
            : [raw]
      ).map((v) => ({
        key: "value:" + String(v).toLowerCase(),
        label: String(v),
      }));
    } else if (field === "lifecycle") {
      values = [{ key: d.displayed, label: d.displayed }];
    } else if (
      ["languages", "databases", "platforms", "labels", "projectType"].includes(
        field,
      )
    ) {
      const raw =
        project[
          field as
            "languages" | "databases" | "platforms" | "labels" | "projectType"
        ];
      values = (Array.isArray(raw) ? raw : [raw])
        .map((value) => value.trim())
        .filter(Boolean)
        .map((value) => ({
          key: "value:" + value.toLowerCase(),
          label: value,
        }));
    } else if (field === "locations") {
      values = project.workingCopies.map((copy) => ({
        key: "location:" + copy.locationId,
        label:
          locations.find((location) => location.id === copy.locationId)?.name ??
          "Unknown location",
      }));
    } else if (field === "lastWorked") {
      const date = d.lastWorked
        ? new Date(d.lastWorked).toISOString().slice(0, 10)
        : null;
      values = [
        date
          ? { key: date, label: date }
          : { key: "missing", label: "Unknown activity" },
      ];
    } else if (field === "resources") {
      values = [
        {
          key: String(project.resources.length),
          label: String(project.resources.length),
        },
      ];
    } else {
      const count =
        field === "issues"
          ? d.issues.open
          : field === "closedIssues"
            ? d.issues.closed
            : d.issues.ratio;
      const label =
        count === null
          ? field === "ratio" && d.issues.total === 0
            ? "No issues"
            : "Unknown"
          : field === "ratio"
            ? (count * 100).toFixed(1) + "%"
            : String(count);
      values = [
        {
          key:
            count === null
              ? label === "No issues"
                ? "0-none"
                : "missing"
              : field === "ratio"
                ? label
                : String(count),
          label: label + (d.issues.partial ? " (partial)" : ""),
        },
      ];
      if (d.issues.partial) values[0].key += ":partial";
    }
    if (!values.length) values = [missing];
    const seen = new Set<string>();
    for (const value of values) {
      if (seen.has(value.key)) continue;
      seen.add(value.key);
      let group = groups.get(value.key);
      if (!group) {
        group = {
          ...value,
          state: field === "lifecycle" ? d.displayed : null,
          projects: [],
        };
        groups.set(value.key, group);
      }
      group.projects.push(project);
    }
  }
  return [...groups.values()].sort((a, b) => {
    if (a.key.startsWith("missing")) return b.key.startsWith("missing") ? 0 : 1;
    if (b.key.startsWith("missing")) return -1;
    if (field === "lifecycle")
      return states.indexOf(a.state!) - states.indexOf(b.state!);
    if (field === "lastWorked") return b.key.localeCompare(a.key);
    return a.label!.localeCompare(b.label!, undefined, {
      numeric: true,
      sensitivity: "base",
    });
  });
}

export function portableExport(r: Registry) {
  return {
    format: "harbor",
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    projects: r.projects.map(
      ({ downloadLeases: _, downloadDiscovery: __, ...p }) => ({
        ...p,
        appearance: appearanceOf(p),
      }),
    ),
    locations: r.locations,
    propertyDefinitions: r.propertyDefinitions ?? [],
    members: (r.members ?? []).map(
      ({ id, version, githubId, name, role, projectIds, canCreate }) => ({
        id,
        version,
        githubId,
        name,
        role,
        projectIds,
        canCreate,
      }),
    ),
    reviews: r.reviews ?? {},
    views: r.views.map((v) => ({ ...v, layout: v.layout ?? "table" })),
    settings: r.settings,
  };
}
export { DomainError, requireVersion } from "./errors";

// Board input is the unique portfolio result, never multi-value table groups.
export function boardColumns(
  projects: Project[],
  activityDays = 7,
  now = Date.now(),
) {
  return states.map((state) => ({
    state,
    projects: projects.filter(
      (p) => derived(p, activityDays, now).displayed === state,
    ),
  }));
}
