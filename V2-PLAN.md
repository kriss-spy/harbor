# Harbor — V2 Plan

**Status:** Historical roadmap. Part 1 and the second beta are delivered. The [second-beta release plan](V2-SECOND-BETA-PLAN.md) supersedes the old deferrals below.

**Date:** 2026-10-08

**Baseline:** [PRD.md](PRD.md)  
**Decision log:** [QA.md](QA.md)

Part 1 is complete and closed. See its [completion audit](docs/V2-PART-1-VERIFICATION.md) for shipped behavior, verification, and the remaining npm distribution follow-up.

The first v2 beta is deliberately small. [V2 Part 1 implementation plan](V2-PART-1-PLAN.md) defines its delivery order and acceptance criteria: a basic lifecycle board, then on-demand bulk session discovery/import through the existing CLI. That plan takes precedence over the broader designs below for Part 1.

The agreed [V2 Part 2 plan](V2-PART-2-PLAN.md) adds customizable project icons and colors using Tabler Outline, plus Devicon technology logos for project identity and metadata. It remains the icon design reference. The second-beta release plan records the broader delivered scope.

**Historical Part 1 scope decision — 2026-10-08:** API + CLI are sufficient for agent access; MCP is removed from the v2 roadmap. Costs/revenue and monorepo support are excluded from Part 1. Their notes below are retained for possible later reconsideration, without a release commitment. These deferrals applied to Part 1. Consult the second-beta release plan for later delivery decisions.

The sections below are a backlog of possible directions, not a checklist for the first beta. Validate the small release in daily use before selecting more work.

## 1. Lifecycle review reminders

Remind the owner when a Finished project has new development or an Archived project’s repository becomes unarchived on GitHub. Preserve manual intent; reminders invite review rather than changing the project’s state.

Before implementation, decide:

- What constitutes new development relative to when Finished was set, and whether branch rewrites count as separate events.
- Whether reminders use in-app notifications or another delivery channel.
- How mixed multi-repository unarchive events, missed refreshes, and first observations are handled.
- How reminders are deduplicated, acknowledged, dismissed, or snoozed.

Validation must show that repeated observations do not repeatedly alert for the same event, manual states remain intact, and failures do not fabricate an unarchive event.

## 2. Local companion and discovery

Discover working copies/worktrees and Codex/OpenCode session references on registered development locations. Scan only explicitly configured roots. Keep manual registry records useful if the companion is unavailable.

Before implementation, decide supported operating systems, installation/registration, scan cadence, path canonicalization, duplicate handling, and which branch/dirty/unpushed-commit observations to collect. Verify actual provider formats before designing discovery adapters.

Define whether local unpushed commits affect Last worked; their discovery alone does not change v1’s GitHub-based activity policy. Define automatic session association by working directory/Git remote and provide review for ambiguity or sessions spanning multiple projects. Transcript ingestion is not part of the agreed scope.

Validation must cover distinct Windows/WSL/container locations, multiple working copies, offline companions, ambiguous matches, and discovered data that conflicts with manual records.

### Bulk agent session import and folder links

Manual entry of one session ID at a time is a fallback. The primary v2 workflow should discover existing Codex/OpenCode sessions on a development location and associate many of them with a Harbor project in one operation. A project can include sessions from several working copies and devices.

Proposed owner workflow:

1. Open the project's Sessions tab and choose **Find sessions**.
2. Select a development location and a saved working-copy path, or choose a folder on that location. Show connection availability before searching.
3. Browse/search matching sessions by title, provider, folder, and last activity. Show the source location, recorded working directory, archived state, and whether a reference is already attached. Page through all results; offer select matching/all and individual selection.
4. Choose **Import selected** for a one-time batch, or **Link this folder** to include existing matches and discover future sessions on subsequent successful syncs. The folder-link preview states whether subfolders are included and which additional worktree paths are covered. Exceptions can be excluded without deleting provider sessions.
5. Show imported/skipped/ambiguous results, last successful scan, and errors. One disconnected device must not prevent viewing references already saved from other devices.

### Discovery adapters and SSH

- Prefer provider interfaces over reading internal session databases or parsing transcript files. For Codex, evaluate app-server `thread/list` on the source device, using its installed version's generated schema. It supports pagination, recorded-cwd filtering, title search, archived filtering, and explicit source kinds. The local Codex CLI 0.160.0 also advertises `codex agents`, an interactive session browser; Harbor must not depend on scraping that TUI or on an assumed `codex session list --json` command. [Official OpenAI app-server documentation](https://learn.chatgpt.com/docs/app-server#list-threads-with-pagination-filters).
- Codex cwd matching is exact, not a recursive project-folder search. Build descendant-folder and worktree matching in the adapter using location-native path rules and directory boundaries. A Desktop project group is a useful hint when available, but verify how its threads, CLI threads, forks, and worktrees map to provider profiles before claiming complete coverage. A recorded current directory is not proof of every folder a session has ever worked in; ambiguous or moved sessions need review.
- Do not rely on Codex's default interactive-source filter to find every relevant session. Detect supported sources and explicitly include the intended CLI, IDE, and app-server history. Make archived sessions optional, and identify provider profiles/session stores so a scan of one profile is not presented as all sessions on the device.
- The local companion can provide the same discovery interface before SSH is available. With v2 SSH support, query the companion or provider adapter on the selected host through an authenticated SSH connection/tunnel. Prefer an existing owner app-server connection when available. The source device handles native paths and provider access; Harbor receives an allowlisted metadata result. Do not expose an unrestricted app-server endpoint publicly as a requirement of discovery.
- For Codex's initial metadata scan, evaluate `useStateDbOnly: true` to avoid its default scan-and-repair of saved thread logs. Report incomplete or unavailable indexing distinctly from no matches. Any fallback indexing of legacy storage needs a separately verified compatibility path. For OpenCode, verify the installed version's structured session-list capability instead of assuming its CLI format is stable.
- Discovery does not resume a thread, submit a prompt, or change provider session state. Import IDs, titles, recorded directories, timestamps, source identity, and archive status; discard response previews or message content before sending metadata to Harbor. Transcript or full-conversation search is outside this scope. Resuming/opening sessions remains the separate capability in section 3.

### Association and synchronization rules

- Store a folder link separately from individual session references: Harbor project, development location, provider/profile identity, canonical folder, subtree/worktree scope, sync mode, and exclusions. Existing manual references remain useful without a link or working-copy association.
- Deduplicate imports by development location, provider/profile identity, and provider session ID. Retrying a batch or running overlapping scans must not duplicate references. Imported references retain provenance; discovered titles/timestamps must not overwrite the owner's edited annotations.
- Start with exact saved-working-copy matches. Offer descendant folders and additional worktrees explicitly. Treat Git remotes or Desktop project grouping as reviewable hints when several Harbor projects could match; do not silently attach a session to every checkout of the same repository.
- The first folder link previews existing matches and requires a clear association choice. Later successful scans may attach new unambiguous matches within that declared scope. Detaching an auto-discovered reference records an exclusion so the next sync does not immediately restore it. Removing a folder link stops discovery; keep existing references unless the owner chooses to detach them.
- Use the current project version and existing access checks for batch writes. Preserve unrelated project metadata and manual associations. Return useful per-source failures; never present a partial scan as complete or treat a timeout, revoked access, or offline host as proof that sessions disappeared.
- Keep provider archive/deletion status separate from Harbor's reference retention. A missing provider session does not automatically purge the Harbor reference. Session discovery and usage timestamps do not advance v1's commit-based Last worked or change manual lifecycle intent.

### Delivery order and validation

1. Validate metadata-only Codex/OpenCode adapters against installed versions and representative CLI/Desktop sessions.
2. Ship local folder search, selection, and an idempotent bulk-reference import through the companion.
3. Add persistent folder links, exclusions, and sync/freshness reporting.
4. Reuse that interface over SSH for remote development locations; session opening/resuming is a later, independently enabled action.

Validate large paginated histories, all-matching selection, searches with no results, archived visibility, multiple provider profiles, CLI/Desktop source coverage, forks/subagents, nested directories with similar prefixes, Windows/WSL path distinctions, multiple worktrees, moved folders, ambiguous project matches, duplicate manual references, repeated/concurrent batches, edits during import, excluded sessions, provider upgrades, and offline/failed scans. Discovery must not start inference, import transcripts, or alter provider sessions. Prove that the owner's project-wide session history can be linked without typing individual IDs, with any coverage gaps visible.

## 3. One-click local and session opening

Add verified folder, editor, terminal, Codex, and OpenCode opening capabilities. Always identify the target development location. Recording a reference does not grant execution permission.

Before implementation, decide supported launch protocols, same-device versus remote actions, capability registration, and offline behavior. Remote SSH launch or phone-triggered remote execution is not approved merely by inclusion in this plan.

Validation must prevent a phone or another device from interpreting a saved remote path as its own local path and must report unavailable targets accurately.

## 4. Monorepos — deferred beyond Part 1

Plan shared repository attachments and optional subdirectory-scoped projects. V1 keeps each repository attached to at most one project.

Before implementation, define association cardinality, path ownership/overlap, commit path filtering, shared-code changes, whole-repository issue summaries, archive behavior, duplicate registration, and migration of existing v1 associations. The earlier subdirectory-filter proposal was deferred rather than approved.

Validation must establish which projects become Active when a commit changes one app, shared code, or repository-wide files.

## 5. Mobile extensions

Add installable PWA support, offline idea capture/synchronization, and URL share-target capture.

Before implementation, define offline storage, synchronization/conflicts, duplicate capture, sign-in expiry, and how captured URLs become projects or resources. V1 remains online-only.

Validation must cover capture while offline, reconnect/retry without duplicates, and conflicts with newer server edits.

## 6. Metadata and portfolio editing

Add custom property definitions and additional property types. Consider OR/NOT composition, bulk editing, inline table editing, and fuzzy search, all deferred from v1.

Before implementation, define type changes, value migrations, filter semantics, per-record conflicts during bulk edits, and saved-view compatibility. Keep manual classifications separate from provider suggestions.

## 7. Provider integrations and GitHub webhooks

Add automatic provider destination discovery and live provider status. Add GitHub webhooks to reduce reliance on scheduled polling while retaining recovery refreshes.

Before implementation, decide provider priority and permissions, generated-link ownership, manual override behavior, webhook verification/retry handling, reconciliation polling, and freshness/error presentation.

Validation must preserve manually entered resources and classifications when provider access is revoked or discovery fails.

## 8. Access and distribution

Team accounts and finer permissions were deferred to v2. Design record ownership, collaboration, token scopes, private-repository visibility, and migration before enabling multiple users.

Check Harbor name/domain/package availability before public distribution or branding commitments. Availability has not been verified.

## 9. Project costs and revenue — deferred beyond Part 1

Show how much each project costs to operate, how much customer revenue it collects, and the balance between them over a selected period. Start with monthly summaries and history in project details, with optional portfolio columns for the same period. A project does not need monetization or a connected provider to use cost tracking.

### Initial scope: manual tracking

- Record one-off costs, recurring expenses, and revenue manually. Support period, currency, category, source, notes, and edits; recurring expenses must materialize at most once per occurrence.
- Include hosting, databases, external APIs, domains, payment processing fees, and other explicitly tracked operating expenses. Shared subscriptions or infrastructure need an explicit allocation rule; do not charge the full shared bill to every project. Labor and other untracked expenses are excluded unless entered.
- Default a new project's monetization mode to **No income**, showing revenue as `$0`. Once the owner enables income tracking, show **Unknown** until a manual declaration or a complete source observation covers the period. A complete period with no sales is a measured zero. Apply the same distinction between zero and missing data to costs.
- Preserve original amounts and currencies. Only aggregate compatible currencies until a reporting-currency conversion policy exists.

Use these initial measures:

```text
Revenue collected = successful customer payments
                    − refunds and payment reversals
                    − sales tax collected on behalf of authorities

Tracked costs     = attributed operating expenses + payment processing fees

Operating balance = revenue collected − tracked costs
```

Payment fees belong in costs and must not also be deducted from revenue. Count a customer payment once even if it appears as both an invoice payment and a processor transaction. Payouts to a bank, transfers between accounts, and owner funding are not additional customer revenue. Present the balance as a result of the tracked sources, with missing coverage visible; it is not a claim of full accounting profit. Provider usage costs and collected payments can have different timing, so disclose their measurement basis.

### Follow-up scope: provider imports

- Prioritize AWS for costs and Stripe for payments, subject to the owner's actual providers. Keep manual entry available for unsupported services, bank transfers, sponsorships, and other sources; consider CSV import before adding many connectors.
- For AWS, use Cost Explorer's `GetCostAndUsage` with activated project cost allocation tags or a dedicated account mapping. Shared and untagged charges require review or a declared allocation rule. Record whether provider amounts are estimated or final, and allow later revisions to reconcile earlier observations.
- For Stripe, import successful payment activity and associated refunds, reversals, and fees. Attribute transactions through an explicit account-to-project or product/payment-to-project mapping. Pending, failed, and test payments do not count as collected revenue; handle later dispute outcomes and refund failures when reconciling.
- Keep manual records separate from imported observations. Deduplicate imports using provider identities, flag overlap with manual entries, and avoid counting the same expense through both a provider bill and a payment/bank import.
- Use read-only provider access where supported, keep credentials out of portable exports, and show the last successful sync, covered period, attribution gaps, and errors. Failed refreshes retain previous observations and mark them stale; they never turn missing data into `$0`.

Before implementation, decide:

- Period boundaries/timezone and event dates for payments, refunds, recurring expenses, and provider usage.
- AWS cost basis, treatment of credits/discounts/taxes, query cadence and API charges, and reconciliation of current and recently closed periods.
- Shared-cost allocation rules and whether changes apply prospectively or recompute history.
- How to declare coverage across multiple sources, reconcile manual/imported overlap, and aggregate a portfolio with incomplete projects.
- Currency conversion, rounding, credential storage/access scopes, provider revocation, and financial-record retention/export/deletion behavior.

Recognized revenue and subscription MRR are later extensions, separate from revenue collected. For example, a simple $120 annual subscription collects $120 upfront while recognition spreads revenue over its service period; MRR must have its own subscription rules. Do not present either measure as collected cash.

Validation must cover no-income defaults versus unknown/missing periods, shared-cost attribution, mixed currencies, recurring-entry retries, repeated imports, refunds/reversals/fees without double counting, manual/import overlap, estimated cost revisions, partial or failed syncs, and payouts excluded from revenue. A sample period with $1,000 in customer payments excluding tax, $100 refunded, $30 in payment fees, and $120 in hosting must show $900 revenue collected, $150 tracked costs, and a +$750 operating balance.

Reference documentation: [AWS Cost Explorer API](https://docs.aws.amazon.com/aws-cost-management/latest/APIReference/API_GetCostAndUsage.html), [AWS cost allocation tags](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/cost-alloc-tags.html), [Stripe balance transaction reporting](https://docs.stripe.com/reports/balance-transaction-types), and [Stripe subscription revenue recognition](https://docs.stripe.com/revenue-recognition/examples/subscriptions). Recheck provider capabilities before implementation.

## 10. Kanban portfolio layout

Add a **Table / Board** switch to the portfolio toolbar. Keep Table as the default for existing views; Board presents the same projects, search, filters, and sort as cards grouped into columns. Cards represent Harbor projects; GitHub issue counts remain summaries linking to GitHub.

### Layout and card content

- Retain the existing navigation rail, portfolio heading, search/filter toolbar, and project inspector. The board fills the ledger area using Harbor's existing typography, semantic theme colors, and lifecycle badges.
- Start with five columns in a stable order: **Inbox → Active → Paused → Finished → Archived**. Group by displayed lifecycle, preserving the distinction between manual intent and computed activity. Exclude Trash from the board; it keeps its separate restore/purge workflow.
- Use roughly 280–320px columns with horizontal scrolling when they exceed available width. Column headers show the lifecycle name and matching project count, remain visible while scrolling, and keep empty columns available. Use a single vertical scroll surface for cards rather than independently scrolling each column.
- Cards show project name, a short description when present, Last worked or Activity unknown, and a compact selection of classification chips. Optional card fields include issue counts and development locations; missing counts display Unknown rather than zero. Stale or partial GitHub observations remain visible without overwhelming the card.
- Selecting a card opens the existing inspector. Preserve board scroll position and selected-card focus when the inspector closes. On narrower desktop widths, use an overlay inspector if the existing 580px panel would leave the board unusable.
- Put **Add project** in the Inbox header as a shortcut to the existing creation flow with Inbox intent. Keep a global Add project action available. Computed columns do not offer creation shortcuts that imply a new project can be manually set Active or Paused.
- On phones, show one column at a time with a labeled lifecycle selector and counts, retaining search and filters. Project details use the existing full-screen flow. Touch users can perform every action without dragging.

### View configuration and grouping

- Save layout, board grouping, visible card fields, and any collapsed-column preferences alongside existing filters and sort. Keep table columns and board card fields separate so switching layouts preserves each presentation's settings.
- Existing saved views and portable exports without board settings default to Table. Extend shared view validation, API/CLI serialization, persistence, and export/import together; clients must not silently discard board settings.
- Initial Board grouping is lifecycle only. Preserve a saved table's other grouping without applying it to the lifecycle board. Sorting applies within each column; changing sort does not change column order. There is no independent manual card order in the initial scope.
- Later grouping by Project type or another single-value property can reuse the board. Multi-value labels, languages, databases, and platforms need an explicit rule for duplicate cards and counts before they become board grouping choices. Custom workflow columns are a separate domain decision.

### Lifecycle changes and drag behavior

Ship the initial layout with card selection and the existing explicit lifecycle actions. Add dragging only after the following rules are implemented and accessible through a card's **Change lifecycle** menu:

- Moving to Inbox, Finished, or Archived sets that manual intent through the existing version-checked project update. Manual Archived does not archive repositories on GitHub.
- Active and Paused remain computed. Disable drops that would claim to set either state manually. Offer **Use computed lifecycle** to clear manual intent and state the currently computed destination before applying it. For example, a Finished project whose latest eligible commit is old returns to Paused, not Active.
- Dropping onto the current displayed lifecycle is a no-op; it must not create a manual override on a project that is currently classified automatically.
- If clearing manual intent computes Archived because all attached repositories are archived, retain that result and its explanation. Repository-less or unknown-activity projects can return to computed Inbox.
- Filtered boards must explain when a successful lifecycle change removes the card from the current results. Offer Undo through another version-checked update; if the project changed again, report the conflict and refresh rather than overwriting the newer edit.
- Pending moves show progress and prevent duplicate submissions. Failed writes restore the card's previous position; conflicts reload the latest state. Read-only clients and the sample portfolio expose no persistent move actions.
- Provide keyboard-accessible menus, visible focus, named columns, and announcements for completed moves and errors. Dragging is an optional shortcut, with no hover-only action required for core flows.

### Delivery order and validation

1. Add compatible view settings and a lifecycle board using the existing filtered/sorted project result, with card selection and responsive inspector behavior.
2. Add board field preferences, saved-view round trips, empty states, phone column navigation, and keyboard support.
3. Add lifecycle move menus and optional drag-and-drop with conflict handling and Undo.
4. Evaluate additional grouping and manual ordering independently after validating the project board.

Validate that Table and Board return identical project membership for the same search and filters; each project appears exactly once on the lifecycle board; column counts sum to the visible result count; empty columns remain usable; and Trash never appears. Cover manual/computed disagreement, time-based Active-to-Paused transitions, stale observations, unknown activity, filtered-out moves, concurrent edits, failed writes, Undo conflicts, legacy saved views, export/import, both themes, narrow screens, and keyboard/touch operation. With 100 populated projects, retain the portfolio targets of results updating within 500 ms after applying a filter and details appearing within 1 second under normal network conditions.

## 11. Later possibilities without a release commitment

Additional portfolio presentation modes beyond the planned Kanban board, GitHub release/PR/CI summaries, hosted service packaging, Obsidian integration, and KDE companion clients remain optional future directions. They are not mandatory v2 deliverables.

## 12. GitHub engagement metrics — next version

**Added:** 2026-10-14. Include in the next version after the delivered V2 second beta.

Pull and display engagement data for a project's linked GitHub repositories, initially stars and downloads of the latest release. Fetch stars from the repository's `stargazers_count`; calculate latest-release downloads by summing `download_count` across its uploaded release assets. Retain the release identity so the count has a clear version context. Download counts represent file downloads, not unique users, and exclude GitHub's automatically generated source ZIP/tar archives.

Use server-side fetching and caching with existing GitHub access checks. Preserve the last successful observation when refreshes fail or hit rate limits; distinguish unavailable data and repositories without releases from confirmed zero counts. For projects with multiple repositories, retain repository-level attribution and decide aggregation rules before implementation. Engagement observations must not alter manual lifecycle intent or commit-based Last worked.

UI design, placement, and presentation are intentionally left open. Historical growth tracking and additional metrics such as forks or downloads across all releases are possible follow-ups, outside this initial scope.

Validate counts against GitHub responses, releases with multiple assets, repositories without releases, changes to the latest release, multi-repository attribution, and failed or rate-limited refreshes.
