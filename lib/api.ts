import { bilibiliPart } from "./bilibili";
import { installedVersion, installedCommit } from "./version";
import {
  updateStatus,
  configureUpdates,
  checkUpdates,
  startUpdate,
  advanceUpdate,
  continueUpdate,
  rollbackUpdate,
} from "./updates";
import { readUpdateBackup } from "./store";
import { refreshProjectDistributions } from "./distribution-sync";
import {
  folderLinkInput,
  companionReportInput,
} from "../cli/src/companion-contract";
import {
  integrationInput,
  publicIntegration,
  syncIntegration,
} from "./integrations";
import {
  memberInput,
  visibleRegistry,
  assertProjectAccess,
  authorizeCreation,
  canAccess,
} from "./access";
import {
  propertyDefinitionInput,
  validateProperties,
  financeEntryInput,
  recurringInput,
  financeCoverageInput,
  financeOf,
  financeSummary,
  materializeRecurring,
  reviewReminders,
  patchReview,
} from "./project-features";
import { importPortable } from "./portable";
import { randomUUID, createHmac } from "node:crypto";
import {
  repositoryScopeInput,
  assertRepositoryAssociation,
} from "./repository-scope";
import { z } from "zod";
import {
  authorize,
  baseUrl,
  cookie,
  decrypt,
  encrypt,
  githubConfig,
  hash,
  newSecret,
  sameSecret,
  sessionToken,
  requestOrigin,
} from "./auth";
import {
  DomainError,
  derived,
  emptyObservation,
  filterSchema,
  makeProject,
  normalizeFields,
  portableExport,
  projectInput,
  queryProjects,
  requireVersion,
  viewInput,
  type Project,
  type Registry,
} from "./domain";
import {
  importSessions,
  sessionImportInput,
  sessionImportBytes,
  sessionImportLimit,
} from "./session-import";
import { checkStore, mutate, readRegistry } from "./store";
import {
  githubRequest,
  grantedRepositories,
  grantedPage,
  refreshRepository,
  refreshDue,
  projectGitHubSummary,
  resolveRepository,
} from "./github";
const json = (
  data: unknown,
  status = 200,
  headers: Record<string, string> = {},
) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store", ...headers },
  });
const locationInput = z.object({
  name: z.string().trim().min(1).max(200),
  type: z.string().max(100).default("Device"),
  hostname: z.string().max(300).default(""),
  os: z.string().max(100).default(""),
  connection: z.string().max(500).default(""),
  t3EnvironmentId: z
    .string()
    .trim()
    .max(128)
    .regex(/^[a-zA-Z0-9_-]*$/)
    .optional(),
});
const resourceInput = z.object({
  name: z.string().trim().min(1).max(200),
  provider: z.string().trim().max(100).default("Custom"),
  role: z.string().trim().max(100).default("Dashboard"),
  url: z
    .url()
    .refine(
      (v) => ["https:", "http:"].includes(new URL(v).protocol),
      "Use an http or https web URL.",
    ),
  externalId: z.string().max(300).default(""),
  pinned: z.boolean().default(false),
  hidden: z.boolean().default(false),
});
const copyInput = z.object({
  locationId: z.string().min(1),
  path: z.string().trim().min(1).max(2000),
  repositoryId: z.string().nullable().default(null),
  branch: z.string().max(200).default(""),
  kind: z.enum(["copy", "worktree"]).default("copy"),
  parentId: z.string().nullable().default(null),
});
const sessionInput = z.object({
  providerProfile: z.string().min(1).max(2000).optional(),
  provider: z.enum(["Codex", "OpenCode", "T3 Code"]),
  reference: z.string().trim().min(1).max(2000),
  title: z.string().max(300).default(""),
  locationId: z.string().min(1),
  workingCopyId: z.string().nullable().default(null),
  lastUsedAt: z.iso.datetime().nullable().default(null),
});
function explicitPatch<T extends Record<string, unknown>>(
  parsed: T,
  input: Record<string, unknown>,
) {
  return Object.fromEntries(
    Object.entries(parsed).filter(([key]) => Object.hasOwn(input, key)),
  ) as Partial<T>;
}
function project(r: Registry, id: string, trash = false) {
  const p = r.projects.find((p) => p.id === id);
  if (!p || (!trash && p.trashedAt))
    throw new DomainError(404, "Project not found.");
  return p;
}
function versionEdit(
  r: Registry,
  id: string,
  body: Record<string, unknown>,
  fn: (p: Project) => unknown,
  trash = false,
) {
  const p = project(r, id, trash);
  requireVersion(p.version, body.version);
  const result = fn(p);
  p.version++;
  p.updatedAt = new Date().toISOString();
  return result ?? p;
}
async function body(req: Request, maxBytes = 2000000) {
  const raw = await req.text();
  if (Buffer.byteLength(raw, "utf8") > maxBytes)
    throw new DomainError(413, "Request is too large.");
  try {
    const input = raw ? JSON.parse(raw) : {};
    if (!input || typeof input !== "object" || Array.isArray(input))
      throw new Error("Expected object");
    return input;
  } catch {
    throw new DomainError(400, "Expected a JSON request body.");
  }
}
export async function handleApi(
  req: Request,
  segments: string[],
  schedule?: (work: () => Promise<void>) => void,
): Promise<Response> {
  try {
    const method = req.method;
    const path = segments.join("/");
    const url = new URL(req.url);
    const write = !["GET", "HEAD"].includes(method);
    if (path === "health") {
      if (method !== "GET") throw new DomainError(405, "Method not allowed.");
      const installationId = await checkStore();
      return json({
        ok: true,
        version: installedVersion,
        commit: installedCommit(),
        schemaVersion: 1,
        installationId,
        features: {
          appearance: true,
          updates: true,
          manualLastWorked: true,
          reviews: true,
          customProperties: true,
          finance: true,
          companion: true,
          folderLinks: true,
          integrations: true,
          scopedAccess: true,
          offlineCapture: true,
          sessionImport: {
            maxSessions: sessionImportLimit,
            maxBytes: sessionImportBytes,
          },
        },
        storage: process.env.DATABASE_URL
          ? "postgres"
          : process.env.LIBSQL_URL
            ? "libsql"
            : "sqlite",
      });
    }
    if (path === "github/webhook" && method === "POST") {
      const secret =
        process.env.HARBOR_GITHUB_WEBHOOK_SECRET ??
        (await githubConfig())?.webhookSecret;
      if (!secret)
        throw new DomainError(503, "Configure the GitHub webhook secret.");
      const raw = await req.text();
      if (Buffer.byteLength(raw) > 2000000)
        throw new DomainError(413, "Webhook is too large.");
      const signature = req.headers.get("x-hub-signature-256") ?? "";
      const expected =
        "sha256=" + createHmac("sha256", secret).update(raw).digest("hex");
      if (
        !/^sha256=[a-f0-9]{64}$/.test(signature) ||
        !sameSecret(signature, expected)
      )
        throw new DomainError(401, "Invalid webhook signature.");
      const delivery = req.headers.get("x-github-delivery");
      if (!delivery || delivery.length > 200)
        throw new DomainError(422, "Webhook delivery ID required.");
      const event = req.headers.get("x-github-event");
      let payload;
      try {
        payload = JSON.parse(raw);
      } catch {
        throw new DomainError(400, "Invalid webhook JSON.");
      }
      const result = await mutate((r) => {
        r.webhookDeliveries ??= {};
        if (r.webhookDeliveries[delivery])
          return { replayed: true, repositoryIds: [] as string[] };
        const now = Date.now();
        r.webhookDeliveries = Object.fromEntries(
          Object.entries(r.webhookDeliveries).filter(
            ([, t]) => now - Date.parse(t) < 7 * 86400000,
          ),
        );
        r.webhookDeliveries[delivery] = new Date(now).toISOString();
        const ids = [
          "push",
          "repository",
          "issues",
          "installation_repositories",
        ].includes(event ?? "")
          ? r.projects
              .flatMap((p) => p.repositories)
              .filter((repo) => repo.githubId === payload.repository?.id)
              .map((repo) => repo.id)
          : [];
        for (const p of r.projects)
          for (const repo of p.repositories)
            if (ids.includes(repo.id)) repo.refreshQueued = true;
        return { replayed: false, repositoryIds: ids };
      });
      if (result.repositoryIds.length)
        schedule?.(async () => {
          await Promise.all(
            result.repositoryIds.map((id) => refreshRepository(id)),
          );
        });
      return json({ accepted: true, replayed: result.replayed }, 202);
    }
    if (path === "auth/status" && method === "GET") {
      let signedIn = false;
      let access: Awaited<ReturnType<typeof authorize>> | undefined;
      try {
        access = await authorize(req);
        signedIn = true;
      } catch {}
      let configured = false;
      try {
        configured = !!(await githubConfig());
      } catch (error) {
        if (error instanceof DomainError && error.status === 503)
          return json({
            signedIn: false,
            githubConfigured: false,
            bootstrapAvailable: false,
            setupRequired:
              "This portfolio is waiting for persistent storage to be connected. You can explore the sample portfolio while setup is completed.",
          });
        throw error;
      }
      return json({
        signedIn,
        scope: access?.scope,
        owner: access?.owner,
        canCreate: access?.projectIds === undefined || access?.canCreate,
        identity: access?.id,
        githubConfigured: configured,
        bootstrapAvailable: !!process.env.HARBOR_BOOTSTRAP_SECRET,
      });
    }
    if (path === "auth/bootstrap" && method === "POST") {
      const input = await body(req);
      const origin = req.headers.get("origin");
      if (origin && origin !== requestOrigin(req))
        throw new DomainError(403, "Cross-origin sign-in is not allowed.");
      const secret = process.env.HARBOR_BOOTSTRAP_SECRET;
      if (!secret || !sameSecret(secret, String(input.secret ?? "")))
        throw new DomainError(401, "The access key is invalid.");
      const r = await readRegistry();
      const token = await sessionToken(
        process.env.HARBOR_OWNER_GITHUB_ID ?? "bootstrap",
        r.sessionEpoch,
      );
      return json({ ok: true }, 200, {
        "Set-Cookie": cookie("harbor_session", token, 604800),
      });
    }
    if (path === "auth/logout" && method === "POST") {
      await authorize(req);
      const origin = req.headers.get("origin");
      if (origin && origin !== requestOrigin(req))
        throw new DomainError(403, "Cross-origin sign-out is not allowed.");
      return json({ ok: true }, 200, {
        "Set-Cookie": cookie("harbor_session", "", 0),
      });
    }
    if (path === "profile" && method === "PATCH") {
      const actor = await authorize(req);
      if (!actor.owner && !actor.memberId)
        throw new DomainError(403, "Sign in to edit your profile.");
      const origin = req.headers.get("origin");
      if (origin && origin !== requestOrigin(req))
        throw new DomainError(403, "Cross-origin writes are not allowed.");
      const input = z
        .object({
          displayName: z.string().trim().min(1).max(80),
          version: z.number().int().nonnegative(),
        })
        .parse(await body(req));
      return json(
        await mutate((r) => {
          const profiles = (r.profiles ??= {});
          requireVersion(profiles[actor.id]?.version ?? 0, input.version);
          return (profiles[actor.id] = {
            displayName: input.displayName,
            version: input.version + 1,
          });
        }),
      );
    }
    const ownerOnly =
      [
        "tokens",
        "settings",
        "github/setup",
        "github/manifest",
        "github/manifest/callback",
        "import",
      ].includes(path) ||
      path.startsWith("tokens/") ||
      segments[0] === "updates";
    const principal = await authorize(req, write, ownerOnly);
    if (path === "bilibili/part" && method === "GET")
      return json(await bilibiliPart(url.searchParams, req.signal));
    if (segments[0] === "updates") {
      if (path === "updates/config" && method === "DELETE") {
        await mutate((r) => {
          if (
            r.updateState?.job &&
            !["complete", "rolled-back", "failed"].includes(
              r.updateState.job.phase,
            )
          )
            throw new DomainError(
              409,
              "Finish the current update before disconnecting it.",
            );
          delete r.updateConfig;
          r.updateState = { job: r.updateState?.job };
        });
        return json(await updateStatus());
      }
      if (path === "updates" && method === "GET")
        return json(await updateStatus());
      if (path === "updates/config" && method === "PATCH")
        return json(await configureUpdates(await body(req)));
      if (path === "updates/check" && method === "POST")
        return json(await checkUpdates());
      if (path === "updates/start" && method === "POST") {
        const result = await startUpdate(await body(req));
        schedule?.(() => continueUpdate());
        return json(result, 202);
      }
      if (path === "updates/progress" && method === "POST") {
        await advanceUpdate();
        return json(await updateStatus());
      }
      if (path === "updates/rollback" && method === "POST") {
        const result = await rollbackUpdate();
        schedule?.(() => continueUpdate());
        return json(result, 202);
      }
      if (
        segments[1] === "backups" &&
        segments.length === 3 &&
        method === "GET"
      ) {
        const id = z.string().uuid().parse(segments[2]);
        return json(await readUpdateBackup(id), 200, {
          "Content-Disposition":
            'attachment; filename="harbor-recovery-' + id + '.json"',
        });
      }
      throw new DomainError(404, "Update endpoint not found.");
    }
    if (segments[0] === "projects" && segments[1] && segments[1] !== "bulk")
      assertProjectAccess(principal, segments[1]);
    if (
      principal.projectIds !== undefined &&
      (["development-locations", "views"].includes(segments[0]) ||
        [
          "github/repositories",
          "register",
          "register/bulk",
          "property-definitions",
        ].includes(path)) &&
      write
    )
      throw new DomainError(
        403,
        "Only the owner can manage shared portfolio records.",
      );
    if (segments[0] === "integrations") {
      if (!principal.owner)
        throw new DomainError(403, "Only the owner can manage integrations.");
      if (segments.length === 1 && method === "GET")
        return json(
          (await readRegistry()).integrations?.map(publicIntegration) ?? [],
        );
      const input = await body(req);
      if (segments.length === 1 && method === "POST") {
        const parsed = integrationInput.parse(input);
        const token = z.string().min(1).max(10000).parse(input.token);
        return json(
          await mutate((r) => {
            if (
              Object.values(parsed.mapping).some(
                (id) => !r.projects.some((p) => p.id === id),
              )
            )
              throw new DomainError(
                422,
                "Integration mapping references an unknown project.",
              );
            const integration = {
              ...parsed,
              id: randomUUID(),
              version: 1,
              credential: encrypt({ token }),
              lastSync: null,
              status: "never" as const,
              error: null,
              destinations: [],
            };
            (r.integrations ??= []).push(integration);
            return publicIntegration(integration);
          }),
          201,
        );
      }
      if (segments[2] === "sync" && method === "POST")
        return json(
          await syncIntegration(
            segments[1],
            z.number().int().positive().parse(input.version),
          ),
        );
      return json(
        await mutate((r) => {
          const integration = r.integrations?.find((v) => v.id === segments[1]);
          if (!integration)
            throw new DomainError(404, "Integration not found.");
          requireVersion(integration.version, input.version);
          if (method === "DELETE") {
            for (const p of r.projects) {
              let changed = false;
              for (const resource of p.resources)
                if (resource.provenance?.integrationId === integration.id) {
                  resource.provenance.status = "Disconnected";
                  changed = true;
                }
              if (changed) {
                p.version++;
                p.updatedAt = new Date().toISOString();
              }
            }
            r.integrations = r.integrations!.filter(
              (v) => v.id !== integration.id,
            );
            return { removed: true };
          }
          if (method !== "PATCH")
            throw new DomainError(405, "Method not allowed.");
          const patch = explicitPatch(
            integrationInput.partial().parse(input),
            input,
          );
          if (
            patch.mapping &&
            Object.values(patch.mapping).some(
              (id) => !r.projects.some((p) => p.id === id),
            )
          )
            throw new DomainError(
              422,
              "Integration mapping references an unknown project.",
            );
          Object.assign(integration, patch);
          if (input.token !== undefined)
            integration.credential = encrypt({
              token: z.string().min(1).max(10000).parse(input.token),
            });
          integration.version++;
          return publicIntegration(integration);
        }),
      );
    }
    if (path === "members" && method === "GET") {
      if (!principal.owner)
        throw new DomainError(403, "Only the owner can manage members.");
      return json(
        (await readRegistry()).members?.map(
          ({ inviteHash, accessToken, ...m }) => m,
        ) ?? [],
      );
    }
    if (path === "members" && method === "POST") {
      if (!principal.owner)
        throw new DomainError(403, "Only the owner can invite members.");
      const input = memberInput.parse(await body(req));
      const invite = newSecret();
      const member = await mutate((r) => {
        if (
          input.projectIds.some(
            (id) => !r.projects.some((p) => p.id === id && !p.trashedAt),
          )
        )
          throw new DomainError(422, "Select existing projects to share.");
        if (
          r.members?.some((m) => m.githubId === input.githubId && !m.revokedAt)
        )
          throw new DomainError(
            409,
            "This account already has a membership or invitation.",
          );
        const m = {
          ...input,
          id: randomUUID(),
          version: 1,
          inviteHash: hash(invite),
          expiresAt: new Date(Date.now() + 7 * 86400000).toISOString(),
          acceptedAt: null,
          revokedAt: null,
          repositoryIds: [],
          verifiedAt: null,
        };
        (r.members ??= []).push(m);
        return m;
      });
      const { inviteHash, ...publicMember } = member;
      return json(
        {
          member: publicMember,
          invitationUrl:
            baseUrl(req) + "/auth/github?invite=" + encodeURIComponent(invite),
        },
        201,
      );
    }
    if (
      segments[0] === "members" &&
      segments.length === 2 &&
      method === "PATCH"
    ) {
      if (!principal.owner)
        throw new DomainError(403, "Only the owner can manage members.");
      const input = await body(req);
      return json(
        await mutate((r) => {
          const m = r.members?.find((m) => m.id === segments[1]);
          if (!m) throw new DomainError(404, "Member not found.");
          requireVersion(m.version, input.version);
          if (input.revoke === true) m.revokedAt = new Date().toISOString();
          else {
            const patch = memberInput.partial().parse(input);
            if (
              patch.projectIds?.some(
                (id) => !r.projects.some((p) => p.id === id),
              )
            )
              throw new DomainError(422, "Unknown project in member scope.");
            Object.assign(m, explicitPatch(patch, input));
          }
          m.version++;
          const { inviteHash, accessToken, ...result } = m;
          return result;
        }),
      );
    }

    if (path === "reviews" && method === "GET")
      return json(
        reviewReminders(visibleRegistry(await readRegistry(), principal)),
      );
    if (
      segments[0] === "reviews" &&
      segments.length === 2 &&
      method === "PATCH"
    ) {
      const input = z
        .object({
          version: z.number().int(),
          status: z.enum(["open", "acknowledged", "dismissed"]),
          snoozeUntil: z.iso.datetime().nullable().default(null),
        })
        .parse(await body(req));
      return json(
        await mutate((r) => {
          if (
            !reviewReminders({
              ...visibleRegistry(r, principal),
              reviews: {},
            }).some((v) => v.id === segments[1])
          )
            throw new DomainError(404, "Review not found.");
          return patchReview(r, segments[1], input);
        }),
      );
    }
    if (path === "property-definitions" && method === "GET")
      return json((await readRegistry()).propertyDefinitions ?? []);
    if (path === "property-definitions" && method === "POST") {
      if (!principal.owner)
        throw new DomainError(403, "Only the owner can define properties.");
      const input = propertyDefinitionInput.parse(await body(req));
      return json(
        await mutate((r) => {
          const d = { ...input, id: randomUUID(), version: 1 };
          (r.propertyDefinitions ??= []).push(d);
          return d;
        }),
        201,
      );
    }
    if (
      segments[0] === "property-definitions" &&
      segments.length === 2 &&
      ["PATCH", "DELETE"].includes(method)
    ) {
      if (!principal.owner)
        throw new DomainError(403, "Only the owner can define properties.");
      const input = await body(req);
      return json(
        await mutate((r) => {
          const d = r.propertyDefinitions?.find((d) => d.id === segments[1]);
          if (!d) throw new DomainError(404, "Property not found.");
          requireVersion(d.version, input.version);
          if (r.projects.some((p) => p.properties?.[d.id] != null))
            throw new DomainError(
              409,
              "Clear existing values before deleting or changing a property definition.",
            );
          if (method === "DELETE") {
            r.propertyDefinitions = r.propertyDefinitions!.filter(
              (v) => v.id !== d.id,
            );
            return { deleted: true };
          }
          Object.assign(d, propertyDefinitionInput.parse(input));
          d.version++;
          return d;
        }),
      );
    }
    if (path === "registry" && method === "GET") {
      const r = await readRegistry();
      return json({
        ...portableExport(visibleRegistry(r, principal)),
        profile:
          principal.owner || principal.memberId
            ? (r.profiles?.[principal.id] ?? {
                displayName:
                  r.members?.find((m) => m.id === principal.memberId)?.name ??
                  "Owner",
                version: 0,
              })
            : undefined,
        github: {
          configured: !!(await githubConfig()),
          installations: r.installations.length,
        },
        tokens: principal.owner
          ? r.tokens.map(({ hash: _, ...t }) => t)
          : undefined,
      });
    }
    if (path === "export" && method === "GET")
      return json(
        portableExport(visibleRegistry(await readRegistry(), principal)),
        200,
        {
          "Content-Disposition": 'attachment; filename="harbor-export.json"',
        },
      );
    if (path === "import" && method === "POST") {
      const input = await body(req);
      return json(await mutate((r) => importPortable(r, input)));
    }
    if (path === "settings" && method === "PATCH") {
      const input = z
        .union([
          z.object({
            portfolioName: z.string().trim().min(1).max(80),
            nameVersion: z.number().int().nonnegative(),
          }),
          z.object({ activityDays: z.number().min(1).max(3650) }),
        ])
        .parse(await body(req));
      return json(
        await mutate((r) => {
          if ("portfolioName" in input) {
            requireVersion(r.settings.nameVersion ?? 0, input.nameVersion);
            r.settings.portfolioName = input.portfolioName;
            r.settings.nameVersion = input.nameVersion + 1;
          } else r.settings.activityDays = input.activityDays;
          return r.settings;
        }),
      );
    }
    if (path === "tokens") {
      if (method === "GET")
        return json(
          (await readRegistry()).tokens.map(({ hash: _, ...t }) => t),
        );
      if (method === "POST") {
        const input = z
          .object({
            name: z.string().trim().min(1).max(200),
            scope: z.enum(["read", "write"]),
            projectIds: z.array(z.string()).max(200).optional(),
          })
          .parse(await body(req));
        const token = "hbr_" + newSecret();
        const record = {
          ...input,
          id: randomUUID(),
          hash: hash(token),
          createdAt: new Date().toISOString(),
          revokedAt: null,
        };
        await mutate((r) => {
          if (
            record.projectIds?.some(
              (id) => !r.projects.some((p) => p.id === id),
            )
          )
            throw new DomainError(422, "Unknown token project scope.");
          r.tokens.push(record);
        });
        return json(
          { id: record.id, name: record.name, scope: record.scope, token },
          201,
        );
      }
    }
    if (
      segments[0] === "tokens" &&
      segments.length === 2 &&
      method === "DELETE"
    )
      return json(
        await mutate((r) => {
          const t = r.tokens.find((t) => t.id === segments[1]);
          if (!t) throw new DomainError(404, "Token not found.");
          t.revokedAt = new Date().toISOString();
          return { ok: true };
        }),
      );
    if (path === "development-locations") {
      if (method === "GET")
        return json(visibleRegistry(await readRegistry(), principal).locations);
      if (method === "POST") {
        const input = locationInput.parse(await body(req));
        const record = { ...input, id: randomUUID(), version: 1 };
        return json(
          await mutate((r) => {
            r.locations.push(record);
            return record;
          }),
          201,
        );
      }
    }
    if (segments[0] === "development-locations" && segments.length === 2) {
      const input = write ? await body(req) : {};
      return json(
        await mutate((r) => {
          const l = r.locations.find((l) => l.id === segments[1]);
          if (!l) throw new DomainError(404, "Environment not found.");
          requireVersion(l.version, input.version);
          if (method === "PATCH") {
            Object.assign(
              l,
              explicitPatch(locationInput.partial().parse(input), input),
            );
            l.version++;
            return l;
          }
          if (method === "DELETE") {
            if (
              r.projects.some(
                (p) =>
                  p.workingCopies.some((w) => w.locationId === l.id) ||
                  p.sessions.some((s) => s.locationId === l.id),
              )
            )
              throw new DomainError(
                409,
                "Remove references to this location before deleting it.",
              );
            r.locations = r.locations.filter((x) => x.id !== l.id);
            return { ok: true };
          }
          throw new DomainError(405, "Method not allowed.");
        }),
      );
    }
    if (path === "views") {
      if (method === "GET")
        return json(
          visibleRegistry(await readRegistry(), principal).views.map((v) => ({
            ...v,
            layout: v.layout ?? "table",
          })),
        );
      if (method === "POST") {
        const input = viewInput.parse(await body(req));
        const record = { ...input, id: randomUUID(), version: 1 };
        return json(
          await mutate((r) => {
            r.views.push(record);
            return record;
          }),
          201,
        );
      }
    }
    if (segments[0] === "views" && segments.length === 2) {
      const input = await body(req);
      return json(
        await mutate((r) => {
          const v = r.views.find((v) => v.id === segments[1]);
          if (!v) throw new DomainError(404, "Saved view not found.");
          requireVersion(v.version, input.version);
          if (method === "DELETE") {
            r.views = r.views.filter((x) => x.id !== v.id);
            return { ok: true };
          }
          if (method === "PATCH") {
            Object.assign(
              v,
              explicitPatch(viewInput.partial().parse(input), input),
            );
            v.version++;
            return v;
          }
          throw new DomainError(405, "Method not allowed.");
        }),
      );
    }
    if (
      path === "github/repositories" &&
      method === "GET" &&
      principal.projectIds === undefined &&
      url.searchParams.has("cursor")
    )
      return json(
        await grantedPage(
          z.coerce
            .number()
            .int()
            .nonnegative()
            .parse(url.searchParams.get("cursor")),
        ),
      );
    if (path === "github/repositories" && method === "GET")
      return json(
        principal.projectIds === undefined
          ? await grantedRepositories()
          : visibleRegistry(await readRegistry(), principal).projects.flatMap(
              (p) =>
                p.repositories.map((repo) => ({
                  id: repo.githubId,
                  fullName: repo.fullName,
                  url: repo.url,
                  description: "",
                })),
            ),
      );
    if (path === "github/setup" && method === "POST") {
      const input = z
        .object({
          appId: z.string().min(1),
          clientId: z.string().min(1),
          clientSecret: z.string().min(1),
          privateKey: z.string().min(1),
          slug: z.string().min(1),
          ownerId: z.string().regex(/^\d+$/),
        })
        .parse(await body(req));
      if (
        process.env.HARBOR_OWNER_GITHUB_ID &&
        input.ownerId !== process.env.HARBOR_OWNER_GITHUB_ID
      )
        throw new DomainError(
          422,
          "Owner ID must match the configured GitHub owner.",
        );
      await mutate((r) => {
        r.github = encrypt(input);
      });
      return json({ ok: true });
    }
    if (path === "github/manifest" && method === "GET") {
      const state = newSecret();
      const origin = baseUrl(req);
      const manifest = {
        name: `Harbor-${new Date().toISOString().slice(0, 10)}-${state.slice(0, 5)}`,
        url: origin,
        redirect_url: origin + "/api/github/manifest/callback",
        callback_urls: [origin + "/auth/github/callback"],
        setup_url: origin + "/auth/github",
        public: false,
        hook_attributes: { url: origin + "/api/github/webhook", active: true },
        default_permissions: {
          contents: "read",
          issues: "read",
          metadata: "read",
          pull_requests: "read",
          actions: "read",
        },
        default_events: [
          "push",
          "repository",
          "issues",
          "pull_request",
          "workflow_run",
          "installation_repositories",
        ],
        // The setup URL starts our OAuth flow and establishes its state cookie.
        // GitHub's automatic install OAuth redirects without that state.
        request_oauth_on_install: false,
        setup_on_update: true,
      };
      return json(
        {
          manifest,
          state,
          action: `https://github.com/settings/apps/new?state=${state}`,
        },
        200,
        { "Set-Cookie": cookie("harbor_manifest_state", state, 600) },
      );
    }
    if (path === "github/manifest/callback" && method === "GET") {
      const state = url.searchParams.get("state");
      const actual = (req.headers.get("cookie") ?? "").match(
        /(?:^|; )harbor_manifest_state=([^;]+)/,
      )?.[1];
      if (!state || !actual || !sameSecret(actual, state))
        throw new DomainError(
          403,
          "GitHub setup state expired. Start again in Settings.",
        );
      const code = url.searchParams.get("code");
      if (!code)
        throw new DomainError(
          422,
          "GitHub did not return a registration code.",
        );
      const response = await fetch(
        `https://api.github.com/app-manifests/${encodeURIComponent(code)}/conversions`,
        {
          method: "POST",
          headers: { Accept: "application/vnd.github+json" },
          signal: AbortSignal.timeout(20000),
        },
      );
      if (!response.ok)
        throw new DomainError(
          502,
          "GitHub App registration could not be completed.",
        );
      const app = await response.json();
      const ownerId =
        process.env.HARBOR_OWNER_GITHUB_ID ?? String(app.owner.id);
      if (String(app.owner.id) !== ownerId)
        throw new DomainError(
          403,
          "Register the GitHub App using the configured owner account.",
        );
      await mutate((r) => {
        r.github = encrypt({
          appId: String(app.id),
          clientId: app.client_id,
          clientSecret: app.client_secret,
          privateKey: app.pem,
          slug: app.slug,
          webhookSecret: app.webhook_secret,
          ownerId,
        });
      });
      return Response.redirect(
        `https://github.com/apps/${app.slug}/installations/new`,
      );
    }
    if (path === "register/bulk" && method === "POST") {
      const input = z
        .object({
          repositories: z
            .array(
              z
                .string()
                .trim()
                .regex(/^[\w.-]+\/[\w.-]+$/),
            )
            .min(1)
            .max(2000),
        })
        .parse(await body(req));
      const grants = new Map(
        (await grantedRepositories()).map((repo) => [
          repo.fullName.toLowerCase(),
          repo,
        ]),
      );
      const names = [
        ...new Set(input.repositories.map((name) => name.toLowerCase())),
      ];
      // Validate every grant before writing any projects. Resolve the list once per batch.
      const records = names.map((name) => {
        const repo = grants.get(name);
        if (!repo)
          throw new DomainError(
            422,
            `Repository ${name} is no longer in the GitHub App's access grants. Reload the repository picker and try again.`,
          );
        const record = makeProject(
          projectInput.parse({
            name: repo.fullName.split("/")[1],
            description: repo.description ?? "",
            manualIntent: null,
          }),
        );
        record.repositories.push({
          id: randomUUID(),
          githubId: repo.id,
          fullName: repo.fullName,
          url: repo.url,
          role: "",
          installationId: repo.installationId,
          observation: emptyObservation(),
        });
        return record;
      });
      const result = await mutate((r) => {
        const existing = new Map(
          r.projects.flatMap((p) =>
            p.repositories.map((repo) => [repo.githubId, p] as const),
          ),
        );
        const imported: Project[] = [];
        const skipped: Array<{
          repository: string;
          projectId: string;
          projectName: string;
          trashed: boolean;
        }> = [];
        for (const record of records) {
          const repo = record.repositories[0];
          const current = existing.get(repo.githubId);
          if (current) {
            skipped.push({
              repository: repo.fullName,
              projectId: current.id,
              projectName: current.name,
              trashed: !!current.trashedAt,
            });
          } else {
            r.projects.push(record);
            imported.push(record);
            existing.set(repo.githubId, record);
          }
        }
        return { imported, skipped };
      });
      if (result.imported.length)
        schedule?.(async () => {
          await refreshDue();
        });
      return json(result, 200);
    }
    if (path === "register" && method === "POST") {
      const input = await body(req);
      const resolved = await resolveRepository(String(input.repository ?? ""));
      const key = req.headers.get("idempotency-key");
      if (!key || key.length > 200)
        throw new DomainError(428, "Supply an Idempotency-Key header.");
      const fields = projectInput.parse({
        name: input.name ?? resolved.fullName.split("/")[1],
        manualIntent: null,
        appearance: input.appearance,
      });
      const fingerprint = JSON.stringify({
        githubId: resolved.id,
        fields,
        scope:
          input.scope === undefined
            ? undefined
            : repositoryScopeInput.parse(input.scope),
      });
      const scoped = principal.id + ":" + key;
      const record = makeProject(fields);
      const scope =
        input.scope === undefined
          ? undefined
          : repositoryScopeInput.parse(input.scope);
      record.repositories.push({
        scope,
        id: randomUUID(),
        githubId: resolved.id,
        fullName: resolved.fullName,
        url: resolved.url,
        role: "",
        installationId: resolved.installationId,
        observation: emptyObservation(),
      });
      const result = await mutate((r) => {
        const previous = r.idempotency[scoped];
        if (previous) {
          if (previous.input !== fingerprint)
            throw new DomainError(
              409,
              "This retry key was used with different input.",
            );
          const p = r.projects.find((p) => p.id === previous.projectId);
          if (!p)
            throw new DomainError(410, "The original project was purged.");
          return p;
        }
        assertRepositoryAssociation(r, record.id, record.repositories[0]);
        r.projects.push(record);
        r.idempotency[scoped] = {
          input: fingerprint,
          projectId: record.id,
          createdAt: new Date().toISOString(),
        };
        return record;
      });
      schedule?.(async () => {
        await refreshDue();
      });
      return json(result, 201);
    }
    if (path === "capture" && method === "POST") {
      const input = z
        .object({
          name: z.string().trim().min(1).max(300),
          description: z.string().max(10000).default(""),
          url: z
            .union([z.literal(""), z.url().refine((v) => /^https?:/.test(v))])
            .default(""),
        })
        .parse(await body(req));
      const key = req.headers.get("idempotency-key");
      if (!key || key.length > 200)
        throw new DomainError(428, "A capture retry key is required.");
      return json(
        await mutate((r) => {
          const scoped = principal.id + ":" + key,
            previous = r.idempotency[scoped],
            fingerprint = JSON.stringify({ operation: "capture", input });
          if (previous) {
            if (previous.input !== fingerprint)
              throw new DomainError(409, "Capture retry input changed.");
            const p = r.projects.find((p) => p.id === previous.projectId);
            if (!p) throw new DomainError(410, "Captured project was purged.");
            return p;
          }
          const p = makeProject(projectInput.parse(input));
          if (input.url)
            p.resources.push({
              id: randomUUID(),
              name: "Captured link",
              provider: "Custom",
              role: "Reference",
              url: input.url,
              externalId: "",
              pinned: false,
              hidden: false,
            });
          authorizeCreation(r, principal, p.id);
          r.projects.push(p);
          r.idempotency[scoped] = {
            input: fingerprint,
            projectId: p.id,
            createdAt: new Date().toISOString(),
          };
          return p;
        }),
        201,
      );
    }
    if (path === "projects/bulk" && method === "PATCH") {
      const input = z
        .object({
          items: z
            .array(
              z.object({
                id: z.string(),
                version: z.number().int(),
                patch: z.record(z.string(), z.unknown()),
              }),
            )
            .min(1)
            .max(200),
        })
        .parse(await body(req));
      return json(
        await mutate((r) => {
          const result: Array<{
            id: string;
            status: number;
            project?: Project;
            error?: string;
          }> = [];
          for (const item of input.items) {
            try {
              const patch = normalizeFields(
                explicitPatch(
                  projectInput.partial().parse(item.patch),
                  item.patch,
                ),
              );
              assertProjectAccess(principal, item.id);
              const p = project(r, item.id);
              requireVersion(p.version, item.version);
              if (patch.properties) validateProperties(r, patch.properties);
              if (
                Object.hasOwn(patch, "manualIntent") &&
                patch.manualIntent !== p.manualIntent
              )
                p.intentSetAt = new Date().toISOString();
              Object.assign(p, patch);
              p.version++;
              p.updatedAt = new Date().toISOString();
              result.push({ id: p.id, status: 200, project: p });
            } catch (e) {
              if (!(e instanceof DomainError)) throw e;
              result.push({ id: item.id, status: e.status, error: e.message });
            }
          }
          return { results: result };
        }),
      );
    }
    if (path === "projects") {
      if (method === "GET") {
        const r = visibleRegistry(await readRegistry(), principal);
        let filters;
        try {
          filters = z
            .array(filterSchema)
            .parse(JSON.parse(url.searchParams.get("filters") ?? "[]"));
        } catch {
          throw new DomainError(
            422,
            "Filters must be a JSON array of valid filter rules.",
          );
        }
        const limit = Math.min(
          200,
          Math.max(1, Number(url.searchParams.get("limit") ?? 100)),
        );
        const offset = Math.max(0, Number(url.searchParams.get("offset") ?? 0));
        if (!Number.isInteger(limit) || !Number.isInteger(offset))
          throw new DomainError(
            422,
            "Pagination requires integer limit and offset values.",
          );
        const query = viewInput
          .pick({
            search: true,
            sort: true,
            direction: true,
            fuzzy: true,
            filterMode: true,
            scopeLifecycle: true,
          })
          .parse({
            search: url.searchParams.get("search") ?? "",
            fuzzy: url.searchParams.get("fuzzy") === "true",
            filterMode: url.searchParams.get("filterMode") ?? "all",
            scopeLifecycle: url.searchParams.get("scopeLifecycle"),
            sort: url.searchParams.get("sort") ?? "lastWorked",
            direction: url.searchParams.get("direction") ?? "desc",
          });
        const list = queryProjects(
          r,
          {
            ...query,
            filters,
          },
          url.searchParams.get("trash") === "true",
        );
        return json({
          items: list.slice(offset, offset + limit).map((p) => ({
            ...p,
            derived: derived(p, r.settings.activityDays),
          })),
          total: list.length,
          offset,
          limit,
          nextOffset: offset + limit < list.length ? offset + limit : null,
        });
      }
      if (method === "POST") {
        const input = projectInput.parse(await body(req));
        const normalized = normalizeFields(input);
        const key = req.headers.get("idempotency-key");
        if (!key || key.length > 200)
          throw new DomainError(
            428,
            "Supply an Idempotency-Key header (maximum 200 characters).",
          );
        const scoped = principal.id + ":" + key;
        const record = makeProject(normalized);
        const result = await mutate((r) => {
          const previous = r.idempotency[scoped];
          if (previous) {
            if (previous.input !== JSON.stringify(normalized))
              throw new DomainError(
                409,
                "This retry key was already used with different input.",
              );
            const p = r.projects.find((p) => p.id === previous.projectId);
            if (!p)
              throw new DomainError(
                410,
                "The project created by this retry key was purged.",
              );
            assertProjectAccess(principal, p.id);
            return p;
          }
          if (record.properties) validateProperties(r, record.properties);
          authorizeCreation(r, principal, record.id);
          r.projects.push(record);
          r.idempotency[scoped] = {
            input: JSON.stringify(normalized),
            projectId: record.id,
            createdAt: new Date().toISOString(),
          };
          return record;
        });
        return json(result, 201);
      }
    }
    if (segments[0] === "projects" && segments.length >= 2) {
      const id = segments[1],
        child = segments[2],
        childId = segments[3];
      if (segments.length === 2 && method === "GET") {
        const r = await readRegistry(),
          p = project(r, id, url.searchParams.get("trash") === "true");
        return json({ ...p, derived: derived(p, r.settings.activityDays) });
      }
      if (child === "context" && method === "GET") {
        const r = await readRegistry(),
          p = project(r, id);
        return json({
          ...p,
          derived: derived(p, r.settings.activityDays),
          developmentLocations: r.locations.filter(
            (l) =>
              p.workingCopies.some((w) => w.locationId === l.id) ||
              p.sessions.some((s) => s.locationId === l.id),
          ),
          freshness: p.repositories.map((repo) => ({
            repository: repo.fullName,
            ...repo.observation,
          })),
        });
      }
      if (child === "github-summary" && method === "GET")
        return json(await projectGitHubSummary(id));
      if (child === "folder-links" || child === "companion-reports") {
        const input = write ? await body(req) : {};
        if (method === "GET")
          return json(
            project(await readRegistry(), id)[
              child === "folder-links" ? "folderLinks" : "companionReports"
            ] ?? [],
          );
        return json(
          await mutate((r) =>
            versionEdit(r, id, input, (p) => {
              if (child === "companion-reports" && method === "POST") {
                const report = companionReportInput.parse(input);
                const location = r.locations.find(
                  (l) => l.id === report.locationId,
                );
                if (
                  !location ||
                  (location.hostname && location.hostname !== report.host)
                )
                  throw new DomainError(
                    422,
                    "Companion host must match the registered location.",
                  );
                if (
                  !p.workingCopies.some(
                    (w) => w.locationId === report.locationId,
                  )
                )
                  throw new DomainError(
                    422,
                    "Register a working copy on this location first.",
                  );
                const previous = p.companionReports?.find(
                  (v) => v.locationId === report.locationId,
                );
                report.lastSuccessfulScanAt =
                  report.status === "complete"
                    ? report.scannedAt
                    : (previous?.lastSuccessfulScanAt ??
                      (previous?.status === "complete"
                        ? previous.scannedAt
                        : null));
                p.companionReports = [
                  ...(p.companionReports ?? []).filter(
                    (v) => v.locationId !== report.locationId,
                  ),
                  report,
                ];
                return p;
              }
              if (child === "folder-links") {
                const links = (p.folderLinks ??= []);
                if (segments[4] === "scan" && method === "POST") {
                  const link = links.find((l) => l.id === childId);
                  if (!link)
                    throw new DomainError(404, "Folder link not found.");
                  const report = z
                    .object({
                      scannedAt: z.iso.datetime(),
                      status: z.enum([
                        "complete",
                        "incomplete",
                        "failed",
                        "unsupported",
                        "unavailable",
                      ]),
                      gaps: z.array(z.string().max(2000)).max(100),
                    })
                    .parse(input);
                  link.lastSuccessfulScanAt =
                    report.status === "complete"
                      ? report.scannedAt
                      : (link.lastSuccessfulScanAt ??
                        (link.coverage === "complete" ? link.lastScan : null));
                  link.lastScan = report.scannedAt;
                  link.coverage = report.status;
                  link.error =
                    report.status === "complete"
                      ? null
                      : report.gaps.join("; ").slice(0, 2000);
                  return p;
                }
                if (method === "DELETE") {
                  if (!links.some((l) => l.id === childId))
                    throw new DomainError(404, "Folder link not found.");
                  p.folderLinks = links.filter((l) => l.id !== childId);
                  return p;
                }
                if (method === "POST" || method === "PATCH") {
                  const old = childId
                    ? links.find((l) => l.id === childId)
                    : undefined;
                  if (method === "PATCH" && !old)
                    throw new DomainError(404, "Folder link not found.");
                  const fields = folderLinkInput.parse({ ...old, ...input });
                  if (
                    !p.workingCopies.some((w) => w.id === fields.workingCopyId)
                  )
                    throw new DomainError(
                      422,
                      "Choose a working copy in this project.",
                    );
                  if (
                    links.some(
                      (l) =>
                        l !== old &&
                        l.workingCopyId === fields.workingCopyId &&
                        l.provider === fields.provider &&
                        l.providerProfile === fields.providerProfile,
                    )
                  )
                    throw new DomainError(
                      409,
                      "This folder and provider profile are already linked.",
                    );
                  if (old) Object.assign(old, fields);
                  else
                    links.push({
                      ...fields,
                      id: randomUUID(),
                      lastScan: null,
                      coverage: "never",
                      error: null,
                    });
                  return p;
                }
              }
              throw new DomainError(404, "Unsupported companion operation.");
            }),
          ),
        );
      }
      if (child === "finance") {
        if (method === "GET") {
          const p = project(await readRegistry(), id);
          const period =
            url.searchParams.get("period") ??
            new Date().toISOString().slice(0, 7);
          if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period))
            throw new DomainError(422, "Use a YYYY-MM period.");
          return json({
            ...financeOf(p),
            summary: financeSummary(p, period),
            version: p.version,
          });
        }
        if (childId === "import" && method === "POST") {
          const input = z
            .object({
              version: z.number().int().positive(),
              entries: z.array(financeEntryInput).min(1).max(1000),
            })
            .parse(await body(req));
          const key = req.headers.get("idempotency-key");
          if (!key || key.length > 200)
            throw new DomainError(
              428,
              "A finance import retry key is required.",
            );
          return json(
            await mutate((r) => {
              const scoped = principal.id + ":" + key,
                fingerprint = JSON.stringify({
                  operation: "finance/import",
                  projectId: id,
                  input,
                }),
                previous = r.idempotency[scoped];
              if (previous) {
                if (previous.input !== fingerprint || !previous.response)
                  throw new DomainError(409, "Finance retry input changed.");
                return previous.response;
              }
              const p = project(r, id);
              requireVersion(p.version, input.version);
              const finance = (p.finance = financeOf(p));
              let imported = 0,
                updated = 0,
                skipped = 0;
              for (const incoming of input.entries) {
                if (
                  finance.exclusions?.includes(
                    JSON.stringify([incoming.source, incoming.externalId]),
                  )
                ) {
                  skipped++;
                  continue;
                }
                if (!incoming.externalId)
                  throw new DomainError(
                    422,
                    "Imported finance entries need source identities.",
                  );
                const existing = finance.entries.find(
                  (e) =>
                    e.externalId === incoming.externalId &&
                    e.source === incoming.source,
                );
                if (existing) {
                  if (
                    existing.origin !== "provider" ||
                    incoming.origin !== "provider"
                  ) {
                    skipped++;
                    continue;
                  }
                  if (
                    existing.kind === incoming.kind &&
                    existing.currency === incoming.currency &&
                    existing.allocationBps === incoming.allocationBps &&
                    existing.amount === incoming.amount &&
                    existing.estimated === incoming.estimated &&
                    existing.date === incoming.date
                  ) {
                    skipped++;
                    continue;
                  }
                  Object.assign(existing, {
                    kind: incoming.kind,
                    currency: incoming.currency,
                    allocationBps: incoming.allocationBps,
                    amount: incoming.amount,
                    date: incoming.date,
                    estimated: incoming.estimated,
                    observedAt: incoming.observedAt,
                    basis: incoming.basis,
                  });
                  updated++;
                } else {
                  finance.entries.push({ ...incoming, id: randomUUID() });
                  imported++;
                }
              }
              if (imported || updated) {
                p.version++;
                p.updatedAt = new Date().toISOString();
              }
              const result = { imported, updated, skipped, version: p.version };
              r.idempotency[scoped] = {
                input: fingerprint,
                projectId: id,
                createdAt: new Date().toISOString(),
                response: result,
              };
              return result;
            }),
          );
        }
        const input = await body(req);
        return json(
          await mutate((r) =>
            versionEdit(r, id, input, (p) => {
              const finance = (p.finance = financeOf(p));
              if (!childId && method === "PATCH") {
                finance.income = z
                  .enum(["none", "tracked"])
                  .parse(input.income);
                return p;
              }
              if (childId === "coverage" && method === "POST") {
                const c = financeCoverageInput.parse(input);
                finance.coverage = finance.coverage.filter(
                  (v) => v.period !== c.period || v.currency !== c.currency,
                );
                finance.coverage.push(c);
                return p;
              }
              if (childId === "materialize" && method === "POST") {
                materializeRecurring(p, String(input.through ?? ""));
                return p;
              }
              if (childId === "entries" && method === "POST") {
                const entry = financeEntryInput.parse(input);
                if (
                  entry.externalId &&
                  finance.entries.some(
                    (v) =>
                      v.source === entry.source &&
                      v.externalId === entry.externalId,
                  )
                )
                  throw new DomainError(
                    409,
                    "Finance source entry already exists.",
                  );
                finance.entries.push({ ...entry, id: randomUUID() });
                return p;
              }
              if (childId === "recurring" && method === "POST") {
                finance.recurring.push({
                  ...recurringInput.parse(input),
                  id: randomUUID(),
                });
                return p;
              }
              if (
                ["entries", "recurring"].includes(childId) &&
                segments.length === 5
              ) {
                const rows =
                  childId === "entries" ? finance.entries : finance.recurring;
                const entry = rows.find((v) => v.id === segments[4]);
                if (!entry)
                  throw new DomainError(404, "Finance entry not found.");
                if (method === "DELETE") {
                  if (
                    childId === "entries" &&
                    "externalId" in entry &&
                    entry.externalId &&
                    "source" in entry
                  ) {
                    const identity = JSON.stringify([
                      entry.source,
                      entry.externalId,
                    ]);
                    if (!(finance.exclusions ??= []).includes(identity))
                      finance.exclusions.push(identity);
                  }
                  if (childId === "entries")
                    finance.entries = finance.entries.filter(
                      (v) => v.id !== entry.id,
                    );
                  else
                    finance.recurring = finance.recurring.filter(
                      (v) => v.id !== entry.id,
                    );
                  return p;
                }
                if (method === "PATCH") {
                  if (
                    childId === "entries" &&
                    "origin" in entry &&
                    entry.origin === "provider" &&
                    [
                      "amount",
                      "currency",
                      "kind",
                      "allocationBps",
                      "date",
                    ].some((k) => Object.hasOwn(input, k))
                  )
                    entry.origin = "manual";
                  Object.assign(
                    entry,
                    (childId === "entries"
                      ? financeEntryInput
                      : recurringInput
                    ).parse({ ...entry, ...input }),
                  );
                  return p;
                }
              }
              throw new DomainError(404, "Finance action not found.");
            }),
          ),
        );
      }
      if (
        child === "sessions" &&
        childId === "import" &&
        segments.length === 4 &&
        method === "POST"
      ) {
        const key = req.headers.get("idempotency-key");
        if (!key?.trim() || key.length > 200)
          throw new DomainError(
            428,
            "Supply an Idempotency-Key header (maximum 200 characters).",
          );
        const input = sessionImportInput.parse(
          await body(req, sessionImportBytes),
        );
        return json(
          await mutate((r) => importSessions(r, id, principal.id, key, input)),
        );
      }
      const input = write ? await body(req) : {};
      if (segments.length === 2 && method === "PATCH") {
        const patch = normalizeFields(
          explicitPatch(projectInput.partial().parse(input), input),
        );
        const updated = await mutate((r) =>
          versionEdit(r, id, input, (p) => {
            if (patch.properties) validateProperties(r, patch.properties);
            if (
              Object.hasOwn(patch, "manualIntent") &&
              patch.manualIntent !== p.manualIntent
            )
              p.intentSetAt = new Date().toISOString();
            return Object.assign(p, patch);
          }),
        );
        if (patch.downloadSources)
          schedule?.(async () => {
            await refreshProjectDistributions(id);
          });
        return json(updated);
      }
      if (segments.length === 2 && method === "DELETE")
        return json(
          await mutate((r) =>
            versionEdit(r, id, input, (p) => {
              p.trashedAt = new Date().toISOString();
              return p;
            }),
          ),
        );
      if (child === "restore" && method === "POST")
        return json(
          await mutate((r) =>
            versionEdit(
              r,
              id,
              input,
              (p) => {
                p.trashedAt = null;
                return p;
              },
              true,
            ),
          ),
        );
      if (child === "purge" && method === "DELETE")
        return json(
          await mutate((r) => {
            const p = project(r, id, true);
            requireVersion(p.version, input.version);
            if (!p.trashedAt)
              throw new DomainError(
                409,
                "Move the project to Trash before purging it.",
              );
            if (input.confirm !== p.name)
              throw new DomainError(
                422,
                "Confirm purge using the exact project name.",
              );
            r.projects = r.projects.filter((x) => x.id !== id);
            return { ok: true };
          }),
        );
      if (child === "refresh" && method === "POST") {
        const r = await readRegistry(),
          p = project(r, id);
        const [repositories] = await Promise.all([
          Promise.all(p.repositories.map((repo) => refreshRepository(repo.id))),
          refreshProjectDistributions(id),
        ]);
        return json(repositories);
      }
      if (child === "repositories" && method === "GET")
        return json(project(await readRegistry(), id).repositories);
      if (child === "repositories" && method === "POST") {
        const resolved = await resolveRepository(
          String(input.repository ?? ""),
        );
        if (
          principal.memberId &&
          !principal.repositoryIds?.includes(resolved.id)
        )
          throw new DomainError(
            403,
            "This repository is not in the member’s verified GitHub access.",
          );
        const newRepo = {
          scope:
            input.scope === undefined
              ? undefined
              : repositoryScopeInput.parse(input.scope),
          id: randomUUID(),
          githubId: resolved.id,
          fullName: resolved.fullName,
          url: resolved.url,
          installationId: resolved.installationId,
          role: String(input.role ?? "").slice(0, 200),
          observation: emptyObservation(),
        };
        const result = await mutate((r) =>
          versionEdit(r, id, input, (p) => {
            assertRepositoryAssociation(r, p.id, newRepo);
            p.repositories.push(newRepo);
            return p;
          }),
        );
        schedule?.(async () => {
          await refreshDue();
        });
        return json(result, 201);
      }
      if (child === "repositories" && method === "PATCH" && childId) {
        const scope =
          input.scope === null
            ? undefined
            : repositoryScopeInput.parse(input.scope);
        return json(
          await mutate((r) =>
            versionEdit(r, id, input, (p) => {
              const repo = p.repositories.find((v) => v.id === childId);
              if (!repo) throw new DomainError(404, "Repository not found.");
              const without = {
                ...r,
                projects: r.projects.map((v) =>
                  v.id === p.id
                    ? {
                        ...v,
                        repositories: v.repositories.filter(
                          (x) => x.id !== repo.id,
                        ),
                      }
                    : v,
                ),
              };
              assertRepositoryAssociation(without, p.id, { ...repo, scope });
              repo.scope = scope;
              repo.observation = emptyObservation();
              repo.leaseUntil = undefined;
              return p;
            }),
          ),
        );
      }
      if (child === "repositories" && method === "DELETE" && childId)
        return json(
          await mutate((r) =>
            versionEdit(r, id, input, (p) => {
              if (p.workingCopies.some((w) => w.repositoryId === childId))
                throw new DomainError(
                  409,
                  "Remove the repository association from working copies before detaching it.",
                );
              if (!p.repositories.some((x) => x.id === childId))
                throw new DomainError(404, "Repository not found.");
              p.repositories = p.repositories.filter((x) => x.id !== childId);
              return p;
            }),
          ),
        );
      if (child === "resources" && !childId && method === "PATCH") {
        return json(
          await mutate((r) =>
            versionEdit(r, id, input, (p) => {
              const ids = z.array(z.string()).parse(input.ids);
              const byId = new Map(
                p.resources.map((resource) => [resource.id, resource]),
              );
              if (
                ids.length !== byId.size ||
                new Set(ids).size !== ids.length ||
                ids.some((key) => !byId.has(key))
              )
                throw new DomainError(
                  422,
                  "Include each project resource exactly once.",
                );
              p.resources = ids.map((key) => byId.get(key)!);
              return p;
            }),
          ),
        );
      }
      if (["resources", "working-copies", "sessions"].includes(child)) {
        const field =
          child === "working-copies"
            ? "workingCopies"
            : (child as "resources" | "sessions");
        if (method === "GET")
          return json(project(await readRegistry(), id)[field]);
        if (method === "POST" || method === "PATCH" || method === "DELETE")
          return json(
            await mutate((r) =>
              versionEdit(r, id, input, (p) => {
                if (method === "DELETE") {
                  if (child === "resources") {
                    const resource = p.resources.find((v) => v.id === childId);
                    if (resource?.provenance) {
                      const identity =
                        resource.provenance.integrationId +
                        ":" +
                        resource.externalId;
                      (p.resourceExclusions ??= []).push(identity);
                    }
                  }
                  if (child === "sessions") {
                    const session = p.sessions.find((s) => s.id === childId);
                    if (session)
                      for (const link of p.folderLinks ?? [])
                        if (
                          link.provider === session.provider &&
                          link.providerProfile === session.providerProfile &&
                          link.workingCopyId === session.workingCopyId &&
                          !link.excludedReferences.includes(session.reference)
                        )
                          link.excludedReferences.push(session.reference);
                  }
                  const items = p[field] as Array<{ id: string }>;
                  if (!items.some((x) => x.id === childId))
                    throw new DomainError(404, "Reference not found.");
                  if (
                    field === "workingCopies" &&
                    (p.sessions.some((s) => s.workingCopyId === childId) ||
                      p.workingCopies.some((w) => w.parentId === childId) ||
                      p.folderLinks?.some((l) => l.workingCopyId === childId))
                  )
                    throw new DomainError(
                      409,
                      "Remove dependent sessions and worktrees first.",
                    );
                  (p[field] as unknown) = items.filter((x) => x.id !== childId);
                  return p;
                }
                const schema =
                  field === "resources"
                    ? resourceInput
                    : field === "workingCopies"
                      ? copyInput
                      : sessionInput;
                let old: Record<string, unknown> | undefined;
                if (method === "PATCH") {
                  old = (
                    p[field] as unknown as Array<Record<string, unknown>>
                  ).find((x) => x.id === childId);
                  if (!old) throw new DomainError(404, "Reference not found.");
                }
                const record = schema.parse(
                  old ? { ...old, ...input } : input,
                ) as Record<string, unknown>;
                if (field !== "resources") {
                  if (!r.locations.some((l) => l.id === record.locationId))
                    throw new DomainError(
                      422,
                      "Select an existing environment.",
                    );
                  if (
                    record.repositoryId &&
                    !p.repositories.some((x) => x.id === record.repositoryId)
                  )
                    throw new DomainError(
                      422,
                      "Repository must belong to this project.",
                    );
                  if (
                    record.parentId &&
                    !p.workingCopies.some(
                      (x) =>
                        x.id === record.parentId &&
                        x.locationId === record.locationId &&
                        x.kind === "copy",
                    )
                  )
                    throw new DomainError(
                      422,
                      "Parent working copy must belong to this project and location.",
                    );
                  if (
                    record.kind === "worktree" &&
                    !record.parentId &&
                    !record.repositoryId
                  )
                    throw new DomainError(
                      422,
                      "A worktree requires a repository or parent working copy.",
                    );
                  if (
                    record.workingCopyId &&
                    !p.workingCopies.some(
                      (x) =>
                        x.id === record.workingCopyId &&
                        x.locationId === record.locationId,
                    )
                  )
                    throw new DomainError(
                      422,
                      "Working copy must belong to this project and location.",
                    );
                }
                if (old && child === "resources") {
                  const provenance = (old as Project["resources"][number])
                    .provenance;
                  if (provenance) provenance.ownerEdited = true;
                }
                if (old) Object.assign(old, record);
                else
                  (p[field] as unknown as Array<Record<string, unknown>>).push({
                    ...record,
                    id: randomUUID(),
                    createdAt: new Date().toISOString(),
                  });
                return p;
              }),
            ),
            method === "POST" ? 201 : 200,
          );
      }
    }
    throw new DomainError(404, "API route not found.");
  } catch (error) {
    if (error instanceof z.ZodError)
      return json({ error: "Validation failed.", details: error.issues }, 422);
    if (error instanceof DomainError)
      return json(
        { error: error.message, details: error.details },
        error.status,
      );
    console.error("Harbor API:", error);
    return json(
      {
        error:
          "The server could not complete this request. Registry data was preserved.",
      },
      500,
    );
  }
}
