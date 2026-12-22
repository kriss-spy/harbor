# Self-hosted updates

The updater runs independently of the browser and application process. It supports Linux, systemd, Node 24, and a local SQLite database with Harbor schema version 1. Postgres, hosted libSQL, remote SQLite, and schema migrations are unsupported. The helper refuses these configurations before stopping the application.

This document describes operator setup. The repository does not install units, grant privileges, or start the updater automatically.

## Installation layout

Keep production data and secrets outside release directories:

```text
/opt/harbor/updater/updater.mjs       fixed helper, maintained by the operator
/opt/harbor/releases/<version>       old release
/opt/harbor/current                  symlink to the active release
/var/lib/harbor/harbor.db            production database
/etc/harbor/harbor.env               production configuration, mode 0600
/etc/harbor/updater.env              helper configuration, mode 0600
```

The helper writes durable jobs, backup directories, and a process lock under `/opt/harbor/releases/.updater`. These files contain private installation data. Restrict this directory to the service user. Keep old release directories, job files, and backups until recovery and retention policies permit deletion. Disk space must accommodate the source archive, dependencies, build, previous releases, and database snapshots. No automatic deletion policy runs.

Use a dedicated `harbor` account for the app and helper. The supplied units use this account. The account needs read access to production configuration and SQLite files. It needs write access to releases, the parent of `current`, and the database directory. The helper runs npm lifecycle scripts from authenticated release sources. Release publishers and this account must therefore be trusted with this installation. The build environment excludes production variables, release tokens, and production database paths. This environment separation does not sandbox malicious release code from files readable by the same account.

Keep the fixed helper outside `current`. A release activation must not change the running helper's executable. Upgrade this helper separately after reviewing its protocol and recovery behavior.

## Configuration

Set these variables in the private helper environment file:

| Variable                    | Meaning                                                                                           |
| --------------------------- | ------------------------------------------------------------------------------------------------- |
| `HARBOR_UPDATER_TOKEN`      | Required shared random token, at least 32 characters. Use a distinct token.                       |
| `HARBOR_UPDATER_PORT`       | Loopback port. Default `3211`. Bind address is always `127.0.0.1`.                                |
| `HARBOR_RELEASES_DIR`       | Required absolute release directory.                                                              |
| `HARBOR_CURRENT_LINK`       | Required absolute active release symlink. Its target must be inside the release directory.        |
| `HARBOR_DATABASE_PATH`      | Required absolute production SQLite file. Must match the production environment file.             |
| `HARBOR_ENV_FILE`           | Required absolute production environment file.                                                    |
| `HARBOR_SERVICE`            | App systemd unit. Default `harbor.service`.                                                       |
| `HARBOR_POLL_SERVICE`       | Optional polling service to stop during activation.                                               |
| `HARBOR_POLL_TIMER`         | Optional polling timer to stop during activation. Previously active timers restart afterward.     |
| `HARBOR_HEALTH_URL`         | Default `http://127.0.0.1:3210/api/health`. Must use HTTP on `127.0.0.1`.                         |
| `HARBOR_RELEASE_REPOSITORY` | Default `kriss-spy/harbor`. Requests must match this repository.                                  |
| `HARBOR_RELEASE_TOKEN`      | Optional GitHub token with access to private release assets. Never returned through HTTP or logs. |

Example without secrets:

```ini
HARBOR_RELEASES_DIR=/opt/harbor/releases
HARBOR_CURRENT_LINK=/opt/harbor/current
HARBOR_DATABASE_PATH=/var/lib/harbor/harbor.db
HARBOR_ENV_FILE=/etc/harbor/harbor.env
HARBOR_SERVICE=harbor.service
HARBOR_POLL_SERVICE=harbor-poll.service
HARBOR_POLL_TIMER=harbor-poll.timer
HARBOR_RELEASE_REPOSITORY=kriss-spy/harbor
```

Add the token privately. Configure the application's owner API with the matching helper address and token. Do not expose the helper through a reverse proxy or publish its port. Every helper route requires `Authorization: Bearer <token>`, including health checks and unknown routes.

The production environment file must use `NAME=value`, optional whole-value single or double quotes, blank lines, and whole-line comments. Export statements, multiline values, and shell expansion are unsupported. A nonempty `DATABASE_URL`, `LIBSQL_URL`, or `VERCEL` rejects updates. `HARBOR_DATABASE_PATH` must equal the configured absolute path. Preserve the production session secret throughout updates.

## Narrow systemd privileges

Review `deployment/harbor-updater.service` before an operator installs it. Adjust its Node path and filesystem permissions for the host. It uses `NoNewPrivileges=true` and runs without root or sudo. Its `systemctl` calls use `/usr/bin/systemctl` with separate arguments. Request bodies cannot select commands, unit names, download hosts, or filesystem paths.

The operator must grant only start/stop/restart for the configured app, poll service, and timer. A narrowly scoped polkit rule can authorize `org.freedesktop.systemd1.manage-units` for user `harbor` when both `action.lookup("unit")` and `action.lookup("verb")` match exact allowlists. Do not authorize wildcard units, daemon reload, unit-file changes, arbitrary commands, or all `manage-units` actions. For the default names, the unit allowlist is `harbor.service`, `harbor-poll.service`, and `harbor-poll.timer`; the verb allowlist is `start`, `stop`, and `restart`. Systemd status queries such as `is-active` normally need no elevated authorization.

The helper currently invokes stop and start. Restart permission is only needed if the operator's wrapper or future reviewed version uses it. A user authorized for these units can interrupt Harbor. Keep application users and other service accounts outside this authorization. Because app and helper share an account, a compromise of that account also compromises its control permissions.

The supplied unit permits writes under `/opt/harbor` to replace the `current` symlink atomically. Keep unrelated applications outside that directory. Configuration under `/etc/harbor` remains read-only to the service. Do not add generic passwordless sudo or run npm as root.

After an operator installs the helper and grants these permissions, enable the service through the host's normal change process. This implementation does not perform installation or privilege changes.

## HTTP contract

Authenticated `GET /health` returns exactly:

```json
{ "ok": true, "format": 1, "storage": "sqlite" }
```

Authenticated `POST /jobs` accepts:

```json
{
  "id": "d8d7a5c1-f4dc-4e0f-a965-becae89ee5c8",
  "release": {
    "format": 1,
    "version": "2.0.0",
    "commit": "0123456789abcdef0123456789abcdef01234567",
    "schemaVersion": 1,
    "archive": {
      "name": "harbor-2.0.0.tar.gz",
      "sha256": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
      "size": 123456
    }
  },
  "assetId": 123456,
  "repository": "kriss-spy/harbor"
}
```

The helper derives `https://api.github.com/repos/<configured repository>/releases/assets/<assetId>`. It accepts no arbitrary download URL. Redirects must use HTTPS on GitHub's API, website, or release asset hosts. The private token is sent only to the original API origin.

The helper flushes the queued job to disk before returning HTTP 202. Execution continues in the helper process after the client disconnects. Repeating the job ID and normalized payload returns the existing job with HTTP 202. A changed payload returns 409. Reuse the same ID after an uncertain HTTP response. Read the result with authenticated `GET /jobs/<id>`.

Job responses contain `id`, `status`, `message`, `version`, and `updatedAt`. They optionally contain `previousVersion` and `backupPath`. Status is one of `queued`, `building`, `backing-up`, `restarting`, `checking`, `complete`, `rolled-back`, or `failed`. Private command output, internal requests, environment contents, and tokens are excluded. Messages identify the failed phase without exposing child-process output. A build failure mentions dependency and Next.js security requirements. Fix the release or build prerequisites; the helper does not apply insecure Next.js bypasses.

Requests have a 16 KiB body limit. Archives have a 128 MiB compressed limit, a 512 MiB expanded tar limit, and a 30,000-entry limit. Only regular files and directories under `harbor/` are accepted. Symlinks, hard links, device nodes, tar extensions, duplicate entries, and path traversal are rejected. Excluded paths include `.git`, `.next`, `node_modules`, `data`, `.npmrc`, and environment files other than `.env.example`. The manifest at `harbor/release.json` must match `format`, `version`, `commit`, and `schemaVersion`. `harbor/package.json` must name `harbor` and match the release version.

## Activation and recovery

The helper serializes jobs across one installation. An operating-system socket lock rejects a second process. It checks existing SQLite storage, downloads and verifies the exact archive size and SHA-256, extracts into a separate staging directory, and runs `npm ci --include=dev` followed by `npm run build`.

Builds receive a temporary home, npm cache, database path, and build-only secrets. They do not load the production environment file. Each command has a 20-minute timeout. Command failure leaves the active symlink and production service unchanged. Partial staging directories remain available for operator inspection; do not execute them manually against production.

After building, the helper records activation intent durably. It stops the configured poller and app. It then uses Node's SQLite online backup API to create `harbor.db`, alongside a matching `harbor.env` snapshot. Both files have mode 0600. It flushes the backups, atomically replaces `current`, starts the app, and checks health up to 30 times. Each health request has a three-second timeout and checks `ok`, SQLite storage, schema version 1, and the requested version and commit. Health redirects are rejected. An active polling timer restarts as part of service recovery.

When activation or health fails, the helper stops the new service, restores the previous symlink, and starts the previous release. Rollback verifies the previous version and SQLite storage. Older health responses can omit `schemaVersion`. The live database and environment file remain intact: same-schema rollback does not restore stale snapshots over writes. The backup remains a separate recovery checkpoint.

After a helper crash, queued jobs can resume. A build interrupted before activation fails without retrying its build. A job with durable activation intent always restores the previous release before reporting `rolled-back`. It never blindly completes or retries a partial switch. If recovery fails, the helper records failure and blocks further admissions. It also retains this block across restarts. Existing job records remain readable.

For manual recovery:

1. Stop the updater to prevent concurrent control.
2. Stop the application, polling service, and polling timer.
3. Inspect the failed job and its recorded previous release and backup directory.
4. Restore `current` to the recorded previous release.
5. If data recovery is necessary, follow `docs/OPERATIONS.md` to validate and restore the matching database and environment snapshots.
6. Start the application and verify its health, version, and private records.
7. Restore the polling timer if it was active.
8. Preserve a copy of the failed job before removing its job JSON from `.updater` to clear the recovery block.
9. Restart the updater and verify its authenticated health endpoint.

Backups contain credentials and private records. Apply restricted retention and encrypted off-host backup policies. Never delete recovery evidence while the installation is unhealthy.

## Verification scope

Run the helper tests with Node 24:

```sh
node --test tests/self-updater.test.ts
```

The tests exercise real tar/gzip bytes, HTTP authentication, durable idempotency, serialized jobs, SQLite online backup, isolated build variables, release rejection, crash recovery, and health rollback. They inject build and systemd commands. A controlled HTTP server verifies actual health response matching. Redirect tests verify private-token origin restrictions.

The tests do not install or exercise real systemd privileges, download a live release, or run a full Next.js production build. Verify these host-specific prerequisites on a staging installation before enabling production updates.
