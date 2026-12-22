import {
  distributionObservationSchema,
  discoveredSourceSchema,
} from "./distribution-downloads";
import { downloadObservationSchema } from "./downloads";
import { z } from "zod";
import { memberInput } from "./access";
import {
  folderLinkInput,
  companionReportInput,
} from "../cli/src/companion-contract";
import {
  repositoryScopeInput,
  assertRepositoryAssociation,
} from "./repository-scope";
import {
  financeInput,
  propertyDefinitionInput,
  validateProperties,
} from "./project-features";
import {
  projectInput,
  viewInput,
  states,
  DomainError,
  type Registry,
} from "./domain";
import { legacyAppearance, projectColors } from "./appearance";
const id = z.string().min(1).max(200);
const stamp = z.iso.datetime();
const appearance = z.object({
  icon: z
    .string()
    .regex(/^(tabler|devicon):[a-z0-9-]+$/)
    .max(100),
  color: z.enum(projectColors),
});
const observation = z.object({
  observedAt: stamp.nullable(),
  status: z.enum(["never", "ok", "failed", "refreshing"]),
  error: z.string().optional(),
  retryAt: stamp.optional(),
  archived: z.boolean().nullable(),
  open: z.number().int().nonnegative().nullable(),
  closed: z.number().int().nonnegative().nullable(),
  lastCommit: stamp.nullable(),
  commitUrl: z.url().nullable(),
  commitSha: z.string().nullable(),
  languages: z.array(z.string()),
  partial: z.boolean(),
  uncertainAttribution: z.boolean(),
});
const resource = z.object({
  id,
  name: z.string(),
  provider: z.string(),
  role: z.string(),
  url: z.url().refine((v) => /^https?:/.test(v)),
  externalId: z.string(),
  pinned: z.boolean(),
  hidden: z.boolean(),
  provenance: z
    .object({
      integrationId: z.string(),
      observedAt: stamp,
      status: z.string(),
      ownerEdited: z.boolean(),
    })
    .optional(),
});
const copy = z.object({
  id,
  locationId: id,
  path: z.string().min(1).max(2000),
  repositoryId: id.nullable(),
  branch: z.string(),
  kind: z.enum(["copy", "worktree"]),
  parentId: id.nullable(),
  createdAt: stamp,
});
const session = z.object({
  id,
  provider: z.enum(["Codex", "OpenCode", "T3 Code"]),
  reference: z.string().min(1),
  title: z.string(),
  locationId: id,
  workingCopyId: id.nullable(),
  createdAt: stamp,
  lastUsedAt: stamp.nullable(),
  providerProfile: z.string().optional(),
  provenance: z
    .object({
      scannedAt: stamp,
      importedAt: stamp,
      providerVersion: z.string(),
      source: z.string(),
      recordedDirectory: z.string(),
      providerCreatedAt: stamp.nullable(),
      archived: z.boolean().nullable(),
    })
    .optional(),
});
const project = projectInput.extend({
  appearance: appearance.optional(),
  finance: financeInput.optional(),
  downloadObservations: z
    .record(z.string(), distributionObservationSchema)
    .optional(),
  discoveredDownloadSources: z.array(discoveredSourceSchema).optional(),
  resourceExclusions: z.array(z.string()).optional(),
  folderLinks: z
    .array(
      folderLinkInput.extend({
        id,
        lastScan: stamp.nullable(),
        lastSuccessfulScanAt: stamp.nullable().optional(),
        coverage: z.string(),
        error: z.string().nullable(),
      }),
    )
    .optional(),
  companionReports: z.array(companionReportInput).optional(),
  intentSetAt: stamp.optional(),
  id,
  version: z.number().int().positive(),
  createdAt: stamp,
  updatedAt: stamp,
  trashedAt: stamp.nullable(),
  repositories: z.array(
    z.object({
      id,
      githubId: z.number().int().positive(),
      fullName: z.string(),
      url: z.url(),
      role: z.string(),
      installationId: z.number().int().positive().optional(),
      observation,
      downloads: downloadObservationSchema.optional(),
      unarchivedAt: stamp.optional(),
      scope: repositoryScopeInput.optional(),
    }),
  ),
  resources: z.array(resource),
  workingCopies: z.array(copy),
  sessions: z.array(session),
});
export const portableInput = z.object({
  format: z.literal("harbor"),
  schemaVersion: z.literal(1),
  projects: z.array(project).max(10000),
  locations: z
    .array(
      z.object({
        id,
        version: z.number().int().positive(),
        name: z.string().min(1),
        type: z.string(),
        hostname: z.string(),
        os: z.string(),
        connection: z.string(),
        t3EnvironmentId: z
          .string()
          .trim()
          .max(128)
          .regex(/^[a-zA-Z0-9_-]*$/)
          .optional(),
      }),
    )
    .max(10000),
  views: z
    .array(viewInput.extend({ id, version: z.number().int().positive() }))
    .max(10000),
  members: z
    .array(memberInput.extend({ id, version: z.number().int().positive() }))
    .max(1000)
    .default([]),
  propertyDefinitions: z
    .array(
      propertyDefinitionInput.extend({
        id,
        version: z.number().int().positive(),
      }),
    )
    .default([]),
  reviews: z
    .record(
      z.string(),
      z.object({
        version: z.number().int().positive(),
        status: z.enum(["open", "acknowledged", "dismissed"]),
        snoozeUntil: stamp.nullable(),
      }),
    )
    .default({}),
  settings: z.object({
    activityDays: z.number().min(1).max(3650),
    portfolioName: z.string().trim().min(1).max(80).optional(),
    nameVersion: z.number().int().nonnegative().optional(),
  }),
});
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(
          Object.entries(v).sort(([a], [b]) => a.localeCompare(b)),
        )
      : v,
  );
}
export function importPortable(r: Registry, raw: unknown) {
  const data = portableInput.parse(raw);
  const unique = (items: { id: string }[]) => {
    if (new Set(items.map((v) => v.id)).size !== items.length)
      throw new DomainError(400, "Duplicate portable record IDs.");
  };
  unique(data.projects);
  unique(data.locations);
  unique(data.views);
  unique(data.propertyDefinitions);
  unique(data.members);
  const projectIds = new Set(
    [...r.projects, ...data.projects].map((p) => p.id),
  );
  for (const m of data.members)
    if (m.projectIds.some((id) => !projectIds.has(id)))
      throw new DomainError(
        400,
        "Imported member references an unknown project.",
      );
  for (const p of data.projects)
    if (p.properties)
      validateProperties(
        {
          ...r,
          propertyDefinitions: [
            ...(r.propertyDefinitions ?? []),
            ...data.propertyDefinitions,
          ],
        },
        p.properties,
      );
  const locations = new Set(
    [...r.locations, ...data.locations].map((l) => l.id),
  );
  for (const p of data.projects) {
    p.appearance ??= legacyAppearance(p.name);
    const repos = new Set(p.repositories.map((v) => v.id));
    const copies = new Map(p.workingCopies.map((v) => [v.id, v]));
    unique(p.repositories);
    unique(p.resources);
    unique(p.workingCopies);
    unique(p.sessions);
    unique(p.folderLinks ?? []);
    if (p.folderLinks?.some((l) => !copies.has(l.workingCopyId)))
      throw new DomainError(400, "Invalid portable folder link.");
    if (p.companionReports?.some((v) => !locations.has(v.locationId)))
      throw new DomainError(400, "Invalid portable companion location.");
    for (const c of p.workingCopies)
      if (
        !locations.has(c.locationId) ||
        (c.repositoryId && !repos.has(c.repositoryId)) ||
        (c.parentId &&
          (!copies.has(c.parentId) ||
            copies.get(c.parentId)!.locationId !== c.locationId ||
            c.parentId === c.id ||
            copies.get(c.parentId)!.kind !== "copy"))
      )
        throw new DomainError(
          400,
          "Invalid portable working-copy relationship.",
        );
    for (const s of p.sessions)
      if (
        !locations.has(s.locationId) ||
        (s.workingCopyId &&
          copies.get(s.workingCopyId)?.locationId !== s.locationId)
      )
        throw new DomainError(400, "Invalid portable session relationship.");
  }
  const combined = [
    ...r.projects,
    ...data.projects.filter((p) => !r.projects.some((v) => v.id === p.id)),
  ];
  for (const p of combined)
    for (const repo of p.repositories)
      assertRepositoryAssociation(
        { ...r, projects: combined.filter((v) => v.id !== p.id) },
        p.id,
        repo,
      );
  let imported = 0,
    skipped = 0;
  for (const key of ["projects", "locations", "views"] as const)
    for (const item of data[key]) {
      const existing = r[key].find((v) => v.id === item.id);
      if (existing) {
        if (
          canonical(
            key === "projects"
              ? project.parse(existing)
              : key === "views"
                ? { ...existing, ...viewInput.parse(existing) }
                : existing,
          ) !== canonical(item)
        )
          throw new DomainError(
            409,
            "An imported record ID already exists with different data. Import does not overwrite existing edits.",
          );
        skipped++;
      } else {
        (r[key] as unknown[]).push(item);
        imported++;
      }
    }
  for (const definition of data.propertyDefinitions) {
    const existing = r.propertyDefinitions?.find((v) => v.id === definition.id);
    if (existing && canonical(existing) !== canonical(definition))
      throw new DomainError(409, "Custom property definition conflicts.");
    if (!existing) (r.propertyDefinitions ??= []).push(definition);
  }
  for (const m of data.members) {
    if (r.members?.some((v) => v.id === m.id)) continue;
    // Portable grants are descriptions, never authority. Fresh invitations recheck GitHub identity/access.
    const now = new Date().toISOString();
    (r.members ??= []).push({
      ...m,
      inviteHash: "",
      expiresAt: now,
      acceptedAt: null,
      revokedAt: now,
      repositoryIds: [],
      verifiedAt: null,
    });
  }
  r.reviews = { ...data.reviews, ...r.reviews };
  return { imported, skipped };
}
