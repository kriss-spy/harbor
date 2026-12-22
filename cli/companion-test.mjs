import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, symlink, rm, writeFile } from "node:fs/promises";
import { tmpdir, hostname } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import {
  boundedPath,
  scanRoots,
  launch,
  companionConfigInput,
} from "./dist/companion.js";
import { scanCodex } from "./dist/discovery.js";
test("root scans retain safe Git observations, skip dependencies and symlink escapes", async () => {
  const dir = await mkdtemp(join(tmpdir(), "harbor-companion-"));
  const root = join(dir, "root"),
    outside = join(dir, "outside");
  try {
    await mkdir(root);
    await mkdir(outside);
    await mkdir(join(root, "project"));
    await mkdir(join(root, "node_modules"));
    await symlink(outside, join(root, "escape"));
    for (const folder of [join(root, "project"), join(root, "node_modules")]) {
      execFileSync("git", ["init", folder]);
      execFileSync("git", [
        "-C",
        folder,
        "remote",
        "add",
        "origin",
        "https://secret-token@github.com/owner/repo.git",
      ]);
    }
    await writeFile(join(root, "project", "untracked.txt"), "safe");
    assert.equal(
      await boundedPath(join(root, "project"), [root]),
      join(root, "project"),
    );
    await assert.rejects(boundedPath(join(root, "escape"), [root]), /outside/);
    await assert.rejects(boundedPath(root + "-sibling", [root]));
    const report = await scanRoots(
      {
        host: hostname(),
        locationId: "loc",
        roots: [root],
        excludedDirectories: [],
      },
      2,
    );
    assert.equal(report.copies.length, 1);
    assert.equal(report.copies[0].remote, "https://github.com/owner/repo");
    assert.equal(report.copies[0].dirty, true);
    assert.equal(report.copies[0].ahead, null);
    assert.ok(!JSON.stringify(report).includes("secret-token"));
    const config = companionConfigInput.parse({
      schemaVersion: 1,
      host: hostname(),
      locationId: "loc",
      roots: [root],
      origins: ["https://harbor.example"],
      pairingKey: "a".repeat(64),
      capabilities: [],
    });
    await assert.rejects(launch(config, root, "folder"), /capability/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
test("descendant matching respects directory boundaries and remains opt-in", async () => {
  const p = {
    workingCopy: { path: "/root/project" },
    includeDescendants: true,
    includeArchived: false,
    sessions: [],
    coverage: { pages: 0, scanned: 0, gaps: [] },
  };
  const records = [
    "/root/project/sub",
    "/root/project-other",
    "/root/project",
  ].map((cwd, i) => ({
    id: String(i),
    cwd,
    name: "Title",
    source: "cli",
    createdAt: 0,
    updatedAt: 0,
  }));
  await scanCodex(p, async () => ({ data: records, nextCursor: null }));
  assert.deepEqual(
    p.sessions.map((s) => s.reference),
    ["0", "2"],
  );
});
test("T3 project launch passes exactly the registered canonical directory to t3 app", async () => {
  const root = await mkdtemp(join(tmpdir(), "harbor-t3-"));
  const cwd = join(root, "work tree; escaped");
  const original = process.env.PATH;
  const oldHome = process.env.T3CODE_HOME;
  try {
    process.env.T3CODE_HOME = root;
    await mkdir(join(root, "userdata"));
    await writeFile(join(root, "userdata", "environment-id"), "qa-id\n");
    await mkdir(cwd);
    await writeFile(
      join(root, "t3"),
      '#!/bin/sh\n[ "$#" = 2 ] && [ "$1" = app ] && [ "$2" = "$EXPECT_PATH" ]\n',
      { mode: 0o700 },
    );
    process.env.PATH = root + ":" + original;
    process.env.EXPECT_PATH = cwd;
    const config = companionConfigInput.parse({
      schemaVersion: 1,
      host: hostname(),
      locationId: "loc",
      roots: [root],
      origins: ["https://example.org"],
      pairingKey: "b".repeat(64),
      capabilities: ["t3"],
    });
    assert.equal((await launch(config, cwd, "t3")).path, cwd);
    assert.equal((await launch(config, cwd, "t3", undefined, "qa-id")).path, cwd);
    await assert.rejects(
      launch(config, cwd, "t3", undefined, "wrong-id"),
      /does not match/,
    );
    await assert.rejects(launch(config, cwd, "t3", "abc"), /does not resume/);
    await assert.rejects(launch(config, tmpdir(), "t3"), /outside/);
    await assert.rejects(
      launch({ ...config, host: "another-host" }, cwd, "t3"),
      /capability/,
    );
  } finally {
    process.env.PATH = original;
    if (oldHome === undefined) delete process.env.T3CODE_HOME;
    else process.env.T3CODE_HOME = oldHome;
    delete process.env.EXPECT_PATH;
    await rm(root, { recursive: true, force: true });
  }
});
