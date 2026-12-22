import { readFileSync } from "node:fs";
import { join } from "node:path";
import { version } from "../package.json";
export const installedVersion = version;
export function installedCommit(): string | null {
  const deployed = process.env.VERCEL_GIT_COMMIT_SHA;
  if (deployed && /^[a-f0-9]{40}$/.test(deployed)) return deployed;
  try {
    const release = JSON.parse(
      readFileSync(join(process.cwd(), "release.json"), "utf8"),
    );
    if (release.version === version && /^[a-f0-9]{40}$/.test(release.commit))
      return release.commit;
  } catch {}
  const manual = process.env.HARBOR_RELEASE_COMMIT;
  return manual && /^[a-f0-9]{40}$/.test(manual) ? manual : null;
}
