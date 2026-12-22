import { collectDownloads } from "./downloads";
import { SignJWT, importPKCS8 } from "jose";
import { githubConfig } from "./auth";
import { repositoryPaths } from "./repository-scope";
import { mutate, readRegistry } from "./store";
import {
  DomainError,
  emptyObservation,
  type GitHubConfig,
  type Observation,
} from "./domain";
const API = "https://api.github.com";
type GitCommit = {
  sha: string;
  html_url: string;
  author: { login: string; type: string } | null;
  commit: {
    author: { name: string; email: string };
    committer: { date: string; name: string; email: string };
  };
};
const pending = new Map<string, Promise<unknown>>();
export async function githubRequest<T>(
  path: string,
  token: string,
  init: RequestInit = {},
): Promise<T> {
  const response = await fetch(API + path, {
    ...init,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "Harbor-v2-beta2",
      ...init.headers,
    },
    signal: AbortSignal.timeout(20000),
    cache: "no-store",
  });
  if (!response.ok) {
    const retry = response.headers.get("retry-after");
    const reset = response.headers.get("x-ratelimit-reset");
    const error = new DomainError(
      response.status === 404 ? 422 : 502,
      response.status === 404
        ? "Repository access is unavailable. Check selected repository access and organization approval."
        : response.status === 403 || response.status === 429
          ? "GitHub refused or rate-limited this request. Last successful observations are retained."
          : `GitHub returned ${response.status}.`,
      {
        retryAt: retry
          ? new Date(Date.now() + Number(retry) * 1000).toISOString()
          : reset
            ? new Date(Number(reset) * 1000).toISOString()
            : undefined,
      },
    );
    throw error;
  }
  return response.json() as Promise<T>;
}
async function appToken(config: GitHubConfig) {
  const pem = config.privateKey.includes("BEGIN RSA PRIVATE KEY")
    ? await import("node:crypto").then((c) =>
        c
          .createPrivateKey(config.privateKey)
          .export({ type: "pkcs8", format: "pem" })
          .toString(),
      )
    : config.privateKey;
  return new SignJWT({})
    .setProtectedHeader({ alg: "RS256" })
    .setIssuer(config.appId)
    .setIssuedAt(Math.floor(Date.now() / 1000) - 60)
    .setExpirationTime("9m")
    .sign(await importPKCS8(pem, "RS256"));
}
async function installationToken(id: number, includeOptionalGrants = false) {
  const registry = await readRegistry();
  if (!registry.installations.includes(id))
    throw new DomainError(
      422,
      "This installation is no longer authorized. Sign in with GitHub to update selected repository grants.",
    );
  const c = await githubConfig();
  if (!c) throw new DomainError(422, "Connect a GitHub App in Settings first.");
  const token = await appToken(c);
  return (
    await githubRequest<{ token: string }>(
      `/app/installations/${id}/access_tokens`,
      token,
      {
        method: "POST",
        body: JSON.stringify(
          includeOptionalGrants
            ? {}
            : {
                permissions: {
                  contents: "read",
                  issues: "read",
                  metadata: "read",
                },
              },
        ),
      },
    )
  ).token;
}
async function repositoryPage(id: number, page: number, token: string) {
  const response = await githubRequest<{
    total_count?: number;
    repositories: Array<{
      id: number;
      full_name: string;
      html_url: string;
      description: string | null;
    }>;
  }>(`/installation/repositories?per_page=100&page=${page}`, token);
  return {
    items: response.repositories.map((repo) => ({
      id: repo.id,
      fullName: repo.full_name,
      url: repo.html_url,
      description: repo.description,
      installationId: id,
    })),
    more:
      response.total_count === undefined
        ? response.repositories.length === 100
        : page * 100 < response.total_count,
  };
}
export async function grantedPage(cursor: number) {
  const { installations } = await readRegistry();
  const index = Math.floor(cursor / 20),
    page = (cursor % 20) + 1;
  const id = installations[index];
  if (id === undefined) return { items: [], next: null };
  const { items, more } = await repositoryPage(
    id,
    page,
    await installationToken(id),
  );
  if (more && page === 20)
    throw new DomainError(
      422,
      "More than 2,000 granted repositories. Narrow the GitHub App grant.",
    );
  return {
    items,
    next: more
      ? cursor + 1
      : index + 1 < installations.length
        ? (index + 1) * 20
        : null,
  };
}
export async function grantedRepositories() {
  const { installations } = await readRegistry();
  const result = [];
  for (const id of installations) {
    const token = await installationToken(id);
    for (let page = 1; page <= 20; page++) {
      const { items, more } = await repositoryPage(id, page, token);
      result.push(...items);
      if (!more) break;
    }
  }
  return result;
}
export async function resolveRepository(input: string) {
  const cleaned = input
    .trim()
    .replace(/^https:\/\/github\.com\//, "")
    .replace(/\.git$/, "")
    .replace(/\/$/, "");
  if (!/^[\w.-]+\/[\w.-]+$/.test(cleaned))
    throw new DomainError(
      422,
      "Enter a GitHub owner/repository or repository URL.",
    );
  const repos = await grantedRepositories();
  const repo = repos.find(
    (r) => r.fullName.toLowerCase() === cleaned.toLowerCase(),
  );
  if (!repo)
    throw new DomainError(
      422,
      "This repository is not in the GitHub App’s selected access grants. Install or update repository access, then sign in with GitHub again.",
    );
  return repo;
}
export function botAttribution(c: GitCommit) {
  const bot =
    c.author?.type === "Bot" ||
    /\[bot\]$/i.test(c.author?.login ?? "") ||
    /\[bot\]|(^|\+)dependabot|github-actions|renovate-bot/i.test(
      c.commit.author.email,
    ) ||
    /\[bot\]$/i.test(c.commit.author.name);
  return { bot, uncertain: !c.author && !bot };
}
async function observe(repositoryId: string) {
  const registry = await readRegistry();
  const project = registry.projects.find((p) =>
    p.repositories.some((r) => r.id === repositoryId),
  );
  const repo = project?.repositories.find((r) => r.id === repositoryId);
  if (!repo) throw new DomainError(404, "Repository not found.");
  const existing = repo.observation;
  if (existing.retryAt && Date.parse(existing.retryAt) > Date.now())
    return existing;
  const claimed = await mutate((r) => {
    const repository = r.projects
      .flatMap((p) => p.repositories)
      .find((x) => x.id === repositoryId);
    if (!repository) throw new DomainError(404, "Repository not found.");
    if (repository.leaseUntil && Date.parse(repository.leaseUntil) > Date.now())
      return false;
    repository.leaseUntil = new Date(Date.now() + 240000).toISOString();
    repository.observation.status = "refreshing";
    repository.refreshQueued = false;
    return true;
  });
  if (!claimed) return { ...existing, status: "refreshing" };
  let downloadsAttempted = false;
  try {
    const token = await installationToken(repo.installationId!);
    const info = await githubRequest<{
      full_name: string;
      html_url: string;
      archived: boolean;
    }>(`/repositories/${repo.githubId}`, token);
    const name = info.full_name;
    const downloads = await collectDownloads(
      <T>(path: string) => githubRequest<T>(`/repos/${name}${path}`, token),
      repo.downloads,
    );
    await mutate((r) => {
      const current = r.projects
        .flatMap((p) => p.repositories)
        .find((x) => x.id === repositoryId);
      if (current) current.downloads = downloads;
    });
    downloadsAttempted = true;
    // Query repository connections directly: REST search has a separate, much
    // smaller rate limit that a multi-repository import exhausts almost at once.
    const [owner, repositoryName] = name.split("/");
    const [issues, languages] = await Promise.all([
      githubRequest<{
        data?: {
          repository: {
            open: { totalCount: number };
            closed: { totalCount: number };
          } | null;
        };
        errors?: Array<{ message: string }>;
      }>("/graphql", token, {
        method: "POST",
        body: JSON.stringify({
          query: `query RepositoryIssues($owner: String!, $name: String!) {
            repository(owner: $owner, name: $name) {
              open: issues(first: 1, states: [OPEN]) { totalCount }
              closed: issues(first: 1, states: [CLOSED]) { totalCount }
            }
          }`,
          variables: { owner, name: repositoryName },
        }),
      }),
      githubRequest<Record<string, number>>(`/repos/${name}/languages`, token),
    ]);
    const counts = issues.data?.repository;
    if (
      issues.errors?.length ||
      !counts ||
      !Number.isInteger(counts.open?.totalCount) ||
      counts.open.totalCount < 0 ||
      !Number.isInteger(counts.closed?.totalCount) ||
      counts.closed.totalCount < 0
    )
      throw new DomainError(
        502,
        "GitHub issue counts are unavailable. Last complete observations are retained.",
      );
    let latest: GitCommit | null = null,
      partial = false,
      uncertain = false;
    const deadline = Date.now() + 100000;
    for (let branchPage = 1; branchPage <= 5; branchPage++) {
      const branches = await githubRequest<Array<{ name: string }>>(
        `/repos/${name}/branches?per_page=100&page=${branchPage}`,
        token,
      );
      for (const branch of branches) {
        if (Date.now() > deadline) {
          partial = true;
          break;
        }
        for (const scopePath of repositoryPaths(repo)) {
          for (let commitPage = 1; commitPage <= 10; commitPage++) {
            const commits = await githubRequest<GitCommit[]>(
              `/repos/${name}/commits?sha=${encodeURIComponent(branch.name)}&per_page=100&page=${commitPage}${scopePath ? "&path=" + encodeURIComponent(scopePath) : ""}`,
              token,
            );
            for (const c of commits) {
              const attribution = botAttribution(c);
              if (!attribution.bot) {
                uncertain ||= attribution.uncertain;
                if (
                  !latest ||
                  Date.parse(c.commit.committer.date) >
                    Date.parse(latest.commit.committer.date)
                )
                  latest = c;
              }
            }
            if (commits.length < 100) break;
            if (commitPage === 10 || Date.now() > deadline) {
              partial = true;
              break;
            }
          }
        }
      }
      if (branches.length < 100) break;
      if (branchPage === 5 || Date.now() > deadline) {
        partial = true;
        break;
      }
    }
    const observation: Observation = {
      observedAt: new Date().toISOString(),
      status: "ok",
      archived: info.archived,
      open: counts.open.totalCount,
      closed: counts.closed.totalCount,
      lastCommit: latest?.commit.committer.date ?? null,
      commitUrl: latest?.html_url ?? null,
      commitSha: latest?.sha ?? null,
      languages: Object.keys(languages),
      partial,
      uncertainAttribution: uncertain,
    };
    // A truncated scan must never discard a later already-observed eligible commit.
    if (
      partial &&
      existing.lastCommit &&
      (!observation.lastCommit || existing.lastCommit > observation.lastCommit)
    ) {
      observation.lastCommit = existing.lastCommit;
      observation.commitUrl = existing.commitUrl;
      observation.commitSha = existing.commitSha;
    }
    await mutate((r) => {
      const current = r.projects
        .flatMap((p) => p.repositories)
        .find((x) => x.id === repositoryId);
      if (
        current &&
        JSON.stringify(current.scope) === JSON.stringify(repo.scope)
      ) {
        current.fullName = name;
        current.url = info.html_url;
        if (
          current.observation.archived === true &&
          observation.archived === false
        )
          current.unarchivedAt =
            observation.observedAt ?? new Date().toISOString();
        current.observation = observation;
        delete current.leaseUntil;
      }
    });
    return observation;
  } catch (error) {
    const e = error as DomainError;
    await mutate((r) => {
      const current = r.projects
        .flatMap((p) => p.repositories)
        .find((x) => x.id === repositoryId);
      if (
        current &&
        JSON.stringify(current.scope) === JSON.stringify(repo.scope)
      ) {
        if (!downloadsAttempted)
          current.downloads = {
            observedAt: null,
            partial: false,
            latestId: null,
            releases: [],
            history: [],
            ...current.downloads,
            status: "failed",
            error: e.message,
          };
        current.observation = {
          ...existing,
          status: "failed",
          error: e.message,
          retryAt: (e.details as { retryAt?: string })?.retryAt,
        };
        delete current.leaseUntil;
      }
    });
    return { ...existing, status: "failed", error: e.message };
  }
}
export function refreshRepository(id: string) {
  const current = pending.get(id);
  if (current) return current;
  const work = observe(id).finally(() => pending.delete(id));
  pending.set(id, work);
  return work;
}
export async function refreshDue() {
  const r = await readRegistry();
  const due = r.projects
    .filter((p) => !p.trashedAt)
    .flatMap((p) => p.repositories)
    .filter(
      (repo) =>
        repo.refreshQueued ||
        !repo.observation.observedAt ||
        Date.now() - Date.parse(repo.observation.observedAt) > 900000,
    )
    .sort((a, b) =>
      (a.observation.observedAt ?? "").localeCompare(
        b.observation.observedAt ?? "",
      ),
    );
  const deadline = Date.now() + 190000;
  const results: Array<{ id: string; result: unknown }> = [];
  let index = 0;
  await Promise.all(
    Array.from({ length: Math.min(4, due.length) }, async () => {
      while (index < due.length && Date.now() < deadline) {
        const repo = due[index++];
        results.push({ id: repo.id, result: await refreshRepository(repo.id) });
      }
    }),
  );
  return results;
}
export const newRepositoryObservation = emptyObservation;

export async function projectGitHubSummary(projectId: string) {
  const registry = await readRegistry(),
    project = registry.projects.find((p) => p.id === projectId && !p.trashedAt);
  if (!project) throw new DomainError(404, "Project not found.");
  const result = [];
  for (const repo of project.repositories) {
    const errors: string[] = [];
    let pullRequests: { count: number; partial: boolean } | undefined,
      release:
        { name: string; url: string; publishedAt: string } | null | undefined,
      runs:
        | {
            id: number;
            name: string;
            url: string;
            status: string;
            conclusion: string | null;
          }[]
        | undefined;
    try {
      const token = await installationToken(repo.installationId!, true);
      const settled = await Promise.allSettled([
        githubRequest<{ number: number }[]>(
          `/repos/${repo.fullName}/pulls?state=open&per_page=100`,
          token,
        ),
        githubRequest<
          {
            name: string;
            tag_name: string;
            html_url: string;
            published_at: string;
            draft: boolean;
            prerelease: boolean;
          }[]
        >(`/repos/${repo.fullName}/releases?per_page=20`, token),
        githubRequest<{
          workflow_runs: {
            id: number;
            name: string;
            html_url: string;
            status: string;
            conclusion: string | null;
          }[];
        }>(`/repos/${repo.fullName}/actions/runs?per_page=5`, token),
      ]);
      if (settled[0].status === "fulfilled" && Array.isArray(settled[0].value))
        pullRequests = {
          count: settled[0].value.length,
          partial: settled[0].value.length === 100,
        };
      else
        errors.push(
          "Pull requests unavailable. Check the App's pull-request read permission.",
        );
      if (
        settled[1].status === "fulfilled" &&
        Array.isArray(settled[1].value)
      ) {
        const latest = settled[1].value.find((r) => !r.draft && !r.prerelease);
        release = latest
          ? {
              name: latest.name || latest.tag_name,
              url: latest.html_url,
              publishedAt: latest.published_at,
            }
          : null;
      } else errors.push("Release coverage unavailable.");
      if (
        settled[2].status === "fulfilled" &&
        Array.isArray(settled[2].value.workflow_runs)
      )
        runs = settled[2].value.workflow_runs.map((r) => ({
          id: r.id,
          name: r.name,
          url: r.html_url,
          status: r.status,
          conclusion: r.conclusion,
        }));
      else
        errors.push("CI unavailable. Check the App's Actions read permission.");
    } catch {
      errors.push(
        "Repository access unavailable; no new summary was observed.",
      );
    }
    result.push({
      repository: repo.fullName,
      url: repo.url,
      observedAt: new Date().toISOString(),
      pullRequests,
      release,
      runs,
      errors,
    });
  }
  return result;
}
