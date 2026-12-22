import { randomUUID } from "node:crypto";
import { z } from "zod";
import { encrypt, decrypt, hash } from "./auth";
import { DomainError } from "./domain";
import { readRegistry, mutate, saveUpdateBackup } from "./store";
import { installedVersion, installedCommit } from "./version";
import {
  compareVersions,
  releaseManifest,
  updateActive,
  updateConfigInput,
  releaseVersion,
  type UpdateConfig,
  type UpdateRelease,
  type UpdateStatus,
  type UpdateJob,
} from "./update-contract";

const now = () => new Date().toISOString();
class ProviderError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
async function request(url: string, init: RequestInit = {}) {
  try {
    return await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(15000),
      cache: "no-store",
    });
  } catch {
    throw new ProviderError(
      0,
      "The update service did not respond. Check its status and try again.",
    );
  }
}
async function jsonResponse(
  response: Response,
  limit = 5_000_000,
): Promise<any> {
  if (!response.ok)
    throw new ProviderError(
      response.status,
      `The update service returned HTTP ${response.status}. Check its access settings.`,
    );
  const reader = response.body?.getReader();
  if (!reader)
    throw new ProviderError(
      502,
      "The update service returned an empty response.",
    );
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) throw new Error();
      chunks.push(value);
    }
  } catch {
    await reader.cancel();
    throw new ProviderError(
      502,
      "The update response was invalid or too large.",
    );
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new ProviderError(502, "The update service returned invalid JSON.");
  }
}
function defaults(): UpdateConfig {
  return {
    version: 0,
    provider: "none",
    repository: "kriss-spy/harbor",
    channel: installedVersion.split("+")[0].includes("-")
      ? "preview"
      : "stable",
    projectId: "",
    teamId: "",
    updaterUrl: "http://127.0.0.1:3211",
  };
}
export async function updateConfiguration(): Promise<UpdateConfig> {
  const stored = (await readRegistry()).updateConfig;
  const c: UpdateConfig = stored ? decrypt(stored) : defaults();
  return resolvedCredentials(c);
}
function resolvedCredentials(c: UpdateConfig): UpdateConfig {
  return {
    ...c,
    releaseToken: c.releaseToken || process.env.HARBOR_RELEASE_TOKEN,
    vercelToken: c.vercelToken || process.env.HARBOR_UPDATE_VERCEL_TOKEN,
    bypassToken: c.bypassToken || process.env.HARBOR_UPDATE_BYPASS_TOKEN,
    updaterToken: c.updaterToken || process.env.HARBOR_UPDATER_TOKEN,
  };
}
function helperOrigin(c: UpdateConfig) {
  let url: URL;
  try {
    url = new URL(c.updaterUrl);
  } catch {
    throw new DomainError(422, "Enter a valid loopback updater address.");
  }
  if (
    url.protocol !== "http:" ||
    !["127.0.0.1", "[::1]"].includes(url.hostname) ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  )
    throw new DomainError(
      422,
      "The self-hosted updater must use a loopback HTTP address, such as http://127.0.0.1:3211.",
    );
  return url.origin;
}
function connectionKey(c: UpdateConfig) {
  return hash(
    JSON.stringify([
      c.version,
      c.provider,
      c.repository,
      c.channel,
      c.projectId,
      c.teamId,
      c.updaterUrl,
      c.releaseToken ?? "",
      c.vercelToken ?? "",
      c.bypassToken ?? "",
      c.updaterToken ?? "",
    ]),
  );
}
function setup(c: UpdateConfig) {
  if (c.provider === "none")
    return "Choose your hosting provider to enable updates.";
  if (c.provider === "self-hosted") {
    if (
      process.env.DATABASE_URL ||
      process.env.LIBSQL_URL ||
      process.env.VERCEL
    )
      return "The self-hosted updater currently supports local SQLite installations only.";
    if (!c.updaterToken)
      return "Connect the self-hosted updater service to enable updates.";
    return "";
  }
  if (!c.vercelToken || !c.projectId)
    return "Connect your Vercel project and token to enable updates.";
  try {
    const u = new URL(process.env.HARBOR_BASE_URL ?? "");
    if (
      u.protocol !== "https:" ||
      u.username ||
      u.password ||
      u.search ||
      u.hash ||
      u.pathname !== "/"
    )
      throw Error();
  } catch {
    return "Set HARBOR_BASE_URL to this installation's canonical HTTPS address.";
  }
  return "";
}
export async function updateStatus(): Promise<UpdateStatus> {
  const c = await updateConfiguration(),
    state = (await readRegistry()).updateState;
  const {
    releaseToken,
    vercelToken,
    bypassToken,
    updaterToken,
    ...publicValues
  } = c;
  return {
    installedVersion,
    canRollback:
      state?.job?.phase === "complete" &&
      state.job.provider === "vercel" &&
      c.provider === "vercel" &&
      state.job.connectionKey === connectionKey(c),
    config: {
      ...publicValues,
      releaseTokenConfigured: !!releaseToken,
      vercelTokenConfigured: !!vercelToken,
      bypassTokenConfigured: !!bypassToken,
      updaterTokenConfigured: !!updaterToken,
    },
    checkedAt: state?.checkedAt ?? null,
    release:
      state?.release &&
      compareVersions(state.release.version, installedVersion) > 0
        ? state.release
        : null,
    job: state?.job
      ? {
          ...state.job,
          lease: undefined,
          leaseUntil: undefined,
          connectionKey: undefined,
        }
      : null,
    checkError: state?.checkError ?? null,
    ready: !setup(c),
    setupMessage: setup(c),
  };
}
export async function configureUpdates(input: unknown) {
  const parsed = updateConfigInput.parse(input);
  helperOrigin(parsed);
  const existing = await updateConfiguration();
  for (const key of [
    "releaseToken",
    "vercelToken",
    "bypassToken",
    "updaterToken",
  ] as const)
    if (!parsed[key]) parsed[key] = existing[key];
  const encrypted = encrypt({ ...parsed, version: parsed.version + 1 });
  await mutate((r) => {
    if (updateActive(r.updateState?.job))
      throw new DomainError(
        409,
        "Finish the current update before changing its connection.",
      );
    const current: UpdateConfig = r.updateConfig
      ? decrypt(r.updateConfig)
      : defaults();
    if (current.version !== parsed.version)
      throw new DomainError(
        409,
        "Update settings changed. Reload before saving.",
      );
    r.installationId ??= randomUUID();
    r.updateConfig = encrypted;
    r.updateState = { job: r.updateState?.job };
  });
  return updateStatus();
}
async function github(c: UpdateConfig, path: string, asset = false) {
  const response = await request(
    `https://api.github.com/repos/${c.repository}${path}`,
    {
      headers: {
        Accept: asset
          ? "application/octet-stream"
          : "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        ...(c.releaseToken
          ? { Authorization: `Bearer ${c.releaseToken}` }
          : {}),
      },
    },
  );
  return jsonResponse(response, asset ? 100_000 : 5_000_000);
}
async function findRelease(c: UpdateConfig): Promise<UpdateRelease | null> {
  const releases = z
    .array(
      z.object({
        id: z.number().int().positive(),
        draft: z.boolean(),
        prerelease: z.boolean(),
        tag_name: z.string(),
        body: z.string().nullable(),
        assets: z.array(
          z.object({
            id: z.number().int().positive(),
            name: z.string(),
            size: z.number(),
          }),
        ),
      }),
    )
    .parse(await github(c, "/releases?per_page=100"));
  const eligible = releases
    .filter(
      (r) =>
        !r.draft &&
        (c.channel === "preview" || !r.prerelease) &&
        releaseVersion.safeParse(r.tag_name.replace(/^v/, "")).success &&
        compareVersions(r.tag_name.replace(/^v/, ""), installedVersion) > 0,
    )
    .sort((a, b) =>
      compareVersions(
        b.tag_name.replace(/^v/, ""),
        a.tag_name.replace(/^v/, ""),
      ),
    );
  const release = eligible.find((r) =>
    r.assets.some((a) => a.name === "harbor-release.json"),
  );
  if (!release) return null;
  const manifestAsset = release.assets.find(
    (a) => a.name === "harbor-release.json",
  )!;
  const rawManifest = await github(
    c,
    `/releases/assets/${manifestAsset.id}`,
    true,
  );
  if (rawManifest.schemaVersion !== 1)
    throw new DomainError(
      422,
      "This release needs a database migration and cannot be installed automatically.",
    );
  const manifest = releaseManifest.parse(rawManifest);
  if (manifest.version !== release.tag_name.replace(/^v/, ""))
    throw new DomainError(
      422,
      "The release manifest version does not match its tag.",
    );
  if (c.channel === "stable" && manifest.version.includes("-"))
    throw new DomainError(
      422,
      "Preview releases cannot be installed on the stable channel.",
    );
  const archive = release.assets.find((a) => a.name === manifest.archive.name);
  if (!archive || archive.size !== manifest.archive.size)
    throw new DomainError(
      422,
      "The release archive is missing or has a different size.",
    );
  let ref = await github(
    c,
    `/git/ref/tags/${encodeURIComponent(release.tag_name)}`,
  );
  for (let i = 0; ref.object?.type === "tag" && i < 5; i++)
    ref = await github(c, `/git/tags/${encodeURIComponent(ref.object.sha)}`);
  if (ref.object?.type !== "commit" || ref.object.sha !== manifest.commit)
    throw new DomainError(
      422,
      "The release tag no longer matches its verified commit.",
    );
  const repository = await github(c, "");
  return {
    id: release.id,
    repository: c.repository,
    repositoryId: z.number().int().positive().parse(repository.id),
    tag: release.tag_name,
    version: manifest.version,
    notes: (release.body ?? "").slice(0, 20000),
    url: `https://github.com/${c.repository}/releases/tag/${encodeURIComponent(release.tag_name)}`,
    assetId: archive.id,
    manifest,
  };
}
export async function checkUpdates() {
  const c = await updateConfiguration();
  try {
    const release = await findRelease(c);
    await mutate((r) => {
      r.updateState = {
        ...r.updateState,
        checkedAt: now(),
        checkError: undefined,
        release,
      };
    });
  } catch (error) {
    const message =
      error instanceof DomainError || error instanceof ProviderError
        ? error.message
        : "The release metadata is invalid. No update was selected.";
    await mutate((r) => {
      r.updateState = {
        ...r.updateState,
        checkedAt: now(),
        checkError: message,
        release: null,
      };
    });
  }
  return updateStatus();
}
async function vercel(c: UpdateConfig, path: string, payload?: unknown) {
  const url = new URL("https://api.vercel.com" + path);
  if (c.teamId) url.searchParams.set("teamId", c.teamId);
  const response = await request(url.toString(), {
    method: payload === undefined ? "GET" : "POST",
    headers: {
      Authorization: `Bearer ${c.vercelToken}`,
      "Content-Type": "application/json",
    },
    ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
  });
  if (!response.ok)
    throw new ProviderError(
      response.status,
      `Vercel returned HTTP ${response.status}. Check the project and token permissions.`,
    );
  if (payload !== undefined && response.status === 204) return {};
  // Promotion/rollback endpoints can succeed without a JSON body.
  const text = await response.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new ProviderError(
      502,
      "Vercel returned invalid deployment metadata.",
    );
  }
}
async function helper(c: UpdateConfig, path: string, payload?: unknown) {
  return jsonResponse(
    await request(helperOrigin(c) + path, {
      method: payload === undefined ? "GET" : "POST",
      redirect: "error",
      headers: {
        Authorization: `Bearer ${c.updaterToken}`,
        "Content-Type": "application/json",
      },
      ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
    }),
  );
}
function productionId(project: any): string {
  const id = project.targets?.production?.id;
  if (typeof id !== "string" || !/^dpl_[A-Za-z0-9]+$/.test(id))
    throw new DomainError(
      422,
      "Vercel needs an existing production deployment before Harbor can update it.",
    );
  return id;
}
async function projectInfo(c: UpdateConfig) {
  const project = await vercel(
    c,
    `/v9/projects/${c.projectId}?rollbackInfo=true`,
  );
  if (project.id !== c.projectId)
    throw new DomainError(422, "Vercel returned a different project.");
  return project;
}
async function healthy(
  url: string,
  c: UpdateConfig,
  job: UpdateJob,
  version: string,
  commit?: string,
) {
  const response = await request(new URL("/api/health", url).toString(), {
    redirect: "error",
    headers: c.bypassToken
      ? { "x-vercel-protection-bypass": c.bypassToken }
      : {},
  });
  const value = await jsonResponse(response, 10000);
  if (
    !value.ok ||
    value.version !== version ||
    value.schemaVersion !== 1 ||
    value.installationId !== job.installationId ||
    (commit && value.commit !== commit)
  )
    throw new DomainError(
      502,
      "The deployment did not pass the version, schema, and workspace health checks.",
    );
}
export async function startUpdate(input: unknown) {
  const expected = z
    .object({
      releaseId: z.number().int().positive(),
      commit: z.string().regex(/^[a-f0-9]{40}$/),
    })
    .strict()
    .parse(input);
  const c = await updateConfiguration();
  if (setup(c)) throw new DomainError(422, setup(c));
  const active = (await readRegistry()).updateState?.job;
  if (updateActive(active)) {
    if (
      active!.release.id === expected.releaseId &&
      active!.release.manifest.commit === expected.commit
    )
      return updateStatus();
    throw new DomainError(409, "An update is already in progress.");
  }
  const release = await findRelease(c);
  if (
    !release ||
    release.id !== expected.releaseId ||
    release.manifest.commit !== expected.commit
  )
    throw new DomainError(
      409,
      "The selected release changed. Check for updates again.",
    );
  if (c.provider === "self-hosted") {
    const health = await helper(c, "/health");
    if (!health.ok || health.format !== 1 || health.storage !== "sqlite")
      throw new DomainError(
        422,
        "The self-hosted updater is not ready for this installation.",
      );
  }
  const id = randomUUID();
  const job = await mutate((r) => {
    if (updateActive(r.updateState?.job))
      throw new DomainError(409, "An update is already in progress.");
    const actual: UpdateConfig = r.updateConfig
      ? decrypt(r.updateConfig)
      : defaults();
    if (connectionKey(resolvedCredentials(actual)) !== connectionKey(c))
      throw new DomainError(
        409,
        "Update settings changed. Check for updates again.",
      );
    r.installationId ??= randomUUID();
    const job: UpdateJob = {
      id,
      provider: c.provider as "vercel" | "self-hosted",
      release,
      phase: "queued",
      message: "Saving a recovery copy before updating.",
      startedAt: now(),
      updatedAt: now(),
      phaseStartedAt: now(),
      backupId: id,
      installationId: r.installationId,
      connectionKey: connectionKey(c),
      previousVersion: installedVersion,
      attempts: 0,
    };
    r.updateState = { ...r.updateState, job };
    return job;
  });
  try {
    await saveUpdateBackup(id);
  } catch {
    await mutate((r) => {
      if (r.updateState?.job?.id === id) {
        r.updateState.job.phase = "failed";
        r.updateState.job.message =
          "The recovery copy could not be saved. No deployment was started.";
      }
    });
    throw new DomainError(
      503,
      "The recovery copy could not be saved. No deployment was started.",
    );
  }
  // Mark backup completion separately; interrupted requests must not deploy without it.
  await mutate((r) => {
    if (r.updateState?.job?.id === job.id) r.updateState.job.backupReady = true;
  });
  return updateStatus();
}
export async function rollbackUpdate() {
  const c = await updateConfiguration();
  const job = (await readRegistry()).updateState?.job;
  if (
    !job ||
    job.phase !== "complete" ||
    c.provider !== "vercel" ||
    job.connectionKey !== connectionKey(c)
  )
    throw new DomainError(
      409,
      "The update connection changed. Roll back this deployment in its original Vercel project.",
    );
  if (productionId(await projectInfo(c)) !== job.deploymentId)
    throw new DomainError(
      409,
      "Production changed since this update. Review the current deployment in Vercel before restoring it.",
    );
  await mutate((r) => {
    const current = r.updateConfig
      ? resolvedCredentials(decrypt<UpdateConfig>(r.updateConfig))
      : defaults();
    if (connectionKey(current) !== connectionKey(c))
      throw new DomainError(
        409,
        "The update connection changed. Reload before restoring a deployment.",
      );
    const j = r.updateState?.job;
    if (
      !j ||
      j.id !== job.id ||
      j.connectionKey !== connectionKey(c) ||
      j.phase !== "complete" ||
      j.provider !== "vercel" ||
      !j.previousDeploymentId
    )
      throw new DomainError(
        409,
        "No completed Vercel update is available to roll back.",
      );
    j.phase = "rolling-back";
    j.phaseStartedAt = now();
    j.message = "Restoring the previous production deployment.";
    j.lease = undefined;
    j.leaseUntil = undefined;
  });
  return updateStatus();
}
export async function advanceUpdate() {
  const lease = randomUUID();
  const job = await mutate((r) => {
    const j = r.updateState?.job;
    if (
      !j ||
      !updateActive(j) ||
      j.phase === "attention" ||
      (j.leaseUntil && Date.parse(j.leaseUntil) > Date.now())
    )
      return null;
    j.lease = lease;
    j.leaseUntil = new Date(Date.now() + 60000).toISOString();
    return structuredClone(j);
  });
  if (!job) return;
  const c = await updateConfiguration();
  async function patch(value: Partial<UpdateJob>) {
    await mutate((r) => {
      const j = r.updateState?.job;
      if (j?.id !== job!.id || j.lease !== lease) return;
      if (value.phase && value.phase !== j.phase) value.phaseStartedAt = now();
      Object.assign(j, value, { updatedAt: now() });
    });
  }
  try {
    if (!job.backupReady) {
      await saveUpdateBackup(job.backupId);
      await patch({ backupReady: true });
    }
    if (job.provider === "self-hosted") {
      if (job.phase === "queued") {
        await helper(c, "/jobs", {
          id: job.id,
          release: job.release.manifest,
          assetId: job.release.assetId,
          repository: job.release.repository,
        });
        await patch({
          phase: "deploying",
          message:
            "The updater is preparing the release. You can leave this page.",
        });
      } else {
        const result = await helper(c, `/jobs/${job.id}`);
        if (result.id !== job.id || result.version !== job.release.version)
          throw new DomainError(502, "The updater returned a different job.");
        const status = z
          .enum([
            "queued",
            "building",
            "backing-up",
            "restarting",
            "checking",
            "complete",
            "rolled-back",
            "failed",
          ])
          .parse(result.status);
        const messages = {
          queued: "Update queued.",
          building: "Building the new release.",
          "backing-up": "Backing up the database and configuration.",
          restarting: "Starting the new release.",
          checking: "Checking the new release.",
          complete: "Harbor is updated.",
          "rolled-back":
            "The update failed. The previous release was restored.",
          failed:
            "The self-hosted update failed. Check the updater service logs.",
        };
        await patch({
          phase:
            status === "complete" ||
            status === "rolled-back" ||
            status === "failed"
              ? status
              : "deploying",
          message: messages[status],
        });
      }
      return;
    }
    if (job.phase === "queued") {
      const p = await projectInfo(c);
      await patch({
        previousDeploymentId: productionId(p),
        phase: "creating",
        message: "Creating a staged production deployment.",
      });
      try {
        const d = await vercel(c, "/v13/deployments", {
          name: p.name,
          project: c.projectId,
          target: "production",
          autoAssignCustomDomains: false,
          gitSource: {
            type: "github",
            repoId: job.release.repositoryId,
            ref: job.release.tag,
            sha: job.release.manifest.commit,
          },
          meta: { harborUpdateId: job.id, harborRelease: job.release.version },
        });
        if (typeof d.id !== "string" || !/^dpl_[A-Za-z0-9]+$/.test(d.id))
          throw new Error();
        await patch({
          deploymentId: d.id,
          phase: "deploying",
          message: "Building the staged release. The current site stays live.",
        });
      } catch (error) {
        if (
          error instanceof ProviderError &&
          error.status >= 400 &&
          error.status < 500 &&
          error.status !== 408
        )
          await patch({ phase: "failed", message: error.message });
        // Unknown outcomes are reconciled by update ID before any retry.
      }
      return;
    }
    if (job.phase === "creating") {
      const list = await vercel(
        c,
        `/v7/deployments?projectId=${c.projectId}&limit=100&since=${Date.parse(job.startedAt) - 60000}`,
      );
      const matches =
        list.deployments?.filter(
          (d: any) => d.meta?.harborUpdateId === job.id,
        ) ?? [];
      if (
        matches.length === 1 &&
        /^dpl_[A-Za-z0-9]+$/.test(matches[0].uid ?? matches[0].id)
      )
        await patch({
          deploymentId: matches[0].uid ?? matches[0].id,
          phase: "deploying",
          message: "The staged release is building.",
        });
      else if (
        matches.length > 1 ||
        Date.now() - Date.parse(job.phaseStartedAt) > 300000
      )
        await patch({
          phase: "attention",
          message:
            "The deployment request could not be confirmed. Check Vercel before starting another update.",
        });
      return;
    }
    if (!job.deploymentId || !job.previousDeploymentId)
      throw new DomainError(502, "Update deployment metadata is incomplete.");
    if (job.phase === "deploying") {
      const d = await vercel(c, `/v13/deployments/${job.deploymentId}`);
      if (d.projectId !== c.projectId || d.meta?.harborUpdateId !== job.id)
        throw new DomainError(
          502,
          "Vercel returned a different update deployment.",
        );
      const state = d.readyState ?? d.status;
      if (["ERROR", "CANCELED", "BLOCKED"].includes(state)) {
        await patch({
          phase: "failed",
          message: "The staged build failed. The current release is unchanged.",
        });
        return;
      }
      if (state !== "READY") {
        if (Date.now() - Date.parse(job.startedAt) > 1800000)
          await patch({
            phase: "failed",
            message:
              "The staged build did not finish within 30 minutes. Production was not switched.",
          });
        return;
      }
      if (typeof d.url !== "string" || !/^[a-z0-9-]+\.vercel\.app$/.test(d.url))
        throw new DomainError(
          502,
          "Vercel returned an invalid staging hostname.",
        );
      await healthy(
        `https://${d.url}`,
        c,
        job,
        job.release.version,
        job.release.manifest.commit,
      );
      await patch({
        phase: "promoting",
        deploymentUrl: `https://${d.url}`,
        message: "Health checks passed. Switching the production domain.",
      });
      return;
    }
    if (job.phase === "promoting") {
      const p = await projectInfo(c);
      if (productionId(p) === job.deploymentId)
        await patch({
          phase: "verifying",
          message: "Checking the updated site at its normal address.",
        });
      else if (Date.now() - Date.parse(job.phaseStartedAt) > 300000)
        await patch({
          phase: "rolling-back",
          message:
            "The production switch did not finish. Restoring the previous deployment.",
        });
      else
        await vercel(
          c,
          `/v10/projects/${c.projectId}/promote/${job.deploymentId}`,
          {},
        );
      return;
    }
    if (job.phase === "verifying") {
      try {
        await healthy(
          process.env.HARBOR_BASE_URL!,
          c,
          job,
          job.release.version,
          job.release.manifest.commit,
        );
        await patch({
          phase: "complete",
          message: "Harbor is updated. Reload to use the new release.",
        });
      } catch {
        if (Date.now() - Date.parse(job.phaseStartedAt) > 120000)
          await patch({
            phase: "rolling-back",
            message:
              "The updated site did not pass health checks. Restoring the previous deployment.",
          });
      }
      return;
    }
    if (job.phase === "rolling-back") {
      const p = await projectInfo(c);
      if (productionId(p) === job.previousDeploymentId) {
        await healthy(
          process.env.HARBOR_BASE_URL!,
          c,
          job,
          job.previousVersion,
        );
        await patch({
          phase: "rolled-back",
          message:
            "The previous release is restored. Your registry remains in place.",
        });
      } else if (Date.now() - Date.parse(job.phaseStartedAt) > 300000)
        await patch({
          phase: "attention",
          message:
            "Rollback needs attention. Check the project in Vercel; the recovery copy is retained.",
        });
      else
        await vercel(
          c,
          `/v1/projects/${c.projectId}/rollback/${job.previousDeploymentId}`,
          {},
        );
    }
  } catch (error) {
    const message =
      error instanceof DomainError || error instanceof ProviderError
        ? error.message
        : "The update response was invalid.";
    if (
      job.provider === "self-hosted" &&
      job.phase === "queued" &&
      error instanceof ProviderError &&
      (error.status === 503 ||
        (error.status >= 400 &&
          error.status < 500 &&
          ![408, 429].includes(error.status)))
    ) {
      await patch({
        phase: "failed",
        message:
          "The updater did not accept this release. Check its repository, token, and recovery configuration before retrying.",
      });
    } else if (job.provider === "self-hosted") {
      await patch({
        message:
          "Waiting for the self-hosted updater. It may be restarting Harbor.",
        attempts: job.attempts + 1,
      });
    } else if (["promoting", "verifying", "rolling-back"].includes(job.phase)) {
      if (Date.now() - Date.parse(job.phaseStartedAt) > 300000)
        await patch({
          phase: "attention",
          message:
            "The production switch needs attention. Check the deployment in Vercel; the recovery copy is retained.",
        });
      else await patch({ message, attempts: job.attempts + 1 });
    } else await patch({ phase: "failed", message });
  } finally {
    await mutate((r) => {
      const j = r.updateState?.job;
      if (j?.id === job.id && j.lease === lease) {
        j.lease = undefined;
        j.leaseUntil = undefined;
      }
    });
  }
}
// Bounded post-response work handles normal builds. Cron and owner polling resume
// durable phases after a serverless execution ends; never start a second job.
export async function continueUpdate(budgetMs = 210000) {
  const deadline = Date.now() + budgetMs;
  do {
    const j = (await readRegistry()).updateState?.job;
    if (!j || !updateActive(j) || j.phase === "attention") return;
    await advanceUpdate();
    if (Date.now() >= deadline) return;
    await new Promise((resolve) => setTimeout(resolve, 2000));
  } while (Date.now() < deadline);
}
