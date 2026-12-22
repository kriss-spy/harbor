import { test } from "node:test";
import assert from "node:assert/strict";
import {
  sourceInput,
  sourcesInput,
  sourceFromUrl,
  sourceKey,
  downloadSourcesFor,
  distributionObservationSchema,
} from "../lib/distribution-downloads";
import {
  clearDistributionCache,
  collectDistribution,
} from "../lib/distribution-sync";
import { sampleProjects } from "../lib/sample";

test("source identifiers and linked URLs normalize without accepting arbitrary network destinations", () => {
  assert.deepEqual(
    sourceInput.parse({ provider: "pypi", identifier: "My_Package.Name" }),
    { provider: "pypi", identifier: "my-package-name" },
  );
  assert.equal(
    sourceInput.parse({ provider: "vscode", identifier: "Publisher.Name" })
      .identifier,
    "publisher.name",
  );
  for (const identifier of [
    "../evil",
    "https://localhost/secret",
    "name?next=bad",
    "@scope/../bad",
  ])
    assert.equal(
      sourceInput.safeParse({ provider: "npm", identifier }).success,
      false,
    );
  assert.equal(
    sourceInput.safeParse({
      provider: "npm",
      identifier: "@my-scope/my.package",
    }).success,
    true,
  );
  assert.equal(
    sourcesInput.safeParse([
      { provider: "pypi", identifier: "A_B" },
      { provider: "pypi", identifier: "a-b" },
    ]).success,
    false,
  );
  assert.deepEqual(sourceFromUrl("https://www.npmjs.com/package/@scope/name"), {
    provider: "npm",
    identifier: "@scope/name",
  });
  assert.deepEqual(
    sourceFromUrl(
      "https://marketplace.visualstudio.com/items?itemName=Publisher.Ext",
    ),
    { provider: "vscode", identifier: "publisher.ext" },
  );
  assert.deepEqual(sourceFromUrl("https://pypi.org/project/Some_Package/"), {
    provider: "pypi",
    identifier: "some-package",
  });
  assert.deepEqual(
    sourceInput.parse({ provider: "userstyles", identifier: "31517" }),
    { provider: "userstyles", identifier: "31517" },
  );
  for (const identifier of ["0", "abc", "31517/slug", "https://userstyles.world/style/31517"])
    assert.equal(
      sourceInput.safeParse({ provider: "userstyles", identifier }).success,
      false,
    );
  assert.deepEqual(sourceFromUrl("https://userstyles.world/style/31517"), {
    provider: "userstyles",
    identifier: "31517",
  });
  assert.deepEqual(
    sourceFromUrl("https://userstyles.world/style/31517/twitter-blue-archive"),
    { provider: "userstyles", identifier: "31517" },
  );
  assert.deepEqual(
    sourceFromUrl("https://userstyles.world/api/style/31517.user.css"),
    { provider: "userstyles", identifier: "31517" },
  );
  assert.equal(
    sourceFromUrl("https://userstyles.world.evil.test/style/31517"),
    undefined,
  );
  assert.equal(
    sourceFromUrl("http://userstyles.world/style/31517"),
    undefined,
  );
  assert.equal(
    sourceFromUrl("https://npmjs.com.evil.test/package/a"),
    undefined,
  );
  assert.equal(sourceFromUrl("http://localhost/package/a"), undefined);
  const project = structuredClone(sampleProjects[0]);
  project.downloadSources = [{ provider: "npm", identifier: "@scope/name" }];
  project.resources.push({
    ...project.resources[0],
    id: "npm",
    url: "https://npmjs.com/package/@scope/name",
  });
  project.discoveredDownloadSources = [
    {
      provider: "obsidian",
      identifier: "plugin",
      repository: "unrelated/repo",
    },
  ];
  assert.deepEqual(downloadSourcesFor(project).map(sourceKey), [
    "npm:@scope/name",
  ]);
});

test("Obsidian totals and stable version counts come from directory statistics and are cached", async () => {
  clearDistributionCache();
  let calls = 0;
  const request: typeof fetch = async () => {
    calls++;
    return Response.json({
      plugin: {
        downloads: 400,
        updated: 1792338036000,
        "v1.2.0": 100,
        "1.10.0": 200,
        "2.0.0-beta.1": 100,
      },
    });
  };
  const s = { provider: "obsidian" as const, identifier: "plugin" };
  const first = await collectDistribution(
    s,
    undefined,
    request,
    "2026-10-24T01:00:00Z",
  );
  assert.equal(first.total, 400);
  assert.equal(first.latestVersion, "1.10.0");
  assert.equal(first.versions["1.10.0"], 200);
  assert.equal(first.platforms, null);
  const next = await collectDistribution(
    s,
    first,
    request,
    "2026-10-24T05:00:00Z",
  );
  assert.equal(next.history.length, 1);
  assert.equal(calls, 1);
  assert.deepEqual(distributionObservationSchema.parse(next), next);
  clearDistributionCache();
});

test("Marketplace preserves installs and downloadCount as different metrics, never inventing OS or version counts", async () => {
  let body: any;
  const source = { provider: "vscode" as const, identifier: "publisher.ext" };
  const request: typeof fetch = async (input, init) => {
    assert.equal(
      String(input),
      "https://marketplace.visualstudio.com/_apis/public/gallery/extensionquery",
    );
    body = JSON.parse(String(init?.body));
    return Response.json({
      results: [
        {
          extensions: [
            {
              publisher: { publisherName: "Publisher" },
              extensionName: "Ext",
              versions: [{ version: "1.5.0" }],
              statistics: [
                { statisticName: "install", value: 1200 },
                { statisticName: "downloadCount", value: 340 },
                { statisticName: "averagerating", value: 4.2 },
              ],
            },
          ],
        },
      ],
    });
  };
  const data = await collectDistribution(source, undefined, request);
  assert.equal(data.total, 340);
  assert.equal(data.installs, 1200);
  assert.equal(data.unit, "downloads");
  assert.equal(data.latestVersion, "1.5.0");
  assert.deepEqual(data.versions, {});
  assert.equal(data.platforms, null);
  assert.ok(
    body.filters[0].criteria.some(
      (c: any) => c.filterType === 7 && c.value === "publisher.ext",
    ),
  );
  const fallback = await collectDistribution(source, undefined, async () =>
    Response.json({
      results: [
        {
          extensions: [
            {
              publisher: { publisherName: "publisher" },
              extensionName: "ext",
              statistics: [{ statisticName: "install", value: 0 }],
            },
          ],
        },
      ],
    }),
  );
  assert.equal(fallback.unit, "installs");
  assert.equal(fallback.total, 0);
  assert.equal(fallback.status, "ok");
  const missing = await collectDistribution(source, undefined, async () =>
    Response.json({ results: [{ extensions: [] }] }),
  );
  assert.equal(missing.status, "failed");
  assert.equal(missing.observedAt, null);
});

test("npm keeps dated daily totals separate from rolling-week version counts and supports scoped packages", async () => {
  const paths: string[] = [];
  const request: typeof fetch = async (input) => {
    const url = String(input);
    paths.push(url);
    return Response.json(
      url.includes("/range/")
        ? {
            package: "@scope/pkg",
            start: "2026-10-23",
            end: "2026-10-24",
            downloads: [
              { day: "2026-10-23", downloads: 5 },
              { day: "2026-10-24", downloads: 8 },
            ],
          }
        : url.includes("/versions/")
          ? { package: "@scope/pkg", downloads: { "1.0.0": 30, "2.0.0": 0 } }
          : { name: "@scope/pkg", version: "2.0.0" },
    );
  };
  const data = await collectDistribution(
    { provider: "npm", identifier: "@scope/pkg" },
    undefined,
    request,
  );
  assert.equal(data.status, "ok");
  assert.equal(data.total, null);
  assert.equal(data.period?.count, 13);
  assert.equal(data.latestVersion, "2.0.0");
  assert.equal(data.versions["2.0.0"], 0);
  assert.equal(data.versionPeriod, "last-week");
  assert.ok(paths.every((p) => p.includes("%40scope%2Fpkg")));
  assert.equal(data.platforms, null);
});

test("PyPI excludes mirrors, sums matching OS dates, preserves unknown OS values and suppresses mismatched breakdowns", async () => {
  let mismatch = false;
  const request: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes("pypi.org/pypi"))
      return Response.json({ info: { name: "My_Package", version: "2.0" } });
    if (url.includes("/overall"))
      return Response.json({
        package: "my-package",
        data: [
          { category: "without_mirrors", date: "2026-10-24", downloads: 20 },
          { category: "with_mirrors", date: "2026-10-24", downloads: 1000 },
        ],
      });
    return Response.json({
      package: "my-package",
      data: [
        { category: "Linux", date: "2026-10-24", downloads: mismatch ? 5 : 12 },
        { category: "Darwin", date: "2026-10-24", downloads: 3 },
        { category: "Windows", date: "2026-10-24", downloads: 4 },
        { category: "null", date: "2026-10-24", downloads: 1 },
        { category: "Linux", date: "2025-01-01", downloads: 999 },
      ],
    });
  };
  const source = { provider: "pypi" as const, identifier: "my-package" };
  const data = await collectDistribution(source, undefined, request);
  assert.equal(data.period?.count, 20);
  assert.equal(data.total, null);
  assert.deepEqual(data.platforms, {
    Windows: 4,
    Linux: 12,
    macOS: 3,
    Other: 1,
  });
  assert.deepEqual(data.versions, {});
  mismatch = true;
  const next = await collectDistribution(source, data, request);
  assert.equal(next.status, "ok");
  assert.equal(next.platforms, null);
});

test("failed or invalid registry responses retain last successful data without fabricating zero", async () => {
  clearDistributionCache();
  const s = { provider: "obsidian" as const, identifier: "plugin" };
  const previous = await collectDistribution(
    s,
    undefined,
    async () => Response.json({ plugin: { downloads: 20, "1.0.0": 20 } }),
    "2026-10-24T01:00:00Z",
  );
  clearDistributionCache();
  const failed = await collectDistribution(
    s,
    previous,
    async () => new Response("limited", { status: 429 }),
    "2026-10-25T01:00:00Z",
  );
  assert.equal(failed.status, "failed");
  assert.equal(failed.total, 20);
  assert.deepEqual(failed.history, previous.history);
  assert.equal(failed.observedAt, previous.observedAt);
  clearDistributionCache();
  const invalid = await collectDistribution(s, previous, async () =>
    Response.json({ plugin: { downloads: -2 } }),
  );
  assert.equal(invalid.status, "failed");
  assert.equal(invalid.total, 20);
  const missing = await collectDistribution(
    { provider: "npm", identifier: "a" },
    undefined,
    async (input) =>
      Response.json(
        String(input).includes("/range/")
          ? {
              package: "WRONG",
              start: "2026-10-23",
              end: "2026-10-24",
              downloads: [],
            }
          : String(input).includes("/versions/")
            ? { package: "a", downloads: {} }
            : { name: "a", version: "1.0.0" },
      ),
  );
  assert.equal(missing.status, "failed");
  assert.equal(missing.observedAt, null);
  clearDistributionCache();
});

test("API configuration is versioned; provider refresh discovers Obsidian, caches daily and preserves portfolio state and portable observations", async () => {
  const { mkdtemp, rm } = await import("node:fs/promises");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const { mutate, readRegistry, closeStore } = await import("../lib/store");
  const { makeProject, projectInput, emptyObservation, portableExport } =
    await import("../lib/domain");
  const { portableInput } = await import("../lib/portable");
  const { handleApi } = await import("../lib/api");
  const { refreshProjectDistributions } =
    await import("../lib/distribution-sync");
  const dir = await mkdtemp(join(tmpdir(), "harbor-directories-"));
  Object.assign(process.env, {
    DATABASE_URL: "",
    LIBSQL_URL: "",
    HARBOR_DATABASE_PATH: join(dir, "db"),
    HARBOR_SESSION_SECRET: "directory-test-secret-longer-than-thirty-two",
    HARBOR_BOOTSTRAP_SECRET: "owner-key",
  });
  const originalFetch = global.fetch;
  clearDistributionCache();
  let calls = 0,
    cookie = "";
  global.fetch = async (input) => {
    calls++;
    const path = new URL(String(input)).pathname;
    if (path.endsWith("community-plugins.json"))
      return Response.json([{ id: "my-plugin", repo: "owner/obsidian" }]);
    if (path.endsWith("community-plugin-stats.json"))
      return Response.json({ "my-plugin": { downloads: 200, "1.0.0": 200 } });
    if (path.includes("/range/"))
      return Response.json({
        package: "my-package",
        start: "2026-10-23",
        end: "2026-10-24",
        downloads: [
          { day: "2026-10-23", downloads: 10 },
          { day: "2026-10-24", downloads: 20 },
        ],
      });
    if (path.includes("/versions/"))
      return Response.json({
        package: "my-package",
        downloads: { "1.0.0": 5 },
      });
    if (path.endsWith("/latest"))
      return Response.json({ name: "my-package", version: "1.0.0" });
    throw Error("Unexpected fetch " + input);
  };
  async function call(
    path: string,
    method = "GET",
    input?: unknown,
    bearer?: string,
  ) {
    const response = await handleApi(
      new Request("http://localhost/api/" + path, {
        method,
        headers: {
          Cookie: cookie,
          "Content-Type": "application/json",
          ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
        },
        body: input === undefined ? undefined : JSON.stringify(input),
      }),
      path.split("/"),
      () => {},
    );
    return { response, data: await response.json() };
  }
  try {
    const login = await call("auth/bootstrap", "POST", { secret: "owner-key" });
    cookie = login.response.headers.get("set-cookie")!.split(";")[0];
    const p = makeProject(
      projectInput.parse({ name: "Package", manualIntent: "Finished" }),
    );
    const obsidian = makeProject(
      projectInput.parse({ name: "Plugin", platforms: ["Obsidian"] }),
    );
    obsidian.repositories = [
      {
        id: "obsidian-repo",
        githubId: 1,
        fullName: "owner/obsidian",
        role: "Main",
        url: "https://github.com/owner/obsidian",
        observation: emptyObservation(),
      },
    ];
    await mutate((r) => {
      r.projects.push(p, obsidian);
    });
    const bad = await call(`projects/${p.id}`, "PATCH", {
      version: 1,
      downloadSources: [{ provider: "npm", identifier: "../../bad" }],
    });
    assert.equal(bad.response.status, 422);
    assert.equal(calls, 0);
    const good = await call(`projects/${p.id}`, "PATCH", {
      version: 1,
      downloadSources: [{ provider: "npm", identifier: "my-package" }],
    });
    assert.equal(good.response.status, 200);
    assert.equal(good.data.version, 2);
    const stale = await call(`projects/${p.id}`, "PATCH", {
      version: 1,
      downloadSources: [],
    });
    assert.equal(stale.response.status, 409);
    const refreshed = await call(`projects/${p.id}/refresh`, "POST");
    assert.equal(refreshed.response.status, 200);
    assert.equal(calls, 3);
    await call(`projects/${p.id}/refresh`, "POST");
    assert.equal(
      calls,
      3,
      "Once-daily registry cache survives repeat API calls",
    );
    let saved = (await readRegistry()).projects.find((v) => v.id === p.id)!;
    assert.equal(saved.version, 2);
    assert.equal(saved.updatedAt, good.data.updatedAt);
    assert.equal(saved.manualIntent, "Finished");
    assert.equal(
      saved.downloadObservations?.["npm:my-package"].period?.count,
      30,
    );
    await Promise.all([
      refreshProjectDistributions(obsidian.id),
      refreshProjectDistributions(obsidian.id),
    ]);
    assert.equal(calls, 5, "Directory discovery and stats are coalesced");
    const registry = await readRegistry();
    const plugin = registry.projects.find((v) => v.id === obsidian.id)!;
    assert.equal(downloadSourcesFor(plugin)[0].identifier, "my-plugin");
    assert.equal(plugin.version, 1);
    assert.equal(
      plugin.downloadObservations?.["obsidian:my-plugin"].total,
      200,
    );
    const parsed = portableInput.parse(portableExport(registry));
    assert.deepEqual(
      parsed.projects.find((v) => v.id === obsidian.id)!.downloadObservations,
      plugin.downloadObservations,
    );
    assert.equal(
      "downloadLeases" in portableExport(registry).projects[0],
      false,
    );
    const token = await call("tokens", "POST", {
      name: "Read only",
      scope: "read",
    });
    const readonly = await call(
      `projects/${p.id}`,
      "PATCH",
      { version: 2, downloadSources: [] },
      token.data.token,
    );
    assert.equal(readonly.response.status, 403);
    const noRefresh = await call(
      `projects/${p.id}/refresh`,
      "POST",
      {},
      token.data.token,
    );
    assert.equal(noRefresh.response.status, 403);
  } finally {
    global.fetch = originalFetch;
    clearDistributionCache();
    await closeStore();
    await rm(dir, { recursive: true, force: true });
  }
});

test("UserStyles.world follows canonical style redirect, parses total/weekly installs, and rejects bad redirects or missing stats", async () => {
  const seen: string[] = [];
  const source = { provider: "userstyles" as const, identifier: "31517" };
  const request: typeof fetch = async (input, init) => {
    const url = String(input);
    seen.push(`${url}:${init?.redirect}`);
    if (url === "https://userstyles.world/style/31517") {
      return new Response(null, {
        status: 303,
        headers: { location: "/style/31517/twitter-blue-archive" },
      });
    }
    return new Response(
      `<section id="stats">
        <p class="total-views"><span class="minw">Total views</span>232</p>
        <p class="total-installs"><span class="minw">Total installs</span>1,435</p>
        <p class="weekly-installs"><span class="minw">Weekly installs</span>175</p>
      </section>`,
      { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
    );
  };
  const data = await collectDistribution(
    source,
    undefined,
    request,
    "2026-12-12T05:00:00Z",
  );
  assert.equal(data.status, "ok");
  assert.equal(data.unit, "installs");
  assert.equal(data.total, 1435);
  assert.equal(data.installs, 1435);
  assert.deepEqual(data.period, {
    start: "2026-12-06",
    end: "2026-12-12",
    count: 175,
  });
  assert.deepEqual(data.versions, {});
  assert.equal(data.platforms, null);
  assert.deepEqual(seen, [
    "https://userstyles.world/style/31517:manual",
    "https://userstyles.world/style/31517/twitter-blue-archive:error",
  ]);
  assert.deepEqual(distributionObservationSchema.parse(data), data);

  const badRedirect = await collectDistribution(source, undefined, async () =>
    new Response(null, {
      status: 302,
      headers: { location: "https://evil.example/style/31517/x" },
    }),
  );
  assert.equal(badRedirect.status, "failed");
  assert.equal(badRedirect.observedAt, null);

  const missingStats = await collectDistribution(
    source,
    data,
    async () => new Response("<html><body>Not found</body></html>", { status: 200 }),
    "2026-12-13T05:00:00Z",
  );
  assert.equal(missingStats.status, "failed");
  assert.equal(missingStats.total, 1435);
  assert.equal(missingStats.observedAt, "2026-12-12T05:00:00Z");
});
