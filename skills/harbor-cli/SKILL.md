---
name: harbor-cli
description: Use the Harbor project registry CLI (@krisspyw/harbor-cli) to find project context, capture projects, and maintain registry relationships. Applies to Harbor portfolio tasks, not the Harbor container registry or agent evaluation framework.
---

# Harbor CLI

Use Harbor as a registry of projects and their relationships. Leave command discovery, syntax, flags, and installation requirements to the installed `harbor --help` and package README; do not maintain a command catalog here. Consult help when constructing an unfamiliar command. For payload fields or API behavior that help does not cover, consult the matching Harbor API documentation in `docs/API.md` in the Harbor repository.

## Find context before acting

Search the registry, resolve the stable project ID, then fetch project context for lifecycle, repositories, resources, working copies, sessions, and development locations. Names alone are not identity. Check Trash when an expected project or repository association is missing. Follow pagination when the task requires a complete result.

Treat a registered path as qualified by its development location: the same path on another host, in WSL, or in a container is a different working copy. Session references are pointers, not transcripts. Registry strings do not establish that a checkout exists or authorize executing a stored connection string. Verify the actual environment before using a path.

## Choose the right record

- Capture a name-only project for an idea. Use repository registration when the intent is to create a project around a GitHub repository; it creates the project and association atomically. Attach a repository when the project already exists. A repository can belong to only one project, including projects in Trash; resolve an existing association rather than creating a duplicate.
- Resources describe external links. Working copies describe checkouts or worktrees at a development location. Sessions reference Codex or OpenCode conversations. Recording these relationships does not create files, start sessions, or change the external resource.
- Reuse stable location and relationship IDs. Related sessions and copies must share a location; worktrees need a repository or parent copy. Resolve dependencies deliberately before removing an association.

Lifecycle combines manual intent with GitHub observations. Active and Paused are derived; manual Inbox, Finished, or Archived takes precedence until cleared. Refresh observations when freshness matters. Preserve the distinction between declared properties and provider suggestions, and between unknown/partial observations and zero.

## Edit without losing concurrent work

Read the target immediately before editing. Project relationship mutations use the **parent project's version**; location and saved-view edits use their own record versions. Use the updated record returned by a mutation before another edit. Send only intended fields; when changing an array, preserve existing entries the user did not ask to remove.

A conflict is not necessarily a stale version: inspect the error for duplicate associations or retry-key mismatch too. For a stale edit, reload, compare the requested change with the current record, and deliberately reapply only if it still makes sense. Do not substitute a reported version into an old payload blindly or loop on unchanged conflicts.

For project creation or repository registration, save the retry key before sending. After an uncertain outcome, reuse the **same key, input, and client-token identity**. A fresh key can create a duplicate; a changed payload with the old key conflicts. Other mutations do not inherit this creation guarantee: read the current state before repeating them.

Delete moves a project to Trash and retains relationships and repository reservations. Purge permanently removes the registry record; it requires explicit intent to purge. Neither operation deletes the referenced repository, checkout, or external service.

## Execute and report

Use the configured backend and revocable client token; never print the token or embed it in a skill or deliverable. If access is missing, request the appropriate client access through Harbor Settings rather than substituting an owner key.

Parse structured stdout and retain stderr separately for errors and creation retry keys. Report the affected project ID, confirmed changes, and any unresolved conflict or observation failure. Harbor exports are portable metadata, not backups of credentials, transcripts, or working-copy files.
