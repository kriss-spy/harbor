import { test } from "node:test";
import assert from "node:assert/strict";
import {
  assetPlatform,
  collectDownloads,
  recordDownloads,
  releaseDownloads,
  platformDownloads,
  downloadObservationSchema,
  type DownloadRelease,
  type GitHubRelease,
} from "../lib/downloads";
const release: DownloadRelease = {
  id: 1,
  tag: "v1",
  url: "https://github.com/a/b/releases/v1",
  publishedAt: "2026-10-01T00:00:00Z",
  prerelease: false,
  assets: [
    { id: 1, name: "app.exe", platform: "Windows", downloads: 10 },
    { id: 2, name: "app.AppImage", platform: "Linux", downloads: 5 },
  ],
};
const raw: GitHubRelease = {
  id: 1,
  tag_name: "v1",
  html_url: release.url,
  published_at: release.publishedAt,
  prerelease: false,
  draft: false,
};
test("platform inference respects Darwin, OS tokens, distributions and ambiguous archives", () => {
  for (const name of [
    "app-win-x64.zip",
    "app_windows_arm64.zip",
    "app.msi",
    "app.exe",
  ])
    assert.equal(assetPlatform(name), "Windows");
  for (const name of ["app-linux.tar.gz", "app.AppImage", "app.deb", "app.rpm"])
    assert.equal(assetPlatform(name), "Linux");
  for (const name of [
    "app-darwin-arm64.zip",
    "app.dmg",
    "app.pkg",
    "app-macos.zip",
  ])
    assert.equal(assetPlatform(name), "macOS");
  for (const name of ["checksums.txt", "app-arm64.zip", "app-source.tar.gz"])
    assert.equal(assetPlatform(name), "Other");
  assert.equal(releaseDownloads(release), 15);
  assert.deepEqual(platformDownloads([release]), {
    Windows: 10,
    Linux: 5,
    macOS: 0,
    Other: 0,
  });
});
test("daily snapshots replace the UTC day, retain stable release IDs and bound retention", () => {
  let o = recordDownloads(
    undefined,
    [release],
    1,
    false,
    "2025-01-01T01:00:00Z",
  );
  o = recordDownloads(o, [release], 1, false, "2025-01-01T20:00:00Z");
  assert.equal(o.history.length, 1);
  o = recordDownloads(
    o,
    [{ ...release, id: 2 }],
    2,
    false,
    "2025-01-02T01:00:00Z",
  );
  assert.equal(o.history[0].counts["1"], 15);
  assert.equal(o.history[1].counts["1"], undefined);
  for (let i = 2; i < 400; i++)
    o = recordDownloads(
      o,
      [release],
      1,
      false,
      new Date(Date.UTC(2025, 0, 1 + i)).toISOString(),
    );
  assert.equal(o.history.length, 366);
  assert.deepEqual(downloadObservationSchema.parse(o), o);
});
test("collection paginates releases and assets, includes prereleases, excludes drafts and honors designated latest", async () => {
  const paths: string[] = [];
  const o = await collectDownloads(async <T>(path: string): Promise<T> => {
    paths.push(path);
    if (path === "/releases/latest") return raw as T;
    if (path === "/releases?per_page=100&page=1")
      return Array.from({ length: 100 }, (_, i) => ({
        ...raw,
        id: i + 1,
        draft: i > 1,
        prerelease: i === 1,
      })) as T;
    if (path === "/releases?per_page=100&page=2") return [] as T;
    if (path === "/releases/1/assets?per_page=100&page=1")
      return Array.from({ length: 100 }, (_, i) => ({
        id: i,
        name: "app.exe",
        download_count: 2,
      })) as T;
    if (path === "/releases/1/assets?per_page=100&page=2")
      return [{ id: 101, name: "app-linux.deb", download_count: 3 }] as T;
    return [] as T;
  });
  assert.equal(o.status, "ok");
  assert.equal(o.latestId, 1);
  assert.equal(o.releases.length, 2);
  assert.equal(releaseDownloads(o.releases[0]), 203);
  assert.ok(paths.includes("/releases?per_page=100&page=2"));
  assert.ok(paths.includes("/releases/1/assets?per_page=100&page=2"));
});
test("no releases is confirmed zero; prerelease-only has no stable latest; failures retain history", async () => {
  const empty = await collectDownloads(async <T>() => [] as T);
  assert.equal(empty.status, "ok");
  assert.equal(empty.releases.length, 0);
  assert.equal(empty.latestId, null);
  assert.ok(empty.observedAt);
  const pre = await collectDownloads(
    async <T>(path: string) =>
      (path.startsWith("/releases?")
        ? [{ ...raw, prerelease: true }]
        : []) as T,
  );
  assert.equal(pre.status, "ok");
  assert.equal(pre.latestId, null);
  assert.equal(pre.releases.length, 1);
  const prior = recordDownloads(undefined, [release], 1, false);
  const failed = await collectDownloads(async () => {
    throw new Error("Rate limited");
  }, prior);
  assert.equal(failed.status, "failed");
  assert.equal(failed.error, "Rate limited");
  assert.deepEqual(failed.history, prior.history);
  assert.equal(failed.observedAt, prior.observedAt);
  const limit = await collectDownloads(
    async <T>() =>
      Array.from({ length: 100 }, () => ({ ...raw, draft: true })) as T,
    prior,
  );
  assert.equal(limit.status, "failed");
  assert.deepEqual(limit.releases, prior.releases);
});

test("repository refresh persists download history independently of activity and manual versions", async () => {
  const { mkdtemp, rm } = await import("node:fs/promises");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const { generateKeyPairSync } = await import("node:crypto");
  const { mutate, readRegistry, closeStore } = await import("../lib/store");
  const { makeProject, projectInput, emptyObservation } =
    await import("../lib/domain");
  const { refreshRepository } = await import("../lib/github");
  const { portableInput } = await import("../lib/portable");
  const dir = await mkdtemp(join(tmpdir(), "harbor-downloads-"));
  Object.assign(process.env, {
    DATABASE_URL: "",
    LIBSQL_URL: "",
    HARBOR_DATABASE_PATH: join(dir, "db"),
    HARBOR_SESSION_SECRET: "download-test-secret-longer-than-thirty-two",
    GITHUB_APP_ID: "123",
    GITHUB_CLIENT_ID: "id",
    GITHUB_CLIENT_SECRET: "secret",
    GITHUB_APP_PRIVATE_KEY: generateKeyPairSync("rsa", {
      modulusLength: 2048,
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
      publicKeyEncoding: { type: "spki", format: "pem" },
    }).privateKey,
  });
  const originalFetch = global.fetch;
  let downloadFailure = false,
    issueFailure = false;
  global.fetch = async (input) => {
    const path = new URL(String(input)).pathname;
    if (path.endsWith("/access_tokens"))
      return Response.json({ token: "fixture" });
    if (path === "/repositories/1")
      return Response.json({
        full_name: "owner/app",
        html_url: "https://github.com/owner/app",
        archived: false,
      });
    if (path === "/repos/owner/app/releases")
      return downloadFailure
        ? new Response("rate limited", { status: 429 })
        : Response.json([raw]);
    if (path.endsWith("/releases/latest")) return Response.json(raw);
    if (path.endsWith("/releases/1/assets"))
      return Response.json([{ id: 1, name: "app.exe", download_count: 12 }]);
    if (path === "/graphql")
      return Response.json(
        issueFailure
          ? { errors: [{ message: "unavailable" }] }
          : {
              data: {
                repository: {
                  open: { totalCount: 2 },
                  closed: { totalCount: 3 },
                },
              },
            },
      );
    if (path.endsWith("/languages")) return Response.json({ TypeScript: 1 });
    if (path.endsWith("/branches")) return Response.json([]);
    throw Error("Unexpected path " + path);
  };
  try {
    const p = makeProject(
      projectInput.parse({ name: "App", manualIntent: "Finished" }),
    );
    p.repositories = [
      {
        id: "repo",
        githubId: 1,
        installationId: 1,
        fullName: "owner/app",
        url: "https://github.com/owner/app",
        role: "Main",
        observation: emptyObservation(),
      },
    ];
    await mutate((r) => {
      r.installations = [1];
      r.projects.push(p);
    });
    await refreshRepository("repo");
    let saved = (await readRegistry()).projects[0];
    assert.equal(saved.repositories[0].downloads?.status, "ok");
    assert.equal(saved.repositories[0].downloads?.history[0].counts["1"], 12);
    assert.equal(saved.manualIntent, "Finished");
    assert.equal(saved.version, 1);
    assert.equal(saved.updatedAt, p.updatedAt);
    downloadFailure = true;
    await refreshRepository("repo");
    saved = (await readRegistry()).projects[0];
    assert.equal(saved.repositories[0].downloads?.status, "failed");
    assert.equal(saved.repositories[0].downloads?.history[0].counts["1"], 12);
    assert.equal(saved.repositories[0].observation.status, "ok");
    downloadFailure = false;
    issueFailure = true;
    await refreshRepository("repo");
    saved = (await readRegistry()).projects[0];
    assert.equal(saved.repositories[0].downloads?.status, "ok");
    assert.equal(saved.repositories[0].observation.status, "failed");
    const registry = await readRegistry();
    const portable = portableInput.parse({
      ...registry,
      format: "harbor",
      schemaVersion: 1,
    });
    assert.deepEqual(
      portable.projects[0].repositories[0].downloads,
      saved.repositories[0].downloads,
    );
  } finally {
    global.fetch = originalFetch;
    await closeStore();
    await rm(dir, { recursive: true, force: true });
  }
});

test("Obsidian bundles count once in totals, platform breakdowns and history", () => {
  const plugin: DownloadRelease = {
    ...release,
    id: 2,
    assets: [
      { id: 3, name: "manifest.json", platform: "Other", downloads: 50 },
      { id: 4, name: "main.js", platform: "Other", downloads: 23 },
      { id: 5, name: "styles.css", platform: "Other", downloads: 20 },
      { id: 6, name: "checksums.txt", platform: "Other", downloads: 1 },
    ],
  };
  assert.equal(releaseDownloads(plugin), 20);
  assert.deepEqual(platformDownloads([release, plugin]), {
    Windows: 10,
    Linux: 5,
    macOS: 0,
    Other: 20,
  });
  const snapshot = recordDownloads(undefined, [release, plugin], 2, false);
  assert.deepEqual(snapshot.history[0].counts, { 1: 15, 2: 20 });
  assert.equal(plugin.assets[0].downloads, 50);
  const pair = plugin.assets.slice(0, 2);
  assert.equal(releaseDownloads({ ...plugin, assets: pair }), 23);
  pair[0].downloads = 0;
  assert.equal(releaseDownloads({ ...plugin, assets: pair }), 0);
  assert.equal(releaseDownloads({ ...release, assets: [] }), 0);
  assert.equal(
    releaseDownloads({ ...release, assets: [...release.assets, pair[1]] }),
    38,
  );
});
