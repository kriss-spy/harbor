import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  rmSync,
  chmodSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { packageRelease, requiredFiles } from "../scripts/package-release.mjs";

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "harbor-package-test-"));
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", root, ...args], { encoding: "utf8" }).trim();
  const put = (path: string, value: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), value);
  };
  git("init", "-q");
  git("config", "user.email", "release-test@example.invalid");
  git("config", "user.name", "Release test");
  for (const path of requiredFiles) put(path, "// source fixture\n");
  const version = "2.1.0-beta.1";
  for (const path of ["package.json", "cli/package.json"])
    put(path, JSON.stringify({ version }));
  for (const path of ["package-lock.json", "cli/package-lock.json"])
    put(path, JSON.stringify({ version, packages: { "": { version } } }));
  for (const path of [
    "app/page.tsx",
    "components/Example.tsx",
    "lib/example.ts",
    "public/icon.svg",
    "public/offline.html",
    "scripts/poll.ts",
  ])
    put(path, "fixture\n");
  put(".env.example", "HARBOR_SESSION_SECRET=\n");
  chmodSync(join(root, "deployment/updater.mjs"), 0o755);
  const excluded = [
    ".env",
    ".env.local",
    "lib/.env.production",
    "lib/secret.json",
    "lib/credentials.json",
    "public/private-key.pem",
    "data/harbor.db",
    "lib/harbor.sqlite-wal",
    "docs/backups/registry.json",
    "public/screenshots/private.png",
    "scripts/node_modules/pkg/index.js",
    "artifacts/old.json",
    ".vercel/project.json",
    "cli/dist/harbor.js",
    "public/file.tmp",
    "scripts/backup-old.sh",
    "unlisted.txt",
  ];
  for (const path of excluded) put(path, "SENSITIVE_SENTINEL");
  git("add", "-f", ".");
  git("commit", "-qm", "Release fixture");
  git("tag", `v${version}`);
  return {
    root,
    git,
    put,
    version,
    excluded,
    output: join(root, "artifacts"),
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

test("release archive has committed source, deterministic bytes, matching inner manifest and checksum", () => {
  const f = fixture();
  try {
    f.put("app/page.tsx", "UNCOMMITTED_SENTINEL");
    f.put("public/untracked.svg", "UNTRACKED_SENTINEL");
    const manifest = packageRelease({
      root: f.root,
      output: f.output,
      tag: `v${f.version}`,
    });
    assert.deepEqual(Object.keys(manifest), [
      "format",
      "version",
      "commit",
      "schemaVersion",
      "archive",
    ]);
    assert.equal(manifest.commit, f.git("rev-parse", "HEAD"));
    assert.equal(manifest.version, f.version);
    assert.equal(manifest.format, 1);
    assert.equal(manifest.schemaVersion, 1);
    assert.deepEqual(Object.keys(manifest.archive), ["name", "sha256", "size"]);
    assert.match(manifest.commit, /^[a-f0-9]{40}$/);
    const archivePath = join(f.output, manifest.archive.name);
    const bytes = readFileSync(archivePath);
    assert.equal(
      manifest.archive.sha256,
      createHash("sha256").update(bytes).digest("hex"),
    );
    assert.equal(manifest.archive.size, bytes.length);
    assert.deepEqual(
      JSON.parse(readFileSync(join(f.output, "harbor-release.json"), "utf8")),
      manifest,
    );
    const names = execFileSync("tar", ["-tzf", archivePath], {
      encoding: "utf8",
    })
      .trim()
      .split("\n");
    assert.ok(names.every((name) => name.startsWith("harbor/")));
    for (const path of [
      ...requiredFiles,
      "app/page.tsx",
      "components/Example.tsx",
      "lib/example.ts",
      "public/icon.svg",
      "public/offline.html",
      ".env.example",
    ])
      assert.ok(names.includes(`harbor/${path}`), path);
    for (const path of [...f.excluded, "public/untracked.svg"])
      assert.ok(!names.includes(`harbor/${path}`), path);
    const contents = execFileSync("tar", ["-xOzf", archivePath], {
      encoding: "utf8",
    });
    assert.doesNotMatch(
      contents,
      /SENSITIVE_SENTINEL|UNCOMMITTED_SENTINEL|UNTRACKED_SENTINEL/,
    );
    const inner = JSON.parse(
      execFileSync("tar", ["-xOzf", archivePath, "harbor/release.json"], {
        encoding: "utf8",
      }),
    );
    const { archive, ...metadata } = manifest;
    assert.deepEqual(inner, metadata);
    const modes = execFileSync("tar", ["-tvzf", archivePath], {
      encoding: "utf8",
    });
    assert.match(modes, /-rwxr-xr-x[^\n]+harbor\/deployment\/updater.mjs/);
    const second = packageRelease({
      root: f.root,
      output: join(f.root, "second"),
      tag: `v${f.version}`,
    });
    assert.deepEqual(second, manifest);
    assert.deepEqual(readFileSync(join(f.root, "second", archive.name)), bytes);
  } finally {
    f.cleanup();
  }
});

test("packaging rejects wrong tags, missing source, inconsistent locks and moved tags", () => {
  const f = fixture();
  try {
    assert.throws(
      () => packageRelease({ root: f.root, tag: "v9.0.0" }),
      /tag must equal/,
    );
    f.put("package-lock.json", JSON.stringify({ version: "9.0.0" }));
    f.git("add", "package-lock.json");
    f.git("commit", "-qm", "Bad lock");
    assert.throws(
      () => packageRelease({ root: f.root, tag: `v${f.version}` }),
      /tag must resolve to HEAD/,
    );
    f.git("tag", "-f", `v${f.version}`);
    assert.throws(
      () => packageRelease({ root: f.root, tag: `v${f.version}` }),
      /Version mismatch/,
    );
    f.git("rm", "deployment/updater.mjs");
    f.git("commit", "-qm", "Missing updater");
    assert.throws(
      () => packageRelease({ root: f.root, tag: `v${f.version}` }),
      /Missing required release file/,
    );
  } finally {
    f.cleanup();
  }
});

test("packaging rejects tracked symlinks", () => {
  const f = fixture();
  try {
    f.git(
      "update-index",
      "--add",
      "--cacheinfo",
      `120000,${f.git("hash-object", "package.json")},public/linked.json`,
    );
    f.git("commit", "-qm", "Unsafe symlink");
    assert.throws(
      () => packageRelease({ root: f.root, tag: `v${f.version}` }),
      /Unsupported release file/,
    );
  } finally {
    f.cleanup();
  }
});

test("application source releases keep the standalone CLI version independent", () => {
  const f = fixture();
  try {
    const cliVersion = "1.9.0";
    f.put("cli/package.json", JSON.stringify({ version: cliVersion }));
    f.put(
      "cli/package-lock.json",
      JSON.stringify({
        version: cliVersion,
        packages: { "": { version: cliVersion } },
      }),
    );
    f.git("add", "cli");
    f.git("commit", "-qm", "Independent CLI version");
    f.git("tag", "-f", `v${f.version}`);
    assert.equal(
      packageRelease({ root: f.root, tag: `v${f.version}` }).version,
      f.version,
    );
  } finally {
    f.cleanup();
  }
});
