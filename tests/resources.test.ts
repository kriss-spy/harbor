import { test } from "node:test";
import assert from "node:assert/strict";
import { detectResourceLink, resourceKind } from "../lib/resources";

test("resource detection recognizes video links and builds player URLs from validated IDs", () => {
  for (const url of [
    "https://youtu.be/dQw4w9WgXcQ?t=25",
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ&start=25",
    "https://m.youtube.com/shorts/dQw4w9WgXcQ?start=25",
    "https://www.youtube.com/live/dQw4w9WgXcQ?start=25",
    "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?start=25",
  ]) {
    const link = detectResourceLink(url)!;
    assert.equal(link.provider, "YouTube");
    assert.equal(link.kind, "video");
    assert.equal(link.role, "Video");
    assert.equal(
      link.preview?.url,
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?start=25",
    );
  }
  assert.equal(
    detectResourceLink("https://youtube.com/@channel")?.preview,
    undefined,
  );
  assert.equal(
    detectResourceLink("https://youtube.com/watch?v=invalid")?.preview,
    undefined,
  );
  assert.equal(
    detectResourceLink("https://vimeo.com/76979871/privatehash")?.preview?.url,
    "https://player.vimeo.com/video/76979871?h=privatehash",
  );
  assert.equal(
    detectResourceLink("https://player.vimeo.com/video/76979871?h=privatehash")
      ?.preview?.url,
    "https://player.vimeo.com/video/76979871?h=privatehash",
  );
  assert.equal(
    detectResourceLink("https://b23.tv/abc123")?.provider,
    "Bilibili",
  );
  assert.equal(
    detectResourceLink("https://www.bilibili.com/video/BV12345")?.kind,
    "video",
  );
  const direct = detectResourceLink(
    "https://cdn.example.com/demo.MP4?signature=keep",
  )!;
  assert.deepEqual(direct.preview, {
    type: "video",
    url: "https://cdn.example.com/demo.MP4?signature=keep",
  });
  assert.equal(direct.destination, "cdn.example.com/demo.MP4");
});

test("resource detection distinguishes launch and discussion destinations from generic links", () => {
  assert.equal(
    detectResourceLink("https://www.producthunt.com/posts/harbor")?.kind,
    "launch",
  );
  assert.equal(
    detectResourceLink("https://www.producthunt.com/products/harbor")?.role,
    "Launch",
  );
  for (const url of [
    "https://old.reddit.com/r/SideProject/comments/abc123/my_launch/",
    "https://www.reddit.com/r/SideProject/s/abc123",
    "https://redd.it/abc123",
  ]) {
    assert.equal(detectResourceLink(url)?.provider, "Reddit");
    assert.equal(detectResourceLink(url)?.kind, "discussion");
  }
  assert.equal(
    detectResourceLink("https://reddit.com/r/SideProject")?.kind,
    "link",
  );
  assert.equal(
    detectResourceLink(
      "https://reddit.com/r/SideProject/comments/abc123/title/",
    )?.destination,
    "r/SideProject",
  );
  assert.equal(
    detectResourceLink("https://vercel.com/team/project")?.role,
    "Dashboard",
  );
  assert.equal(
    detectResourceLink("https://demo.vercel.app")?.role,
    "Deployment",
  );
  assert.equal(
    detectResourceLink("https://npmjs.com/package/harbor")?.role,
    "Package",
  );
  assert.equal(
    detectResourceLink("https://custom.example/docs")?.provider,
    "custom.example",
  );
  assert.equal(resourceKind("https://example.com/clip", "Devlog"), "video");
  assert.equal(resourceKind("https://example.com/clip", "Demo"), "video");
});

test("untrusted URLs cannot spoof providers or inject a player URL", () => {
  for (const url of [
    "",
    "not a url",
    "javascript:alert(1)",
    "file:///demo.mp4",
    "data:video/mp4,abc",
    "https://secret@example.com/demo.mp4",
  ])
    assert.equal(detectResourceLink(url), null);
  for (const url of [
    "https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ",
    "https://evil-producthunt.com/posts/test",
    "https://reddit.com.evil.example/comments/abc",
  ]) {
    assert.equal(detectResourceLink(url)?.kind, "link");
    assert.equal(detectResourceLink(url)?.preview, undefined);
  }
  const link = detectResourceLink(
    "https://youtube.com/watch?v=dQw4w9WgXcQ&origin=https://evil.example&autoplay=1",
  )!;
  assert.equal(
    link.preview?.url,
    "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
  );
});

test("resource cards retain legacy hidden entries, preserve manual order, and defer players", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { ResourcesPane } = await import("../components/ResourcesPane");
  const first = {
    id: "post",
    name: "Legacy post",
    url: "https://reddit.com/r/SideProject/comments/abc/title",
    provider: "Reddit",
    role: "Discussion",
    externalId: "",
    hidden: true,
    pinned: false,
  };
  const pinned = {
    ...first,
    id: "demo",
    name: "Pinned demo",
    url: "https://youtu.be/dQw4w9WgXcQ",
    provider: "YouTube",
    role: "Demo",
    hidden: false,
    pinned: true,
  };
  const resources = [first, pinned];
  const html = renderToStaticMarkup(
    createElement(ResourcesPane, {
      resources,
      readOnly: true,
      onAdd: () => {},
      onEdit: () => {},
    }),
  );
  assert.ok(html.includes("Legacy post"));
  assert.ok(html.indexOf("Legacy post") < html.indexOf("Pinned demo"));
  assert.equal(resources[0], first);
  assert.doesNotMatch(html, /<iframe|<video|aria-label="Edit /);
  assert.match(html, /aria-label="Preview Pinned demo"/);
});

test("editing resource fields preserves stored manual and empty providers", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { ResourceFields } = await import("../components/ResourceFields");
  for (const provider of ["", "Custom archive", "YouTube"]) {
    const html = renderToStaticMarkup(
      createElement(ResourceFields, {
        resource: {
          url: "https://youtu.be/dQw4w9WgXcQ",
          name: "Demo",
          provider,
          role: "Devlog",
          externalId: "legacy-id",
        },
      }),
    );
    assert.ok(html.includes(`name="provider" value="${provider}"`));
    assert.match(html, /name="role" value="Devlog"/);
    assert.match(html, /name="externalId"[^>]*value="legacy-id"/);
    assert.match(html, /Use automatic detection/);
  }
});

test("resource icons identify providers and fall back to the resource role", async () => {
  const { resourceIcon } = await import("../lib/resources");
  const { existsSync } = await import("node:fs");
  const examples = [
    [
      "https://community.obsidian.md/plugins/opencode",
      "plugin marketplace",
      "Package",
      "building-store",
    ],
    [
      "https://github.com/owner/example-plugin/releases",
      "GitHub",
      "Package",
      "brand-github",
    ],
    ["https://pkmer.cn/docs/opencode", "pkmer", "Other", "book-2"],
    ["https://launch.pages.grok.bot", "Grok Bot", "", "robot"],
    ["https://youtu.be/dQw4w9WgXcQ", "", "Demo", "brand-youtube"],
    [
      "https://www.producthunt.com/posts/harbor",
      "Custom",
      "Launch",
      "brand-producthunt",
    ],
    [
      "https://reddit.com/r/SideProject/comments/abc/title",
      "",
      "Discussion",
      "brand-reddit",
    ],
    ["https://example.com/documentation", "Custom", "Documentation", "book-2"],
    ["https://example.com/package", "Custom", "Package", "package"],
    ["https://example.com/devlog", "Custom", "Devlog", "movie"],
    [
      "https://example.com/dashboard",
      "Custom",
      "Dashboard",
      "layout-dashboard",
    ],
    ["https://example.com/unknown", "Custom", "Other", "link"],
  ];
  for (const [url, provider, role, icon] of examples) {
    assert.equal(resourceIcon({ url, provider, role }), `tabler:${icon}`);
    assert.ok(
      existsSync(
        new URL(`../public/icons/tabler/${icon}.svg`, import.meta.url),
      ),
    );
  }
});
