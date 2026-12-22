# Harbor v1 verification

Validated on 2026-10-07.

- TypeScript typecheck and Next.js production build pass.
- 27 automated tests/subtests pass across domain rules, API behavior, and GitHub App OAuth.
- Browser checks pass at 1536×1000 and 390×844: sample portfolio, private sign-in, project capture/edit, classification, pinned web resources, reusable locations, working-copy paths, manual sessions, compound Rust + Postgres + development-location filters, saved-view reload, and phone capture with only a name. Tests independently check the API data and clean up their records.
- Sample details open in approximately 100 ms locally; 100 populated projects filter below 500 ms in the domain test. These are local warm measurements, not guarantees for a cold serverless start or remote network.
- CLI checks pass against the running backend: clean machine-readable JSON, capture retry reuse, context, alias normalization, stale version conflicts, filter parity, and read-only write denial. Test tokens are revoked after use.
- SQLite online backup succeeds; restored snapshot has `PRAGMA integrity_check = ok`. Registry reconnect preserves all associations, views, and Trash before restore/purge tests.
- OAuth tests deny another stable account ID, reject mismatched state before token exchange, and grant the configured owner a signed HttpOnly session plus only this App's eligible installations. User authorization tokens are not persisted.
- GitHub observation tests use controlled API responses to validate bot exclusion, a human commit behind a bot branch tip, recent human activity on a feature branch, issue totals excluding PRs, language suggestions, refresh coalescing, and failure retention.

Hosted production verification passed against a dedicated Postgres database (`/api/health` returned HTTP 200 with `storage: postgres`, desktop/mobile browser workflows and CLI checks passed, temporary verification tokens were revoked, and disposable records were purged).

The external 15-minute poller was verified via a systemd user timer (`harbor-poll.timer`) with private URL/cron configuration kept outside deployment source.

GitHub App registration, installation, and owner OAuth sign-in were verified with read-only code/issues/metadata permissions. Organization repositories require their own applicable grants; none are claimed as live-tested here.

Production smoke checks passed: desktop/mobile sample navigation, broad details and 25.8% issue ratio, no browser errors, explicit persistence setup message, unauthenticated cron rejection, and inaccessible private access-key path. Source inventory confirmed private environment files are absent.

The populated installation recovery test now runs the documented online SQLite backup script, restores its snapshot into a separate database, and verifies project classifications, three location-qualified paths across Windows/WSL/Devbox, both Codex and OpenCode references, pinned/hidden Vercel and Cloudflare resources, saved views, Trash, client-token authentication, and decryption of GitHub configuration with the matching installation secret.

AC-30 was also verified in the rendered local production build with 100 populated projects: Rust + PostgreSQL + Devbox filters returned 33 matches in 13 ms, and selected-project details rendered in 22 ms (measured from the click event through the next animation frame). This uses an isolated temporary SQLite database and does not establish remote Vercel latency. The check caught and led to a fix for empty optional remote-database environment variables in the self-hosted setup.

The SQLite fallback correction and Postgres connection were verified in hosted production.

The installation redirect regression check verifies that GitHub App registration uses the setup URL to start Harbor’s state-protected OAuth flow after installation and grant updates. Automatic install-time OAuth is disabled because GitHub does not receive Harbor’s freshly generated OAuth state in that flow.

A consistent snapshot of the live Postgres registry was written to a private local file and restored to an isolated temporary table in a transaction. The restored JSON and revision match the source; the temporary table is dropped at transaction completion. This validates the single-table snapshot contents without replacing production data, and does not substitute for a provider-level disaster recovery drill.

The install redirect correction was verified in hosted production. A temporary project created on the preceding deployment retained its ID, version, and normalized properties after this code release, then was removed. Production health returned Postgres/200; anonymous cron access returned 401 and the private access-key path returned 404.

Live end-to-end GitHub verification passed against one public and one private personal repository. The installed systemd poll service refreshed both successfully, observed human committer activity without a partial scan, and saved observations to Postgres. Independent GitHub CLI issue searches verified open/closed counts excluding pull requests; manual refresh also passed. The temporary projects were purged afterward. The owner’s browser returned from GitHub authorization to the private portfolio and displayed GitHub connected. No user OAuth token is persisted.

After GitHub setup and verification-record cleanup, a fresh consistent Postgres registry checkpoint was saved privately with the matching installation configuration. Isolated transactional restore preserved the registry and installation grant; decrypting the restored App credentials with the saved session secret succeeded.

The standalone CLI is public on npm as `@krisspyw/harbor-cli@1.0.0`: https://www.npmjs.com/package/@krisspyw/harbor-cli. The registry's SHA-512 integrity matches the reviewed tarball, whose allowlist contains only `README.md`, `package.json`, and `dist/harbor.js`. It has no runtime dependencies. A global installation from the registry succeeds outside the checkout; `harbor --version` returns `1.0.0`, and its executable SHA-256 matches the local build. Two CLI regression tests pass against both the build and the registry-installed executable: credential-free help/version outside the checkout, and authenticated API updates preserving project version plus the conflict exit code. The 27 existing tests, typecheck, and web production build also pass.

Additional production checks using the packaged CLI encountered intermittent TLS connection resets on the test host. Disposable records and temporary verification tokens were cleaned up; these attempts are not counted as a complete new production CLI test pass. The earlier production CLI validation above remains recorded separately.

Settings & access was verified in production showing npm installation plus exported client configuration and connected GitHub state.

Appearance support was verified in production. The sign-in screen and workspace offer System, Dark, and Light, with browser persistence and cross-tab synchronization. Typecheck, production build, formatting, and diff checks pass. Key text, accent, and status color pairs in both palettes meet a measured 4.5:1 contrast ratio; this is not a complete accessibility audit.

Browser checks pass locally and against production for system preference changes, explicit overrides, reload and first paint, cross-tab synchronization, populated tables, project details, column popovers, filter dialogs, sign-in and portfolio layouts at 390px, and the portfolio at 320px without horizontal overflow. Blocked local storage and the no-JavaScript system-dark fallback also pass. No page or hydration errors were observed.

Bulk GitHub repository import was verified in production. Search, individual selection, select/deselect matching or all available repositories, and clearing selection are supported. Repositories already registered, including projects in Trash, are marked and excluded. New projects use GitHub names and descriptions; observations arrive on the next refresh.

All 28 automated tests pass, including an isolated API test importing 88 repositories with one GitHub list request, rejecting anonymous/read-only callers, validating the entire batch before an atomic write, retaining data after a GitHub failure, deduplicating case variants and retries, protecting Trash associations, and avoiding duplicates during concurrent imports. Typecheck, local production build, Vercel production build, formatting, and diff checks pass. Browser tests against local and deployed UI use controlled API responses to cover search/selection, disabled registered rows, preserved choices after failure, retry/success/reopen, busy controls and Escape, empty grants, dark/light palettes, and accessible import buttons at 390px and 320px without horizontal overflow. No page errors were observed. These controlled tests do not claim a production import write.

Persistent CLI login is implemented in `@krisspyw/harbor-cli@1.1.0` and verified locally from its reviewed tarball. `harbor login`, `harbor auth status`, and `harbor logout` support saved credentials and JSON output, with hidden interactive token entry, explicit stdin for automation, verification before saving, atomic replacement, and Unix file mode `0600`. New directories use `0700`; existing directory permissions remain unchanged. Environment overrides remain supported; a different environment backend cannot silently receive the saved token.

Three standalone CLI tests and all 29 application tests pass. The new API integration test runs the CLI source against the actual isolated API, covering saved login and server-side token revocation without depending on prebuilt artifacts. The package contains only metadata, README, and two compiled JavaScript modules, with no runtime dependencies or credentials. The hidden terminal prompt was manually checked; typecheck and the web build pass.

A dedicated revocable read/write client token was verified with `auth status --json` and `projects list --json` against production with both auth environment variables unset. Updated web instructions were verified in Settings.

The device/context type picker correction was verified in production. A native select replaces the filtering datalist, so Device no longer hides Desktop, Laptop, Remote VPS, WSL, and Container. Custom values remain available through Custom… and are preserved when editing existing locations. Typecheck and local/Vercel production builds pass. Controlled browser tests against local and deployed UI verify direct and keyboard selection from Device, saving/reopening a preset, preserving an existing custom type and unrelated fields, new custom values, toggling custom/preset choices, and 390px dark/light layouts without page errors or horizontal overflow. No real location records were created or changed by these tests.

## Readability and compact project details — 2026-10-07

- Enlarged global typography: 16px body, 15–17px primary interface text, and a 13px minimum for secondary metadata. Removed redundant text from obvious add/edit/copy/download/refresh/Trash actions while keeping accessible names and hover titles.
- Removed the decorative folder hero. Inspector header/tabs remain above a separately scrolling content panel; Overview groups reference shortcuts, lifecycle/classification, and issue metrics. Each reference tab retains its full list, including hidden resources. Lifecycle explanation is expandable; tab changes reset scroll and support arrow/Home/End keyboard navigation.
- Local production build and TypeScript check passed. Browser checks use controlled API fixtures, with 12 resources and 15 sessions: Overview fits a 1440×918 desktop viewport; complete section contents remain reachable; icon actions open the expected dialogs; tab navigation, expansion, and scroll reset pass. At 390px and 320px in dark/light, inspector content and forms have no horizontal overflow. Portfolio, settings, and development locations also pass desktop/mobile overflow checks. No browser page errors. Real registry records were not changed.
- Repeated the same controlled-fixture browser checks against production successfully. No registry writes during this verification.

## Remove duplicate detail navigation — 2026-10-08

- Removed the Overview reference shortcut block and its CSS. Counts now appear in the single existing tab row; Overview starts directly with lifecycle and classification. Project type appears only in Classification, and computed lifecycle is shown separately only when it differs from displayed lifecycle. Manual intent remains an editable control.
- TypeScript and local production build passed. Controlled-fixture browser checks passed for populated/empty projects, exact reference counts, every full reference list (including hidden resources), keyboard tab navigation, meaningful lifecycle differences, and 390/320px dark/light layouts without content overflow or page errors. The counted tab row fits the standard 580px desktop inspector. No real registry writes.
- The same controlled-fixture checks passed against production.

## KDE widget classification — 2026-10-08

- Added Widget to project-type suggestions and KDE Plasma to platform examples. The type field explicitly allows custom vocabulary.
- TypeScript and local production build passed. Controlled-fixture browser checks verified the Widget suggestion, saving/reopening Widget on KDE Plasma, preserving existing language/labels/description, and accepting a custom type without page errors.
- The same controlled-fixture browser checks passed against production.

## Initial GitHub activity sync — 2026-10-08

- Diagnosed imported records waiting for the next periodic refresh, followed by batch refreshes exhausting REST issue search quota. Successful imports, registration, and attachments now schedule an initial background refresh through Next.js after; repository issue counts use GraphQL connections. Failures retain successful observations and existing retry/lease protections.
- Last worked distinguishes Awaiting sync, Syncing…, Sync failed, and genuinely unknown activity. Pending initial syncs cause five-second UI checks, returning to minute checks once completed. Existing dates remain visible after failures.
- All 29 automated tests pass, along with TypeScript and local production build. An 88-repository import test executes its scheduled refresh, validates human feature-branch dates and issue totals, and confirms unchanged project versions. Error, retry, authorization, coalescing, and GraphQL partial-error retention checks pass. Controlled browser tests verify each activity label, automatic updates in the ledger and selected inspector, and 390/320px layouts without page errors or content overflow. No live registry writes in these browser tests.
- The same controlled browser checks passed against production, and authorized poller runs backfilled activity dates and issue totals across attached repositories.

## Website classification — 2026-10-08

- Added Website as a separate project-type suggestion alongside Web app, and included it in the field placeholder. Custom project types remain supported.
- TypeScript and local/Vercel production builds passed. Controlled browser checks against production verify both suggestions exist, saving/reopening Website with Web platform, preserving unrelated metadata, custom types, and no page errors.

## Complete preset pickers — 2026-10-08

- Audited all UI input lists. Replaced the remaining three datalists (Project type, Resource provider, Resource role) with a shared native preset select and explicitly labeled custom input. Every preset remains reachable from the current value, including existing custom values. Empty classifications remain supported; custom entries persist across preset/custom toggles, save failures, and editing. Each field submits exactly one value. The previously corrected Device/context select remains native.
- Narrow-screen modal footers now wrap their actions instead of overflowing when editing a resource.
- TypeScript and local production build pass. Controlled browser checks cover full lists from selected values, keyboard selection, add/edit save and reopen, custom/preset toggles, existing custom entries, empty classifications, required custom inputs, failed-save retry, single submitted values, retained resource metadata, Device presets, and 390/320px dark/light layouts without overflow or page errors. Source audit confirms no remaining datalists or input list attributes.
- All controlled picker checks also passed against production.

## Remove obsolete resource visibility control — 2026-10-08

- Removed Hide from overview from resource add/edit forms, since Overview no longer contains resource links. All resources display normally and are included in project-list, tab, and section counts. Removed hidden row styling and labels. Pinning remains supported.
- Retained legacy hidden metadata in the API/export contract and preserve it during UI edits; new resources default to false. No data migration or existing project mutation.
- TypeScript and local production build pass. Controlled browser checks verify add/edit forms without the obsolete toggle, complete consistent counts, legacy resource visibility and preserved metadata, new resource defaults, pinning, compact Overview, 390/320px dialogs without overflow, and no page errors.
- The same controlled checks passed against production.

## Restore editable suggestions — 2026-10-08

- Replaced the preset/custom split with one editable suggestion input for project type, resource provider, resource role, and device/context type. New fields start empty, with the former Device/Custom/Dashboard defaults marked in the lists. Existing preset and custom text is retained. Every suggestion remains available regardless of text; choosing an option is optional, and blank values remain blank when submitted.
- Added mouse, touch, and keyboard option selection. Enter selects without submitting; Escape closes the popup first; Tab and ordinary text editing remain native. Suggestion arrows/options stay outside the modal tab sequence. Stabilized the modal close callback so background updates do not reset focus or close a list. Notification text no longer intercepts pointer events; its dismiss button remains clickable.
- TypeScript and local production build pass. Controlled browser checks cover all four fields, blank new values and marked defaults, complete lists from preset/custom text, arbitrary values saved and reopened, empty submissions, one submitted value per field, failed-save retention, resource metadata, keyboard navigation and active-descendant IDs, Escape/Enter/Tab, modal focus wrap, preserved text selection, outside blur, notification expiry with retained focus/list, and touch selection at 390/320px in dark/light without horizontal overflow or page errors. No real registry records were changed.
- The complete controlled suggestion checks passed against the deployed UI, including touch selection and modal focus wrap.

## Column ordering and broader grouping — 2026-10-08

- Columns now lists visible fields in table order with drag handles and accessible arrow controls; hidden fields remain available as checkboxes. Project stays first. Group supports all twelve data columns plus None on desktop and mobile. Taxonomy/location groups deduplicate values per project, include projects in every applicable group, and retain missing values. Numeric zero/unknown and partial issue totals remain distinct; ratios group by the displayed precision; last-worked groups use UTC calendar dates.
- Browser-local layout preferences persist visibility/order and grouping across reloads. Saved views store groupBy and the ordered columns. Existing boolean group settings continue to work with lifecycle as the default; the API validates groupBy and preserves column order through create/update/read. No schema migration or project mutation.
- All 34 automated tests pass, including new grouping/schema and saved-view API checks. TypeScript and local production build pass. Controlled browser verification covers genuine native drag/drop, arrow/keyboard/touch reordering, visibility/boundary controls, every group option/None, multi-value deduplication and missing buckets, retained sorting/search, browser persistence, saved/legacy views, Escape/outside-click dismissal, empty columns and malformed stored preferences, and 390/320px dark/light layouts without horizontal overflow or page errors. Test records are mocked; no live registry changes.
- The complete controlled layout checks passed against production.

## Native dropdown option contrast — 2026-10-08

- Diagnosed unselected Sort options inheriting light text while a native menu used a white operating-system background. Explicit option foreground/background styling previously covered only Appearance. Applied the same semantic theme colours to every native select option/optgroup; retained all native selectors, keyboard behaviour, and editable suggestion inputs.
- Local production build (including TypeScript) passes. Controlled browser checks verify opaque option backgrounds and at least 4.5:1 computed text contrast across Sort/Group/Appearance, lifecycle, project editing, session/path forms, and filters. Covered explicit dark with a light OS preference, explicit light with a dark OS preference, system dark/light, keyboard sorting/group changes, and 390/320px layouts without horizontal overflow or page errors. No real registry writes. Native popup painting is platform-controlled; computed styles and interaction checks are distinct from a cross-platform pixel test.
- All controlled contrast/interaction checks also passed against production.

## All manual lifecycle statuses — 2026-10-08

- Expanded the shared project schema, types, Overview selector, and Edit project selector to accept Inbox, Active, Paused, Finished, and Archived. Automatic clears the override. Settings and API documentation explain that any manual status persists independently of GitHub repositories. Name-only capture retains its Inbox default; automatic computation and observed Last worked timestamps are unchanged.
- All 36 automated tests and the production build including TypeScript pass. New coverage validates every status without repositories, lifecycle filters/groups, invalid status rejection, persistence through database reconnect, export, and clearing back to Automatic. Existing manual-precedence checks now cover all five statuses.
- Controlled browser checks pass locally and against production: all six options in both menus, every manual status saved and retained across reloads for a repository-free Unity project, lifecycle grouping updates, unchanged Unknown Last worked, edit-form save, failed-save retention, Automatic restoration, and 390/320px dark/light layouts without overflow or page errors. All browser test writes use mocked APIs.

## Search repository choices — 2026-10-08

- Replaced the long native repository dropdown in Attach/Register with a searchable combobox. New dialogs have no preselected repository. Case-insensitive search matches owner/name, including multiple words; a compact result panel stays within the modal and shrinks to fit few results. Reopening shows every option without filtering by the selected name. Submitted values come only from explicit option selection; changing the search clears the old selection, and Attach/Create stays disabled until a valid choice is made. Bulk import retains its existing search.
- All 36 automated tests and local/Vercel production builds including TypeScript pass. Controlled browser checks with 123 repositories pass locally and against production: filtered results, complete reopening, mouse/keyboard/touch selection, active-descendant IDs, Enter without selection, safe empty-result navigation, Escape closing the list before the modal, Tab dismissal, one submitted repository, failed-save retention, and 390/320px dark/light layouts with no overflow or clipped results. The arrow remains within the search input. Browser test APIs are fully mocked; no live writes.

## V2 Part 1 — completed first beta verification (2026-10-08)

- Added the basic Table/Board layout contract, preferences, saved views, portable exports and CLI view reads/writes. Legacy layouts default to Table; PATCH omitting layout retains Board. The board receives the existing unique filtered/sorted list and partitions it once across all five displayed lifecycle states. Table column/group settings remain intact. Cards open the existing inspector; mobile uses a labeled column selector.
- Added a shared strict metadata preview/batch contract, Linux Codex index discovery through an existing Unix control socket, explicit OpenCode limitations, atomic principal-scoped batch import, profile-aware deduplication, legacy reconciliation, and resumable bounded CLI batches. Imported records retain profile and provenance; source timestamps do not alter Last worked or lifecycle. The Sessions tab shows source location/path/profile/archive metadata and provides a shell-quoted discovery command.
- Local live Codex discovery: CLI 0.160.0, running daemon 0.161.0, default Linux profile. An active-plus-archived scan traversed 3 pages / 198 indexed records and found 9 exact Harbor-folder matches, all recorded as vscode, with no archived matches for that folder. The preview was checked against the allowlist. OpenCode 2.0.22's installed CLI/OpenAPI were inspected; its profile/archive coverage remains unverified and discovery reports unsupported. See SESSION-DISCOVERY.md for the declared scope and gaps.
- All 38 application tests pass. New focused coverage proves 100-project board partition/parity/order, manual/computed precedence, legacy layout/export behavior, and batch replay before stale-version rejection, key/principal scope, duplicate-only versions, colliding profile IDs, legacy manual reconciliation, owner edits, archive visibility, entire-batch invalid rejection, path/location/copy mismatch, request limits, read-only/revoked credentials and reconnect persistence.
- All 8 CLI tests pass. Fixture coverage proves complete/empty/incomplete/failed/repeated-cursor scans, unavailable/missing profiles and indexes, unsupported versions, exact-folder matching including trailing slashes, allowed sources, metadata exclusion, selected IDs, 205-reference batches, saved progress after a lost response, exact replay keys/versions, genuine-conflict stopping and old-server feature detection. CLI packaging includes its runtime validation/socket dependencies. Typecheck and local/remote production builds pass.
- Controlled Playwright checks use fully mocked APIs and 100 populated projects: identical Table/Board content and summed counts, filters under 500 ms, inspector under 1 second, saved/reloaded layouts and retained table grouping, legacy views, lifecycle moves without changing activity, safely quoted command copying, keyboard selection, focus/scroll restoration after a moved card, empty results, dark/light desktop and 390/320px phone flows, and no page errors or horizontal overflow. Screenshots are in /tmp/harbor-board-*.png. Browser checks found and fixed trailing-slash matching and moved-card scroll/focus restoration.
- The same 100-project controlled browser checks passed against production.
- Production sample portfolio checks prove Table/Board ID and count parity, read-only lifecycle controls, keyboard focus wrap, and touch card/Sessions/close navigation with focus restoration in dark/light at 390px. No API writes, page errors, or horizontal overflow occur.
- The packaged CLI `2.0.0-beta.1` was verified locally with saved authentication. Before server upgrade, the import command against the old production API correctly stopped with an actionable unsupported-feature error and made no writes.
- After deployment, the installed CLI discovered and imported 10 session references for a saved working copy, verified replay/deduplication/version behavior, and left unrelated project fields unchanged.
- Required review: standards found one orphan-overlay edge case after external purge; spec found one phone lifecycle-navigation mismatch. Both were fixed and verified in the controlled browser run, including a simulated periodic registry reload. No other actionable findings or documented-standard violations were reported. The deployment ignore rules now include the shared schema used by the server.
- Pre-deployment recovery checkpoint was saved privately and restored into a transaction-local temporary table to verify exact registry equality and stored GitHub credential decryption.

The acceptance and delivery audit is recorded in [V2-PART-1-VERIFICATION.md](V2-PART-1-VERIFICATION.md). Performance checks use warm controlled fixtures and do not promise cold serverless latency. Additional operating systems/profiles and a real archived-folder history are not advertised as live-verified.

## Portfolio layout in sidebar (2026-10-08)

- Moved Table/Board from the portfolio toolbar to the left sidebar. Board hides the sidebar lifecycle heading and navigation filters; switching from a filtered table to Board clears that sidebar filter so all matching lifecycle columns are available. Table restores the lifecycle navigation. Phone layout selection closes the drawer, and the board's labeled phone column selector remains available.
- Typecheck and local/remote production builds pass. Controlled 100-project browser checks pass locally and against production: sidebar-only placement, filter clearing/visibility, Table restoration, preference reload, keyboard switching, both themes, and touch at 390/320px without page errors or horizontal overflow. All API requests in these tests are mocked reads.

## Sessions import guide (2026-10-08)

- Replaced the one-option working-copy dropdown with a device/path card; multiple saved copies use a styled, labeled native chooser. Added visible discover/review/import steps and individually copyable discovery/import commands. The import command includes the current project version, an explicit all-selection and a retry key; guidance covers selected IDs, version reads, conflict recovery, exact uncertain retries and fresh keys for new previews. Commands remain selectable if clipboard access is unavailable.
- Typecheck and local/remote production builds pass. Controlled browser checks pass locally and against production for single/multiple/no-copy projects, safe shell quoting, exact agreement between visible/copied commands, stable keys on repeat copies, parent version refresh with a changed key and preserved working-copy selection, and dark/light desktop and touch at 390/320px. No API writes, page errors or horizontal overflow occur. The React review checks hooks, keyed state, typed props, accessible labeling, and local derived values; no added data fetches or effects.

## Interactive desktop Board inspector (2026-10-08)

- Desktop Board details are a nonmodal panel: visible project cards, search, sort and sidebar controls stay interactive. Clicking another card replaces the details directly. Focus/scroll restoration runs on closing rather than switching projects, so an old panel cannot steal focus from the new selection. Full-screen phone details retain background inertness and focus wrapping; a live viewport subscription updates modality on resize. Real edit dialogs continue to block the background.
- Typecheck and local/remote builds pass. Controlled browser checks pass locally and against production for repeated card switching in both themes, desktop keyboard exit, search/sort/layout controls with details open, restoration to the latest or lifecycle-moved card, edit-dialog blocking/cancel, phone/touch at 640/390/320px, live resizing, and external project removal. API reads/edits are fully mocked; no real registry writes or page errors occur.

## Sidebar navigation label overflow (2026-10-08)

- Development locations now has a shrinkable text span that wraps within its navigation button. The complete label and fixed-size icon remain visible, including in the selected and focused states.
- Local and Vercel production builds pass, including TypeScript. Controlled browser checks pass locally and against production at 1440/1250/1024/950/768/390/320px in both themes, verifying text bounds, icon width, keyboard/touch navigation, selected state and Board page width. API requests are mocked reads; no real registry writes or page errors occur.

## Project search palette (2026-12-21)

- Local production build on the sample portfolio. `npm run typecheck`, `npm test` (124 passed) and `npm run build` passed.
- Chrome walkthrough at 1440 px in light mode and 390 px with touch emulation in dark mode. Opened search from the toolbar and Ctrl+K. Checked initial focus, empty results, arrow navigation, Enter, tapping a result, Escape over project details and returning from Board. Applying a query and opening a different project preserved the filter.
- At 320 px, a 300-character query pushed Clear search off-screen. The chip now truncates its label. Retesting confirmed the button stayed visible and the palette retained the full query for editing.
- Desktop checks covered empty Trash, outside dismissal, Timeline, simulated Meta+K and reload. Reload kept Timeline and discarded the unsubmitted palette query. Search runs locally. This walkthrough used sample data and did not cover private accounts, physical phones, macOS or testing with actual users.

## Frontend rewrite

2026-12-21. Local production build with an isolated SQLite database. The review used headless Chrome and Playwright with keyboard and touch emulation. This was a task walkthrough and screenshot review. No external users participated.

### User perspective review

| Task | Finding and change | Verification |
| --- | --- | --- |
| Sign in and identify the portfolio | A generic label gave no indication of account or access. The rail now shows the portfolio, identity and role. Profile offers name, layout, theme and sign-out. | Saved a display name and shared portfolio name at 1440 and 390 px. Reload retained both. Checked separate viewer and editor controls with browser fixtures. API tests cover private profiles, rejected writes, conflicts and revocation. |
| Find and open a project | Desktop details used only a fraction of the screen. They now fill the remaining pane. On narrow screens the section selector replaces horizontal tabs. | Opened projects with Ctrl+K and Board. Checked sections, split view, Back, Forward and reload. In a 100-project fixture, Back restored the focused card and both board offsets, 132 px across and 3,278 px down. |
| Keep Board sparse | The old automatic preset and named views could repopulate optional fields. Browser migration clears the legacy preset once. A deliberate identical choice can be restored. | Checked migration, Restore previous fields, Hide all, one optional field, named views, Timeline and reload. Checked table group toggles at all five widths. |
| Move a board card | The success banner appeared while the card waited for a registry reload. The board now moves the card on drop and applies the saved project directly. | At 1600 px the card was in its new column within 100 ms during a simulated 650 ms save. Checked empty and populated destinations, Undo, a simulated 409 conflict and scrolling to the last card in a 39-card column. Confirmed details, Back and reload. At 390 px checked the single-column selector, details and Back. |
| Resume work on another host | Rows with many projects implied a sideways scroll. The directory now shows environments vertically, then a searchable project list. | Checked 12 hosts and a host with 100 projects. Created an environment and saved a path through the UI. Verified raw clipboard content with a clipboard stand-in. |
| Start with an empty project | Empty descriptions lost their edit button. Empty classification fields and GitHub metrics filled the screen. Settings showed several unrelated forms at once. | Fixed the editor, hid absent values and grouped settings under expandable headings. Created, edited, reloaded, trashed and restored local projects at both widths. |
| Check releases and package data | Empty charts and repeated zeroes obscured the useful count. A phone grid wrapped registry names one letter per line. | Checked empty, prerelease-only, stable zero, stale and unavailable observations. Checked the missing-release icon on touch and desktop. Confirmed the PyPI link opens Tracking and survives reload. Rechecked registry labels after the width fix. |
| Import or attach | Fetching all repository grants blocked the dialog. It now accepts input before the first page arrives. | Used 1,000 simulated repositories, delayed pages, close and reopen, cached results, failure and Retry. Verified the query survived Retry. API tests exercised two installations. |
| Preview a Bilibili link | The earlier check for advancing playback missed Bilibili’s 17-second error clip. Harbor now resolves the selected part after Preview. | At 1440 and 390 px, checked the actual video frames and 19-second duration. Confirmed no request for `error.mp4`. Checked closing, reload, Back, cancellation during a slow lookup and the original link on failure. |

Sample walkthrough widths were 320, 390, 768, 1440 and 1920 CSS pixels. Both color schemes were included. The first tablet check incorrectly expected the phone selector at 768 px. The tabs fit there. The corrected test passed.

### Checks and limits

- Passed `npm run typecheck`, `npm test` (128 tests), `npm run build`, `npm --prefix cli test` (20 tests) and `git diff --check`.
- The picker benchmark used a local production build, ten simulated pages of 100 repositories and 30 trials per action per cache state. It timed the click to the next animation frame after the search field was visible and focused. Warm trials also required visible rows. A separate three-second first-page delay allowed typing and Escape. The final 95th percentiles were 56.1 ms cold and 63.8 ms warm for Import. Attach took 69.6 ms cold and 57.3 ms warm. These measurements exclude actual GitHub latency.
- The companion UI paired with a stand-in and sent the expected project and checkout IDs. The CLI test used a substitute executable to inspect launch arguments. The real desktop client was left untouched. Remote environment discovery, thread resume and a real T3 desktop launch remain unverified.
- Packages covers linked or discovered project sources, without registry account enumeration. Insights leaves gaps in weekly history unknown. The portfolio has one shared name. Personal layout preferences are local to each browser and identity.
- The walkthrough did not cover every external integration, live GitHub authorization or import, real mobile hardware, 200% zoom or production deployment.

## Development startup after the UI rewrite

2026-12-21. The previous walkthrough used a production build and missed a development startup failure. The dev server emitted a Harbor chunk without LayoutList. Seeding the previous worker cache with a chunk that still imported LayoutList reproduced both the missing module and React script warning in headless Chrome.

The development document now unregisters a controlling Harbor worker before React mounts and reloads once. The worker uses normal HTTP caching for online requests. Only precached files are available as offline fallbacks. The root layout handles production registration for all pages.

- Retested the seeded browser profile. Sign-in, reload, the sample portfolio and Ctrl+K worked. The saved theme remained intact.
- At 1440 and 390 px, saved a draft offline under the production build and reloaded offline. Switched the same origin and persistent browser profiles to development. The worker was gone, the draft remained, and the sample reloaded without either browser message.
- Passed `npm run typecheck`, `npm test` (130 tests), `npm run build` and `git diff --check`. The tests used isolated browser profiles and a local database.

## Table resizing (2026-12-21)

In the sample portfolio, moving the Project divider 145 px to the left created a 142 px gap inside the table border. Reload restored the gap. Dragging the Environments divider left increased it to 222 px. The table now uses the sum of saved widths as its minimum. The final data column fills spare space. Row arrows retain 32 px.

Headless Chrome measured zero gap at 1440 px after both drags, reload, widening again, keyboard resizing and double-click fit. Checked previously saved narrow widths, Project alone, a 1920 px window and collapsed navigation. At 768 px the wider table scrolled to the final column. At 390 px the phone list fit without horizontal scrolling. Touch emulation covered Columns and opening and closing a project. This was a walkthrough without external users.

Typecheck, all 130 tests, the production build and `git diff --check` passed.
