import { createClient, type Client } from "@libsql/client";
import postgres from "postgres";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { freshRegistry, type Registry, DomainError } from "./domain";
import { appearanceOf } from "./appearance";
function migrateRegistry(r: Registry) {
  for (const p of r.projects) {
    p.appearance = appearanceOf(p);
    p.intentSetAt ??= p.updatedAt;
  }
  return r;
}
let sqlite: Client | undefined;
let pg: ReturnType<typeof postgres> | undefined;
let initialized: Promise<void> | undefined;
// Keep immutable JSON, not shared Registry objects. Every read still checks the
// database revision, including auth reads, so other instances' writes are visible.
let cachedSnapshot: { revision: number; data: string } | undefined;
function connection() {
  if (process.env.DATABASE_URL) {
    pg ??= postgres(process.env.DATABASE_URL, {
      max: 2,
      idle_timeout: 5,
      connect_timeout: 15,
      prepare: false,
    });
    return { pg };
  }
  if (!sqlite) {
    if (process.env.VERCEL && !process.env.LIBSQL_URL)
      throw new DomainError(
        503,
        "Persistent storage is not configured. Set DATABASE_URL or LIBSQL_URL.",
      );
    const path = resolve(
      /* turbopackIgnore: true */ process.env.HARBOR_DATABASE_PATH ||
        "./data/harbor.db",
    );
    if (!process.env.LIBSQL_URL) mkdirSync(dirname(path), { recursive: true });
    sqlite = createClient({
      url: process.env.LIBSQL_URL || `file:${path}`,
      authToken: process.env.LIBSQL_AUTH_TOKEN,
    });
  }
  return { sqlite };
}
async function init() {
  const c = connection();
  if (c.pg) {
    await c.pg`CREATE TABLE IF NOT EXISTS harbor_registry (id integer PRIMARY KEY, revision integer NOT NULL, data text NOT NULL)`;
    await c.pg`INSERT INTO harbor_registry (id,revision,data) VALUES (1,1,${JSON.stringify(freshRegistry())}) ON CONFLICT (id) DO NOTHING`;
  } else {
    await c.sqlite!.execute(
      "CREATE TABLE IF NOT EXISTS harbor_registry (id INTEGER PRIMARY KEY, revision INTEGER NOT NULL, data TEXT NOT NULL)",
    );
    await c.sqlite!.execute({
      sql: "INSERT OR IGNORE INTO harbor_registry (id,revision,data) VALUES (1,1,?)",
      args: [JSON.stringify(freshRegistry())],
    });
  }
}
async function ready() {
  if (!initialized)
    initialized = init().catch((e) => {
      initialized = undefined;
      throw e;
    });
  await initialized;
}
async function snapshot() {
  await ready();
  const c = connection();
  const cached = cachedSnapshot;
  let revision: number, data: string;
  if (c.pg) {
    const [r] =
      await c.pg`SELECT revision, CASE WHEN revision=${cached?.revision ?? -1} THEN NULL ELSE data END AS data FROM harbor_registry WHERE id=1`;
    revision = Number(r.revision);
    data = r.data === null ? cached!.data : String(r.data);
  } else {
    const r = (
      await c.sqlite!.execute({
        sql: "SELECT revision, CASE WHEN revision=? THEN NULL ELSE data END AS data FROM harbor_registry WHERE id=1",
        args: [cached?.revision ?? -1],
      })
    ).rows[0];
    revision = Number(r.revision);
    data = r.data === null ? cached!.data : String(r.data);
  }
  cachedSnapshot = { revision, data };
  return {
    revision,
    registry: migrateRegistry(JSON.parse(data) as Registry),
  };
}
export async function checkStore() {
  await ready();
  const c = connection();
  const rows = c.pg
    ? await c.pg`SELECT revision, data::jsonb->>'installationId' AS installation_id FROM harbor_registry WHERE id=1`
    : (
        await c.sqlite!.execute(
          "SELECT revision, json_extract(data, '$.installationId') AS installation_id FROM harbor_registry WHERE id=1",
        )
      ).rows;
  if (rows.length !== 1) throw new Error("Registry is missing.");
  return typeof rows[0].installation_id === "string"
    ? rows[0].installation_id
    : null;
}
export async function readRegistry() {
  return (await snapshot()).registry;
}
// The callback is synchronous and side-effect free. Atomic CAS prevents lost writes across processes.
export async function mutate<T>(fn: (registry: Registry) => T): Promise<T> {
  for (let attempt = 0; attempt < 12; attempt++) {
    const s = await snapshot();
    const result = fn(s.registry);
    const data = JSON.stringify(s.registry),
      c = connection();
    let changed = false;
    if (c.pg) {
      const rows =
        await c.pg`UPDATE harbor_registry SET data=${data}, revision=revision+1 WHERE id=1 AND revision=${s.revision} RETURNING revision`;
      changed = rows.length === 1;
    } else {
      const r = await c.sqlite!.execute({
        sql: "UPDATE harbor_registry SET data=?, revision=revision+1 WHERE id=1 AND revision=?",
        args: [data, s.revision],
      });
      changed = r.rowsAffected === 1;
    }
    if (changed) {
      cachedSnapshot = { revision: s.revision + 1, data };
      return result;
    }
  }
  throw new DomainError(409, "The registry is busy. Retry after reloading.");
}
export async function closeStore() {
  await pg?.end();
  sqlite?.close();
  pg = undefined;
  sqlite = undefined;
  initialized = undefined;
  cachedSnapshot = undefined;
}

// Recovery copies stay outside portable exports and survive code deployment changes.
export async function saveUpdateBackup(id: string) {
  const s = await snapshot();
  const data = JSON.stringify({
    format: 1,
    revision: s.revision,
    registry: { ...s.registry, updateState: undefined },
  });
  const created = new Date().toISOString();
  const c = connection();
  if (c.pg) {
    await c.pg.begin(async (tx) => {
      await tx`CREATE TABLE IF NOT EXISTS harbor_update_backups (id text PRIMARY KEY, created_at text NOT NULL, data text NOT NULL)`;
      await tx`ALTER TABLE harbor_update_backups ENABLE ROW LEVEL SECURITY`;
      await tx`REVOKE ALL ON TABLE harbor_update_backups FROM PUBLIC`;
      const roles =
        await tx`SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated')`;
      for (const role of roles) {
        if (role.rolname === "anon")
          await tx`REVOKE ALL ON TABLE harbor_update_backups FROM anon`;
        if (role.rolname === "authenticated")
          await tx`REVOKE ALL ON TABLE harbor_update_backups FROM authenticated`;
      }
      await tx`INSERT INTO harbor_update_backups (id,created_at,data) VALUES (${id},${created},${data}) ON CONFLICT (id) DO NOTHING`;
    });
  } else {
    await c.sqlite!.execute(
      "CREATE TABLE IF NOT EXISTS harbor_update_backups (id TEXT PRIMARY KEY, created_at TEXT NOT NULL, data TEXT NOT NULL)",
    );
    await c.sqlite!.execute({
      sql: "INSERT OR IGNORE INTO harbor_update_backups (id,created_at,data) VALUES (?,?,?)",
      args: [id, created, data],
    });
  }
}
export async function readUpdateBackup(id: string): Promise<unknown> {
  await ready();
  const c = connection();
  const value = c.pg
    ? (await c.pg`SELECT data FROM harbor_update_backups WHERE id=${id}`)[0]
        ?.data
    : (
        await c.sqlite!.execute({
          sql: "SELECT data FROM harbor_update_backups WHERE id=?",
          args: [id],
        })
      ).rows[0]?.data;
  if (!value) throw new DomainError(404, "Update recovery copy not found.");
  return JSON.parse(String(value));
}
