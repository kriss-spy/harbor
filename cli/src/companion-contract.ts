import { z } from "zod";
const identity = z.string().min(1).max(2000);
export const folderLinkInput = z.object({
  workingCopyId: identity,
  includeDescendants: z.boolean().default(false),
  provider: z.enum(["Codex", "OpenCode", "T3 Code"]).default("Codex"),
  providerProfile: identity,
  includeArchived: z.boolean().default(false),
  excludedReferences: z.array(identity).max(10000).default([]),
});
export type FolderLink = z.infer<typeof folderLinkInput> & {
  id: string;
  lastScan: string | null;
  lastSuccessfulScanAt?: string | null;
  coverage: string;
  error: string | null;
};
export const companionReportInput = z
  .object({
    version: z.number().int().positive(),
    locationId: identity,
    host: z.string().min(1).max(300),
    platform: z.enum(["linux", "darwin", "win32"]),
    scannedAt: z.iso.datetime(),
    lastSuccessfulScanAt: z.iso.datetime().nullable().optional(),
    status: z.enum(["complete", "incomplete", "failed"]),
    gaps: z.array(z.string().max(2000)).max(100),
    copies: z
      .array(
        z
          .object({
            path: identity,
            remote: z.string().max(2000),
            branch: z.string().max(200),
            dirty: z.boolean().nullable(),
            ahead: z.number().int().nonnegative().nullable(),
            kind: z.enum(["copy", "worktree"]),
            parentPath: identity.nullable(),
          })
          .strict(),
      )
      .max(10000),
  })
  .strict();
export type CompanionReport = z.infer<typeof companionReportInput>;
