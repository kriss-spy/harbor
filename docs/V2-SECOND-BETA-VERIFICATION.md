# Second beta verification — 2026-10-08

Scope is the owner's full remaining V2 instruction, recorded in [V2-SECOND-BETA-PLAN.md](../V2-SECOND-BETA-PLAN.md). Preserve V1 and completed Part 1; MCP stays removed.

## Automated verification

Application suite: 59 passing tests. CLI suite: 17 passing tests. TypeScript checks and production compilation pass. Application fixtures isolate SQLite storage from the owner's production registry.

Coverage includes persistent appearance/legacy migration and portable graphs; custom types/query composition; separate currencies, incomplete finance, integer overflow, month-end/early/late recurrence and tombstones; provider import identity/retry/owner override rules; invitation identity, encrypted user verification, private-repository revocation/failure, scoped tokens; webhook signatures/replays; provider destinations and owner resource overrides; shared-repository scope and stale in-flight refresh protection; metadata-only session pagination and interrupted batch recovery; root/symlink bounds, host identity, folder links/exclusions and companion last-successful-scan retention.

GitHub/provider tests use bounded primary-contract fixtures. AWS and Stripe account import credentials have not been supplied; financial reconciliation fixtures and API import recovery are verified. Expanded permissions, provider credentials and local companion installation are opt-in configuration, documented in the release guide. No production payments, provider destinations, membership grants or local services were changed for tests.

## Visible browser verification

Playwright used a visible Chromium browser against an isolated local registry. Scripts and screenshots are temporary files outside the repository.

- Appearance picker: save/reopen/rename, original color retention, icon reset, keyboard selection, both themes, 390px phone.
- Finance: reviewed CSV plus $1,000 payments minus $100 refunds, $30 fees and $120 hosting yields $900 revenue, $150 costs and $750 balance. Timeline, lifecycle menus/Undo, inline rename and responsive Tracking verified.
- Monorepo form: existing repository association plus explicit new scope/shared paths; submitted scope and appearance preserved. 100-project table and Sessions render without duplicate-key console errors.
- Board: 100 populated projects; desktop details remain usable with sidebar/search/sort and card switching; edit modals block background; phone details/focus, touch, resizing, moved-card focus/scroll and external purge verified in both themes.
- Companion: real isolated loopback daemon with configured temporary root; wrong origin/key rejected, Git scan and OpenCode metadata preview displayed. Only reviewed test registry writes occurred.

## Local source contracts

Codex uses the previously verified Linux CLI 0.160.0/existing app-server 0.161.0 metadata index. OpenCode 2.0.22 uses the installed existing service's OpenAPI `session.list` contract, `location.directory`, millisecond `time` metadata and cursor pagination. It excludes child agents and does not claim coverage of other profiles/platforms/cloud history. No transcripts are read or imported. Complete means the declared source reached its final cursor; unavailable/partial coverage remains explicit.

## Recovery and distribution

Before release, a mode-0600 canonical registry checkpoint was saved outside the repository. A transaction restored it into a temporary table and verified equality and App credential decryption; matching production configuration remains private. Portable export is complementary metadata recovery and deliberately excludes live credentials and active invitations.

The npm package dry-run includes only README, package metadata and compiled CLI modules (12 files), with no credentials, previews or tests. The reviewed tarball was installed locally; `harbor --version` returns 2.0.0-beta.2 and saved owner authentication still works. Public npm publication remains a separate follow-up.

## Production-mode PWA verification

A fresh visible Chromium context loaded only the portfolio before disconnecting. Installation cached the capture HTML and scripts/styles (13 shell entries). The first capture visit happened offline; shared URL parameters populated the form, a saved draft survived reload, and an expired sign-in retained it. A test deliberately delivered the capture request to the server and discarded its response; sending again replayed the same key and produced exactly one Inbox project with one URL resource. The private portfolio remained unavailable offline and displayed the generic fallback. No API/auth cache entries were present. This ran against the production build with isolated SQLite storage.

## Hosted release

- Staged with `--prod --skip-domain`, tested through the authenticated Vercel CLI and then promoted without rebuilding.
- `/api/health` returns 2.0.0-beta.2 with the additive feature contract and Postgres storage.

Authenticated staged and live reads preserve all existing projects and their prior names, descriptions, lifecycle intent, working copies, resources, sessions and classifications. Anonymous registry reads are denied. No production test projects, finance rows or member grants were added.

Visible hosted-browser checks passed for Overview/Tracking/Sessions/Repositories, the existing saved session count, Table/Board/Timeline, both themes, 390px Tracking without page overflow, capture and service-worker cache privacy. No page errors or duplicate component-key errors occurred. The deployment error-log query reported no matching error logs in the release window; this is a bounded scan, not a monitoring guarantee.

Recovery includes the existing 15-minute owner poll timer and a platform daily cron fallback (`0 0 * * *`, UTC). Provider integrations use hourly eligibility when the cron endpoint runs. Existing App webhooks/expanded permissions and external finance/destination credentials require the documented owner configuration. The companion remains opt-in. No new monitoring drains or remote SSH hosts were configured.
