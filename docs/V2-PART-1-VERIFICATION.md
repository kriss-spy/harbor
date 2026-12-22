# V2 Part 1 completion audit

**Status:** Closed — 2026-10-08.

Verified 2026-10-08 against [the implementation plan](../V2-PART-1-PLAN.md). Hosted production verification and subsequent daily-use fixes completed cleanly. CLI `2.0.0-beta.1` was verified locally; public npm publication remains a separate distribution follow-up.

## Board

| Requirement | Evidence |
| --- | --- |
| Default/legacy Table, layout validation, saved views, browser preferences, omitted PATCH preservation, export and CLI contract | Focused domain/API tests and existing generic CLI view/export commands; browser save/reopen/reload and legacy view checks. Layout uses the existing registry/view contract. |
| Same query, unique projects, five stable lifecycle columns, matching counts and current sort | `boardColumns` domain test with 100 projects; Table/Board browser parity after multivalue table grouping; production owner counts sum to all 44 projects. |
| Existing search/filter/navigation controls; Trash remains separate; table settings retained | Same filtered/sorted portfolio feeds both layouts. Controlled browser verifies search, saved grouping after switching, and all five phone lifecycle navigation choices. |
| Fixed useful cards; current manual/computed precedence; lifecycle changes preserve activity | Domain/API precedence checks and inspector browser edit moves a card, retaining Last worked. Live Harbor card remains manually Active with activity unknown after session import. |
| Shared inspector, keyboard/touch, focus/scroll restoration, empty columns/results, narrow screens and both themes | Local and deployed 1440/390/320px checks; moved-card restoration and external-purge release; sample touch Sessions/close and keyboard focus wrap in both themes. Screenshots and no page-error/overflow assertions. |
| 100-project filter <500 ms, details <1 second | Controlled browser timing assertions pass locally and against production. Warm fixture measurements do not establish cold-start or network guarantees. |
| Sample data stays read-only and manual controls remain | Production sample intent is disabled and tests permit no API writes. Real Sessions tab retains Add/Edit and existing removal behavior. |

## Discovery and import

| Requirement | Evidence |
| --- | --- |
| Exact existing saved working copy/location, on-demand local provider-neutral discovery | Saved local working copy scanned through the installed CLI. Linux path normalization, unavailable paths/profiles/indexes, and no project inference covered by fixtures. |
| Verify providers and declare scope, pagination, source/profile identity and archive policy | Installed Codex CLI 0.160.0 / daemon 0.161.0 and OpenCode 2.0.22 inspected. Codex declared index scan follows all cursors and explicit source types. Active+archive live scan: 198 records, 3 pages, 9 folder matches. Fresh active scan: 10 matches. OpenCode explicitly unsupported. [Coverage and gaps](SESSION-DISCOVERY.md) are included in every preview. |
| Metadata-only versioned preview, no prompts/transcripts/inference/provider mutation/new service | Shared strict allowlist rejects extra fields. Adapter drops previews, turns, models, Git and arbitrary objects. Only existing-socket initialization/index-only listing is issued. Missing providers are reported rather than started. Live preview reviewed before import. |
| Explicit all/selected import and source presentation | CLI selected-ID fixtures and actual all-10 production import. API, `projects context`, and signed-in Sessions agree on all 10 references; path/profile/source/title/date visible. Safely quoted discovery-copy command is browser-tested with apostrophes. |
| Atomic bounded validation, relationships, auth and no partial writes | 38 application tests include malformed/over-limit input, path/location/copy mismatch, stale versions, read-only and revoked callers, and reconnect persistence. Batch limits: 100 records and 262,144 UTF-8 bytes. |
| Location/provider/profile/session identity; owner edits; duplicate-only unchanged version; legacy reconciliation | API tests cover colliding profile IDs, within-batch duplicates, unchanged owner titles/annotations, legacy no-profile matches, and project edits made after preview. Production second import skipped 10 at version 8 without any field/activity changes. |
| Principal-scoped retry key/input, replay before stale rejection, one version change per changed batch | API tests cover key/principal/input conflicts. Production exact key/input replay using stale version 7 returned the original version-8 receipt and IDs. First batch imported 10 and incremented once. |
| Large selections, distinct persisted keys, exact uncertain retry, no guessed version, accurate partial progress | 205-reference CLI fixture verifies three bounded requests, saved request before send, lost-response recovery with the original key/version, and stopping on a genuine conflict with completed/pending counts. Production saved-progress resume also verified. |
| Archive metadata remains visible; missing scans/removal never delete provider records or alter activity | API tests retain archived imports, preserve references absent from later input, and leave unrelated project fields untouched. Existing removal affects only Harbor. Production import preserves Last worked and displayed lifecycle. |
| Empty, incomplete, failed, cyclic, unavailable and unsupported scans are distinct | CLI fixtures verify all statuses, preserving known incomplete matches and their visible limitations; failed/unsupported/unavailable previews cannot import. |

## Delivery

| Gate | Evidence |
| --- | --- |
| Required checks and review | `npm run typecheck`, `npm test` (38 passed), `npm run build`, and `npm --prefix cli test` (8 passed). Parallel spec/standards review completed; both actionable findings fixed and browser-tested. |
| Existing operations and additive compatibility | Full application regression suite; legacy view/session tests; authenticated live registry/context/session reads; existing saved CLI login works after upgrade. No framework, hosting, auth, GitHub refresh, or repository-association architecture change. |
| Backup/recovery before deployment; server before CLI; old-server failure | Private revision-1928 Postgres checkpoint restored in an isolated temporary table with exact equality and credential decryption. Server READY before CLI installation. Old production API feature-gate check stopped import before writes. Shared server schema explicitly included in deployment upload. |
| Actual owner workflows and documentation | Live 44-project Board and actual 10-reference import/read-back/retry/duplicate check. [API](API.md), [CLI](../cli/README.md), [provider coverage](SESSION-DISCOVERY.md), and [verification record](VERIFICATION.md) updated. |

No Part 2 features were added. Linux default-profile Codex is the advertised live-tested discovery scope. Additional profiles/archive histories are fixture-tested where stated; other operating systems and OpenCode discovery remain outside the compatibility claim. Private credentials, previews, backup and progress files are outside the repository and deployment package.

## Daily-use fixes included in closeout

| Fix | Verification |
| --- | --- |
| Table / Board moved to the left sidebar; lifecycle navigation hidden in Board and hidden selection cleared on switch | Local/production browser checks in both themes, saved-view behavior, desktop and 390/320px touch; live owner portfolio verified. Source `f08ac69`. |
| Working-copy selector polished and full discover/review/import instructions added | Single/multiple/no-copy cases, visible/copied command agreement, quoting, stable retry keys, version refresh, retained selection, both themes and phone layouts; signed-in Sessions checked without importing. |
| Desktop Board remains interactive with details open | Repeated card switching, search/sort/sidebar use, keyboard exit, latest/moved-card focus restoration, genuine edit-dialog blocking, phone modality and live resizing; real project switching verified. Source `cbad328`. |
| Development locations label stays within the sidebar button | Full text and fixed-size icon, selected/focused states, keyboard/touch activation at 1440/1250/1024/950/768/390/320px in both themes; zero label overflow in signed-in Chrome. Source `9e286d4`. |

Each fix passed its local and Vercel production build, including TypeScript, and focused controlled browser checks against production. Detailed evidence is in [VERIFICATION.md](VERIFICATION.md). These checks used mocked APIs and made no real registry writes. The original 38 application / 8 CLI checks remain the core release evidence; they were not rerun solely for this documentation closeout.

## Remaining follow-ups

- **Distribution:** Renew npm publishing authentication, publish the already verified CLI beta package, and verify its beta dist-tag and clean installation. The current beta is locally installed; this does not block closure of the delivered workflows.
- **Compatibility:** Linux default-profile Codex is the live-tested discovery scope. OpenCode discovery and other operating systems/profiles need separate verification before support is advertised.
- **Future product scope:** Card-field customization, auto-sync, SSH/companion/launching, and other deferred capabilities are outside Part 1. The separate Part 2 plan covers project appearance and classification icons.
