#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

const semver =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
const roots = new Set([
  "app",
  "components",
  "lib",
  "cli",
  "scripts",
  "public",
  "deployment",
  "docs",
  "tests",
]);
const rootFiles = new Set([
  "package.json",
  "package-lock.json",
  "tsconfig.json",
  "next.config.ts",
  "next.config.mjs",
  "next.config.js",
  "postcss.config.mjs",
  "postcss.config.js",
  "eslint.config.mjs",
  "README.md",
  "LICENSE",
  "LICENSE.md",
]);
const extensions =
  /\.(?:[cm]?js|tsx?|json|css|html|svg|png|jpe?g|webp|avif|gif|ico|woff2?|ttf|txt|md|sh|service|timer|webmanifest)$/;
const forbiddenPart =
  /^(?:\..*|node_modules|dist|data|databases?|backups?|artifacts?|screenshots?|logs?|coverage|tmp|temp|secrets?|credentials?)$/i;
const forbiddenFile =
  /(?:^|[._-])(?:env|secret|secrets|credentials|backup|token|private-key|id_rsa|id_ed25519)(?:[._-]|$)|\.(?:db|sqlite\d*|dump|log|pem|key|p12|pfx|bak|tmp|swp)(?:[.-]|$)|[~]$/i;
export const requiredFiles = [
  "package.json",
  "package-lock.json",
  "tsconfig.json",
  "next.config.ts",
  "README.md",
  "cli/package.json",
  "cli/package-lock.json",
  "cli/tsconfig.json",
  "cli/src/harbor.ts",
  "scripts/build-icons.mjs",
  "scripts/backup-sqlite.sh",
  "deployment/updater.mjs",
  "deployment/harbor-updater.service",
  "deployment/harbor.service",
  "docs/OPERATIONS.md",
  "docs/SELF-HOSTED-UPDATES.md",
  "docs/RELEASING.md",
];

export function isReleaseFile(path) {
  if (path === ".env.example") return true;
  const parts = path.split("/");
  if (parts.some((part) => forbiddenPart.test(part))) return false;
  if (path !== "scripts/backup-sqlite.sh" && forbiddenFile.test(parts.at(-1)))
    return false;
  return (
    rootFiles.has(path) ||
    (parts.length > 1 && roots.has(parts[0]) && extensions.test(path))
  );
}

// Read blobs from HEAD rather than trusting generated or modified working files.
export function packageRelease({
  root = process.cwd(),
  output = join(root, "artifacts"),
  tag = "",
} = {}) {
  const git = (...args) =>
    execFileSync("git", ["-C", root, ...args], { maxBuffer: 64 * 1024 * 1024 });
  const commit = git("rev-parse", "HEAD").toString().trim();
  if (!/^[a-f0-9]{40}$/.test(commit))
    throw new Error("Release commit must be a 40-character Git SHA");
  const entries = git("ls-tree", "-rz", "--full-tree", "HEAD")
    .toString()
    .split("\0")
    .filter(Boolean)
    .map((entry) => {
      const [, mode, type, oid, path] =
        /^(\d+) (\w+) ([a-f0-9]+)\t([\s\S]+)$/.exec(entry);
      return { mode, type, oid, path };
    })
    .filter((entry) => isReleaseFile(entry.path));
  for (const entry of entries) {
    if (entry.type !== "blob" || !["100644", "100755"].includes(entry.mode))
      throw new Error(`Unsupported release file: ${entry.path}`);
    if (
      entry.path.includes("\\") ||
      entry.path.includes("\n") ||
      entry.path.split("/").some((part) => part === "..")
    )
      throw new Error(`Unsafe release path: ${entry.path}`);
  }
  const paths = new Set(entries.map((entry) => entry.path));
  for (const path of requiredFiles)
    if (!paths.has(path))
      throw new Error(`Missing required release file: ${path}`);
  for (const dir of ["app/", "components/", "lib/", "public/"]) {
    if (!entries.some((entry) => entry.path.startsWith(dir)))
      throw new Error(`Missing required release directory: ${dir}`);
  }
  const readJson = (path) => JSON.parse(git("show", `HEAD:${path}`).toString());
  const { version } = readJson("package.json");
  if (typeof version !== "string" || !semver.test(version))
    throw new Error("Invalid package semver");
  if (tag !== `v${version}`)
    throw new Error(`Release tag must equal v${version}`);
  if (
    git("rev-parse", "--verify", `refs/tags/${tag}^{commit}`)
      .toString()
      .trim() !== commit
  )
    throw new Error("Release tag must resolve to HEAD");
  for (const path of ["package-lock.json"]) {
    const lock = readJson(path);
    if (lock.version !== version || lock.packages?.[""]?.version !== version)
      throw new Error(`Version mismatch: ${path}`);
  }
  const cliVersion = readJson("cli/package.json").version;
  const cliLock = readJson("cli/package-lock.json");
  if (
    typeof cliVersion !== "string" ||
    !semver.test(cliVersion) ||
    cliLock.version !== cliVersion ||
    cliLock.packages?.[""]?.version !== cliVersion
  )
    throw new Error("Version mismatch: cli/package-lock.json");
  const metadata = { format: 1, version, commit, schemaVersion: 1 };
  const staging = mkdtempSync(join(tmpdir(), "harbor-release-"));
  try {
    const source = join(staging, "harbor");
    mkdirSync(source);
    for (const entry of entries) {
      const destination = join(source, entry.path);
      mkdirSync(dirname(destination), { recursive: true });
      writeFileSync(destination, git("cat-file", "blob", entry.oid), {
        mode: entry.mode === "100755" ? 0o755 : 0o644,
      });
    }
    writeFileSync(
      join(source, "release.json"),
      `${JSON.stringify(metadata, null, 2)}\n`,
      { mode: 0o644 },
    );
    const tar = execFileSync(
      "tar",
      [
        "--sort=name",
        "--mode=u+rwX,go+rX,go-w",
        "--mtime=@0",
        "--owner=0",
        "--group=0",
        "--numeric-owner",
        "--format=ustar",
        "-cf",
        "-",
        "-C",
        staging,
        "harbor",
      ],
      { maxBuffer: 128 * 1024 * 1024 },
    );
    const archive = gzipSync(tar, { level: 9 });
    const name = `harbor-${version}.tar.gz`;
    const manifest = {
      ...metadata,
      archive: {
        name,
        sha256: createHash("sha256").update(archive).digest("hex"),
        size: archive.length,
      },
    };
    mkdirSync(output, { recursive: true });
    writeFileSync(join(output, name), archive);
    writeFileSync(
      join(output, "harbor-release.json"),
      `${JSON.stringify(manifest, null, 2)}\n`,
    );
    return manifest;
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    const [tag, output] = process.argv.slice(2);
    console.log(
      JSON.stringify(
        packageRelease({ tag, ...(output ? { output: resolve(output) } : {}) }),
        null,
        2,
      ),
    );
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
