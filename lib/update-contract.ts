import { z } from "zod";

export const releaseVersion = z
  .string()
  .regex(
    /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/,
  );
export const releaseManifest = z
  .object({
    format: z.literal(1),
    version: releaseVersion,
    commit: z.string().regex(/^[a-f0-9]{40}$/),
    schemaVersion: z.literal(1),
    archive: z
      .object({
        name: z.string().max(120),
        sha256: z.string().regex(/^[a-f0-9]{64}$/),
        size: z
          .number()
          .int()
          .positive()
          .max(128 * 1024 * 1024),
      })
      .strict(),
  })
  .strict()
  .refine(
    (m) => m.archive.name === `harbor-${m.version}.tar.gz`,
    "Release archive name must match its version.",
  );
export type ReleaseManifest = z.infer<typeof releaseManifest>;
export type UpdateRelease = {
  id: number;
  repository: string;
  repositoryId: number;
  tag: string;
  version: string;
  notes: string;
  url: string;
  assetId: number;
  manifest: ReleaseManifest;
};
export const updateConfigInput = z
  .object({
    version: z.number().int().min(0),
    provider: z.enum(["none", "vercel", "self-hosted"]),
    repository: z
      .string()
      .regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/)
      .max(200),
    channel: z.enum(["stable", "preview"]),
    projectId: z
      .string()
      .regex(/^prj_[A-Za-z0-9]+$/)
      .or(z.literal(""))
      .default(""),
    teamId: z
      .string()
      .regex(/^team_[A-Za-z0-9]+$/)
      .or(z.literal(""))
      .default(""),
    updaterUrl: z.string().max(200).default("http://127.0.0.1:3211"),
    releaseToken: z.string().max(10000).optional(),
    vercelToken: z.string().max(10000).optional(),
    bypassToken: z.string().max(10000).optional(),
    updaterToken: z.string().max(10000).optional(),
  })
  .strict();
export type UpdateConfig = z.infer<typeof updateConfigInput>;
export type PublicUpdateConfig = Omit<
  UpdateConfig,
  "releaseToken" | "vercelToken" | "bypassToken" | "updaterToken"
> & {
  releaseTokenConfigured: boolean;
  vercelTokenConfigured: boolean;
  bypassTokenConfigured: boolean;
  updaterTokenConfigured: boolean;
};
export type UpdateJob = {
  id: string;
  provider: "vercel" | "self-hosted";
  release: UpdateRelease;
  phase:
    | "queued"
    | "creating"
    | "deploying"
    | "promoting"
    | "verifying"
    | "rolling-back"
    | "complete"
    | "rolled-back"
    | "failed"
    | "attention";
  message: string;
  startedAt: string;
  updatedAt: string;
  backupId: string;
  installationId: string;
  connectionKey?: string;
  previousDeploymentId?: string;
  deploymentId?: string;
  deploymentUrl?: string;
  previousVersion: string;
  phaseStartedAt: string;
  backupReady?: boolean;
  attempts: number;
  lease?: string;
  leaseUntil?: string;
};
export type UpdateState = {
  checkedAt?: string;
  checkError?: string;
  release?: UpdateRelease | null;
  job?: UpdateJob;
};
export type UpdateStatus = {
  installedVersion: string;
  canRollback: boolean;
  config: PublicUpdateConfig;
  checkedAt: string | null;
  release: UpdateRelease | null;
  job: UpdateJob | null;
  checkError: string | null;
  ready: boolean;
  setupMessage: string;
};
export const updateActive = (job?: UpdateJob | null) =>
  !!job && !["complete", "rolled-back", "failed"].includes(job.phase);
export function compareVersions(a: string, b: string) {
  const parse = (s: string) => {
    releaseVersion.parse(s);
    const [main, pre] = s.split("+")[0].split(/-(.*)/s);
    return { main: main.split(".").map(BigInt), pre: pre?.split(".") };
  };
  const x = parse(a),
    y = parse(b);
  for (let i = 0; i < 3; i++)
    if (x.main[i] !== y.main[i]) return x.main[i] > y.main[i] ? 1 : -1;
  if (!x.pre || !y.pre) return x.pre ? -1 : y.pre ? 1 : 0;
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i],
      q = y.pre[i];
    if (p === q) continue;
    if (p === undefined || q === undefined) return p === undefined ? -1 : 1;
    const pn = /^\d+$/.test(p),
      qn = /^\d+$/.test(q);
    if (pn && qn) return BigInt(p) > BigInt(q) ? 1 : -1;
    if (pn !== qn) return pn ? -1 : 1;
    return p > q ? 1 : -1;
  }
  return 0;
}
