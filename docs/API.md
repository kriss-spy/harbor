# Harbor API — v2 first beta (schema v1)

All registry endpoints require an owner or member HttpOnly session or `Authorization: Bearer hbr_…` client token. Client tokens are independently revocable and either read-only or read/write. Token management, configuration, and GitHub App setup require the owner session. Remote clients should use HTTPS. Browser writes enforce same-origin requests; login uses SameSite=Lax HttpOnly cookies and OAuth state verification. Sessions expire after seven days.

GitHub sign-in always begins on the configured `HARBOR_BASE_URL` origin. Requests to `/auth/github` on a staged deployment or alternate hostname first redirect to that canonical origin without setting OAuth cookies, preserving valid invitation tokens. Only the canonical origin creates the state cookie and starts GitHub authorization, so the callback receives that same host-only cookie.

Errors are JSON: `{ "error": "message", "details": optional }`. Codes: 413 oversized request, 401 unauthenticated, 403 unauthorized scope/owner/origin, 404 absent, 409 stale version/duplicate/retry-key conflict, 410 original idempotent result purged, 422 invalid input or unavailable GitHub grant, 428 missing version/retry key, 503 missing persistent storage.

`GET /api/health` is public and checks persistence without revealing records. `GET /api/auth/status` reports sign-in/configuration availability. All other registry reads remain private.

## Records and edits

- `GET /api/projects?search=text&filters=JSON&sort=lastWorked&direction=desc&limit=100&offset=0&trash=false` returns `{items,total,offset,limit,nextOffset}`. Limit caps at 200. Search is case-insensitive name substring matching. Every filter is ANDed. Missing numeric/date observations never match ordinary comparisons. Trashed projects are excluded unless `trash=true`.
- `POST /api/projects` accepts name (required), description, slug, manualIntent, manualLastWorkedAt, labels, languages, databases, platforms, projectType. `manualIntent` accepts Inbox, Active, Paused, Finished, Archived, or null (Automatic), on creation and updates. Defaults: name-only captures manual Inbox intent. Include `Idempotency-Key`; stable UUIDs are suitable.
- `GET /api/projects/:id` returns the project and derived lifecycle/issues. Add `?trash=true` to read a trashed project.
- `PATCH /api/projects/:id` accepts explicitly supplied fields and required current `version`. Omitted fields are preserved. A successful manual edit increments the project version. Stale versions return 409 with `details.currentVersion`; deliberately reapply after reloading.
- `DELETE /api/projects/:id` with `{version}` moves it to Trash.
- `POST /api/projects/:id/restore` with `{version}` restores its relationships.
- `DELETE /api/projects/:id/purge` with `{version,confirm:exactProjectName}` permanently removes a trashed record and releases repository reservations. External resources are never deleted.
- `GET /api/projects/:id/context` includes derived lifecycle, provenance, observation freshness, relationships, and referenced development locations. Credentials and transcripts are excluded.

Idempotency keys are scoped to the owner session principal or individual client-token ID, retained for the life of the registry, including after Trash or purge. Same key + normalized input returns the original project; different input returns 409. A key whose project was explicitly purged returns 410, so it cannot accidentally recreate a deleted project. Save the key before the first request and reuse it after uncertain outcomes. The CLI prints generated keys to stderr before sending.

## Manual Last worked

Project creation and PATCH accept `manualLastWorkedAt`: an ISO timestamp with UTC or an explicit offset, or `null` to clear recorded activity. Timestamps are normalized to UTC and must not be in the future. Omission preserves the current value; older projects need no migration.

Derived `lastWorked` uses the later of the manual timestamp and the latest observed eligible human commit. `lastWorkedSource` is `manual`, `github`, or null; `observedLastWorked` retains the detected commit timestamp. Recorded activity participates in lifecycle computation, filtering, sorting, and grouping, including projects without repositories. Manual lifecycle intent still takes precedence, and confirmed archived repositories remain computed Archived. Provider refreshes preserve manual activity. Export/import preserve it.

Coding agents use the existing read/write client token and versioned update command:

```sh
harbor projects get PROJECT_ID --json
harbor projects update PROJECT_ID --version CURRENT_VERSION --data '{"manualLastWorkedAt":"2026-10-09T12:00:00Z"}' --json
# Read the latest version before clearing it:
harbor projects update PROJECT_ID --version CURRENT_VERSION --data '{"manualLastWorkedAt":null}' --json
```

The existing installed CLI forwards these fields; no CLI upgrade is required. Read-only and project-scoped permissions, stale-version checks, and conflict recovery apply as for any other project edit. `GET /api/health` advertises `features.manualLastWorked: true` on supporting servers.

## Relationships

`/api/projects/:id/resources`, `/working-copies`, `/sessions`, and `/repositories` have GET list, POST add, and DELETE `/:referenceId`. Resources, working copies, and sessions also have PATCH `/:referenceId`. Every mutation includes the parent project's current version and returns the updated project.

`PATCH /api/projects/:id/resources` saves manual order. Send the current project `version` and an `ids` array containing each resource ID exactly once. Header links follow the same order.

After Preview, `GET /api/bilibili/part?bvid=BV1xx411c7mD&p=2` resolves a Bilibili video part. Supply either `bvid` or numeric `aid`. The one-based part number `p` defaults to 1. Harbor sends only the video ID to Bilibili. The response contains numeric `cid` and, when available, `aid`. A missing part returns 404. Unavailable metadata returns 502.

Resource fields: name, provider, role, http/https URL, externalId, pinned, hidden. The hidden field is retained for legacy API/export compatibility; the UI displays and counts every resource in the Resources tab and project list. Overview contains no resource links or visibility toggle. UI edits preserve existing hidden metadata and new resources default to false. Working copy: locationId, path, repositoryId (optional), branch, kind (`copy` or `worktree`), parentId (optional). Worktrees require a parent copy or repository. Sessions: provider (`Codex` or `OpenCode`), reference, title, locationId, optional workingCopyId and lastUsedAt. Related copies and sessions must be on the same location; repositories must belong to the same project. Referenced copies and repository attachments cannot be removed while dependencies remain. Strings never grant filesystem or shell access.

`POST /api/projects/:id/repositories`: `{version,repository:"owner/repo",role?}`. GitHub's stable numeric repository ID determines uniqueness, including projects in Trash. Each repository belongs to at most one project. The App must explicitly grant access.

`POST /api/register`: `{repository:"owner/repo",name?}` plus `Idempotency-Key` atomically creates a project and attaches the selected repository. A pre-existing association returns 409 and its project ID, without creating any project. It starts with automatic lifecycle; before observations exist, computed Inbox is shown.

`POST /api/projects/:id/refresh` explicitly refreshes attached repositories. It does not change manual registry fields or version.

Successful bulk imports, registration, and repository attachment schedule an initial activity refresh after the response. Imports remain atomic and do not wait for GitHub observation requests. The UI shows Awaiting sync or Syncing… until observations arrive and checks for updates every five seconds while initial syncs are pending; normal checks run every minute. Failed observations show Sync failed when no prior activity date exists. The periodic poller retries due observations.

## Profiles and repository selection

`GET /api/auth/status` includes a signed-in identity for scoping browser preferences. Session users receive only their own `profile` on `GET /api/registry`. A client token receives none. Portable exports exclude personal profiles.

`PATCH /api/profile` accepts `{displayName, version}` for the signed-in owner or member, including a viewer. Version starts at zero. Stale writes return 409. Only an owner can rename the shared portfolio with `PATCH /api/settings` and `{portfolioName, nameVersion}`. Use zero for a missing name version. Names have a maximum of 80 characters. Activity threshold updates preserve the name and version.

`GET /api/github/repositories?cursor=0` returns one installation page as `{items, next}` to callers with unrestricted project access. Pass each numeric cursor until `next` is null. Pages contain up to 100 records. The paged endpoint reports incomplete grants above 2,000 per installation. Without a cursor the existing array response remains available. Scoped callers always receive an array of visible project repositories.

## Environments, views, and agents

The UI calls locations Environments. The optional location field `t3EnvironmentId` binds project launches to a T3 Code environment. Set it to an empty string to clear the binding. Stable IDs, routes, field names and CLI flags retain their original spelling.

`GET/POST /api/development-locations`, `PATCH/DELETE /api/development-locations/:id`. Location fields: name, type, hostname, os, connection (metadata). Changes require location version. Renames keep stable IDs. Locations with references cannot be deleted.

`GET/POST /api/views`, `PATCH/DELETE /api/views/:id`. View fields: layout (`table`, `board` or `timeline`), cardFields (defaults to `[]`), name, search, filters, sort, direction, group, groupBy, columns. Changes require the view version. Creation defaults to Table; legacy reads/exports include Table. PATCH without layout preserves the current layout. Board always groups the unique filtered/sorted portfolio by displayed lifecycle; table grouping/columns remain saved independently.

`GET/POST /api/tokens`, `DELETE /api/tokens/:id`, owner only. Creation: `{name,scope:"read"|"write"}`. Plaintext is returned once; only a SHA-256 hash is stored. Revocation takes effect on the next request. Read/write tokens can perform essential registry mutations but cannot administer credentials or other clients.

`GET /api/export`: versioned portable JSON of projects including Trash, relationships, development locations, saved views, and settings. Integration credentials, tokens, retry keys, and session transcripts are excluded. `GET /api/registry` supplies this data plus nonsensitive connection status and owner-visible token metadata for the UI.

`PATCH /api/settings` with `{activityDays:1..3650}`, owner only.

## Filtering

Rule: `{field,operator,value}`. Fields: lifecycle, labels, languages, databases, platforms, projectType, location, workingCopy, provider, open, closed, ratio, lastWorked. Operators: contains, equals, empty, notEmpty, gte, lte, before, after, present, absent. Multi-select containment matches canonical whole values. Postgres/pg-style equivalent `Postgres` normalizes to `PostgreSQL`; JS and TS aliases normalize to JavaScript and TypeScript. Location display names filter `location`; stable location IDs filter `workingCopy` presence/absence. Ratio comparisons use percentages (25 represents 25%). Last-worked comparisons use ISO dates.

Sort: name, lastWorked, updatedAt, lifecycle, open, closed, ratio. Unknown values sort last in either direction. Grouping and column order are saved presentation settings; the backend returns project data independent of them. `group` enables grouping; `groupBy` accepts lifecycle, lastWorked, issues, closedIssues, ratio, languages, databases, platforms, projectType, labels, locations, or resources. Omitted groupBy retains lifecycle behavior for existing views. `columns` is an ordered array of those column keys; Project stays first. Multi-value fields put a project in each matching group, deduplicating repeated values and location IDs. Missing values remain in a final group; numeric zero remains distinct from unknown, partial totals are labeled, and date groups use UTC calendar dates.

## GitHub observation policy

GitHub App selected-repository access supports public, private, and organization repositories. The owner's login identity is checked against the configured stable numeric GitHub ID. OAuth authorization establishes eligible App installations; installation tokens request read-only contents/issues/metadata. The ephemeral user authorization token is never exported or persisted. Re-signing in updates the set of installations, including granted organizations. Organization approval may be required.

Issue totals use GitHub GraphQL repository issue connections, excluding pull requests and avoiding the restrictive REST search quota. Unavailable counts are distinguished from zero. Counts aggregate unique repositories, including archived ones. Missing observations produce partial known subtotals, not fabricated zeroes.

Activity scans commits reachable from current branches, using committer timestamps. Bot identity uses GitHub's Bot account type, `[bot]` login/name, and known dependabot/github-actions/renovate email patterns. Unlinked authors are counted with uncertain attribution flagged. To bound provider load, one scan visits up to 500 branches and 1,000 commits per branch, within a 100-second activity deadline. Anything beyond that is explicitly partial. A bot branch tip never hides a human commit within the scanned history. An incomplete scan never discards a newer already-observed eligible commit. GitHub-detected languages are suggestions, not automatic declarations.

Observation failures keep all successful observations and expose error/freshness/retry guidance. Concurrent refreshes coalesce in-process and use a four-minute durable repository lease across server instances. Pollers retry expired leases. Eligible commits or manually recorded activity drive Active/Paused with an inclusive threshold; no detected or recorded activity computes Inbox. All confirmed archived repositories compute Archived. Any manual status (Inbox/Active/Paused/Finished/Archived) always wins until cleared, including without repositories. Manual status does not create or change observed Last worked timestamps; clearing it to null restores Automatic.

## Session batch import

`GET /api/health` includes `features.sessionImport: {maxSessions:100,maxBytes:262144}`. Deploy this additive server contract before the beta CLI. Schema version remains 1 and existing manual sessions/views remain readable.

`POST /api/projects/:id/sessions/import` requires write access and `Idempotency-Key`. The strict JSON envelope is `{version,locationId,workingCopyId,workingCopyPath,platform:"linux",provider,providerProfile,providerVersion,scannedAt,sessions}`. Each session has only `{reference,title,recordedDirectory,createdAt,lastUsedAt,source,archived}`. Timestamps are ISO UTC strings (session timestamps may be null); source is cli/vscode/exec/appServer/unknown; archive state may be null. Provider is Codex/OpenCode. The API accepts metadata references independently of locally supported adapters. Profile identity is a nonempty string, normally the resolved provider home path.

Limits: 1–100 sessions and 262,144 UTF-8 request bytes. Every record is validated before any write. The location/copy must exist in this project, the copy's path must still match the preview, and every recorded directory must normalize to that Linux absolute path. Stale versions reject the whole batch. Read-only/revoked credentials reject all writes.

Result: `{imported,skipped,importedIds,skippedIds,reconciliation:[{reference,sessionIds}],version}`. Deduplicate by project + location + provider/profile + provider reference, including intra-batch duplicates. Existing matches are skipped without overwriting fields. Matching legacy manual references without profile identity are skipped and reported for explicit reconciliation; manual session PATCH accepts optional `providerProfile` for this deliberate assignment. Provider archive state is provenance and never hides/removes references.

Retry keys share the existing principal-scoped namespace. Same key/input replays the saved result before version rejection, even after later edits; different input conflicts. An import that adds references increments the parent once; a duplicate/reconciliation-only batch leaves its version/updatedAt unchanged. Imported records add providerProfile and provenance (`scannedAt,importedAt,providerVersion,source,recordedDirectory,providerCreatedAt,archived`). Read/list/context/export retain this metadata. Session activity never changes GitHub observations, Last worked, or lifecycle. Removing a reference has no provider-side effect.

See [session discovery](SESSION-DISCOVERY.md) for the preview schema, provider coverage, CLI batching and recovery. Individual batches are atomic; a multi-batch operation can report partial completion.

## Second beta additions

`GET /api/health` advertises version 2.0.0-beta.2 and additive capabilities. Project PATCH supports `appearance:{icon:"tabler:folder",color:"violet"}` and `properties:{DEFINITION_ID:typedValue}`; omitted fields retain their values. Colors are the named values `violet`, `green`, `blue`, `amber`, `rose`, `red`, `orange`, `yellow`, `lime`, `teal`, `cyan`, `sky`, `indigo`, `purple`, `pink`, and `slate`. Arbitrary custom colors are not accepted. API writes and portable imports use the same palette; CLI JSON updates forward these values. Existing saved colors and name-derived legacy defaults remain unchanged. Supported icon IDs are in `/icons/catalog.json`; portable imports preserve syntactically valid unavailable IDs.

- `PATCH /api/projects/bulk`: `{items:[{id,version,patch}]}` (1–200), returns `results` with individual status/project/error. Does not guess conflicting versions.
- `GET/POST /api/property-definitions`, `PATCH/DELETE /api/property-definitions/:id`: owner-only typed definitions; populated definitions cannot be deleted/type-changed. Definition edits require their version.
- `GET /api/reviews`, `PATCH /api/reviews/:eventId`: `{version,status,snoozeUntil}`; statuses open/acknowledged/dismissed. Event IDs should be URL-encoded.
- `GET /api/projects/:id/finance?period=YYYY-MM`, `PATCH .../finance` income; `POST .../finance/entries`, PATCH/DELETE entries/:entryId; recurring CRUD; `POST .../materialize` with through YYYY-MM-DD; `POST .../coverage` with period/currency/costs/revenue. All writes require parent version. `POST .../finance/import` takes `{version,entries}` (1–1000), requires Idempotency-Key and returns imported/updated/skipped/version; original requests replay before version validation.
- Repository registration/attachment accepts `scope:{path,sharedPaths,allowOverlap}`; PATCH repository scope requires parent version and invalidates old scope observations. GET `projects/:id/github-summary` reports repository-wide PR/release/CI coverage.
- Folder-link GET/POST, PATCH/DELETE `/api/projects/:id/folder-links/:id`: fields workingCopyId/includeDescendants/provider/providerProfile/includeArchived/excludedReferences. `POST .../:id/scan` records scannedAt/status/gaps with parent version. `GET/POST /api/projects/:id/companion-reports` reads/stores bounded metadata observations; writes require a matching registered location/host and parent version.
- Owner `GET/POST /api/integrations`, PATCH/DELETE integration/:id, POST integration/:id/sync. Creation takes a read token; public responses exclude it. Writes use integration version; mapping is external destination ID to project ID.
- Owner `GET/POST /api/members`, PATCH `/api/members/:id`: stable GitHub ID, Viewer/Editor, projectIds, canCreate; POST returns one seven-day invitation URL. Revoke with `{version,revoke:true}`. Token creation optionally accepts `projectIds`.
- `POST /api/import`: owner-only portable graph merge; does not overwrite conflicts or import credentials/active invitation authority.
- `POST /api/capture`: project name/description/optional URL with Idempotency-Key creates an Inbox project and URL resource atomically. Membership creation rules apply.
- `POST /api/github/webhook`: raw signed GitHub delivery, X-Hub-Signature-256 and X-GitHub-Delivery. Separate from cookie/token APIs. `GET /api/cron` requires CRON_SECRET bearer.

Project GET queries support `fuzzy=true`, `filterMode=all|any`, per-rule `negated`, `property:DEFINITION_ID` filter/sort keys and `scopeLifecycle` as an independent constraint. Saved views support table/board/timeline, scopeLifecycle, fuzzy/filterMode, custom property columns/sort/groupBy and cardFields. Multivalue custom table groups may repeat rows; boards/timelines remain unique. JSON imports remain schema version 1 with additive optional fields. Read-only and scoped requests exclude unauthorized projects/locations/reviews and cannot manage owner settings.

## Release download observations

Repository reads now include optional `downloads` with status, observedAt, latestId, releases/assets and history. Existing repository refresh, initial sync, webhook queues and periodic refresh collect this metadata using Contents read permission. Counts are repository-wide (including for path-scoped projects), never change Last worked, manual fields or project versions, and survive export/import. Errors retain the last successful download observation independently of commit/issue observation failures. An incomplete scan retains previous data rather than reporting an incomplete total as zero.

Total downloads adds the counts for published releases, including prereleases. Drafts and generated source archives are excluded. By default each release sums uploaded asset counts, including separate platform binaries. Harbor treats a release with both `main.js` and `manifest.json` as an Obsidian plugin. It estimates bundle downloads using the minimum count across those files and `styles.css` if present. The estimate contributes once to Other. Additional uploads are excluded from this estimate. Individual asset counts remain unchanged. Historical snapshots collected before this change retain their original sums. Latest uses GitHub's designated latest stable release. Each asset belongs to Windows, Linux, macOS or Other using explicit filename OS tokens and distribution extensions; architecture-only or unrecognized archives remain Other. These are file downloads, not unique users or installations.

History retains the last observation of each UTC day, up to 366 observations, keyed by stable release IDs. Line charts show cumulative counts, with gaps where no observation exists; historical daily downloads before tracking started cannot be recovered. Deleted releases/assets can lower cumulative totals. Multi-repository projects select one attributed repository at a time. Refresh scans at most ten pages each of releases and assets (100 per page) within a 45-second budget; reaching a limit marks the refresh failed and retains previous counts. No storage migration or additional credentials are required.

## Directory and package downloads

Project creation and versioned PATCH accept optional `downloadSources:[{provider,identifier}]` (up to 20 unique sources). Providers: `obsidian` (community plugin ID), `vscode` (`publisher.extension`), `npm` (including `@scope/package`), `pypi` (normalized package name), and `userstyles` (numeric UserStyles.world style ID). Values are identifiers, never arbitrary fetch URLs. Existing HTTPS directory links in Resources are recognized automatically. Refresh matches linked repositories against Obsidian's official community directory, retaining exact repository attribution. Merely declaring a platform never guesses an npm/PyPI package, Marketplace identity, or UserStyles.world style.

Project reads/context/export include additive `downloadObservations` keyed by `provider:identifier`, plus any `discoveredDownloadSources`. Existing project refresh and authenticated cron refresh these sources independently of GitHub observations, including projects without repositories. Explicit source edits use the normal parent version and access rules; provider observations change neither version, Last worked, updatedAt nor lifecycle. Read-only clients cannot configure or force refresh. Public statistics refresh at most once per 24 hours (failed attempts back off for one hour); concurrent calls coalesce and use durable source leases. Discovery is cached daily and reruns when linked repositories change. Failures preserve the last successful observation and mark it stale. An individual project refresh has a 60-second budget between sources; remaining sources are picked up on later runs.

- Obsidian: `obsidianmd/obsidian-releases/community-plugin-stats.json` supplies total/per-version counts; latest means the highest stable semantic version reported. Platform counts are unavailable. These counts can overlap with GitHub assets.
- VS Marketplace: the public gallery query supplies `downloadCount` and `install` separately. If downloadCount is absent, the primary metric is explicitly labeled installs. Version/OS compatibility never implies version/platform download counts; those chart views remain unavailable.
- npm: the public download-range API supplies a dated recent-period total and daily series; version counts come from the rolling last-week endpoint. The current latest version comes from registry metadata. Monthly totals are not presented as lifetime totals, or added to weekly version counts. No OS breakdown is supplied.
- PyPI: PyPI Stats supplies daily counts excluding known mirrors, and OS data. The recent-period total covers up to 30 reported days; platform charts are enabled only when OS counts reconcile exactly for the same dates. Unrecognized/absent OS values map to Other. PyPI JSON metadata supplies the latest version, but per-version download counts and lifetime totals are unavailable.
- UserStyles.world: the public style page (`https://userstyles.world/style/<id>`, following only the canonical same-origin `/style/<id>/...` redirect) supplies total installs (primary metric, `unit:"installs"`) and weekly installs (`period`). Per-version and OS breakdowns are unavailable. Both `https://userstyles.world/style/<id>` (with or without slug) and `https://userstyles.world/api/style/<id>.user.css` resource links are recognized automatically.

Daily source observations retain up to 366 UTC days. Version snapshots retain up to 20 most downloaded versions plus the latest within that limit; missing counts remain gaps, not zero. Download and install metrics never aggregate across sources. Daily package histories merge provider revisions by UTC date and retain up to 366 observations. Portable import/export preserve source configuration and observations but omit transient refresh leases/discovery-cache state.

Provider references: [Obsidian directory](https://github.com/obsidianmd/obsidian-releases), [VS Code Marketplace client](https://github.com/microsoft/vscode-vsce/blob/main/src/show.ts), [npm download API](https://github.com/npm/registry/blob/main/docs/download-counts.md), [PyPI Stats API](https://pypistats.org/api/), [UserStyles.world](https://userstyles.world/).

## T3 Code session references

Session creation/PATCH, metadata imports, folder links and portable imports accept `provider:"T3 Code"` alongside Codex and OpenCode. T3 thread IDs use the existing `reference` field. Imported identity remains project + location + provider + real profile path + reference. Context and export preserve the provider, profile and metadata provenance. No schema migration is required. Discovery is local and read-only; the hosted API does not open T3 databases or receive transcripts. The companion’s `t3` capability opens a local checkout in a native draft. It cannot resume a session.

## Installation updates

Every `/api/updates` route requires an owner browser session. Read/write client tokens and invited members receive 403. Existing same-origin checks apply to all mutations. No provider credentials, leases, or updater command output are returned.

- `GET /api/updates`: installed version, redacted connection, last release check, selected release, and durable job state.
- `PATCH /api/updates/config`: `{version,provider:"none"|"vercel"|"self-hosted",repository:"owner/repo",channel:"stable"|"preview",projectId?,teamId?,updaterUrl?,releaseToken?,vercelToken?,bypassToken?,updaterToken?}`. Uses a configuration version; blank/omitted tokens preserve saved values. New secrets are encrypted with the installation session secret. Environment token fallbacks are supported. Self-hosted addresses must be literal loopback HTTP origins. Configuration changes are blocked during active jobs.
- `DELETE /api/updates/config`: remove saved connection and credentials when no job is active. Environment-supplied credentials remain in the environment; updates are disabled until a provider is selected again.
- `POST /api/updates/check`: resolve the newest newer eligible release carrying `harbor-release.json`. Verify its version, schema, archive identity/size, and exact Git tag commit. Invalid metadata clears the candidate and returns a bounded error. Stable excludes prereleases; Preview includes both. This checks at most the latest 100 GitHub releases.
- `POST /api/updates/start`: `{releaseId,commit}`. Re-resolve the release and configuration, save a recovery copy, reserve one durable job, then schedule bounded post-response work. Replaying the same active selection returns its existing job. Different active selections conflict. No arbitrary deployment refs, download URLs, or shell commands are accepted.
- `POST /api/updates/progress`: advance one leased step and return status. Browser polling resumes jobs after reconnecting. `/api/cron` also advances a step after checking its existing cron secret.
- `POST /api/updates/rollback`: restore the prior deployment after a completed Vercel update; keep the live registry.
- `GET /api/updates/backups/:uuid`: private JSON recovery snapshot. Stored separately in `harbor_update_backups`; portable exports exclude snapshots, update configuration, installation identity, and jobs. Recovery snapshots exclude update progress to prevent old jobs from restarting after restore.

`GET /api/health` additionally reports `schemaVersion`, installed `commit` where available, and a random `installationId` after updates are configured. Vercel staged/live checks require the expected version, commit, schema 1, and matching installation identity before promotion/completion. The commit comes from `VERCEL_GIT_COMMIT_SHA`, `HARBOR_RELEASE_COMMIT`, or the packaged `release.json`.
