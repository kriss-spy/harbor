# Harbor V2 second beta

Status: delivered, 2026-10-08. Owner instruction, 2026-10-08: “just do all besides v1”. This expands the release beyond the icon-only Part 2 plan and supersedes roadmap deferrals for remaining V2 features. Preserve V1 and completed Part 1. MCP remains removed.

## Delivery and decisions

1. Persistent Tabler/Devicon project identity and classification icons. Preserve legacy colors and portable references.
2. Lifecycle review reminders: in-app review inbox; baseline Finished at intent time; alert once per new commit identity or observed unarchive transition; acknowledge/dismiss/snooze without changing intent.
3. Custom typed properties, OR/NOT filters, fuzzy search, inline and bulk editing with individual version conflicts; configurable board cards, lifecycle menus, optional dragging and undo using existing manual states.
4. Manual costs/revenue ledger: explicit coverage, original currencies, UTC periods, materialized recurring occurrences, allocation, CSV and provider imports with identity deduplication. AWS/Stripe credentials remain local or encrypted, unknown data never becomes zero.
5. Shared repositories and project subdirectory scope: GitHub issue summaries remain repository-wide; commit activity is scoped by changed paths including explicit shared paths.
6. Local companion: opt-in configured roots, working-copy discovery and metadata-only session adapters, folder links, exclusions and sync reporting. SSH uses the installed owner-configured SSH client; no stored shell connection strings are executed. Explicit local launches identify host and require registered capabilities.
7. PWA install, offline idea queue and URL share capture with retry keys and explicit conflicts; cache shell only, keep registry/auth responses outside service-worker caches.
8. Provider destination integrations and signed GitHub webhooks with replay deduplication and periodic recovery. Never overwrite owner resources; report revoked/unavailable coverage.
9. Access and distribution: owner invitations, member roles and project visibility, scoped tokens, private repository checks, portable migration; beta CLI package and release documentation. Verify naming before public distribution.
10. Optional roadmap follow-ups: GitHub PR/release/CI summaries, additional portfolio mode, Obsidian export and KDE/hosted companion installation documentation where these build on delivered features.

## Verification

Each increment includes domain/API/CLI tests for meaningful invariants and UI verification when applicable. Finish with typecheck, complete application and CLI suites, production build, portable migration/recovery checks, authenticated owner portfolio checks and responsive keyboard/touch checks. Maintain evidence and remaining work here. Do not mark the goal complete while deliverables remain.

## Progress

- Part 1: already shipped and closed; preserve board/session import behavior.
- Project identity: implemented and browser verified.

### Implementation checkpoint

- Persistent identity, metadata aliases and lazy picker implemented; desktop/mobile, both themes, rename persistence and keyboard picker verified in a visible browser.
- Review inbox, custom definitions/values, any/all and NOT filters, fuzzy search, inline rename, per-project bulk conflicts, custom table columns/sorting/grouping, board fields and accessible lifecycle changes/undo implemented.
- Finance ledger, explicit UTC coverage, separate currencies, allocation, recurring occurrence tombstones, reviewed CSV, resumable CLI CSV/Stripe/AWS imports implemented. Provider credentials remain local for finance. Stripe verifies account identity and requires explicit tax/allocation policies. AWS requires an activated cost allocation tag/account scope; imports retain basis/estimated status.
- Repository subdirectory/shared-path scope, portable graph validation, signed GitHub webhook replay handling, provider destination integration with owner overrides/exclusions, invitations/project roles/scoped tokens implemented. Portable member descriptions require fresh invitations after migration.
- Local configured-root companion, Git working-copy observations, host-bound launch capabilities, browser pairing, linked folder sync/exclusions and SSH scan implemented. Linux is the supported companion/session platform. Codex coverage is its verified existing metadata index; OpenCode 2.0.22 root-session metadata pagination is now verified against its installed OpenAPI interface and existing local service. Other versions/platforms/profiles remain explicitly unsupported; manual references remain useful.
- PWA/offline capture shell and device queue implemented; fresh production-mode install/offline/reload/sign-in/retry/cache-isolation verification passed.
- Timeline, on-demand repository-wide GitHub summaries, Obsidian note export implemented. KDE/systemd/hosted setup documentation written.
- Latest checkpoint: application suite 59 passing tests; CLI suite 17 passing tests. Typecheck and appearance browser checks passed. Full workflow browser verification and hosted production checks passed.
- npm authentication is expired (401). The audited beta tarball is packaged and installed locally as 2.0.0-beta.2; public npm publication remains an account-login follow-up.

- Final hardening: scoped registration preserves appearance/path options; GitHub optional summaries inherit configured App grants; imported financial identities cannot collide on punctuation; early/late calendar recurrence is bounded; companion API routes and last-successful-scan retention covered by failure/recovery tests.
- Verified private production recovery checkpoint before release: 44 projects, registry revision 2987, encrypted App credentials decrypt with original configuration.

- Released and verified on hosted production with authenticated reads, hosted tabs, saved sessions, layouts, themes, phone Tracking/capture and cache privacy checks. See docs/V2-SECOND-BETA-VERIFICATION.md.
