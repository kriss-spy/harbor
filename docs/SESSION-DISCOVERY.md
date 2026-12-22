# Session discovery

Discovery runs on demand through the CLI on the machine containing the saved working-copy folder. The backend stores references; it does not connect to devices. No provider session is started, resumed, renamed, archived, deleted, or repaired by discovery/import. No watcher, listener, service installation, scheduler, or SSH connection is created.

## Verified provider contract — 2026-10-08

| Provider | Tested installation | Beta discovery |
| --- | --- | --- |
| Codex | Linux; CLI 0.160.0; existing app-server daemon 0.161.0; `~/.codex` profile | Supported through the profile's existing Unix control socket and `thread/list` with `useStateDbOnly: true`. |
| OpenCode | Linux; 2.0.22; existing local service and active CLI data profile | Supported in beta.2 through the verified `session.list` metadata endpoint. |
| T3 Code | Linux; desktop 0.1.7; existing `~/.t3/userdata/statev2.sqlite` | Read-only thread metadata discovery, verified on 2026-11-10. |

The installed Codex protocol was inspected using `app-server generate-ts`. Only initialization and index-only listing are sent. The [Codex thread-list contract](https://github.com/openai/codex/blob/main/codex-rs/app-server-protocol/schema/json/v2/ThreadListParams.json) describes the index-only flag and pagination. The Unix control transport uses WebSocket framing; it does not use newline JSON through `app-server proxy`.

The default profile is `CODEX_HOME` or `~/.codex`. `--profile /absolute/codex/home` selects an explicit profile directory, and its real path is the provider identity. The connection must initialize with that same home. An existing `state_5.sqlite` index and already running matching daemon are required. Unsupported versions and missing/unavailable providers return a preview with a separate coverage status and a nonzero exit code; Harbor never starts or repairs them. Only the listed Linux installation/profile has been tested live. macOS, Windows, separate Desktop profile stores, and other provider versions are not advertised as supported.

Every cursor is followed across the declared sources: `cli`, `vscode`, `exec`, `appServer`, and `unknown`. This covers indexed CLI, VS Code, exec, and Desktop/app-server sessions sharing the selected profile. Subagents, other profile homes, other machines, hosted/cloud histories, and unindexed conversation files are outside the declared coverage. Desktop origins can be recorded as `vscode`; the source is displayed as returned, without guessing a different origin. `complete` means the declared index scan reached its final cursor, not that every historical conversation has been indexed. Coverage limitations are present in every successful preview.

Archived records are excluded by default. `--include-archived` paginates both active and archived indexes; the archive flag is retained as metadata. Archive state never hides or deletes a Harbor reference. A failed page retains known matches and marks the preview incomplete; an initial query failure is distinct from a successful empty scan. Repeated cursors terminate with an incomplete scan.

The only session fields retained are provider ID (`reference`), saved name (`title`, capped at 300 characters), recorded directory, creation/update timestamps, source, and archive state. Missing saved names stay empty. Codex's first-message `preview`, turns, transcripts, models, Git metadata, and arbitrary source objects are discarded. Preview envelopes also contain project/location/copy identity, profile, platform, provider version, scan time, and coverage. The shared strict schemas reject extra preview/import fields.

OpenCode support was added in beta.2 after checking the installed 2.0.22 service's OpenAPI contract. The adapter uses `opencode api session.list` with `parentID=null`, descending order, a bounded page size and each returned `cursor.next`. Session directory comes from `location.directory`; creation/update/archive timestamps come from `time`. It filters archive state locally and uses exact directory matching by default. The active CLI's real data directory identifies the profile. The adapter checks the existing service/socket before listing and refuses a requested profile different from that active data directory. It does not start or repair a service. Root sessions in this one local profile are the declared coverage; child agents, other profiles, cloud histories and inferred source kinds are excluded. Model, cost and conversation fields are discarded. Other versions and operating systems remain unsupported until verified.

## Commands

```sh
harbor projects context PROJECT_ID --json
harbor sessions discover PROJECT_ID --copy COPY_ID --provider Codex --json > preview.json
# Review the target folder, profile, coverage and matching metadata in preview.json.
harbor sessions import PROJECT_ID --from preview.json --all --version CURRENT_VERSION --key stable-import-key --json
# Or select provider IDs from that preview:
harbor sessions import PROJECT_ID --from preview.json --ids ID1,ID2 --version CURRENT_VERSION --key another-import-key --json
```

The saved path must be an existing absolute local directory. Native Linux path comparison normalizes separators, dot segments, and trailing slashes; it does not infer Git remote relationships or traverse subfolders/worktrees. Hostnames are labels, not proof of machine identity. Repeat discovery separately for each saved working copy or device. The Sessions tab shows a device/path card for one copy and a styled chooser for multiple copies. Its discover → review → import guide displays safely shell-quoted, copyable commands, filling in the project ID, working-copy ID, current parent version, and retry key. The selected copy survives background version refreshes; a changed parent version changes the offered import key. Version/retry help explains current-version reads, fresh keys for a new attempt, and exact original-command retries after an uncertain response.

Preview creation uses read access. Import requires a read/write credential, an explicit selection, the parent version from a current read, and a stable retry key (1–160 characters). An owner edit after preview is preserved if you deliberately read and supply its newer version. The CLI never guesses that version. Empty successful scans can be reviewed and imported as zero matches; unsupported/unavailable/failed previews cannot be imported. Known matches from an incomplete preview can be imported with the gap reported on stderr.

## Batches and retry recovery

One server request is atomic, bounded to 100 records and 262,144 UTF-8 bytes. Larger selections use separate batches and keys (`KEY`, `KEY:2`, etc.), carrying forward each successful result's version. The whole import is not one atomic transaction. Progress is written before sending each request, using mode 0600, an atomic file replacement, and a process lock. The default path is beside the preview with a hash of the retry key; `--progress PATH` overrides it.

After an uncertain response, rerun the **same command** with the original preview, selection, initial version, retry key, backend, and progress file. Completed batches are retained and the pending batch reuses its exact key/input. Different input conflicts. A stale-version conflict stops the import and reports completed/pending batches; it never fetches a newer version and continues. Inspect completed references before starting a deliberately reconciled import with a new retry key. A hard-killed process can leave a `.lock` file; remove that lock only after confirming the original process has stopped. Keep the progress file.

Deduplication is local to the destination project by location + provider + profile + provider ID, including duplicates within one request. Existing owner titles and metadata remain intact. Legacy manual references without a profile produce `reconciliation` entries and are skipped. After confirming which profile a legacy reference belongs to, explicitly reconcile it with `harbor sessions update PROJECT_ID --id HARBOR_SESSION_ID --version CURRENT_VERSION --data '{"providerProfile":"/absolute/codex/home"}'`. Do not assign profiles based only on similar IDs. Different profiles can contain the same ID.

Deleting a Harbor reference changes only Harbor. It stays removed until explicitly imported again. A later preview with a missing session never removes saved references. Imported timestamps do not change Last worked or lifecycle. Deploy the additive beta API before installing this CLI; a server lacking the health feature contract produces an actionable error before any import writes.

## Evidence

Live metadata discovery on the existing Harbor folder scanned 198 indexed records over 3 pages (active plus opt-in archive listing), yielding 9 exact-folder matches and no archived matches for that folder. Matching sources were recorded as `vscode`; previews were checked for the metadata allowlist. Real archived-folder and additional profile scans remain unverified; archive pagination and colliding-profile import behavior are covered with fixtures. API tests cover replay, stale/version/key conflicts, atomic invalid-batch rejection, profile identity, legacy reconciliation, title/project-edit preservation, archive visibility, revoked/read-only credentials, and persistence. CLI fixtures cover complete/empty/incomplete/failed/cyclic scans, metadata exclusion, selected IDs, and interrupted 205-record imports.

After deployment, a fresh reviewed preview of a saved Harbor working copy contained 10 exact-folder matches. The installed `2.0.0-beta.1` CLI imported all 10 into production, moving the parent from version 7 to 8. API session reads, `projects context`, and the signed-in Sessions tab each show the same 10 references. A saved-progress rerun retained the receipt; an independent server request replayed the exact original key/input despite its now-stale version 7. Importing the same preview with a new key at version 8 skipped all 10 and retained version 8. Project fields, working copies, Last worked, and displayed lifecycle remained unchanged. Previews and recovery progress files remain outside the repository.

Second-beta evidence and companion setup are in [V2-SECOND-BETA-VERIFICATION.md](V2-SECOND-BETA-VERIFICATION.md) and [COMPANION.md](COMPANION.md). The first-beta deployment evidence above remains historical.

## T3 Code threads

Select **T3 Code** in the Sessions manual-reference form, CLI import guide, or companion discovery picker. CLI discovery uses `--provider "T3 Code"`. The default profile is `~/.t3/userdata`; `--profile /absolute/t3/userdata` selects another existing local profile. The real profile path identifies imported references.

```sh
harbor sessions discover PROJECT_ID --copy COPY_ID --provider "T3 Code" --json > preview.json
# Review metadata, then use the normal sessions import command.
```

The adapter opens `statev2.sqlite` read-only through Node's SQLite API. It reads the verified 0.1.7 thread/project projections in one read transaction. It selects ID, saved title, folder, timestamps and archive state. Only worktree-path and child-agent relationship scalars are extracted from thread payloads. Messages, provider-session payloads and transcripts are never selected. A thread's recorded worktree path takes precedence over the project's workspace root. Exact folder matching is the default; linked-folder descendants remain explicit and boundary checked.

Deleted projects/threads and child-agent threads are excluded. Archived threads require `--include-archived`; settled threads remain discoverable. Missing indexes report Unavailable. Incompatible schemas report Unsupported. Mid-scan errors retain known matches with incomplete coverage. The adapter scans at most 100,000 eligible threads per preview. It never creates, starts, repairs or writes to T3 Code. Other schema versions, operating systems, remote stores and profiles require separate verification.

T3 Code references use Harbor's existing reviewed imports, profile-scoped deduplication, folder links, context responses and portable exports. Resume is unavailable for this provider. [Opening a checkout](COMPANION.md#launches-and-ssh) uses an independent companion capability. Store a T3 thread ID as the reference; Harbor does not assume a thread URL or launch protocol.

Live read-only verification on 2026-11-10 scanned 108 eligible threads over two pages in the installed 0.1.7 profile. Two threads matched this checkout. No references were imported into the owner's registry during verification. Fixtures cover pagination, exact/descendant matching, worktree precedence, child/deleted exclusions, archive opt-in, missing/incompatible indexes and unchanged database bytes.
