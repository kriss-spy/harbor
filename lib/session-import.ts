import { randomUUID } from "node:crypto";
import { posix } from "node:path";
import {
  DomainError,
  requireVersion,
  type Registry,
  type SessionImportResult,
} from "./domain";

export {
  sessionImportLimit,
  sessionImportBytes,
  sessionImportInput,
} from "../cli/src/session-contract";
import type { SessionImportInput } from "../cli/src/session-contract";

export function importSessions(
  r: Registry,
  projectId: string,
  principalId: string,
  key: string,
  input: SessionImportInput,
): SessionImportResult {
  const fingerprint = JSON.stringify({
    operation: "sessions/import",
    projectId,
    input,
  });
  const scoped = principalId + ":" + key;
  const previous = r.idempotency[scoped];
  if (previous) {
    if (previous.input !== fingerprint || !previous.result)
      throw new DomainError(
        409,
        "This retry key was used with different input.",
      );
    return previous.result;
  }
  const project = r.projects.find((p) => p.id === projectId && !p.trashedAt);
  if (!project) throw new DomainError(404, "Project not found.");
  requireVersion(project.version, input.version);
  const copy = project.workingCopies.find(
    (w) => w.id === input.workingCopyId && w.locationId === input.locationId,
  );
  if (
    !r.locations.some((l) => l.id === input.locationId) ||
    !copy ||
    copy.path !== input.workingCopyPath
  )
    throw new DomainError(
      422,
      "Working copy must still belong to this project and location with the preview's path.",
    );
  const link = input.folderLinkId
    ? project.folderLinks?.find((l) => l.id === input.folderLinkId)
    : undefined;
  if (
    input.folderLinkId &&
    (!link ||
      link.workingCopyId !== copy.id ||
      link.provider !== input.provider ||
      link.providerProfile !== input.providerProfile)
  )
    throw new DomainError(
      422,
      "Folder link changed since discovery; scan again.",
    );
  const matchesDirectory = (directory: string) =>
    posix.resolve(directory) === posix.resolve(copy.path) ||
    (!!link?.includeDescendants &&
      posix
        .resolve(directory)
        .startsWith(posix.resolve(copy.path).replace(/\/$/, "") + "/"));
  if (
    !posix.isAbsolute(copy.path) ||
    input.sessions.some(
      (s) =>
        !posix.isAbsolute(s.recordedDirectory) ||
        !matchesDirectory(s.recordedDirectory),
    )
  )
    throw new DomainError(
      422,
      "Every recorded directory must match the selected working copy.",
    );
  const result: SessionImportResult = {
    imported: 0,
    skipped: 0,
    importedIds: [],
    skippedIds: [],
    reconciliation: [],
    version: project.version,
  };
  if (link) {
    link.lastScan = input.scannedAt;
    link.coverage = "known matches imported";
    link.error = null;
  }
  for (const metadata of input.sessions) {
    if (link?.excludedReferences.includes(metadata.reference)) {
      result.skipped++;
      continue;
    }
    const matches = project.sessions.filter(
      (s) =>
        s.locationId === input.locationId &&
        s.provider === input.provider &&
        s.reference === metadata.reference,
    );
    // An unqualified manual reference might be this profile; never guess.
    const legacy = matches.filter((s) => !s.providerProfile);
    if (legacy.length) {
      result.skipped++;
      result.skippedIds.push(...legacy.map((s) => s.id));
      result.reconciliation.push({
        reference: metadata.reference,
        sessionIds: legacy.map((s) => s.id),
      });
      continue;
    }
    const duplicate = matches.find(
      (s) => s.providerProfile === input.providerProfile,
    );
    if (duplicate) {
      result.skipped++;
      result.skippedIds.push(duplicate.id);
      continue;
    }
    const session = {
      id: randomUUID(),
      provider: input.provider,
      providerProfile: input.providerProfile,
      reference: metadata.reference,
      title: metadata.title,
      locationId: input.locationId,
      workingCopyId: input.workingCopyId,
      createdAt: new Date().toISOString(),
      lastUsedAt: metadata.lastUsedAt,
      provenance: {
        scannedAt: input.scannedAt,
        importedAt: new Date().toISOString(),
        providerVersion: input.providerVersion,
        source: metadata.source,
        recordedDirectory: metadata.recordedDirectory,
        providerCreatedAt: metadata.createdAt,
        archived: metadata.archived,
      },
    };
    project.sessions.push(session);
    result.imported++;
    result.importedIds.push(session.id);
  }
  if (result.imported || link) {
    project.version++;
    project.updatedAt = new Date().toISOString();
  }
  result.version = project.version;
  r.idempotency[scoped] = {
    input: fingerprint,
    projectId,
    createdAt: new Date().toISOString(),
    result,
  };
  return result;
}
