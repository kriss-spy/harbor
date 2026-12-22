import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const worker = readFileSync(
  new URL("../public/sw.js", import.meta.url),
  "utf8",
);
const origin = "http://localhost:3210";

function serve(online: boolean) {
  type FetchEvent = {
    request: Request;
    respondWith: (response: Promise<Response>) => void;
  };
  let handle!: (event: FetchEvent) => void;
  const cache = {
    match: async (request: Request) =>
      request.url.endsWith("/capture.js")
        ? new Response("old shell")
        : undefined,
    put: () => assert.fail("The worker must not save chunks at runtime"),
  };
  runInNewContext(worker, {
    self: {
      location: { origin },
      addEventListener(name: string, listener: typeof handle) {
        if (name === "fetch") handle = listener;
      },
    },
    caches: { open: async () => cache },
    fetch: async () => {
      if (!online) throw new TypeError("Offline");
      return new Response("current chunk");
    },
    URL,
    Response,
  });
  return (path: string) => {
    let result: Promise<Response> | undefined;
    handle({
      request: new Request(new URL(path, origin)),
      respondWith: (response) => {
        result = response;
      },
    });
    return result;
  };
}

test("Online Next chunks always use the browser HTTP cache policy", async () => {
  const request = serve(true);
  for (const file of ["capture.js", "Harbor.js"]) {
    const response = await request("/_next/static/chunks/" + file);
    assert.equal(await response?.text(), "current chunk");
  }
  assert.equal(request("/api/registry"), undefined);
  assert.equal(request("/auth/github"), undefined);
});

test("Offline chunk fallback only uses existing capture assets", async () => {
  const request = serve(false);
  const response = await request("/_next/static/chunks/capture.js");
  assert.equal(await response?.text(), "old shell");
  assert.equal(
    (await request("/_next/static/chunks/Harbor.js"))?.type,
    "error",
  );
});
