# Harbor V2 Part 1 — First beta implementation plan

**Date:** 2026-10-08
**Status:** Closed — 2026-10-08. First beta implemented, deployed, and verified with the owner's actual registry. CLI `2.0.0-beta.1` is installed from the local release package; public npm publication awaits a fresh publishing sign-in. See [completion audit](docs/V2-PART-1-VERIFICATION.md), [verification evidence](docs/VERIFICATION.md), and [provider coverage](docs/SESSION-DISCOVERY.md).
**Related:** [V2 backlog](V2-PLAN.md), [API contract](docs/API.md), [decision log](QA.md)

## Outcome and release boundary

Make Harbor easier to browse and reduce the effort of attaching existing coding sessions. Ship two small improvements, then use them on real projects before selecting another part of v2.

| Priority | Deliverable | Everyday benefit |
|---|---|---|
| 1 | Basic Table / Board switch | See projects by lifecycle and open the existing details panel quickly. |
| 2 | On-demand session discovery and bulk import through the CLI | Attach a folder's coding history without entering individual session IDs. |

API + CLI remain the agent interfaces. **MCP is removed from the v2 roadmap. Costs/revenue and monorepo support are excluded from Part 1.** Keep the current single-user model, repository associations, authentication, hosting, and GitHub refresh behavior.

The rest of the backlog is optional future work. This beta does not include folder auto-sync, background watchers, a companion daemon, built-in SSH connections, local/session launching, reminders, offline/PWA support, custom properties, advanced filters, bulk project editing, provider integrations, webhooks, or teams. Board dragging, manual card ordering, custom grouping, and card customization also wait.

## Current implementation to build on

- `components/Harbor.tsx` owns the filtered portfolio, table, saved views, project inspector, and Sessions tab. Reuse that data flow and inspector; extract the board into a small component.
- `lib/domain.ts` defines `ViewConfig`, `viewInput`, session records, filtering, and lifecycle derivation. `lib/api.ts` validates and applies version-checked mutations. `lib/store.ts` persists the registry with concurrency control. Extend those contracts instead of creating another registry.
- `cli/src/harbor.ts` already exposes sessions, locations, working copies, and project context. Add opt-in local discovery there, keeping registry writes behind the authenticated API.
- The installed application permits manual Inbox, Active, Paused, Finished, and Archived statuses, plus Automatic. Preserve that behavior. Older v2 board notes describe a different policy and must not be used to remove existing choices.
- The backend can run on Vercel and cannot inspect the owner's computer. Discovery runs only where the owner invokes the CLI. A saved development location is metadata, not a remote connection.

Before writing application code, read the relevant installed Next.js guides required by `AGENTS.md`. This plan changes no framework or deployment architecture.

## 1. Basic portfolio board

### User experience

The Table / Board control lives in the left sidebar. Table remains the default for existing users and views. Board shares search, filters, and sort with Table; lifecycle sidebar filters are hidden in Board, and switching to Board clears any hidden lifecycle selection.

Show five stable columns: Inbox, Active, Paused, Finished, Archived. Group each project once by its displayed lifecycle, show matching counts, and retain empty columns. Trash remains in its existing separate view. Sort cards within each column using the current portfolio sort.

Use fixed, useful card content: name, short description when present, lifecycle, Last worked or Activity unknown, and project type when present. Preserve stale/partial activity indicators. Clicking a card opens the existing inspector, where the owner can edit the project and its lifecycle using today's controls. Keep the global Add project action.

On desktop, allow horizontal column scrolling and one vertical card scroll surface. Use a nonmodal overlay inspector on desktop when the existing side panel would leave insufficient board space. Other cards and visible background controls remain interactive while details are open. Restore focus to the latest selected card and its scroll position after closing details; full-screen phone details remain modal. On phones, show one lifecycle column at a time with a labeled selector and counts. All actions must work by keyboard and touch.

### Implementation

1. Add `layout: "table" | "board"` to view types and validation, with a Table fallback for legacy data. Persist it in browser preferences and saved views. PATCH requests that omit layout must preserve its existing value.
2. Carry layout through view API responses, CLI reads/writes, registry persistence, and portable exports. Retain table columns and grouping when switching to Board; Board always groups by lifecycle in this beta. Do not add a separate configurable board schema yet.
3. Add `components/PortfolioBoard.tsx`, taking the existing unique, filtered and sorted project result. Do not build it from table groups, since multi-value table groups can repeat a project.
4. Connect card selection to the existing inspector and style the board using `app/globals.css` semantic theme tokens. Keep sample data read-only and reuse existing mutation behavior.

### Acceptance

- The same query produces identical project IDs in Table and Board; every project appears exactly once and column counts sum to the result count.
- Switching layouts, reloading, and saving/reopening a view preserve the layout and table settings. Legacy views render as Table. Export and CLI output retain layout.
- Manual/computed lifecycle disagreements render consistently with today's table. Editing lifecycle in the inspector updates board membership without changing Last worked.
- With 100 populated projects, retain the existing targets: filters update within 500 ms and details appear within 1 second under normal network conditions.
- Both themes, empty results, narrow screens, keyboard navigation, and closing/reopening details work without lost focus or unusable scrolling.

## 2. CLI session discovery and bulk import

### User experience

Run Harbor on the machine containing the sessions. Select an existing project, development location, and saved working copy. Discover matches for that exact folder, review a metadata preview, then import all matches or selected IDs in one operation. Run the same workflow again when more sessions need attaching.

Available beta commands:

```sh
harbor sessions discover PROJECT_ID --copy COPY_ID --provider Codex --json > preview.json
harbor sessions import PROJECT_ID --from preview.json --all --version VERSION --key RETRY_KEY
harbor sessions import PROJECT_ID --from preview.json --ids ID1,ID2 --version VERSION --key RETRY_KEY
```

`discover` returns a versioned preview that can be saved as `preview.json`. It includes project/location/working-copy identity, provider/profile identity, scan time, provider version, coverage status, and matching metadata. It performs no registry writes. Human output shows the target folder and location clearly; JSON output remains scriptable. Import requires an explicit selection and an existing read/write Harbor credential.

Start with exact saved-working-copy matching. Repeat the command for another working copy or device; imported references appear together in the project's Sessions tab. Do not infer matching projects from Git remotes or automatically traverse subfolders/worktrees in this beta. Do not infer that a hostname proves which machine the CLI is running on; show the selected location/path and require the local path to exist.

### Provider verification first

Start with Codex, then add OpenCode through the same small adapter contract if its installed version offers a reliable structured interface. Verify both installed providers before making compatibility claims. Record tested versions, profile selection, pagination, CLI/Desktop coverage, archived-session behavior, and known gaps in `docs/SESSION-DISCOVERY.md`.

The broader roadmap names candidate provider APIs; treat those as leads requiring verification. Do not scrape a TUI, assume an undocumented CLI command exists, or start parsing conversation files as a shortcut. The adapter returns allowlisted metadata only: provider ID, title, recorded directory, timestamps, source/profile identity, and archive status when available. No prompts, message previews, transcripts, inference, resume, or provider-state mutation.

Include supported CLI/Desktop sources explicitly and paginate the whole declared profile. Archived sessions are opt-in. Report unsupported versions, unavailable indexes, and incomplete scans separately from a successful scan with no matches. An incomplete preview may import its known matches after clearly reporting the gap; it never claims complete history. If OpenCode cannot meet this contract, mark its discovery unsupported for this beta and retain manual OpenCode references. Do not hold the board release for a provider adapter.

### Implementation

1. Add a provider-neutral discovery module under `cli/src/` with small Codex/OpenCode adapters. Keep discovery opt-in and on demand; no service installation, network listener, scheduler, or SSH credentials. Use native path comparison on the source machine. Only claim support for tested operating systems/profiles.
2. Extend session metadata with optional provider-profile identity and import provenance, including recorded directory and provider archive state. Keep existing manual session records readable. Provider archive status must not hide or delete a Harbor reference.
3. Add a dedicated batch route, proposed as `POST /api/projects/:id/sessions/import`, with parent `version`, a bounded metadata list, and `Idempotency-Key`. Validate the entire batch and its location/working-copy relationships, then apply it atomically through the existing mutation layer. Return imported/skipped counts, IDs, and the resulting project version.
4. Deduplicate within the destination project by development location + provider/profile + provider session ID, including duplicates within a request. Existing matches are skipped without overwriting owner titles or annotations. For matching legacy manual references without profile identity, report them for explicit reconciliation rather than silently assigning a profile or creating a duplicate. Keep unrelated project fields intact.
5. Reuse the existing principal-scoped retry-key semantics: the same key/input replays the result after an uncertain response, while different input conflicts. Replay lookup precedes stale-version rejection. A successful batch increments project version once if it changes references; a duplicate-only batch does not fabricate an edit. Never guess a newer version after conflict.
6. Define explicit request count/size limits. For larger previews, let the CLI send bounded batches with distinct saved retry keys and the version returned by each successful batch. Persist progress locally so interrupted imports can resume with the same keys. Stop on a genuine conflict and report completed/pending batches; do not claim the whole multi-batch import was atomic.
7. Update the Sessions tab to show imported references with source location, working-copy path, provider, title, and last-used time. Provide a discover/review/import guide with visible, copyable CLI commands for a selected saved working copy, including the current project version and retry key; quote arguments safely. Show a device/path card for one copy and a styled selector for multiple copies. Keep existing manual add/edit/remove controls. Do not build a browser-to-device discovery connection or a second import wizard.

Removing a reference leaves the provider session untouched. Since there is no automatic sync, it stays removed until the owner explicitly imports it again. A missing session in a later scan never deletes a saved reference. Session timestamps do not change Last worked or lifecycle.

### Acceptance

- For each advertised provider, discover a real folder's sessions and import selected/all matches without typing individual IDs. Read them back through Sessions, API, and `projects context`.
- Repeat the import and retry an uncertain response without duplicates. Preserve existing owner edits, including a project edit made between preview and import.
- Test paginated histories, two profiles with the same session ID, legacy manual matches, archived visibility, empty results, unsupported versions, and incomplete/failed scans.
- Reject stale versions, malformed metadata, mismatched locations/copies, read-only tokens, and revoked credentials without partial writes within a batch. Large imports report partial progress accurately.
- Verify that preview files and API payloads contain only allowed metadata and that discovery/import never starts inference or alters provider sessions.

## Delivery and verification

| Step | Work | Completion evidence |
|---|---|---|
| 1 | Board view contract and UI | Complete: acceptance checks pass against real and sample data. |
| 2 | Provider capability check and metadata preview | Complete: real Linux Codex preview verified; OpenCode discovery explicitly unsupported. |
| 3 | Batch API and CLI import | Complete: retry, conflict, deduplication, scope, and large-batch checks pass. |
| 4 | Sessions presentation and beta validation | Complete: owner's 44-project board and actual 10-reference import/read-back verified, followed by deployed UI fixes. |

Use focused domain/API tests for layout compatibility and import invariants, adapter fixtures for supported provider responses, and CLI package tests for commands and packaging. Then run `npm run typecheck`, `npm test`, `npm run build`, and `npm --prefix cli test` as appropriate to the shipped changes. Exercise desktop and phone flows in both themes, including keyboard use. Update `docs/API.md`, `cli/README.md`, and `docs/VERIFICATION.md` with actual behavior and evidence.

Deploy additive server contracts before the new CLI. Preserve legacy saved views/session records, and use the existing backup/recovery process before deployment. An old server must return an actionable unsupported-feature error to the new import command; it must not silently fall back to many unsafe writes.

Part 1 is complete when both core workflows work with the owner's actual projects, documented provider limitations are visible, and existing registry operations still work. Stop there. Choose Part 2 based on observed friction rather than filling out the remaining roadmap.

## Closeout — 2026-10-08

Both core workflows and the daily-use fixes are complete. The [completion audit](docs/V2-PART-1-VERIFICATION.md) records acceptance evidence and the subsequent sidebar, import-guide, inspector, and overflow fixes.

Public npm publication of CLI `2.0.0-beta.1` remains a distribution follow-up requiring renewed publishing authentication. The private local release is usable now; no public beta tag is claimed. OpenCode discovery, broader operating-system/profile support, configurable board card fields, and the other excluded capabilities remain future scope. Part 2 has its own plan and has not been implemented by this closeout.
