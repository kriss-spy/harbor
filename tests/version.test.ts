import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { installedCommit, installedVersion } from "../lib/version";

test("packaged identity wins over stale manual configuration during self-hosted upgrades", () => {
  const cwd = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), "harbor-version-"));
  const old = {
    git: process.env.VERCEL_GIT_COMMIT_SHA,
    manual: process.env.HARBOR_RELEASE_COMMIT,
  };
  try {
    process.chdir(dir);
    delete process.env.VERCEL_GIT_COMMIT_SHA;
    process.env.HARBOR_RELEASE_COMMIT = "a".repeat(40);
    writeFileSync(
      "release.json",
      JSON.stringify({ version: installedVersion, commit: "b".repeat(40) }),
    );
    assert.equal(installedCommit(), "b".repeat(40));
    process.env.VERCEL_GIT_COMMIT_SHA = "c".repeat(40);
    assert.equal(installedCommit(), "c".repeat(40));
    delete process.env.VERCEL_GIT_COMMIT_SHA;
    writeFileSync(
      "release.json",
      JSON.stringify({ version: "0.0.1", commit: "b".repeat(40) }),
    );
    assert.equal(installedCommit(), "a".repeat(40));
  } finally {
    process.chdir(cwd);
    if (old.git === undefined) delete process.env.VERCEL_GIT_COMMIT_SHA;
    else process.env.VERCEL_GIT_COMMIT_SHA = old.git;
    if (old.manual === undefined) delete process.env.HARBOR_RELEASE_COMMIT;
    else process.env.HARBOR_RELEASE_COMMIT = old.manual;
    rmSync(dir, { recursive: true, force: true });
  }
});
