import { z } from "zod";
import { DomainError, requireVersion } from "./errors";
import { decrypt } from "./auth";
import { mutate, readRegistry } from "./store";
export const integrationInput = z.object({
  name: z.string().trim().min(1).max(100),
  provider: z.enum(["Vercel", "Neon", "Supabase", "Cloudflare Pages"]),
  accountId: z
    .string()
    .regex(/^[a-zA-Z0-9_-]*$/)
    .max(100)
    .default(""),
  accountSlug: z
    .string()
    .regex(/^[a-zA-Z0-9_-]*$/)
    .max(100)
    .default(""),
  mapping: z.record(z.string().max(200), z.string().max(200)).default({}),
});
export type Destination = {
  externalId: string;
  name: string;
  url: string;
  status: string;
};
export type Integration = z.infer<typeof integrationInput> & {
  id: string;
  version: number;
  credential: string;
  lastSync: string | null;
  lastAttempt?: string;
  status: "never" | "ok" | "incomplete" | "failed";
  error: string | null;
  destinations: Destination[];
};
export function publicIntegration({ credential, ...item }: Integration) {
  return item;
}
export async function discoverDestinations(
  integration: Integration,
  request: typeof fetch = fetch,
  budgetMs = 90000,
) {
  const token = decrypt<{ token: string }>(integration.credential).token;
  const destinations: Destination[] = [];
  let cursor: string | null = null,
    incomplete = false;
  const seen = new Set<string>();
  const deadline = Date.now() + budgetMs;
  for (let page = 1; page <= 50; page++) {
    if (Date.now() >= deadline) {
      incomplete = true;
      break;
    }
    const url =
      integration.provider === "Vercel"
        ? new URL("https://api.vercel.com/v9/projects")
        : integration.provider === "Neon"
          ? new URL("https://console.neon.tech/api/v2/projects")
          : integration.provider === "Supabase"
            ? new URL("https://api.supabase.com/v1/projects")
            : new URL(
                `https://api.cloudflare.com/client/v4/accounts/${integration.accountId}/pages/projects`,
              );
    if (integration.provider === "Cloudflare Pages" && !integration.accountId)
      throw new DomainError(422, "Cloudflare account ID is required.");
    if (integration.provider === "Vercel") {
      url.searchParams.set("limit", "100");
      if (integration.accountId)
        url.searchParams.set("teamId", integration.accountId);
      if (cursor) url.searchParams.set("until", cursor);
    }
    if (integration.provider === "Neon") {
      url.searchParams.set("limit", "100");
      if (integration.accountId)
        url.searchParams.set("org_id", integration.accountId);
      if (cursor) url.searchParams.set("cursor", cursor);
    }
    if (integration.provider === "Cloudflare Pages") {
      url.searchParams.set("per_page", "100");
      url.searchParams.set("page", String(page));
    }
    const response = await request(url, {
      headers: { Authorization: "Bearer " + token },
      redirect: "error",
      signal: AbortSignal.timeout(
        Math.max(1, Math.min(30000, deadline - Date.now())),
      ),
    });
    if (!response.ok)
      throw new DomainError(
        response.status === 401 || response.status === 403 ? 403 : 502,
        `${integration.provider} discovery failed (HTTP ${response.status}). Previous destinations were retained.`,
      );
    const data = await response.json();
    const items =
      integration.provider === "Cloudflare Pages"
        ? data.result
        : Array.isArray(data)
          ? data
          : data.projects;
    if (
      !Array.isArray(items) ||
      (integration.provider === "Cloudflare Pages" && data.success !== true)
    )
      throw new DomainError(
        502,
        "Provider returned an unsupported destination response.",
      );
    for (const item of items) {
      const externalId = String(
        integration.provider === "Cloudflare Pages"
          ? item.name
          : (item.id ?? item.ref ?? ""),
      );
      if (!externalId || externalId.length > 200) continue;
      const name = String(item.name ?? externalId).slice(0, 200);
      const dashboard =
        integration.provider === "Vercel"
          ? integration.accountSlug
            ? `https://vercel.com/${encodeURIComponent(integration.accountSlug)}/${encodeURIComponent(name)}`
            : "https://vercel.com/dashboard"
          : integration.provider === "Neon"
            ? `https://console.neon.tech/app/projects/${encodeURIComponent(externalId)}`
            : integration.provider === "Supabase"
              ? `https://supabase.com/dashboard/project/${encodeURIComponent(item.ref ?? externalId)}`
              : `https://dash.cloudflare.com/${encodeURIComponent(integration.accountId)}/pages/view/${encodeURIComponent(externalId)}`;
      if (!destinations.some((d) => d.externalId === externalId))
        destinations.push({
          externalId,
          name,
          url: dashboard,
          status: String(
            item.status ??
              item.targets?.production?.readyState ??
              item.canonical_deployment?.latest_stage?.status ??
              "Unknown",
          ).slice(0, 100),
        });
    }
    if (integration.provider === "Supabase") break;
    if (integration.provider === "Neon" && data.unavailable?.length)
      incomplete = true;
    const next =
      integration.provider === "Vercel"
        ? data.pagination?.next
        : integration.provider === "Neon"
          ? data.pagination?.cursor
          : page < (data.result_info?.total_pages ?? page)
            ? String(page + 1)
            : null;
    if (next === null || next === undefined) {
      if (items.length >= 100 && Array.isArray(data)) incomplete = true;
      break;
    }
    if (seen.has(String(next))) {
      incomplete = true;
      break;
    }
    seen.add(String(next));
    cursor = String(next);
    if (page === 50) incomplete = true;
  }
  return {
    destinations,
    status: incomplete ? ("incomplete" as const) : ("ok" as const),
  };
}
export async function syncIntegration(
  id: string,
  version: number,
  budgetMs = 90000,
) {
  const registry = await readRegistry(),
    integration = registry.integrations?.find((v) => v.id === id);
  if (!integration) throw new DomainError(404, "Integration not found.");
  requireVersion(integration.version, version);
  try {
    const result = await discoverDestinations(integration, fetch, budgetMs);
    return await mutate((r) => {
      const current = r.integrations?.find((v) => v.id === id);
      if (!current) throw new DomainError(404, "Integration was removed.");
      requireVersion(current.version, version);
      current.destinations = result.destinations;
      current.status = result.status;
      current.lastSync = new Date().toISOString();
      current.lastAttempt = current.lastSync;
      current.error = null;
      current.version++;
      for (const project of r.projects) {
        if (project.trashedAt) continue;
        let changed = false;
        for (const resource of project.resources.filter(
          (v) => v.provenance?.integrationId === id,
        )) {
          const destination = result.destinations.find(
            (d) => d.externalId === resource.externalId,
          );
          const unmapped = current.mapping[resource.externalId] !== project.id;
          if (unmapped || (!destination && result.status === "ok")) {
            resource.provenance!.status = unmapped ? "Unmapped" : "Unavailable";
            resource.provenance!.observedAt = current.lastSync;
            changed = true;
          }
        }
        for (const destination of result.destinations) {
          if (
            current.mapping[destination.externalId] !== project.id ||
            project.resourceExclusions?.includes(
              id + ":" + destination.externalId,
            )
          )
            continue;
          const existing = project.resources.find(
            (v) =>
              v.provenance?.integrationId === id &&
              v.externalId === destination.externalId,
          );
          if (existing) {
            existing.provenance!.observedAt = current.lastSync;
            existing.provenance!.status = destination.status;
            if (!existing.provenance!.ownerEdited) {
              existing.name = destination.name;
              existing.url = destination.url;
            }
            changed = true;
          } else if (
            !project.resources.some(
              (v) =>
                v.provider === current.provider &&
                (v.externalId === destination.externalId ||
                  v.url === destination.url),
            )
          ) {
            project.resources.push({
              id: crypto.randomUUID(),
              externalId: destination.externalId,
              name: destination.name,
              url: destination.url,
              provider: current.provider,
              role: "Dashboard",
              pinned: false,
              hidden: false,
              provenance: {
                integrationId: id,
                observedAt: current.lastSync,
                status: destination.status,
                ownerEdited: false,
              },
            });
            changed = true;
          }
        }
        if (changed) {
          project.version++;
          project.updatedAt = current.lastSync;
        }
      }
      return publicIntegration(current);
    });
  } catch (error) {
    if (error instanceof DomainError && error.status === 409) throw error;
    await mutate((r) => {
      const current = r.integrations?.find((v) => v.id === id);
      if (current && current.version === version) {
        current.status = "failed";
        current.lastAttempt = new Date().toISOString();
        current.error =
          error instanceof DomainError
            ? error.message
            : "Provider discovery is unavailable. Previous destinations were retained.";
        current.version++;
      }
    });
    throw error instanceof DomainError
      ? error
      : new DomainError(
          502,
          "Provider discovery is unavailable. Previous destinations were retained.",
        );
  }
}

export async function syncDueIntegrations() {
  const r = await readRegistry(),
    deadline = Date.now() + 80000;
  const due = (r.integrations ?? [])
      .filter(
        (i) =>
          !i.lastAttempt || Date.now() - Date.parse(i.lastAttempt) > 3600000,
      )
      .sort((a, b) => (a.lastAttempt ?? "").localeCompare(b.lastAttempt ?? ""))
      .slice(0, 4),
    results = [];
  for (const i of due) {
    if (Date.now() >= deadline) break;
    try {
      const result = await syncIntegration(
        i.id,
        i.version,
        Math.max(1, deadline - Date.now()),
      );
      results.push({ id: i.id, status: result.status });
    } catch {
      results.push({ id: i.id, status: "failed" });
    }
  }
  return results;
}
