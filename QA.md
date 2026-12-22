# Harbor — Questions and Answers / Decision Log

**Status:** V1 decisions resolved; v2 design tracked separately  
**Date:** 2026-10-07  
**Related document:** [PRD.md](PRD.md)

This is the product decision log. All v1 product questions below are resolved; Q19–Q21 record the agreed v1 boundaries and defer integration details. The implementation acceptance checklist lives in PRD.md; future design questions live in [V2-PLAN.md](V2-PLAN.md).

## 1. Established direction

| Question | Current answer |
|---|---|
| What is Harbor's primary object? | A software project; each database row represents a project. |
| Is Harbor another issue tracker? | No. GitHub owns issues; Harbor reads summaries and links without importing issues. |
| What does the main UI look like? | A project database view and a substantial details panel, expandable beyond sidebar width. |
| What classification is required? | Project labels and structured metadata for queries such as Rust + Postgres. |
| Which resources matter? | Provider destinations such as Vercel Overview and Cloudflare, plus arbitrary resources. |
| What is a development location? | A device/development context such as Daily driver or Devbox; paths belong to a development location. |
| Which local context matters? | Git folders/working copies, worktrees, Codex sessions, and OpenCode sessions. |
| What are the lifecycle states? | Inbox, Active, Paused, Finished, Archived. |
| What is last worked? | Latest human commit’s committer timestamp across any GitHub branch of attached repositories; default Active window is 7 days. |
| What issue properties are required? | Open count, closed count, and open / total ratio. |
| Must agents be able to use Harbor? | Yes. API + CLI; MCP removed from the roadmap on 2026-10-08. |
| What is the architecture direction? | React UI, TypeScript backend/CLI, SQLite, direct installation with systemd, public HTTPS, owner-only GitHub App sign-in. |
| What is the project name? | Harbor is the working name; availability checks are deferred until public distribution. |

The decisions below incorporate the owner’s answers from the completed interview. Deferred v2 capabilities are planned scope, not fully designed implementation requirements.

## 2. Resolved decisions and release boundaries

### Q01 — What is the smallest release you would use daily?

**Status:** Resolved — 2026-10-07.

**Decision:** Move automatic local/session discovery and one-click local/session opening to the v2 plan. V1 includes the portfolio, GitHub metadata, resources, development locations, manual working-copy/worktree paths, manual Codex/OpenCode session references, and authenticated API access.

**Acceptance example:** In v1, manually attach a Devbox path and a Codex session reference to a project and retrieve both through the details view and API. Automatic discovery and local launching are evaluated for v2.

### Q02 — How long does a project remain Active after its last commit?

**Status:** Resolved — 2026-10-07.

**Decision:** Use a configurable global activity threshold with a default of 7 days. Active includes the exact threshold; Paused applies after it. Recompute as time passes even without new commits. Manual intent, archive precedence, and unknown activity are resolved separately.

**Acceptance example:** With the default threshold, an eligible commit exactly 7 days old produces computed Active; one older than 7 days produces computed Paused, subject to archive policy. Time passage alone updates the result.

### Q03 — Does usage frequency affect activity?

**Status:** Resolved — 2026-10-07.

**Decision:** Usage frequency has no bearing on whether a project is Active. Active/Paused describe development activity based on eligible commits and the 7-day threshold. A tool used daily with no eligible commits for more than 7 days has computed Paused. Neither daily usage nor inactivity automatically marks a project Finished; Finished remains explicit manual intent.

**Acceptance example:** Opening or using a tool every day does not change Last worked or prevent computed Paused after the threshold.

### Q04 — What wins when manual intent conflicts with archive/activity data?

**Status:** Resolved — 2026-10-07.

**Decision:** Explicit Inbox, Finished, or Archived intent determines displayed lifecycle until the user clears it. Preserve and explain computed lifecycle separately. When no manual intent is set, use computed lifecycle. Manual Active/Paused overrides are not part of this agreed policy.

**Acceptance example:** A manually Finished project stays Finished after a new commit, while its computed activity and latest commit update. A manually Archived project stays Archived after GitHub unarchive until the user clears that intent.

### Q05 — What reactivates a Finished project?

**Status:** Lifecycle behavior resolved; reminders planned for v2 — 2026-10-07.

**Decision:** New development does not automatically clear Finished. Clearing manual intent returns the project to computed lifecycle. Provider-derived archive state recomputes after GitHub unarchive; explicit manual intent persists.

**V2 requirement:** Remind the user when a Finished project has new development or a repository attached to an Archived project becomes unarchived on GitHub. Reminders invite review without automatically clearing manual intent. Notification channel, trigger detail, deduplication, and acknowledgment behavior will be defined in the v2 plan.

**Acceptance example:** A new eligible commit after a project was marked Finished updates its observations without changing its manual state; v2 surfaces a reminder. An observed archived-to-unarchived GitHub transition for an Archived project also produces a v2 reminder.

### Q06 — How does archive state aggregate across repositories?

**Status:** Resolved — 2026-10-07.

**Decision:** Automatically classify a project Archived only when it has at least one attached repository and every attached repository is confirmed archived. An unarchived repository prevents automatic archive; missing archive observations do not count as archived. Explicit manual Archived intent is available with or without repositories and persists until cleared.

**Acceptance example:** Archived frontend plus unarchived backend does not automatically archive the project. Two confirmed archived repositories do. Zero repositories or one archived repository plus one unknown archive observation does not satisfy automatic archive.

### Q07 — What happens when commit data is missing?

**Status:** Resolved — 2026-10-07.

**Decision:** When no eligible commit activity is known, computed lifecycle falls back to Inbox with an explicit Activity unknown explanation. This covers empty repositories, repository-less projects, and failed first observations. Confirmed automatic archive takes precedence over this fallback; explicit manual intent continues to determine displayed lifecycle. A later refresh failure preserves the last known commit and derives activity from it, with freshness shown separately.

**Acceptance example:** An empty repository or failed first GitHub fetch produces Inbox / Activity unknown when no manual intent or confirmed archive applies. If a commit was previously observed, a failed refresh retains its timestamp instead of returning the project to Inbox.

### Q08 — Which commit is last worked?

**Status:** Resolved — 2026-10-07.

**Decision:** Count commits on any GitHub branch, including feature branches before merge. Aggregate the newest eligible commit across attached repositories. Local unpushed commit discovery remains outside v1’s GitHub-based observations and belongs to the v2 local-discovery plan.

**Timestamp decision:** Use the committer timestamp. Rebasing an old commit produces a new commit whose recent committer timestamp counts as normal development activity and can make the project Active.

**Attribution decision:** Exclude bot commits. Count commits from any human contributor; eligibility is not limited to the owner. Automated updates alone do not advance Last worked or keep a project Active. The GitHub adapter must document its bot-identification rule and surface uncertain attribution rather than silently claiming complete detection.

**Acceptance example:** A project with an old default-branch commit and a feature-branch commit from yesterday has recent Last worked and computed Active, subject to archive policy. An old commit rebased today and observed on GitHub also counts as recent activity using its committer timestamp. If the latest human commit is 8 days old and a bot committed today, computed lifecycle remains Paused.

### Q09 — Can repositories belong to several projects?

**Status:** Resolved for v1 — 2026-10-07.

**Decision:** Monorepo support is outside v1. In v1, a repository belongs to at most one project; a project may have multiple repositories. Detect existing associations and direct registration to the existing project rather than creating a duplicate. Shared repository attachments and subdirectory-scoped projects are deferred to the v2 plan, where their detailed behavior remains to be decided.

**Acceptance example:** Registering a repository already attached to App A identifies App A and does not create App B or duplicate the association. One project may still attach distinct frontend and backend repositories.

### Q10 — How should multi-repository issue summaries work?

**Status:** Resolved — 2026-10-07.

**Decision:** Sum issue counts across all unique attached repositories, including archived repositories, and expose per-repository details. If any repository’s counts are unavailable, label the available subtotal and any ratio calculated from it partial. Do not treat missing counts as zero. If no counts are known, show unavailable rather than a zero total. Exclude pull requests from all issue counts.

**Acceptance example:** Repositories with 8 open / 23 closed and 2 open / 7 closed produce 10 open, 30 closed, 40 total, and a 25% open issue ratio. If the second repository is unavailable, show a partial subtotal of 8 open / 23 closed and a partial 25.8% ratio, identifying the missing repository.

### Q11 — What wording should describe the issue ratio?

**Status:** Resolved — 2026-10-07.

**Decision:** Label open / total as Open issue ratio and display it as a percentage. For zero total issues, show No issues with no percentage. Unknown counts remain unavailable. A partial aggregate ratio is explicitly labeled partial. This metric does not indicate product completion; closed / total is not required in v1.

**Acceptance example:** 8 open and 23 closed issues display 31 total and an Open issue ratio of approximately 25.8%. Zero open and zero closed display No issues, without 0% or a fabricated ratio.

### Q12 — How flexible should structured metadata be?

**Status:** Resolved — 2026-10-07.

**Decision:** V1 includes free-form labels and four fixed editable structured fields: Languages, Databases, and Platforms are multi-select; Project type is single-select. Users can add vocabulary values within those fields. Normalize aliases such as Postgres to PostgreSQL so equivalent values filter consistently. Custom property definitions and additional field types move to v2.

**Acceptance example:** A project can declare Rust and TypeScript, PostgreSQL, Obsidian, and CLI. Filtering Databases by Postgres matches the canonical PostgreSQL value. Adding an arbitrary numeric custom field is outside v1.

### Q13 — How do manual values and derived metadata interact?

**Status:** Resolved — 2026-10-07.

**Decision:** GitHub-detected languages appear as suggestions requiring explicit acceptance, not automatic Languages values. Manual declarations control structured filtering and persist through refreshes. Show detected values separately with source and freshness. Users can enter Languages values such as Markdown whether or not GitHub suggests them.

**Rationale:** The owner does not consider GitHub language detection a complete or reliable representation of a project’s stack.

**Acceptance example:** A project manually classified with Markdown remains searchable by Markdown even when GitHub does not suggest it. A newly detected language appears as a suggestion and does not alter filters until accepted.

### Q14 — How should GitHub access and refresh work?

**Status:** Resolved — 2026-10-07.

**Decision:** V1 uses browser-based Sign in with GitHub through a GitHub App, rather than personal-token setup or a classic OAuth App. Use selected-repository access with the read-only permissions needed for observations. Document app registration, callback configuration, installation, credential storage, and revocation for self-hosting. Harbor login identity and repository-access grants are distinct; sign-in alone does not grant repository access.

**Rationale:** The owner prefers browser sign-in. GitHub Apps provide fine-grained permissions and repository selection. See [GitHub’s app comparison](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/differences-between-github-apps-and-oauth-apps).

**Acceptance example:** The owner signs in through GitHub and authorizes selected repositories. Harbor reads metadata within that grant and handles revoked or expired access without losing registry data.

**Repository coverage:** V1 supports public, private, and organization-owned repositories when the GitHub App has the required access grant. Explain missing organization approval or repository access and preserve saved associations through access loss.

**Refresh decision:** V1 polls GitHub every 15 minutes and offers manual refresh. Webhooks are deferred to v2. Treat 15 minutes as the normal refresh cadence, not a guarantee during outages or rate limiting. Respect provider retry guidance, retain last successful observations, and expose freshness and fetch status. Concurrent refresh requests for a repository share one in-flight refresh.

**Refresh acceptance example:** Under normal conditions, a GitHub change appears on the next successful scheduled poll; a manual refresh can request an earlier update. A rate-limited or failed refresh preserves prior observations and shows the reason for delay.

### Q15 — Is responsive mobile access enough?

**Status:** Resolved — 2026-10-07.

**Decision:** V1 supports online phone-browser capture and project-detail editing with a responsive interface. Installable PWA, offline capture/synchronization, and share-target support are deferred to v2.

**Acceptance example:** On a phone with backend connectivity, create an Inbox project using only a name and edit its details. V1 does not promise capture while offline.

**Access decision:** Host Harbor at a public HTTPS domain with authenticated UI and API access, so phones and external agent clients reach the same backend. Domain and hosting package selection remain operational decisions; public reachability does not make project data public.

### Q16 — What are the initial authentication boundaries?

**Status:** Resolved — 2026-10-07.

**Decision:** V1 is single-user, restricted to the configured owner’s GitHub account. Other GitHub accounts cannot obtain Harbor access by signing in. Use the stable GitHub account ID rather than a changeable username for ownership. Each agent/client has a separately revocable token with read-only or read/write scope. Team accounts and finer permissions are deferred to v2.

**Acceptance example:** The owner signs in successfully; another GitHub account is denied. A read-only agent can retrieve project context but cannot edit it. Revoking one agent token immediately blocks its subsequent requests without revoking other clients.

### Q17 — Which agent interfaces must ship initially?

**Status:** Resolved — 2026-10-07.

**Decision:** Ship authenticated API + CLI in v1. MCP was removed from the roadmap on 2026-10-08; API + CLI are sufficient. The CLI is a thin API client suitable for human terminal use, scripts, and coding agents with shell access; it must not access the database directly or bypass backend validation and permissions. Provide machine-readable JSON output and discoverable command help. Remote assistants need direct API capability in v1; shell or MCP support must not be assumed for a particular client.

**Required workflows:** Search/filter projects, retrieve project context, create an Inbox idea, attach a repository, maintain labels/structured values/resources, manage location-qualified local/session references, and manage saved views. Essential registry operations must remain available through the API and CLI under the client’s token scope.

**Acceptance example:** A read/write client can create an Inbox project and retrieve its JSON context using the CLI. A read-only token cannot perform CLI writes. CLI filters produce the same project results as the UI/API. No MCP server is required for v1 acceptance.

### Q18 — Where do development-location boundaries sit?

**Status:** Resolved — 2026-10-07.

**2026-12-21 update.** The UI uses Environments. Preserve stable location IDs and separate filesystem contexts. Show the environment beside each path. Copy only the stored path. This supersedes the earlier naming and path-copy decisions below.

**Earlier decision:** Use Development location for Harbor’s concept of where a working copy or session lives, replacing Environment. This avoids confusion with reusable setup/configuration environments in ChatGPT/Codex. Harbor v1 records locations and references; execution/setup integrations remain in v2.

**Boundary decision:** Distinct filesystem/execution contexts have separate development-location records. A Windows host and its WSL instance are separate locations; the same rule applies to containers and SSH devboxes. Use stable IDs independent of names/hostnames, so renames preserve working-copy/session references. Deployment destinations remain resources.

**Acceptance example:** Record a Windows path on Laptop Windows and a Linux path on Laptop WSL as separate working copies of one project. Renaming Laptop WSL preserves its working-copy and session associations. Identical path strings on different locations remain distinct.

### Q19 — How much should the local companion discover?

**Status:** Deferred to v2; v1 boundary resolved in Q01.

**V1 decision:** No local companion or automatic discovery is required. Working-copy and worktree paths are recorded manually with a development location.

**V2 planning:** Define supported machines/OSs, opt-in scan roots, explicit registration, branch/dirty state, unpushed commits, and worktree discovery before implementing the companion. These details are not approved v1 requirements.

### Q20 — Which local actions are essential?

**Status:** Deferred to v2; v1 boundary resolved in Q01.

**V1 decision:** Display and copy development-location-qualified paths and session references. Normal web resource links open in the browser. One-click folder, terminal, editor, Codex/OpenCode, and remote launches are outside v1.

**V2 planning:** Define supported launch targets, same-device versus remote behavior, offline handling, and capability verification. Recording a path does not authorize command execution.

### Q21 — How should sessions associate with projects?

**Status:** Manual v1 association resolved in Q01; automatic association deferred to v2.

**V1 decision:** Attach Codex/OpenCode references manually, recording provider identity/reference, title, development location, and relevant timestamps. Full transcripts are not required.

**V2 planning:** Verify provider discovery/link capabilities; define working-directory/Git-remote matching and review of ambiguous or multi-project sessions. No automatic association is required in v1.

### Q22 — How rich must resource integrations be initially?

**Status:** Resolved — 2026-10-07.

**Decision:** V1 supports manually added typed/custom named links, including Vercel and Cloudflare dashboards. Pin/hide controls apply to the whole project and hidden resources remain recoverable. Automatic provider destination discovery and live provider status are deferred to v2. Provider credentials are not required for storing ordinary dashboard links.

**Acceptance example:** Add named Vercel Overview and Cloudflare dashboard links, open them, pin one, hide the other, and restore it without losing its destination.

### Q23 — Which views and edits must be fast?

**Status:** Resolved — 2026-10-07.

**Decision:** V1 includes name search, compound AND filters, configurable visible columns, sorting, lifecycle grouping, and saved views. Edit project data through project details. OR/NOT filter composition, bulk edits, inline table editing, and fuzzy search are deferred to v2. Explicit empty/unknown-value filters remain necessary; they do not require general NOT composition.

**Acceptance example:** Combine Rust, PostgreSQL, and Devbox filters with AND, then save and reopen the view with its columns, sorting, and grouping preserved. An explicit missing-working-copy filter can find projects without a copy on Daily driver. V1 does not require nested OR/NOT expressions or inline table writes.

### Q24 — What is the hosting and storage preference?

**Status:** Resolved — 2026-10-07.

**Decision:** Direct installation on the server is the v1 deployment approach, with a systemd service supervising the backend. Docker is not required. Document runtime setup, persistent data location, service configuration, HTTPS/domain setup, upgrades, and backup/restore. The CLI connects to the backend API; MCP is no longer planned.

**Database decision:** Use SQLite for v1. Store persistent database data separately from application/release files and preserve it across upgrades. Backup/restore must handle the database consistently.

**Application stack decision:** TypeScript backend and CLI, with a React web UI. Share API schemas/types between clients where useful. Specific framework, routing, database-access, and validation libraries are implementation choices, subject to the approved domain and API contracts.

**Acceptance example:** Install and run Harbor directly on the server, restart it through systemd, and retain registry data across service restarts and upgrades.

### Q25 — What are removal and recovery semantics?

**Status:** Resolved — 2026-10-07.

**Decision:** Deleting a project moves it to Trash until explicitly purged, with no automatic purge in v1. Restore recovers the project and its registry relationships. Archived is a lifecycle state, distinct from Trash. Delete or purge never removes external repositories, local directories, or provider sessions. Trashed projects are excluded from normal portfolio/API query results and remain accessible through explicit Trash operations.

**Acceptance example:** Delete a project containing repositories, resources, working copies, sessions, and saved classifications; restore it from Trash and recover those relationships. Its external resources remain untouched. Purge removes its recoverable registry record only after an explicit purge action.

**Export/backup decision:** V1 provides a versioned portable JSON export of user-owned projects (including Trash), relationships, labels/structured values, development locations, resources, session references, and saved views. Exclude credentials. Document consistent SQLite backup and restore commands, including handling active writes and required installation configuration. Backup scheduling and off-server storage are separate operator configuration, not built-in v1 requirements. Portable export is not a replacement for an installation backup.


### Q26 — How should concurrent agent edits and retries behave?

**Status:** Resolved — 2026-10-07.

**Decision:** Require the current record version for edits. Reject stale updates with a clear conflict response rather than overwriting newer data; the client must reload and deliberately reapply its change. UI, API, and CLI obey the same concurrency rule. Background provider observations remain separate from manual registry fields and must not overwrite them.

**Acceptance example:** An agent reads version 1, then the owner renames the project, creating version 2. The agent’s version-1 update is rejected and the newer name remains intact.

**Creation retry decision:** Support a unique request/idempotency key for project creation. Retrying the same request with the same key returns the original result rather than creating another project. Reject reuse of a key with different input; document key scope and retention. API and CLI clients reuse the original key when retrying an uncertain outcome.

**Retry acceptance example:** Create a project, lose the response, then resend the same input/key. Harbor returns the original project ID and only one record exists.

### Q27 — What would prove Harbor works for you?

**Status:** Resolved — 2026-10-07.

**Decision:** Validate v1 with 100 projects under normal network conditions. Filter results update within 500 ms; project details appear within 1 second. These measure application response after an action, not the user’s time selecting filters or reading context. Validate an Inbox idea, an active multi-device project, and Finished/Archived cases, then the full portfolio. GitHub observations target the next successful 15-minute poll under normal conditions.

**Acceptance example:** With 100 populated project records, applying the Rust + CLI + Devbox filters updates results within 500 ms, and selecting a matching project shows its details within 1 second. Phone capture succeeds with only a name; no numeric human capture-time target is required.

### Q28 — Is Harbor the name to keep?

**Status:** Resolved — 2026-10-07.

**Decision:** Keep Harbor as the working name. Defer domain/package/name availability checks until public distribution or branding commitments. This is not a claim that the name is available.

### Q29 — What belongs in the first v2 beta?

**Status:** Resolved and Part 1 closed — 2026-10-08.

**Decision:** Keep the first beta focused on basic improvements to daily use. API + CLI are sufficient; remove MCP from the v2 roadmap. Exclude costs/revenue and monorepo support from Part 1. The broader v2 backlog is not a requirement for this release.

**Delivered:** [V2 Part 1](V2-PART-1-PLAN.md) ships a lifecycle board and on-demand bulk session import through the CLI, including the daily-use UI fixes. The [completion audit](docs/V2-PART-1-VERIFICATION.md) records production evidence and the separate npm publication follow-up. Persistent folder sync, a companion service, SSH integration, launching, and the remaining extras wait for evidence from daily use.

## 3. Completion and follow-up

No v1 product questions remain open in this decision list. [PRD.md](PRD.md) is the implementation baseline and contains testable acceptance criteria. [CONTEXT.md](CONTEXT.md) defines canonical domain language.

[V2-PLAN.md](V2-PLAN.md) collects the deferred capabilities and the decisions needed before implementing them. Framework/library selection, exact API routes and schemas, bot-identification details, retry-key retention, and deployment configuration are engineering decisions to document during implementation; they do not change the agreed v1 product scope.
