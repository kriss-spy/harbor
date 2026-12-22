import { z } from "zod";
import { DomainError } from "./errors";
import type { Registry, Repository } from "./domain";
const path = z
  .string()
  .max(1000)
  .refine(
    (v) =>
      !v.startsWith("/") &&
      !v.includes("\\") &&
      !v.split("/").some((p) => p === "." || p === "..") &&
      !/[\x00-\x1f]/.test(v),
    "Use a repository-relative path without traversal.",
  )
  .transform((v) => v.replace(/\/+$/, ""));
export const repositoryScopeInput = z.object({
  path,
  sharedPaths: z.array(path).max(20).default([]),
  allowOverlap: z.boolean().default(false),
});
export type RepositoryScope = z.infer<typeof repositoryScopeInput>;
export function repositoryPaths(repo: Pick<Repository, "scope">) {
  return repo.scope
    ? Array.from(new Set([repo.scope.path, ...repo.scope.sharedPaths]))
    : [""];
}
export function assertRepositoryAssociation(
  r: Registry,
  projectId: string,
  repo: Pick<Repository, "githubId" | "scope">,
) {
  for (const p of r.projects)
    for (const other of p.repositories) {
      if (other.githubId !== repo.githubId) continue;
      if (p.id === projectId)
        throw new DomainError(
          409,
          "This project already contains the repository.",
        );
      if (!repo.scope || !other.scope)
        throw new DomainError(
          409,
          `Repository already belongs to ${p.name}${p.trashedAt ? " in Trash" : ""}. Configure explicit monorepo scopes before sharing it.`,
        );
      const a = repo.scope.path,
        b = other.scope.path;
      const overlap =
        a === b || !a || !b || a.startsWith(b + "/") || b.startsWith(a + "/");
      if (overlap && !(repo.scope.allowOverlap && other.scope.allowOverlap))
        throw new DomainError(
          409,
          "Monorepo scopes overlap. Both projects must explicitly allow overlapping scopes.",
        );
    }
}
