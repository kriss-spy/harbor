import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { handleApi } from "../lib/api";
import { closeStore, mutate, readRegistry } from "../lib/store";
import { legacyAppearance, metadataIcon } from "../lib/appearance";
import {
  projectInput,
  makeProject,
  portableExport,
  freshRegistry,
} from "../lib/domain";
import { importPortable } from "../lib/portable";
test("appearance aliases, pinned validation, and portable unknown references", () => {
  assert.equal(metadataIcon("Postgres"), metadataIcon("PostgreSQL"));
  assert.equal(metadataIcon("Next.js"), "devicon:nextjs");
  assert.equal(metadataIcon("CLI", true), "tabler:terminal");
  assert.equal(
    projectInput.safeParse({
      name: "x",
      appearance: { icon: "tabler:missing-made-up", color: "blue" },
    }).success,
    false,
  );
  const r = freshRegistry();
  const p = makeProject(projectInput.parse({ name: "Legacy" }));
  r.projects.push(p);
  const data = portableExport(r);
  data.projects[0].appearance = {
    icon: "devicon:future-library",
    color: "rose",
  };
  const target = freshRegistry();
  assert.deepEqual(importPortable(target, data), { imported: 1, skipped: 0 });
  assert.equal(target.projects[0].appearance?.icon, "devicon:future-library");
  assert.equal(
    portableExport(target).projects[0].appearance.icon,
    "devicon:future-library",
  );
  assert.deepEqual(importPortable(target, data), { imported: 0, skipped: 1 });
});
test("legacy migration is stable through rename, omitted PATCH, conflict and export/import", async () => {
  const dir = await mkdtemp(join(tmpdir(), "harbor-appearance-"));
  process.env.HARBOR_DATABASE_PATH = join(dir, "db");
  process.env.DATABASE_URL = "";
  process.env.LIBSQL_URL = "";
  process.env.HARBOR_BOOTSTRAP_SECRET = "appearance-owner";
  process.env.HARBOR_SESSION_SECRET = "appearance-secret-at-least-32-chars";
  let cookie = "";
  const call = async (path: string, method = "GET", input?: unknown) => {
    const res = await handleApi(
      new Request("http://localhost/api/" + path, {
        method,
        headers: {
          Cookie: cookie,
          "Content-Type": "application/json",
          "Idempotency-Key": "appearance-create",
        },
        body: input === undefined ? undefined : JSON.stringify(input),
      }),
      path.split("/"),
    );
    return { res, data: await res.json() };
  };
  try {
    cookie = (
      await call("auth/bootstrap", "POST", { secret: "appearance-owner" })
    ).res.headers
      .get("set-cookie")!
      .split(";")[0];
    const created = (await call("projects", "POST", { name: "original" })).data;
    await mutate((r) => {
      delete r.projects[0].appearance;
    });
    const migrated = (await call("projects/" + created.id)).data;
    assert.deepEqual(migrated.appearance, legacyAppearance("original"));
    const renamed = await call("projects/" + created.id, "PATCH", {
      version: 1,
      name: "x",
    });
    assert.deepEqual(renamed.data.appearance, migrated.appearance);
    const changed = await call("projects/" + created.id, "PATCH", {
      version: 2,
      appearance: { icon: "devicon:react", color: "cyan" },
    });
    assert.equal(changed.res.status, 200);
    assert.equal(
      (
        await call("projects/" + created.id, "PATCH", {
          version: 2,
          appearance: { icon: "tabler:rocket", color: "green" },
        })
      ).res.status,
      409,
    );
    const edited = await call("projects/" + created.id, "PATCH", {
      version: 3,
      description: "unrelated",
    });
    assert.deepEqual(edited.data.appearance, {
      icon: "devicon:react",
      color: "cyan",
    });
    assert.deepEqual(edited.data.languages, []);
    const renamedColor = await call("projects/" + created.id, "PATCH", {
      version: 4,
      name: "Renamed expanded color",
    });
    assert.equal(renamedColor.res.status, 200);
    assert.equal(
      (await call("projects/" + created.id)).data.appearance.color,
      "cyan",
    );
    await closeStore();
    assert.equal((await readRegistry()).projects[0].appearance?.color, "cyan");
    const data = (await call("export")).data;
    const target = freshRegistry();
    importPortable(target, data);
    assert.deepEqual(target.projects[0].appearance, edited.data.appearance);
    const token = (
      await call("tokens", "POST", { name: "read", scope: "read" })
    ).data;
    const denied = await handleApi(
      new Request("http://localhost/api/projects/" + created.id, {
        method: "PATCH",
        headers: {
          Authorization: "Bearer " + token.token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          version: 4,
          appearance: { icon: "tabler:rocket", color: "green" },
        }),
      }),
      ["projects", created.id],
    );
    assert.equal(denied.status, 403);
  } finally {
    await closeStore();
    await rm(dir, { recursive: true, force: true });
  }
});

test("all named colors survive validation and portable round trips; legacy mapping stays fixed", async () => {
  const { projectColors } = await import("../lib/appearance");
  const original = ["violet", "green", "blue", "amber", "rose"];
  for (let length = 0; length < 30; length++) {
    assert.equal(
      legacyAppearance("x".repeat(length)).color,
      original[length % 5],
    );
  }
  assert.equal(new Set(projectColors).size, 16);
  for (const color of projectColors) {
    const source = freshRegistry();
    source.projects.push(
      makeProject(
        projectInput.parse({
          name: color,
          appearance: { icon: "tabler:folder", color },
        }),
      ),
    );
    const target = freshRegistry();
    importPortable(target, portableExport(source));
    assert.equal(target.projects[0].appearance?.color, color);
    assert.equal(portableExport(target).projects[0].appearance.color, color);
  }
  for (const color of ["#123456", "unknown", "", "Blue"]) {
    assert.equal(
      projectInput.safeParse({
        name: "x",
        appearance: { icon: "tabler:folder", color },
      }).success,
      false,
    );
  }
});

test("expanded palette foregrounds meet 4.5:1 contrast in both themes", async () => {
  const { readFile } = await import("node:fs/promises");
  const css = await readFile(
    new URL("../app/globals.css", import.meta.url),
    "utf8",
  );
  function luminance(hex: string) {
    const rgb = hex
      .match(/[a-f0-9]{2}/g)!
      .map((v) => parseInt(v, 16) / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
  }
  for (let index = 5; index < 16; index++) {
    const rule = css.match(new RegExp(`\\.color-${index} \\{([^}]+)`))![1];
    const pairs = [
      ...rule.matchAll(/light-dark\((#[a-f0-9]+), (#[a-f0-9]+)\)/g),
    ];
    assert.equal(pairs.length, 2);
    for (const theme of [1, 2]) {
      const values = pairs
        .map((pair) => luminance(pair[theme]))
        .sort((a, b) => b - a);
      assert.ok(
        (values[0] + 0.05) / (values[1] + 0.05) >= 4.5,
        `color-${index}, theme ${theme}`,
      );
    }
  }
});
