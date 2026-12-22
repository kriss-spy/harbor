# Harbor — Product Requirements Document

**Status:** V1 requirements complete — v1.0  
**Date:** 2026-10-07  
**Product:** Developer project portfolio manager  
**Primary user:** An individual developer maintaining many software projects  
**Architecture direction:** Web-first, self-hosted, with API and local integrations  
**Companion documents:** [QA.md](QA.md), [CONTEXT.md](CONTEXT.md), [V2-PLAN.md](V2-PLAN.md), [V2-PART-1-PLAN.md](V2-PART-1-PLAN.md)

Harbor is the working name: a home for software projects and the resources needed to resume them. Name availability checks are deferred until public distribution or branding commitments.

## 1. Summary

Harbor is a database of software projects. Each row represents a project; repositories, deployments, dashboards, devices, working copies, and coding-agent sessions attach to that project.

The default experience is a broad database-style portfolio view with filtering, sorting, grouping, and full-width project details. GitHub supplies project metadata directly. GitHub Issues remain in GitHub: Harbor shows counts and links without importing issues or creating a parallel issue-management system.

Users can capture an idea from a phone, find projects by language or database, see which device has a working copy, and recover the resources and sessions needed to continue development. Coding agents and assistants can perform the same essential registry operations through an authenticated API.

## 2. Problem and goals

Project context is scattered across GitHub, deployment providers, package registries, local directories, development devices, and agent sessions. Issue-oriented project managers do not provide a natural portfolio of independent software projects. Bookmark lists lack the relationships and metadata needed to answer portfolio questions.

Harbor must make these jobs straightforward:

1. See projects grouped into Inbox, Active, Paused, Finished, and Archived.
2. Find projects using Rust, Postgres, or any chosen combination of labels and properties.
3. Read GitHub-derived last-commit dates, issue counts, and repository archive status without importing issues.
4. Open resources such as Vercel Overview and Cloudflare dashboards from project details.
5. Know whether a project lives on the daily driver, devbox, or several devices.
6. Find local working copies, worktrees, and associated Codex/OpenCode sessions.
7. Create an Inbox idea from a phone with only a name.
8. Let Codex or an assistant such as Grok query and maintain the registry through supported interfaces.

The initial audience is a single developer with roughly 10–100+ projects. Team collaboration is a possible extension, not a requirement for the first release.

## 3. Product principles and boundaries

- **Project is canonical.** A project may have no repository, one repository, or several. A repository is an attachment, not the project identity.
- **Reference source systems.** Cache useful observations, but leave issues, deployments, and provider configuration in their owning systems.
- **Explain derived values.** Show provenance, freshness, and the rule behind lifecycle and activity properties.
- **Preserve manual intent.** Explicit Inbox, Finished, or Archived intent persists until cleared; observed activity and computed lifecycle remain separately visible.
- **Identify the device.** A filesystem path or local session reference always belongs to an environment.
- **Make agents first-class clients.** Essential registry operations must be available without UI automation.
- **Keep the interface project-focused.** The main view and detail panel must not become an issue tracker or a narrow bookmark sidebar.

Out of scope for the initial release: internal issue creation/editing, issue comments or triage, sprints, team chat, roadmaps, deployment execution, infrastructure administration, remote shell execution, and a full document editor. Monorepo support, including shared repository attachments and subdirectory-scoped projects, is deferred to v2. Obsidian and KDE integrations may become companion clients later.

## 4. Scope and delivery

The initial release (v1) includes manual local paths, worktree references, and Codex/OpenCode session references. Automatic local/session discovery and one-click local/session opening are planned for v2. The v1 scope and product policies are resolved in QA.md. Deferred capabilities and their remaining design questions are collected in V2-PLAN.md.

| Area | Initial usable release (v1) | Deferred capability |
|---|---|---|
| Portfolio | Project CRUD, table, broad details view, lifecycle grouping | Additional presentation modes |
| Lifecycle review | Persistent manual Inbox, Finished, and Archived intent; separate computed lifecycle | V2 reminders for new development on Finished projects and GitHub unarchive on Archived projects |
| Classification | Free-form labels; fixed Languages, Databases, Platforms, and Project type fields; compound filters and saved views | V2 custom property definitions and additional types; bulk tools |
| GitHub | Repository linking, optional project creation from repository selection, required derived metadata; each repository belongs to at most one project | V2 monorepo support; releases, PR summaries, CI status |
| Resources | Manually added typed/custom named links, project-wide pin/hide controls | V2 automatic provider discovery, generated destinations, and live provider status |
| Environments | Device records, working-copy paths, manual worktree references | Automatic filesystem and worktree discovery |
| Sessions | Manual Codex/OpenCode session references with device association | Verified provider adapters and automatic association |
| Agent access | Authenticated API + thin CLI for essential registry operations and project context | Continue API + CLI; MCP removed from roadmap (2026-10-08) |
| Mobile | Online responsive phone-browser capture and project-detail editing | V2 installable PWA, offline capture/synchronization, and share-target support |
| Hosting | Single-user self-hosted service, persistent data, documented backup/restore | Team or hosted service options |

Automatic local/session discovery and one-click folder, editor, terminal, or session opening are v2 capabilities. They depend on a local companion and verified provider capabilities. V1 supports recording, displaying, copying, and retrieving paths and session references manually; ordinary web resource links remain usable in v1.

## 5. Core workflows

### Capture an idea

From a phone, choose New project, enter a name, and save. Harbor sets manual intent to Inbox and creates a project without requiring GitHub, labels, resources, or an environment. Add those later.

### Register an existing project

Create a project and attach a GitHub repository, or select repositories to create project records. Harbor detects existing repository associations and directs the user to the existing project. In v1, each repository belongs to at most one project; registration must not create a duplicate project or association. Monorepo support is deferred to v2. This process registers repositories; it never imports issues.

### Explore the portfolio

Filter for `language contains Rust AND database contains PostgreSQL`, group by lifecycle, and sort by last worked. Save the view with its filters, sorting, grouping, and visible columns.

### Resume development

Select a project. Read its lifecycle reason, last commit, issue summary, resources, environments, working copies, and recent session references. Open a web dashboard or copy a raw path or a session reference. V1 does not launch local applications; those actions are planned for v2.

### Manage through an agent

An authenticated agent searches the same project records, obtains a context bundle, creates an Inbox project, attaches a repository, adds a resource, or updates labels and properties. Updates use the same validation and lifecycle rules as the web UI.

## 6. Interface requirements

### Portfolio database

The desktop main view uses the available horizontal space. Each row is a project. Suggested columns are Name, Lifecycle, Last worked, Open issues, Closed issues, Open issue ratio, Languages, Databases, Platforms, Project type, Labels, Environments, and Resources.

V1 supports name search, compound AND filters, selectable visible columns, sorting, lifecycle grouping, and saved views without changing the underlying records. Edit project data through project details. OR/NOT composition, bulk edits, inline table editing, and fuzzy search are deferred to v2. Filters cover lifecycle, free labels, structured properties, environments, providers, issue counts, and last worked. Missing/unknown values do not match ordinary numeric/date comparisons; provide explicit empty/unknown filters. Support explicit working-copy presence/absence for a chosen environment. Name search is case-insensitive substring matching; fuzzy search is deferred.

### Project details

Selecting a row opens a wide inspector or full project page. The inspector must be expandable and not constrained to traditional sidebar width. It includes:

- Identity, description, labels, and structured properties.
- Displayed lifecycle, manual intent, computed state, and explanation.
- Last worked, commit source, and freshness.
- Attached repositories and GitHub issue summaries.
- Resources grouped by role/provider, with visible and hidden destinations.
- Environments, working-copy paths, and worktree references.
- Codex/OpenCode session references and their environment.

GitHub issue UI stays small: counts and links are required; a short read-only recent-issue list is optional. Issue work opens GitHub.

### Mobile and accessibility

V1 phone users can create Inbox projects and browse/edit project details while online and connected to the backend. Installable PWA, offline capture/synchronization, and share-target support are deferred to v2. A compact list or cards may replace the desktop table while retaining filters. Core flows support keyboard navigation, labeled controls, readable status text, and status indicators that do not depend on color alone.

## 7. Conceptual data model

| Entity | Essential data and relationships |
|---|---|
| Project | Stable ID, name, optional slug, description, manual intent, labels, fixed structured values, version, timestamps, optional trashed timestamp |
| Repository | Stable provider identity, canonical URL, provider, optional role; linked to Project |
| Repository observation | Last commit, issue counts, archive flag, source, observation time, fetch status |
| Resource | Project, provider, role/type, name, URL/reference, optional external ID, pinned/hidden flags |
| Environment | Stable ID, display name, device/execution type, optional hostname, OS, connection metadata |
| Working copy | Project, Environment, path, optional Repository, optional manually recorded branch; automatic local state deferred to v2 |
| Worktree | Working-copy/repository association, Environment, path, optional manually recorded branch, reference timestamps |
| Agent session | Project, provider, provider session ID/reference, title, Environment, optional working copy, timestamps |
| Saved view | Name, filters, sorting, grouping, visible columns |
| Structured property | V1 fixed field/type and project values, with optional derivation provenance; custom definitions deferred to v2 |

Projects support multiple repositories, resources, devices, working copies, and sessions. Relationship deletion does not delete the external repository, local folder, or provider session. Project deletion moves the record and its relationships to Trash, excluded from normal portfolio/API results. Restore recovers them; repository associations remain reserved while in Trash so a restore cannot conflict with another project. Purge releases those associations and is explicit, with no automatic purge in v1. Delete and purge never remove external resources. Archived remains a lifecycle state distinct from Trash. Repository identity should survive a display-name change when the provider offers a stable ID. In v1, each repository belongs to at most one project, while a project may have multiple repositories. Shared repository attachment and subdirectory-scoped projects are deferred to v2; their detailed semantics are not yet approved.

Manual data and fetched observations are separate. GitHub refreshes must not overwrite descriptions, labels, resources, or manual intent. Missing, never-observed, stale, and failed observations are distinguishable.

## 8. Lifecycle and activity

Required lifecycle states:

| State | Meaning | Intended basis |
|---|---|---|
| Inbox | Idea, project not yet started, or project awaiting activity classification | Explicit manual intent, or unknown-activity fallback |
| Active | Recent development activity | Last worked and non-archived repository state |
| Paused | No recent development activity | Last worked and non-archived repository state |
| Finished | Good enough for now | Manual intent |
| Archived | Retired project | Explicit manual archive, or all attached repositories confirmed archived |

Store manual intent, computed lifecycle, and displayed lifecycle separately. Users must be able to see why a state is displayed and clear a manual intent flag to return to computed behavior.

Usage frequency has no effect on lifecycle or Last worked. A project used daily can have computed Paused when its latest eligible commit is older than the activity threshold. Inactivity does not imply Finished; Finished is explicit manual intent.

**Last worked means last commit for the initial release.** It must not silently become last issue update, deployment, file edit, or agent conversation. Those signals can be separate future properties.

Last worked uses the newest eligible commit across any GitHub branch of any attached repository, including unmerged feature branches. Local unpushed commit discovery belongs to the v2 local-discovery plan. Use the committer timestamp, so a rebased commit counts as recent development activity even when its author date is old. Count commits from any human contributor and exclude bot commits. Inspect eligible commits reachable from current GitHub branches, not just branch tips: a bot at a branch tip must not hide the newest human commit behind it. A bot-only update does not advance Last worked. The GitHub adapter must document bot identification and surface uncertain attribution. When repository activity observations are incomplete, derive from the newest known eligible commit and mark activity partial; never claim the observed date is complete. Preserve successful observations on failure, while still allowing age-based transitions as time passes.

Lifecycle calculation:

1. If manual Inbox, Finished, or Archived intent is set, use it for displayed lifecycle until the user clears it. Continue computing and showing observed lifecycle separately.
2. Compute Archived only when at least one repository is attached and all attached repositories are confirmed archived. An unarchived repository or a missing archive observation prevents automatic archive; zero repositories does not qualify. Manual archive remains available for any project.
3. If eligible commit data is known, classify Active when the commit age is less than or equal to the configured threshold (default: 7 days); otherwise classify Paused.
4. If no eligible commit activity is known and automatic archive does not apply, compute Inbox with an Activity unknown explanation. This includes empty repositories, repository-less projects, and failed first observations. Explicit manual intent still determines displayed lifecycle. Preserve previously observed commit data through refresh failures and show freshness separately; failure alone does not return a project to Inbox.

The configurable global activity threshold defaults to 7 days. A commit age of exactly 7 days is Active; an age greater than 7 days is Paused. Recompute activity as time passes even without new commits. Repository-less projects use the unknown-activity Inbox fallback. Usage frequency does not affect activity, and Finished intent persists until cleared. A failed refresh alone must not cause an apparent lifecycle transition based on missing data.

V2 will remind the user when a Finished project has new development or a repository attached to an Archived project becomes unarchived on GitHub. Reminders prompt lifecycle review and do not clear manual intent. Reminder delivery and handling details belong to the v2 plan.

## 9. GitHub-derived metadata

Required observations per attached repository:

- Open issue count.
- Closed issue count.
- Total issue count, calculated as open plus closed.
- Open issue ratio: `open / total`, matching the requested definition.
- Latest eligible commit timestamp and source link/SHA.
- Repository archive status.

Pull requests must not be counted as issues, even if a chosen endpoint exposes them together. For zero total issues, show `No issues` and an undefined ratio rather than dividing by zero. Unknown counts display as unknown, not zero.

The UI labels `open / total` as **Open issue ratio** and displays it as a percentage. A separately labeled completion ratio, `closed / total`, may be offered later; it must not replace the requested metric or imply actual delivery progress.

Multi-repository counts sum all unique attached repositories, including archived repositories. Show per-repository values and observation times. If any repository has unavailable counts, label the available subtotal and its ratio partial and identify the missing repositories; do not substitute zero. If no counts are known, show unavailable.

GitHub remains authoritative. Harbor may cache aggregate metadata and small read-only previews; it has no internal Issue entity, imported issue IDs, issue editing workflow, or bidirectional issue synchronization.

Refresh behavior must handle private repositories, expired authorization, rate limiting, empty repositories, repository renames, archive/unarchive events, and temporary outages. Keep the last successful observation, label it stale when appropriate, and expose retry/refresh status. V1 uses Sign in with GitHub through a GitHub App, with selected-repository access and read-only permissions needed for observations. Login identity and repository grants are distinct. Self-hosting instructions cover app registration, callback configuration, installation, credential storage, and revocation. V1 supports public, private, and organization-owned repositories within the GitHub App’s access grants. Explain missing organization approval or repository access and preserve associations when access is lost. V1 refreshes GitHub observations by background polling every 15 minutes and provides manual refresh. Webhooks are deferred to v2. The cadence is a normal-operation target; rate limits and outages may delay updates. Respect provider retry guidance, retain last successful observations, expose freshness/fetch status, and coalesce concurrent refresh requests per repository.

## 10. Labels and structured metadata

Support both lightweight project labels and structured metadata. Example labels: `personal`, `experiment`, `automation`. Example structured fields: Languages = Rust; Databases = PostgreSQL; Platforms = Obsidian; Project type = CLI.

Users must be able to find Rust projects using Postgres without depending on inconsistent free-text spelling. V1 has four fixed editable fields: Languages, Databases, and Platforms support multiple values; Project type supports one value. Users can add vocabulary values within these fields. Normalize equivalent spellings and aliases, including Postgres → PostgreSQL, for consistent filtering. Custom property definitions and additional field types are planned for v2. GitHub-detected languages are suggestions requiring explicit acceptance. Show their source and freshness separately from manual declarations. Only declared/accepted Languages values control structured language filters. Users can add values such as Markdown even when GitHub does not suggest them; refreshes never overwrite manual classifications.

Lifecycle and environment identity are first-class fields, even if users also add related labels. Tags do not substitute for the device relationship or the lifecycle calculation.

## 11. Resources

Resources are first-class project destinations. Initial examples include GitHub repository/Actions, Vercel Overview, Cloudflare dashboard, Railway service, npm/crates.io package, documentation, observability dashboards, and arbitrary URLs.

Resources also include demo/devlog videos, Product Hunt launches, and Reddit discussions. The UI detects providers from pasted URLs with a manual override, offers editable name/type suggestions, and filters saved destinations by category. Supported video URLs have an on-demand player; all destinations retain an external open action. Files stay with their existing host; Harbor stores links rather than uploading media.

Each resource records a name, provider, role/type, destination, and optional external identifier. Generic links work without provider credentials. Users can pin frequently used destinations and hide irrelevant ones without losing them; both controls apply project-wide and hidden resources remain recoverable.

Provider adapters may later generate destinations such as Overview, Deployments, and Logs from an attached provider project. V1 uses manually added links and does not require Vercel or Cloudflare API integration to save their dashboard links. Automatic provider destination discovery and live provider status are planned for v2. Resource discovery and local URI handling must be explicit capabilities rather than assumed browser behavior.

## 12. Environments, working copies, and sessions

An environment is a development device or execution context, such as Daily driver, Devbox, Laptop, WSL, or Remote VPS. It is a reusable entity, not a single string on a project. Distinct filesystem/execution contexts have separate location records: a Windows host and its WSL instance are separate, as are containers or SSH devboxes with distinct contexts. Use stable IDs independent of names and hostnames; renaming a location preserves its associations. Projects may have working copies on several environments. Deployment destinations remain resources.

Every working copy stores an environment and path. Display the environment alongside the path. Copy only the stored path, preserving spaces and separators. Existing location IDs and API names remain stable. Paths are interpreted on that environment only. The app can answer which projects are available on Devbox or which Rust projects have no working copy on Daily driver. Detailed hardware inventory is unnecessary.

Sessions support manual Codex, OpenCode and T3 Code thread references with provider identity, session reference, title, environment, and relevant timestamps. Display/copy references; full transcript ingestion and one-click session opening are outside v1.

For v2, possible automatic association uses a registered working directory or Git remote. Ambiguous matches must be reviewable. Provider discovery formats and launch capabilities require verification before the adapters ship.

Planned for v2: an optional local companion can discover repositories/worktrees, report local context, associate sessions, and launch supported applications. Scanning is limited to configured roots. Folder/editor/terminal/session launches identify the target environment and available capability. A browser on a phone must not interpret a devbox path as local.

Worktree creation/deletion and remote commands are outside the initial scope. Recording a path does not grant the server permission to execute it.

## 13. API and agent interfaces

The web UI and agent clients share one domain model and validation layer. The authenticated API must support project creation/read/update/removal, repository attachment, labels/properties, resources, environments, working copies, manual worktree/session references, filters, saved views, Trash restore/purge, and portable export.

Agents need a project context response containing identity, lifecycle explanation, repositories, GitHub summaries, freshness, labels/properties, resources, location-qualified paths, and relevant session references. Credentials and session transcripts are excluded.

Illustrative API groups: `/projects`, `/projects/{id}/repositories`, `/projects/{id}/resources`, `/projects/{id}/working-copies`, `/projects/{id}/sessions`, `/projects/{id}/context`, `/development-locations`, and `/views`. Exact route design is an implementation decision.

V1 ships the authenticated API and a thin CLI exposing the same essential registry operations and query semantics. The CLI calls the API, respects client token scopes, provides machine-readable JSON output and discoverable help, and does not access the database directly. MCP was removed from the roadmap on 2026-10-08; retain API + CLI. Agents with shell access can use the CLI; remote assistants need direct API capability in v1, and compatibility with any particular client must be verified. Use stable IDs, documented schemas, pagination, and clear errors. Require the current record version for edits and reject stale writes with a conflict response; clients reload and deliberately reapply changes. Apply the same concurrency rule in UI, API, and CLI. Project creation supports an idempotency key: retries with the same key and input return the original result; reuse with different input fails clearly. Document key scope and retention. API and CLI clients reuse the original key when retrying an uncertain outcome.

## 14. Architecture and operation

Harbor's canonical data lives in a persistent database behind a self-hosted backend. A React browser application and TypeScript CLI are the v1 clients. Future PWA, local companion, Obsidian, or KDE clients use the same backend rather than creating competing registries.

Conceptual flow:

```text
V1:
Web/mobile UI ─┐
CLI ──────────┴── authenticated TypeScript backend ── SQLite
                              │
                              └── GitHub App adapter / 15-minute polling

V2: CLI session import connects to the same backend. PWA and a local companion are later possibilities, outside Part 1.
```

Use provider adapters for GitHub and later service/local integrations. Server hosting and client device identity are separate: the server cannot assume it can read client filesystems. V1 uses 15-minute GitHub polling with manual refresh; webhooks are deferred to v2. V1 installs directly on the server, with a systemd service supervising the backend; Docker is not required. V1 uses SQLite, with persistent database data stored separately from application/release files. The backend and CLI use TypeScript; the responsive web UI uses React. Share API schemas/types where useful. Specific framework and supporting libraries are implementation choices.

V1 permits only the configured owner’s GitHub account to sign in through the GitHub App. Identify the owner by stable GitHub account ID. Give each agent/client its own revocable token with read-only or read/write scope; enforce scope on the backend. Separate integration credentials from exported metadata. Team accounts and finer permissions are deferred to v2. Repository access requires an explicit installation/authorization grant; login alone does not grant access. V1 is intended to run at a public HTTPS domain with authenticated UI and API access, allowing phone browsers and external agent clients to reach the same backend. Project data remains private; domain and hosting setup are part of installation.

Document installation, persistent storage, upgrades/migrations, backups, and restore. Provide a versioned portable JSON export of user-owned project records (including Trash), relationships, labels/structured values, environments, resources, session references, and saved views; exclude credentials. Document consistent SQLite backup/restore commands, handling active writes and required installation configuration. Backup scheduling and off-server storage are operator configuration rather than built-in v1 features. Portable export does not replace installation backup. The app remains useful for reading/editing registry data when GitHub is unavailable. No local companion is required in v1.

## 15. Acceptance criteria

| ID | Scenario | Required outcome |
|---|---|---|
| AC-01 | Create from a phone with only a name | An Inbox project is saved and appears in the portfolio |
| AC-02 | Attach an existing GitHub repository | Counts, last commit, and archive status appear without issue import |
| AC-03 | Repository has 8 open and 23 closed issues | Display 31 total and an open ratio of approximately 25.8%; exclude PRs |
| AC-04 | Repository has no issues or fetch fails | Distinguish no issues from unavailable observations; no fabricated ratio/count |
| AC-05 | Filter Rust + PostgreSQL + Devbox | Only projects satisfying all filters appear; save/reopen preserves the view |
| AC-06 | Select a project on desktop | Broad details reveal resources, devices, working copies, and session references |
| AC-07 | Add Vercel Overview and Cloudflare links | Both persist, open their destinations, and can be pinned/hidden/restored |
| AC-08 | Register one project on two devices | Both paths remain device-qualified and are independently retrievable |
| AC-09 | Attach Codex and OpenCode references | Provider, environment, and reference appear in UI and API context |
| AC-10 | Query/update through API and CLI | Both enforce the same validation, token scopes, and filtering as the UI; CLI supports JSON |
| AC-11 | GitHub refresh fails or rate-limits | Keep last successful observations, show freshness/error, and preserve registry editing |
| AC-12 | Commit is exactly 7 days old, then older | Computed Active at the boundary, Paused afterward; usage frequency has no effect |
| AC-13 | Register an already-linked repository again | Existing association is detected; no accidental duplicate project is created |
| AC-14 | Back up and restore the installation | Projects, relationships, labels, resources, and views survive restore |
| AC-15 | Finished/manual Archived project receives a commit or GitHub unarchive | Manual state persists; computed observations update; reminders are deferred to v2 |
| AC-16 | All repositories archived, mixed archive flags, or no repositories | Automatic Archived only with at least one repository and all confirmed archived |
| AC-17 | Empty repository or failed first fetch | Computed Inbox / Activity unknown unless manual intent or confirmed archive takes precedence |
| AC-18 | Recent human commit on a feature branch or rebased today | Last worked uses its committer timestamp; computed Active under the default threshold |
| AC-19 | Bot commits today, latest human commit is 8 days old | Bot update does not advance Last worked; computed Paused |
| AC-20 | Aggregate 8/23 and 2/7 open/closed counts; then one observation unavailable | 10 open, 30 closed, 40 total, 25% ratio; unavailable repository makes subtotal/ratio partial |
| AC-21 | Declare Markdown manually while GitHub suggests another language | Markdown filters match; suggestion changes declared Languages only when accepted |
| AC-22 | Windows and WSL paths on one laptop; rename WSL location | Paths belong to separate stable locations; references survive rename |
| AC-23 | Another GitHub account signs in; agent token is read-only or revoked | Deny non-owner access and unauthorized writes; deny revoked-token requests |
| AC-24 | Public/private/organization repository authorization and normal scheduled refresh | Read granted repositories, explain missing access, poll every 15 minutes, support manual refresh |
| AC-25 | Delete, restore, then explicitly purge a project | Trash preserves relationships and reserves repository links; restore recovers them; purge never affects external resources |
| AC-26 | Agent submits an old record version after owner edits | Conflict returned and newer values retained |
| AC-27 | Repeat creation with same request key; reuse key with different input | Same input returns original ID without duplication; different input fails clearly |
| AC-28 | Export registry to JSON | Versioned export includes user-owned relationships/views and Trash, excludes credentials |
| AC-29 | Direct installation, restart, upgrade, and restore | systemd runs the service; SQLite data survives; documented recovery restores relationships |
| AC-30 | Apply filters and open details with 100 populated projects | Results update within 500 ms; details appear within 1 second under normal network conditions |

Measure AC-30 from the completed user action to the relevant visible result. The detail target uses stored registry/observation data and does not wait for a live GitHub refresh. Automatic session discovery, local launch, and reminders have separate v2 acceptance criteria when designed.

## 16. Success measures and risks

V1 responsiveness targets, tested with 100 populated projects under normal network conditions: filter results update within 500 ms after applying a filter; project details appear within 1 second after selection. Measure application response rather than the user’s reading or decision time. Validate an Inbox idea, an active multi-device project, and Finished/Archived cases, then the full portfolio. Phone capture requires only a name. GitHub observations normally update on the next successful 15-minute poll. Essential registry operations must be available through the API and CLI.

Key risks are misleading lifecycle automation, inconsistent metadata, incorrect session associations, stale/partial GitHub data, fragile provider deep links, and scope growth into issue or infrastructure management. Address these with explicit provenance, a small registry-focused release, and manual fallbacks for integrations.

This is the completed v1 product baseline. [QA.md](QA.md) records the decisions; [CONTEXT.md](CONTEXT.md) defines the language; [V2-PLAN.md](V2-PLAN.md) contains deferred scope. Exact API schemas, library choices, bot-identification rules, retry-key retention, and deployment configuration are implementation details to document without expanding v1 scope.
