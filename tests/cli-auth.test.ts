import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { handleApi } from "../lib/api";
import { closeStore } from "../lib/store";

test("CLI login validates the real API and persisted login respects token revocation", async () => {
  const directory = await mkdtemp(join(tmpdir(), "harbor-cli-auth-"));
  process.env.HARBOR_DATABASE_PATH = join(directory, "registry.db");
  delete process.env.DATABASE_URL;
  delete process.env.LIBSQL_URL;
  process.env.HARBOR_SESSION_SECRET =
    "cli-auth-integration-session-secret-longer-than-32";
  process.env.HARBOR_BOOTSTRAP_SECRET = "test-owner-secret";
  const server = createServer(async (req, res) => {
    try {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const response = await handleApi(
        new Request(
          `http://127.0.0.1:${(server.address() as { port: number }).port}${req.url}`,
          {
            method: req.method,
            headers: req.headers as Record<string, string>,
            body: raw || undefined,
          },
        ),
        new URL(req.url!, "http://localhost").pathname.slice(5).split("/"),
      );
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(await response.text());
    } catch {
      res.writeHead(500);
      res.end();
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const config = join(directory, "credentials", "config.json");
  const executable = resolve("cli/src/harbor.ts");
  const loader = createRequire(import.meta.url).resolve("tsx");
  const cli = (args: string[], input = "") =>
    new Promise<{ code: number | null; out: string; err: string }>(
      (resolveRun, reject) => {
        const child = spawn(
          process.execPath,
          ["--import", loader, executable, ...args],
          {
            cwd: tmpdir(),
            env: {
              ...process.env,
              HARBOR_URL: "",
              HARBOR_TOKEN: "",
              HARBOR_CONFIG_PATH: config,
            },
            stdio: ["pipe", "pipe", "pipe"],
          },
        );
        let out = "",
          err = "";
        child.stdout.on("data", (data) => {
          out += data;
        });
        child.stderr.on("data", (data) => {
          err += data;
        });
        child.on("error", reject);
        child.on("close", (code) => resolveRun({ code, out, err }));
        child.stdin.on("error", () => {});
        child.stdin.end(input);
      },
    );
  try {
    const login = await fetch(base + "/api/auth/bootstrap", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ secret: "test-owner-secret" }),
    });
    const cookie = login.headers.get("set-cookie")!.split(";")[0];
    const created = (await (
      await fetch(base + "/api/tokens", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify({ name: "CLI integration", scope: "read" }),
      })
    ).json()) as { token: string; id: string };
    const result = await cli(
      ["login", "--url", base, "--token-stdin", "--json"],
      created.token + "\n",
    );
    assert.equal(result.code, 0, result.err);
    assert.equal(JSON.parse(result.out).authenticated, true);
    assert.ok(!(result.out + result.err).includes(created.token));
    assert.equal(
      JSON.parse(await readFile(config, "utf8")).token,
      created.token,
    );
    const listed = await cli(["projects", "list", "--json"]);
    assert.equal(listed.code, 0, listed.err);
    assert.deepEqual(JSON.parse(listed.out).items, []);
    assert.equal((await cli(["auth", "status"])).code, 0);
    assert.equal(
      (
        await fetch(base + "/api/tokens/" + created.id, {
          method: "DELETE",
          headers: { Cookie: cookie },
        })
      ).status,
      200,
    );
    const revoked = await cli(["auth", "status"]);
    assert.equal(revoked.code, 1);
    assert.match(revoked.err, /invalid or revoked/);
    assert.ok(!revoked.err.includes(created.token));
    assert.equal((await cli(["logout"])).code, 0);
    await assert.rejects(readFile(config), { code: "ENOENT" });
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolveClose) =>
      server.close(() => resolveClose()),
    );
    await closeStore();
    await rm(directory, { recursive: true, force: true });
  }
});
