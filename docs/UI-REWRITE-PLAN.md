# Harbor frontend rewrite

Proposal for the web app, based on Harbor `15d908c`, the two supplied screenshots, and T3 Code desktop 0.1.17. The [design guide](DESIGN.md) now describes the local rewrite. The proposal and baseline observations below predate implementation. See [verification](VERIFICATION.md#frontend-rewrite) for observed results.

The implementation keeps the Next application mounted and records navigation in query parameters. It uses one portfolio, per-user profile names and per-browser layout choices. The T3 integration opens the paired host’s checkout by path. Persistent remote T3 identity matching and thread resume remain outside the implementation. The existing editor, settings and data components remain in use.

Open a project in the main pane. Keep navigation available. Give the space back to the board on Back. A developer should be able to find a checkout, copy its path, or open it in T3 Code without reading setup instructions.

## Walkthrough from the user's perspective

This is a review of the screenshots and source. It does not establish runtime timings or replace a usability test.

| Task | What gets in the way today | What the first screen should show |
| --- | --- | --- |
| Find a project on the board | Every card repeats its column and adds metadata before I ask for it. | Project icon and name. The column owns the state and count. |
| Find the next machine | Cards read left to right. An environment with many projects can push the next row far below the fold. | A vertical list of equal-height environment rows with counts. Open one to see its projects. |
| Check downloads for cursor-linux-port | A selector with one choice, property setup instructions, four zeroes and an empty chart all compete with the answer. | A single source row with the repository, download count, release status icon and refresh action. |
| Switch projects | A 580 px inspector keeps most of the screen on the thing I just left. Even expanded Board details stop at 850 px. | The project fills the area beside navigation. Back returns to the exact card. |
| Import or attach | The click appears to do nothing until GitHub responds. | An immediately usable search field and close button. Results arrive in place. |
| Identify my account | “Your workspace”, “Private workspace” and “Workspace” give me no identity or action. | A real portfolio name and my profile menu. Sample mode is clearly separate. |

## Application layout

Borrow the collapsible sidebar, quiet selected rows, compact toolbar, contextual project actions and panel behavior from the installed T3 frontend. Reference points were its `ownerWindow` styles, sidebar trigger, `ChatView` project actions and `RightPanelTabs`. Use Harbor's existing project symbols and colors for recognition. Leave chat, terminal and provider controls out of the portfolio.

- Use a 224 px resizable sidebar with a collapse button. At 1440 px, details get 1216 px before padding. At 1920 px they get 1696 px. A single 44 px toolbar holds navigation and task actions. Avoid a second title, breadcrumb or explanatory subtitle.
- Keep Projects, Environments, Packages, Insights and Reviews together. Show saved views under Projects. Put Trash, Settings and the profile at the bottom. Only expose destinations with working content. Put Table, Board and Timeline in the Projects toolbar. Keep the Search projects button visible and group layout options under View.
- Use system sans with Inter when available. Use 14 px interface text, 13 px secondary text, 16 px form inputs and 18–20 px project titles. Use monospace for paths and identifiers. Left-align names, align numbers by their last digit. Start with 36 px desktop rows, 44 px touch targets and a visible focus ring.
- Light tokens start with canvas `#ffffff`, sidebar `#f7f7f8`, text `#202124`, secondary `#60646c`, separator `#e4e4e7` and action `#08737a`. Use semantic dark equivalents. Preserve System, Light and Dark with no flash. Reserve color for identity, selection and consequential status. Check both themes at 200% zoom.
- Below 900 px, move navigation to a drawer. Project sections use a labeled selector when they cannot fit. Phones show one Board lane with a counted switcher. Only the Board signals horizontal navigation on desktop. No sideways page scroll.

### Project search

Use **Search projects** or Ctrl+K (⌘K on Mac) to open the same project palette. Keep the shortcut visible on desktop. Focus the query immediately. Rank exact project names first, then prefixes, substrings and other matches. Respect the existing fuzzy search setting.

Search across all accessible projects outside Trash, even when a view has filters. Within Trash, search only deleted projects. Arrow keys move the selection. Enter or a tap opens the project without changing the underlying view. Escape dismisses the palette and restores focus. **Filter current view** applies the query to the current layout and keeps it available for saved views.

### Project details

Use a dedicated project route with a persistent layout. Preserve the originating view, filters, focus, table position and both board offsets in navigation history. Back from a direct link falls back to Projects. Browser Forward restores the section. Selecting a different project starts at Overview.

```text
Personal             │ ‹ Projects     cursor-linux-port   Archived           ⋯
                     │ Overview    Environments    Repositories    Sessions    Resources    Tracking
Projects             │
Environments         │ Downloads
Packages             │ GitHub   kriss-spy/cursor-linux-port             0     [tag]    [refresh]
Insights             │
Reviews              │ Costs & revenue                                                + Entry
                     │
```

- Overview leads with the last useful work, paths, recent sessions and pinned links when present. Use a flexible primary column and a 280–340 px secondary column for classification, lifecycle and issue details. Stack below 840 px of available content. Let tables, Markdown and populated charts use the width they need. Keep prose readable. Do not fill spare room with empty widgets.
- Keep the title and one lifecycle indicator. Move description editing into the project menu and Overview. Hide blank descriptions, zero tab counts, undefined custom properties and setup prose. Keep Add property reachable in Settings. Retain Markdown, pinned resources, ordering, lifecycle provenance, manual overrides and conflict recovery.
- Tracking shows a source picker only with multiple choices. Put measurement rules and exact timestamps in a disclosure. Show stale status and Retry directly beside affected data. Keep the ledger reachable independently of releases.

| Release data | Visible treatment |
| --- | --- |
| Successful observation, no releases | One row with 0 downloads and a muted tag-off icon. No chart controls, platform breakdown or empty paragraph. |
| Prereleases only | Count actual downloads and show real history. Use the same icon for missing stable release. Omit the Latest release chart option. |
| Stable release with zero downloads | Show its linked tag and 0. Do not imply the release is missing. |
| Unknown or failed | Show pending or unavailable status. Keep last good values with a stale marker and Retry on failure. Never turn unknown into zero. |

The icon exposes “No stable release” on focus, hover and tap, with an accessible name. No adjacent sentence or duplicate dash. Apply the same rule to other optional metadata. Keep words for ambiguous actions, errors and destructive confirmations.

### Portfolio and preferences

The board menu and renderer both fall back to four enabled fields. [View validation](../lib/domain.ts) supplies the same four when omitted. [Harbor](../components/Harbor.tsx) also writes saved views into the same browser layout as ordinary browsing. Clear filters and bulk import can reset the view. These paths can restore defaults. The schema accepts an explicit empty array. The exact triggering sequence still needs reproduction.

1. Define one shared empty default for all seven optional fields. Render only the project icon and name by default. Preserve drag, keyboard move, contextual actions and Undo. Keep five lifecycle lanes and unique project membership.
2. Split ordinary preferences, saved view snapshots and temporary query state. Only explicit preference changes update the ordinary layout. Named views use their own fields until the user leaves. Save changes explicitly. Clear filters clears the query, never the layout.
3. Migrate `harbor:table-layout:v1` once. Treat missing fields and the exact old automatic four-field list as empty for the ordinary board. Preserve explicit `[]`, other selections, table layout and named views. The old automatic list is indistinguishable from a deliberate identical choice. Offer a one-click restore of that set in View. Never repeat the migration.
4. Scope project preferences to the authenticated profile and portfolio. The sign-in screen only needs the local appearance preference. Isolate sample data. Save personal preferences independently of shared view records. Respect explicit empty arrays on reload, API round trips, partial edits and portable import. Check existing CLI behavior.
5. Keep Table and Timeline on the same filtered data. Preserve column order, grouping, inline and bulk edits, sorting, metadata popovers and saved views. Retain phone capture and offline retry.

### Workspace and profile

Start with one portfolio per installation, matching today's registry. The owner can name it and manage access. Show that name once. Open the profile menu from the signed-in user's name or initials. Include display name editing, current role, personal view preferences, appearance and sign out. Show the effective role even when a GitHub display name is unavailable. Never use a raw session identifier as a display name.

Use the authenticated principal for an own-profile read and versioned update. Store the shared name in owner-controlled settings. Members can change their own preferences without gaining project write access. Keep shared settings and member-private data separate in registry reads and exports. Keep sample mode isolated and read-only. Do not offer a workspace switcher until there are distinct portfolios to switch between. Multiple isolated portfolios would require a separate data and access design.

### Environments and T3 Code · [#11](https://github.com/kriss-spy/harbor/issues/11)

Replace both auto-fill grids in [globals.css](../app/globals.css) and [atlas.css](../app/atlas.css). Use Environments in navigation, project sections, filters, columns, card fields, forms, session pickers and user-facing messages. Update [terminology](../CONTEXT.md), [requirements](../PRD.md), [QA decisions](../QA.md) and [README](../README.md) with the rollout. Keep stable location IDs, existing API routes, CLI flags and export keys. A host, WSL instance, container and SSH context remain distinct.

- Global list rows show name, context or host when known, and project count. Selecting a row opens its projects and working copies in the main pane. Back restores list position. A machine with 100 projects takes the same list space as one with none.
- In a project, group working copies vertically by environment. Each row shows a path, optional branch, Copy path and the available launch action. Wrap long paths on phones. Follow the [issue comment](https://github.com/kriss-spy/harbor/issues/11#issuecomment-7899106099) exactly. Copy only the stored path, including spaces and native separators. Keep the environment visible beside it.
- Let the user link a Harbor environment to a verified T3 environment, then a working copy to a T3 project. Match by environment identity and canonical workspace root. Review ambiguous matches, support relinking and unlinking, and never join by display name alone.
- Prove a supported project-open action with the installed client and paired companion before exposing Open in T3 Code. Verify the target on local and remote hosts. Existing [T3 discovery](SESSION-DISCOVERY.md#t3-code-threads) reads metadata only. A registered URL scheme alone does not prove project launch. Keep Copy path available offline, on phones and for unsupported targets. Track launch separately until an end-to-end open succeeds.

### Repository picker

[loadRepos](../components/Harbor.tsx) awaits the entire list before opening. [grantedRepositories](../lib/github.ts) obtains installation tokens and walks pages sequentially. Import uses a multi-select picker. Attach and scoped creation use a separate single-select input.

1. Render one dialog immediately for all three modes. Focus search, accept typing, allow Escape and keep the rest of the app responsive. Load results independently of mutation state. Never show “No repositories” during loading.
2. Reuse an in-flight request and a short-lived, memory-only list per signed-in identity and grant scope. Warm on intent. Refresh on expiry and explicit Retry. Clear on sign-out, user or access change and GitHub reconnect. Keep private results out of service-worker storage.
3. Add an opt-in paged read while retaining the existing complete-list contract. Return the first usable page promptly, continue in the background and deduplicate by GitHub ID. Preserve scoped visibility. Distinguish incomplete coverage from empty results. Keep search and selection stable as pages arrive. Enable Select all matching only when coverage is complete.
4. Cancel or ignore late replies after close, reopen or target change. Revalidate grants on submit. Preserve bulk skip rules including Trash, shared repository folder scopes, conflict checks and retry behavior. Report a failed page inline.
5. Measure click to painted, focusable dialog separately from click to first usable result and completion. Proposed p95 targets over 30 runs per mode are 100 ms for dialog and 200 ms for warm results. With a three-second provider delay, require immediate typing and dismissal. For cold loads record actual provider time and show rows within 100 ms of the first page arriving. Run with multiple installations and 1,000 repositories.

### Other feature issues

| Issue | Proposed first version | Acceptance |
| --- | --- | --- |
| [#9 Packages](https://github.com/kriss-spy/harbor/issues/9) | One searchable portfolio list of all known npm and PyPI packages from visible project sources and recognized resource links. Filter by registry and project. Group by provider and normalized identifier. | A shared package lists all visible owners once. Scoped npm names survive. Show measurement period, freshness and registry link. Open the owning project's Tracking section. Flag unlinked account-wide discovery as separate scope. |
| [#10 Insights](https://github.com/kriss-spy/harbor/issues/10) | Start with questions answered by existing observations. Which projects have gone quiet? Which packages gained downloads this week? | Open the matching project list or package history from a result. Use Last worked for activity. Compare complete UTC weeks within one provider and metric. Show gaps. Never add unrelated registry totals or infer activity from sessions. |
| [#12 Bilibili](https://github.com/kriss-spy/harbor/issues/12) | Extend [resource detection](../lib/resources.ts) and the existing on-demand video preview. Validate canonical video IDs and multipart selection. Build a fixed player URL from allowed fields. | No third-party request before Preview. Verify playback and closing on desktop and phone. Keep the original link available. Unresolved short links, invalid IDs and blocked embeds retain an external fallback. Test lookalike hosts and untrusted parameters. |

The issues do not specify account discovery or analytics metrics. The proposed scopes use data Harbor already has. Exclude Trash and unauthorized projects from both views.

## Delivery and review

1. **Capture the baseline.** Reproduce the preference reset, trace cold and warm picker timings, and record the two screenshot cases at desktop and phone widths. Verify the T3 launch contract early. Inventory existing actions by role.
2. **Fix the two interruptions first.** Ship empty board defaults, preference isolation, raw path copying and the immediate repository dialog behind the current UI. Reuse the tested logic in the rewrite.
3. **Replace the shell and project flow.** Build a persistent Next layout, route-backed navigation, a shared toolbar, menus, dialogs and focus handling. Split the 4,593-line Harbor component by responsibility. Use scoped styles and one token sheet. Deliver profile, portfolio settings, Projects, full-page details, Tracking and Environments together. Test sign-in, sample mode and existing links.
4. **Move remaining workflows.** Port Reviews, Trash and restore, access, integrations, updates, property definitions, finance, sessions, companion pairing, resource editing, PWA capture and recovery. Implement #11 and #12 in their owning sections. Add Packages before Insights so both use the same source identity and visibility rules.
5. **Cut over after parity.** Compare old and new flows on the same fixtures. Keep a temporary rollback route during development. Remove the old shell, inspector and conflicting global rules after acceptance. Update design and API docs. Record any unverified provider action separately.

For every increment, use the [user perspective review](../AGENTS.md#user-perspective-review). Record the first screen, task steps, surprises and changes made. A successful automated check alone does not establish that a user can find the action.

- At 390, 768, 1440 and 1920 px, try keyboard, touch, light and dark. Check a long project name, 12 environments, a 100-project host, zero releases, prereleases only, failed sync and real history.
- Turn every field off. Reload, switch layouts, visit a named view, clear filters, import, enter and leave sample mode, then switch profiles. Verify no unwanted restoration or bleed. Repeat with one chosen field.
- Open a project from a scrolled board. Copy a path, go Back and verify focus and scroll. Open a project directly on a phone. Verify that the first useful action needs no horizontal search.
- Keep the 100-project targets of 500 ms for filtering and one second for details. Record timings alongside picker measurements. Verify owner, editor, viewer, sample and revoked access separately.
- Run `npm run typecheck`, `npm test` and `npm run build` for application changes. Run `npm --prefix cli test` for CLI or shared contract changes. Record browser results and any missing checks.

## Prototype review

The standalone local prototype uses sample data. It covers the main pane, project sections, vertical environment list, board fields, profile editing and repository dialogs. It does not connect to GitHub, persist a profile or launch T3 Code. Its 1.4-second delay is simulated. Packages and Insights are specified above.

At phone width, the first layout wrapped a short path across three lines. Removing the desktop branch and launch action kept the example path readable on one line. Chrome also consumed Escape to clear a search query. The prototype now dismisses the picker on the first Escape.

Playwright in Chrome passed at 390, 728 and 1440 px for the prototype. The walkthrough checked environment navigation, empty release status, board field toggles, profile editing, picker focus, search during loading, dismissal and page width. The current Harbor layout parser was checked separately with omitted fields, an empty array and one selected field. It returned four defaults, an empty array and the selected field respectively. The shipped app's complete reset sequence, live provider timings and user testing remain unverified.
