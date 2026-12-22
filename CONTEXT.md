# Harbor

Harbor describes a developer’s portfolio of software projects and the context needed to resume development.

## Language

**Project**:
A software effort with its own identity, whether or not it has a repository.

**Repository**:
A version-controlled codebase associated with a project.

**Environment**:
A device or development context where a working copy or agent session resides.
Stored as a location in the API, CLI and portable format.

**Working copy**:
A project checkout at a path within one environment.

**Last worked**:
The committer time of a project’s latest human commit across any GitHub branch of its attached repositories.
_Avoid_: Last issue update, last deployment, last session

**Active**:
A lifecycle state indicating development activity within the activity threshold.

**Paused**:
A lifecycle state indicating no development activity within the activity threshold.

**Inbox**:
A lifecycle state for an idea, a project not yet started, or a project whose development activity is unknown.

**Finished**:
An explicit lifecycle state for a project considered good enough for now.

**Archived**:
A lifecycle state for a retired project, set explicitly or derived from repository archive status.

**Manual intent**:
The user’s explicit choice of Inbox, Finished, or Archived for a project.

**Trash**:
The collection of deleted projects retained for restoration until explicitly purged.
_Avoid_: Archived

## Relationships

- A **Project** may have zero, one, or several **Repositories**.
- In v1, a **Repository** belongs to at most one **Project**.
- A **Project** may have multiple **Working copies**, each belonging to exactly one **Environment**.
- Distinct filesystem/execution contexts are distinct **Environments**, even when hosted on the same device.
- **Last worked** is an activity measure for a **Project**.
- A **Project** in **Trash** retains its registry relationships for restoration.
- **Manual intent** determines a **Project**’s displayed lifecycle until cleared.
- **Active** and **Paused** describe development activity independently of **Manual intent**.

## Example dialogue

> **Dev:** “Does opening a session change **Last worked**?”
> **Domain expert:** “No — **Last worked** means the latest eligible commit.”

## Flagged ambiguities

- **Last worked** includes human contributions on feature branches and rebased commits, using committer time; bot commits are excluded.
- Usage frequency is independent of **Active** and **Paused**; daily use does not count as development activity.

- **Environment** identifies where work resides. Deployment destinations remain resources.
