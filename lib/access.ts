import { z } from "zod";
import { DomainError } from "./errors";
import type { Registry } from "./domain";
export const memberInput = z.object({
  githubId: z.string().regex(/^\d+$/),
  name: z.string().trim().min(1).max(200),
  role: z.enum(["viewer", "editor"]),
  projectIds: z.array(z.string().min(1)).max(200),
  canCreate: z.boolean().default(false),
});
export type Member = z.infer<typeof memberInput> & {
  id: string;
  version: number;
  inviteHash: string;
  expiresAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
  repositoryIds: number[];
  verifiedAt: string | null;
  accessToken?: string;
};
export type AccessPrincipal = {
  id: string;
  scope: "read" | "write";
  owner: boolean;
  projectIds?: string[];
  memberId?: string;
  canCreate?: boolean;
  repositoryIds?: number[];
};
export function canAccess(p: AccessPrincipal, id: string) {
  return p.projectIds === undefined || p.projectIds.includes(id);
}
export function assertProjectAccess(p: AccessPrincipal, id: string) {
  if (!canAccess(p, id)) throw new DomainError(404, "Project not found.");
}
export function visibleRegistry(r: Registry, p: AccessPrincipal): Registry {
  if (p.projectIds === undefined)
    return p.owner ? r : { ...r, members: undefined };
  const projects = r.projects.filter((v) => canAccess(p, v.id));
  const locationIds = new Set(
    projects.flatMap((v) => [
      ...v.workingCopies.map((c) => c.locationId),
      ...v.sessions.map((s) => s.locationId),
    ]),
  );
  return {
    ...r,
    projects,
    locations: r.locations.filter((l) => locationIds.has(l.id)),
    views: [],
    tokens: [],
    members: undefined,
    reviews: Object.fromEntries(
      Object.entries(r.reviews ?? {}).filter(([id]) =>
        projects.some((v) => id.includes(":" + v.id + ":")),
      ),
    ),
  };
}
export function authorizeCreation(r: Registry, p: AccessPrincipal, id: string) {
  if (p.projectIds === undefined) return;
  if (!p.memberId || !p.canCreate)
    throw new DomainError(403, "This client cannot create projects.");
  const member = r.members?.find((v) => v.id === p.memberId && !v.revokedAt);
  if (!member) throw new DomainError(403, "Membership was revoked.");
  member.projectIds.push(id);
  member.version++;
}
