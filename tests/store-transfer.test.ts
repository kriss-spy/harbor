import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient, type Client } from "@libsql/client";
import { closeStore, mutate, readRegistry } from "../lib/store";
import { handleApi } from "../lib/api";
import { authorize, hash } from "../lib/auth";
import type { Registry } from "../lib/domain";

test("unchanged registry reads and health checks do not repeatedly return the document", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "harbor-transfer-"));
  process.env.DATABASE_URL = "";
  process.env.LIBSQL_URL = "";
  process.env.HARBOR_DATABASE_PATH = join(dir, "db");
  const external = createClient({
    url: `file:${process.env.HARBOR_DATABASE_PATH}`,
  });
  const execute = external.execute;
  let returnedDocumentBytes = 0;
  // Observe real SQL result payloads without replacing query execution.
  t.mock.method(
    Object.getPrototypeOf(external),
    "execute",
    async function (this: Client, ...args: Parameters<Client["execute"]>) {
      const result = await execute.apply(this, args);
      for (const row of result.rows) {
        if (typeof row.data === "string")
          returnedDocumentBytes += Buffer.byteLength(row.data);
      }
      return result;
    },
  );
  try {
    await mutate((r) => {
      // An opaque field makes unnecessary downloads measurable.
      r.github = "x".repeat(500_000);
      r.tokens.push({
        id: "client",
        name: "client",
        hash: hash("secret"),
        scope: "read",
        createdAt: new Date().toISOString(),
        revokedAt: null,
      });
    });
    await closeStore();
    returnedDocumentBytes = 0;
    const first = await readRegistry();
    const firstDownload = returnedDocumentBytes;
    assert.ok(firstDownload >= 500_000);
    first.settings.activityDays = 99;
    for (let i = 0; i < 100; i++) {
      assert.equal((await readRegistry()).settings.activityDays, 7);
    }
    assert.equal(
      returnedDocumentBytes,
      firstDownload,
      "unchanged reads should download the document only once",
    );
    const health = await handleApi(new Request("http://localhost/api/health"), [
      "health",
    ]);
    assert.equal(health.status, 200);
    assert.equal(
      returnedDocumentBytes,
      firstDownload,
      "health must not download registry data",
    );
    assert.equal(
      (
        await authorize(
          new Request("http://localhost/api/registry", {
            headers: { Authorization: "Bearer secret" },
          }),
        )
      ).id,
      "client",
    );

    // Another instance changes the document and revokes access.
    const changed: Registry = { ...first, sessionEpoch: 42, tokens: [] };
    await external.execute({
      sql: "UPDATE harbor_registry SET revision=revision+1, data=? WHERE id=1",
      args: [JSON.stringify(changed)],
    });
    assert.equal((await readRegistry()).sessionEpoch, 42);
    assert.ok(returnedDocumentBytes > firstDownload);
    const afterExternalWrite = returnedDocumentBytes;
    await assert.rejects(
      authorize(
        new Request("http://localhost/api/registry", {
          headers: { Authorization: "Bearer secret" },
        }),
      ),
      /valid client token/,
    );
    assert.equal(returnedDocumentBytes, afterExternalWrite);

    await Promise.all(
      Array.from({ length: 4 }, () =>
        mutate((r) => {
          r.sessionEpoch++;
        }),
      ),
    );
    assert.equal(
      (await readRegistry()).sessionEpoch,
      46,
      "concurrent CAS retries retain every write",
    );
    const afterWrites = returnedDocumentBytes;
    await readRegistry();
    assert.equal(returnedDocumentBytes, afterWrites);

    await closeStore();
    const coldHealth = await handleApi(
      new Request("http://localhost/api/health"),
      ["health"],
    );
    assert.equal(coldHealth.status, 200);
    assert.equal(
      returnedDocumentBytes,
      afterWrites,
      "cold health must not download the registry either",
    );
    await readRegistry();
    assert.ok(
      returnedDocumentBytes > afterWrites,
      "closing the store clears its snapshot",
    );
    t.diagnostic(
      `101 unchanged reads: ${firstDownload} document bytes instead of ${firstDownload * 101}`,
    );
  } finally {
    await closeStore();
    external.close();
    t.mock.restoreAll();
    await rm(dir, { recursive: true, force: true });
  }
});
