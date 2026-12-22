# Harbor operations

## Persistent storage and schema

Self-hosted default: SQLite at `/var/lib/harbor/harbor.db`; set `HARBOR_DATABASE_PATH`. Keep this path independent of application release directories. Hosted SQLite uses `LIBSQL_URL` plus `LIBSQL_AUTH_TOKEN`. Vercel uses a dedicated Postgres `DATABASE_URL`.

Schema v1 creates `harbor_registry(id,revision,data)` lazily and idempotently. The typed registry is one canonical JSON document, suitable for the specified single-owner 10–100+ project portfolio. Atomic revision compare-and-swap prevents lost writes on SQLite/libSQL and Postgres. Record versions additionally reject stale manual edits; observations retain a separate provenance object. Mutations retry CAS contention at most 12 times and return 409 if still busy. Application code and portable exports identify schema version 1.

Registry reads check the database revision on every call but only return the JSON document when it differs from the immutable snapshot held in that server process. Successful writes update the local snapshot. Other processes' changes (including access revocations) are detected on the next read, without a stale-data TTL. Health checks query the revision and optional installation identity without returning the registry document. Browser refresh pauses in hidden tabs and resumes when visible. This reduces database network transfer for unchanged reads; cold server processes and external changes still download the whole document, so the free allowance is not guaranteed. Check Neon Overview usage after deployment, including network transfer and compute hours. Exhausted allowances require a billing-period reset or plan upgrade even after deploying these optimizations.

SQLite creates its parent data directory, and upgrades do not move or recreate an existing file. Never use temporary serverless storage for production. No credentials appear in portable exports. Encrypted GitHub App configuration resides inside the database and needs the original session secret to decrypt.

## Direct self-hosted installation

1. Create a restricted `harbor` service user and `/var/lib/harbor`, `/opt/harbor/releases`, `/etc/harbor` owned appropriately. Install Node 24 and a reverse proxy such as Caddy.
2. Copy a code release into `/opt/harbor/releases/<version>`, run `npm ci` and `npm run build`, and symlink `/opt/harbor/current` to it.
3. Write `/etc/harbor/harbor.env`, mode 0600, containing `NODE_ENV=production`, `HARBOR_DATABASE_PATH=/var/lib/harbor/harbor.db`, `HARBOR_BASE_URL=https://your-domain`, stable `HARBOR_OWNER_GITHUB_ID`, and distinct random secrets for session, bootstrap sign-in, and cron. Keep this file out of source control. Existing GitHub App credentials can be environment variables or encrypted through Settings.
4. Install `deployment/harbor.service` and `deployment/harbor-poll.{service,timer}` to `/etc/systemd/system`. The supplied unit assumes `/usr/bin/node`; adjust for your runtime installation. Run `systemctl daemon-reload`, then `systemctl enable --now harbor.service harbor-poll.timer`.
5. Configure the proxy with the public HTTPS hostname and `reverse_proxy 127.0.0.1:3210`. Expose only proxy ports; the service listens on localhost. Verify `/api/health`, owner sign-in, anonymous API rejection, and capture from a phone.
6. Register/install the read-only GitHub App in Settings, sign in as the stable-ID owner, and grant selected repositories. Organization repositories may require organization approval. Manual refresh and the timer use installation tokens; user login alone does not grant repository access.

The public UI shell and sample portfolio are accessible, while registry data and all registry writes require authentication. Bootstrap sign-in uses a cryptographically random owner key, not a short reusable password. Disable it after GitHub sign-in is verified by removing `HARBOR_BOOTSTRAP_SECRET`. Rotate `HARBOR_SESSION_SECRET` to invalidate sessions, but first re-enter/re-encrypt stored GitHub App configuration because the secret also encrypts that configuration.

## Fifteen-minute polling for Vercel Hobby

Run the supplied poller on an always-on machine. Configure a private environment file with `HARBOR_BASE_URL` and `CRON_SECRET`, pointing at the Vercel production URL. Set `HARBOR_CONFIG_FILE` if it is not `.env.local`. The poller calls the authenticated cron endpoint and logs only the repository count, not tokens or project details.

The systemd timer is configured for two minutes after boot and every 15 minutes after its last execution. Supply the actual Node path, code working directory, service user, and environment path. A system-level timer runs regardless of desktop login; a user timer requires an active user manager or lingering enabled by the operator. Keep cron secrets out of unit files and command-line arguments. The cron handler permits only the configured secret. Normal refresh cadence may be delayed by rate limits, outages, or a stopped scheduler.

`systemctl status harbor-poll.timer` and `journalctl -u harbor-poll.service` show polling health. The UI exposes repository observation times and stale/failed states. A durable four-minute lease coalesces refreshes across instances and can be reclaimed after an interrupted run. One scan bounds branch/history traversal and marks activity partial; it does not claim exhaustive results when bounded.

## Consistent SQLite backup and restore

Use SQLite's online backup API, not a raw copy of a database while writes are active:

```sh
./scripts/backup-sqlite.sh /var/lib/harbor/harbor.db /backups/harbor-2026-10-07.db
```

Requires Node's built-in SQLite backup API (Node 24 recommended). Alternatively, use `sqlite3 /var/lib/harbor/harbor.db ".backup '/backups/harbor.db'"`. Both produce consistent snapshots while writes continue. Back up `/etc/harbor/harbor.env` separately with encrypted off-server storage and restricted access. The database alone cannot recover encrypted GitHub credentials without the session secret and owner configuration.

Restore: stop `harbor.service` and `harbor-poll.timer`, validate the backup with SQLite `PRAGMA integrity_check`, preserve the current database elsewhere, restore the snapshot to the configured path with `harbor` ownership, and restore the matching environment configuration. Remove stale `-wal` / `-shm` sidecars only after the service is stopped and the old database has been preserved. Restart the service and timer, then check health, projects, locations, resources, sessions, saved views, and Trash. For hosted libSQL use its provider's consistent backup/export procedure rather than copying a remote URL.

## PostgreSQL backup and restore

Use a dedicated database and the provider's snapshots/PITR where available. For a consistent logical backup, run `pg_dump --format=custom --file=harbor.dump` with `PGDATABASE`/connection configuration supplied securely. This captures the registry including encrypted credentials and token hashes. Restore into a fresh dedicated database using `pg_restore`, verify health, then deliberately switch Harbor's `DATABASE_URL`. Keep a copy of the original database and the matching session secret until recovery is verified. No other application shares Harbor's registry table.

## Upgrades and portable export

Before an upgrade, make a database and configuration backup. Build a new release, run its typecheck/tests, stop the service, update the `current` symlink, restart, and verify health/read/write. Storage remains outside release paths. Schema v1 initialization is idempotent; future schema changes must add explicit version migrations and a rollback/recovery plan rather than silently replacing documents.

The Settings export is versioned portable metadata, including Trash and relationships. It excludes client credentials, GitHub credentials, and transcripts. It complements database backups; it cannot recover installation authentication. CLI `export --json` retrieves the same portable metadata.

## Second beta upgrade and recovery

Back up the canonical database before upgrading. Additive appearance migration captures existing colors/intent baselines; no project intent or GitHub activity policy changes. Deploy the beta server before installing the beta CLI. Keep the existing session secret: App credentials, provider credentials and member verification tokens are encrypted with it.

New GitHub App manifests configure signed webhooks automatically. Existing Apps need webhook URL/events/secret and optional PR/Actions read permissions; see V2-SECOND-BETA.md. Configure a scheduler with CRON_SECRET for GitHub recovery and hourly provider destination recovery. Provider finance imports run locally through the CLI; no AWS/Stripe credentials need to be added to the web host. The companion remains opt-in on each source machine.

Portable export deliberately excludes credentials and active membership authority. Database backup recovery retains encrypted grants with the original secret; portable migration requires reconnecting integrations and issuing fresh member invitations. Portable merge rejects conflicting IDs and validates the relationship graph. Removing an imported resource/finance entry or linked session retains its exclusion identity; do not delete those tombstones during cleanup.

Service-worker updates use versioned caches and delete older Harbor shell caches. They never cache API/auth responses. If offline capture is unavailable, reconnect and load the installable web app to obtain the current shell; device drafts remain in IndexedDB. Login and send queued ideas explicitly. Revoked membership or provider permissions yield errors/unknown coverage and preserve prior records.

## Builtin release updates

The owner configures updates in Settings. This does not enable updates for client tokens or members, install system services, publish releases, or change repository visibility. Production credentials must remain in the existing deployment environment.

For Vercel, configure the exact project/team and a token scoped to that project, connect the release repository through Vercel's GitHub integration, and set `HARBOR_BASE_URL` to the canonical HTTPS origin. Private releases need a GitHub token with release read access. Deployment Protection requires an automation bypass secret for staged and canonical health probes. Credentials may be saved encrypted in Settings or provided via the documented optional environment variables. A selected release is pinned to the manifest commit and deployed with production settings and automatic domain assignment disabled. The service checks the staged deployment before requesting promotion and then checks the canonical site. Failed canonical health after a two-minute grace requests rollback. A completed update exposes Restore previous release in Settings.

Vercel API contracts follow the official [create-deployment API](https://vercel.com/docs/rest-api/deployments/create-a-new-deployment), the pinned-commit Git source shape in [Vercel OpenAPI](https://openapi.vercel.sh), and the [Vercel CLI promotion implementation](https://github.com/vercel/vercel/blob/main/packages/cli/src/commands/promote/request-promote.ts). `autoAssignCustomDomains: false` follows the installed Vercel CLI's `--skip-domain` request. Integration tests exercise these requests with controlled provider responses; live account permissions and deployment behavior still require an installation-specific staged test.

Recovery copies are stored in the new additive `harbor_update_backups(id,created_at,data)` table. SQLite/libSQL and Postgres create it lazily only when an update begins. It does not replace or move the canonical registry. The copy includes the registry and its read revision, including encrypted credentials, but excludes update progress. Creation enables Postgres row-level security and revokes table privileges from PUBLIC and existing anon/authenticated roles before inserting the snapshot. Keep this table private under the same server-only database role. As with the existing registry, recovery requires the original session secret; download copies only to private storage. Database loss requires external provider/off-server backups, not another table in the same database. No automatic backup retention is applied in this first protocol.

Updates accept schema 1 only and never run request-supplied migrations or scripts. Schema-changing releases are rejected. Code rollback preserves current registry data instead of restoring stale snapshots over user writes. If a Vercel creation response is lost, reconcile the persisted update ID against recent deployments before any retry. An unconfirmed creation or unresolved production switch enters Needs attention and blocks another update. Inspect Vercel and the retained recovery copy before operator recovery; do not delete a job to bypass an ambiguous deployment.

Normal updates run in bounded post-response work. Owner polling and the existing cron endpoint resume durable phases. When the browser is closed after a serverless timeout, progress depends on the configured scheduler; the Hobby daily fallback may resume only once per day. Keep the existing 15-minute external poller for more timely recovery. The self-hosted helper continues independently of browser/app requests; see [self-hosted updates](SELF-HOSTED-UPDATES.md).

No live releases, deployments, provider configuration, helper installation, migrations, or grants are changed by adding this feature. Versioned artifacts must be published through the [release workflow](RELEASING.md) before independent installations can consume them.

### Local verification, 2026-11-28

The integrated source passes typecheck, 119 application tests, 19 standalone CLI tests, and a Next.js 16.4.5 production build with isolated SQLite configuration. The dependency was patched from 16.4.0 using the official [November security release](https://nextjs.org/blog/november-2026-security-release). Source snapshots packaged in a temporary Git repository produce matching manifests/checksums and extract successfully through the helper's strict reader. No release tag was created in the real repository.

Browser checks used an isolated production server and real owner/API/SQLite requests with controlled GitHub/helper responses. They covered setup, selected-release confirmation, encrypted secret readback, recovery download, background completion after closing/reopening the page, one-job identity, disconnect, and permanent helper rejection. Separate checks verified Settings placement and setup controls at desktop/phone sizes in both themes. Source-level review findings for changed-connection rollback and permanent helper rejection were reproduced with failing tests and fixed. Changing/disconnecting a Vercel connection now invalidates its old rollback action; a permanent helper admission rejection returns a terminal, repairable state.

Vercel deployment/promotion/rollback behavior is covered with controlled provider responses. Real Vercel mutations, live release downloads, real helper systemd actions, and the Postgres backup-table DDL were not executed. The helper itself is tested with controlled commands, real temporary SQLite backups, and local health servers. Production registry/configuration and repository visibility remain unchanged. The app is available locally; provider credentials, helper installation where applicable, and the first published release remain installation/release tasks.
