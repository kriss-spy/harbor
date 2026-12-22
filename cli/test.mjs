import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { chmod, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import test from "node:test";

const executable = fileURLToPath(new URL("./dist/harbor.js", import.meta.url));
function run(args, extraEnv = {}, input = "") {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [executable, ...args], {
      cwd: tmpdir(),
      env: {
        ...process.env,
        HARBOR_URL: "",
        HARBOR_TOKEN: "",
        HARBOR_CONFIG_PATH: join(
          tmpdir(),
          `harbor-no-config-${randomUUID()}.json`,
        ),
        ...extraEnv,
      },
      stdio: ["pipe", "pipe", "pipe"],
    });
    let out = "",
      err = "";
    child.stdout.on("data", (data) => {
      out += data;
    });
    child.stderr.on("data", (data) => {
      err += data;
    });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, out, err }));
    child.stdin.on("error", () => {});
    child.stdin.end(input);
  });
}

test("help and CLI version work outside the checkout without credentials", async () => {
  const version = await run(["--version"]);
  assert.equal(version.code, 0);
  const metadata = JSON.parse(
    await readFile(new URL("./package.json", import.meta.url), "utf8"),
  );
  assert.equal(version.out.trim(), metadata.version);
  const help = await run(["--help"]);
  assert.equal(help.code, 0);
  assert.match(help.out, /Usage: harbor/);
  assert.equal((await run(["projects", "list"])).code, 2);
});

test("login persists verified credentials, isolates overrides, and logout removes them", async () => {
  const directory = await mkdtemp(join(tmpdir(), "harbor-auth-test-"));
  const path = join(directory, "private", "config.json");
  const env = { HARBOR_CONFIG_PATH: path };
  const requests = [];
  const server = createServer((req, res) => {
    requests.push({ url: req.url, auth: req.headers.authorization });
    const valid = [
      "Bearer saved-test-token",
      "Bearer override-test-token",
    ].includes(req.headers.authorization);
    res.writeHead(valid ? 200 : 401, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify(
        valid
          ? { items: [{ id: "fixture", name: "Fixture" }], total: 1 }
          : { error: "Invalid token" },
      ),
    );
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const url = `http://127.0.0.1:${server.address().port}`;
  try {
    const login = await run(
      ["login", "--url", url + "/", "--token-stdin", "--json"],
      env,
      "saved-test-token\n",
    );
    assert.equal(login.code, 0, login.err);
    assert.deepEqual(JSON.parse(login.out), {
      authenticated: true,
      url,
      configPath: path,
    });
    assert.doesNotMatch(login.out + login.err, /saved-test-token/);
    assert.deepEqual(JSON.parse(await readFile(path, "utf8")), {
      version: 1,
      url,
      token: "saved-test-token",
    });
    if (process.platform !== "win32") {
      assert.equal((await stat(path)).mode & 0o777, 0o600);
      assert.equal(
        (await stat(join(directory, "private"))).mode & 0o777,
        0o700,
      );
    }
    const listed = await run(["projects", "list", "--json"], env);
    assert.equal(listed.code, 0, listed.err);
    assert.equal(JSON.parse(listed.out).items[0].id, "fixture");
    assert.equal(requests.at(-1).auth, "Bearer saved-test-token");
    const status = await run(["auth", "status", "--json"], env);
    assert.equal(status.code, 0, status.err);
    assert.equal(JSON.parse(status.out).source, "saved");
    assert.doesNotMatch(status.out + status.err, /saved-test-token/);
    assert.equal(
      (
        await run(
          ["auth", "login", "--url", url, "--token-stdin"],
          env,
          "invalid-token\n",
        )
      ).code,
      1,
    );
    assert.equal(
      JSON.parse(await readFile(path, "utf8")).token,
      "saved-test-token",
      "failed login must preserve saved credentials",
    );
    const before = requests.length;
    for (const value of [
      "http://remote.example",
      "https://user:password@example.com",
      "https://example.com?token=bad",
      "not-a-url",
    ]) {
      const rejected = await run(
        ["login", "--url", value, "--token-stdin"],
        env,
        "saved-test-token\n",
      );
      assert.equal(rejected.code, 2);
      assert.doesNotMatch(
        rejected.out + rejected.err,
        /saved-test-token|password/,
      );
    }
    assert.equal(requests.length, before);
    assert.equal(
      (
        await run(["projects", "list"], {
          ...env,
          HARBOR_URL: "https://other.example",
        })
      ).code,
      2,
      "never send saved credentials to a different env backend",
    );
    const overridden = await run(["projects", "list"], {
      ...env,
      HARBOR_URL: url,
      HARBOR_TOKEN: "override-test-token",
    });
    assert.equal(overridden.code, 0);
    assert.equal(requests.at(-1).auth, "Bearer override-test-token");
    assert.equal(
      JSON.parse(await readFile(path, "utf8")).token,
      "saved-test-token",
    );
    assert.equal((await run(["login", "--url"], env)).code, 2);
    assert.equal(
      (await run(["login", "--url", url], env)).code,
      2,
      "non-interactive token input must be explicit",
    );
    assert.equal((await run(["auth", "logout", "--json"], env)).code, 0);
    await assert.rejects(readFile(path), { code: "ENOENT" });
    assert.equal((await run(["projects", "list"], env)).code, 2);
    assert.equal(
      (await run(["logout"], env)).code,
      0,
      "logout can be repeated",
    );
    await writeFile(path, '{"token":"secret-malformed-config"}', {
      mode: 0o600,
    });
    const corrupt = await run(["auth", "status"], env);
    assert.equal(corrupt.code, 2);
    assert.doesNotMatch(corrupt.out + corrupt.err, /secret-malformed-config/);
    assert.equal((await run(["--help"], env)).code, 0);
    assert.equal((await run(["logout"], env)).code, 0);
    if (process.platform !== "win32") {
      await chmod(directory, 0o755);
      const custom = {
        HARBOR_CONFIG_PATH: join(directory, "existing-directory.json"),
      };
      assert.equal(
        (
          await run(
            ["login", "--url", url, "--token-stdin"],
            custom,
            "saved-test-token\n",
          )
        ).code,
        0,
      );
      assert.equal(
        (await stat(directory)).mode & 0o777,
        0o755,
        "saving in an existing directory must not change its permissions",
      );
      assert.equal((await stat(custom.HARBOR_CONFIG_PATH)).mode & 0o777, 0o600);
    }
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
  }
});

test("project version reaches the API and stale writes retain conflict exit status", async () => {
  const requests = [];
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    requests.push({
      method: req.method,
      path: req.url,
      auth: req.headers.authorization,
      data: JSON.parse(body),
    });
    res.writeHead(requests.length === 1 ? 200 : 409, {
      "Content-Type": "application/json",
    });
    res.end(
      JSON.stringify(
        requests.length === 1
          ? { id: "test", version: 8 }
          : { error: "Conflict" },
      ),
    );
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const env = {
      HARBOR_URL: `http://127.0.0.1:${server.address().port}`,
      HARBOR_TOKEN: "test-token",
    };
    const args = [
      "projects",
      "update",
      "test",
      "--version",
      "7",
      "--data",
      '{"name":"Updated"}',
      "--json",
    ];
    const updated = await run(args, env);
    assert.equal(updated.code, 0);
    assert.equal(JSON.parse(updated.out).version, 8);
    assert.deepEqual(requests[0], {
      method: "PATCH",
      path: "/api/projects/test",
      auth: "Bearer test-token",
      data: { name: "Updated", version: 7 },
    });
    assert.equal((await run(args, env)).code, 3);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});

test("coding agents can set and clear manual Last worked with generic versioned project updates", async () => {
  const requests = [];
  const server = createServer(async (req, res) => {
    let text = "";
    for await (const chunk of req) text += chunk;
    const data = JSON.parse(text);
    requests.push({ method: req.method, path: req.url, data });
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        id: "project",
        version: data.version + 1,
        manualLastWorkedAt: data.manualLastWorkedAt,
      }),
    );
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const env = {
      HARBOR_URL: `http://127.0.0.1:${server.address().port}`,
      HARBOR_TOKEN: "manual-work-test-token",
    };
    for (const [version, date] of [
      [1, "2026-10-09T12:00:00Z"],
      [2, null],
    ]) {
      const result = await run(
        [
          "projects",
          "update",
          "project",
          "--version",
          String(version),
          "--data",
          JSON.stringify({ manualLastWorkedAt: date }),
          "--json",
        ],
        env,
      );
      assert.equal(result.code, 0);
      assert.equal(JSON.parse(result.out).manualLastWorkedAt, date);
      assert.deepEqual(requests.at(-1), {
        method: "PATCH",
        path: "/api/projects/project",
        data: { manualLastWorkedAt: date, version },
      });
    }
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});
