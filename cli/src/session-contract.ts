import { z } from "zod";

export const sessionImportLimit = 100;
export const sessionImportBytes = 262144;
export const codexSources = [
  "cli",
  "vscode",
  "exec",
  "appServer",
  "unknown",
] as const;
const identity = z.string().min(1).max(2000);
export const sessionMetadataInput = z
  .object({
    reference: identity,
    title: z.string().max(300),
    recordedDirectory: identity,
    createdAt: z.iso.datetime().nullable(),
    lastUsedAt: z.iso.datetime().nullable(),
    source: z.enum(codexSources),
    archived: z.boolean().nullable(),
  })
  .strict();
export const sessionImportInput = z
  .object({
    folderLinkId: identity.optional(),
    version: z.number().int().positive(),
    locationId: identity,
    workingCopyId: identity,
    workingCopyPath: identity,
    platform: z.literal("linux"),
    provider: z.enum(["Codex", "OpenCode", "T3 Code"]),
    providerProfile: identity,
    providerVersion: z.string().min(1).max(100),
    scannedAt: z.iso.datetime(),
    sessions: z.array(sessionMetadataInput).min(1).max(sessionImportLimit),
  })
  .strict();
export const discoveryPreviewInput = z
  .object({
    format: z.literal("harbor-session-preview"),
    schemaVersion: z.literal(1),
    folderLinkId: identity.optional(),
    includeDescendants: z.boolean().optional(),
    projectId: identity,
    projectVersion: z.number().int().positive(),
    location: z.object({ id: identity, name: z.string().max(200) }).strict(),
    workingCopy: z.object({ id: identity, path: identity }).strict(),
    platform: z.literal("linux"),
    provider: z.enum(["Codex", "OpenCode", "T3 Code"]),
    providerProfile: identity,
    providerVersion: z.string().min(1).max(100),
    scannedAt: z.iso.datetime(),
    includeArchived: z.boolean(),
    coverage: z
      .object({
        status: z.enum([
          "complete",
          "incomplete",
          "unsupported",
          "unavailable",
          "failed",
        ]),
        sources: z.array(z.string().max(100)).max(20),
        pages: z.number().int().nonnegative(),
        scanned: z.number().int().nonnegative(),
        gaps: z.array(z.string().max(2000)).max(100),
      })
      .strict(),
    sessions: z.array(sessionMetadataInput).max(100000),
  })
  .strict();
export const sessionImportResultInput = z
  .object({
    imported: z.number().int().nonnegative(),
    skipped: z.number().int().nonnegative(),
    importedIds: z.array(identity),
    skippedIds: z.array(identity),
    reconciliation: z.array(
      z.object({ reference: identity, sessionIds: z.array(identity) }).strict(),
    ),
    version: z.number().int().positive(),
  })
  .strict();
export type SessionImportInput = z.infer<typeof sessionImportInput>;
export type SessionImportResult = z.infer<typeof sessionImportResultInput>;
export type DiscoveryPreview = z.infer<typeof discoveryPreviewInput>;
export type SessionMetadata = z.infer<typeof sessionMetadataInput>;
export type Provider = DiscoveryPreview["provider"];
