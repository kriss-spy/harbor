# Harbor local companion

The companion is opt-in. Linux is the verified platform for this beta, including a Linux host reached through an owner-configured SSH alias. Windows/WSL, macOS, containers and remote/cloud histories are distinct development locations; unsupported provider/launch combinations report errors rather than pretending to run on another machine.

Install the beta CLI and run `harbor login` with your backend and a write token. In Harbor, register an environment with this machine's hostname and a saved working-copy path. The hostname must match `hostname` on the source host. A scoped token can only sync visible projects and cannot create global locations.

```sh
harbor companion init --roots /absolute/Projects,/absolute/worktrees --location LOCATION_ID --exclude vendor,build --capabilities folder,editor,terminal,Codex,OpenCode
harbor companion status
harbor companion scan --json
harbor companion serve
# Optional periodic linked-folder sync; at least sixty seconds:
harbor companion serve --interval 300
```

The private config is `~/.config/harbor/companion.json` (0600); `HARBOR_COMPANION_CONFIG` can override it. `init` refuses to overwrite an existing config. Edit the roots, exclusions, exact allowed backend origins, port or capabilities there. Pairing key rotation is replacing it with a fresh 32-byte hex key and restarting. The status command hides the key. Init prints it once for pairing; keep it private.

The service binds 127.0.0.1 only (default port 4318). Its endpoints require the exact allowed Origin, matching loopback Host and bearer pairing key, including status. It rejects other origins and performs no arbitrary shell execution. Browser Local Network Access may require the browser's permission. On a project's Sessions tab, expand Find sessions & local launch, enter the port/key and connect. The key stays in panel memory.

## Working copies and linked sessions

Scans traverse configured real roots only, do not follow directory symlinks, skip hidden descendants and common dependency/build folders, and stop at twelve levels/20,000 directories. Read-only Git commands report safe GitHub remote identity, branch, dirty state, ahead count and worktree relationship. Credential-bearing remote strings are discarded. No Git fetch or checkout is performed. These observations do not change Last worked.

The browser shows repository matches for review before adding a path. Repository-less, shared-monorepo or ambiguous folders require explicit manual association. Companion sync does not automatically create working-copy records. Paths/references already recorded remain available if the source machine is offline.

Select a saved working copy and provider, optionally include archived sessions, and Find sessions. Review source/profile/coverage and selected matches. The picker is paginated; Select matching sessions applies to the full filtered preview. Import selected uses bounded retryable batches. A cached preview expires after an hour; find sessions again then. An uncertain response retries its original request; changed selection/version with the same key is refused.

Link this folder for subsequent scans. Exact-directory matching is the default. Explicit descendant matching uses path boundaries and configured root bounds. Future worktrees need their own saved working copy/link. Removing an imported reference excludes that identity from linked sync without deleting the provider's session. Unlinking stops future associations and retains imported references. CLI folder-link PATCH can edit `excludedReferences` deliberately.

```sh
harbor companion sync --json
harbor folder-links list PROJECT_ID --json
harbor folder-links update PROJECT_ID --id LINK_ID --version VERSION --data '{"excludedReferences":[]}'
```

The latest location report and folder-link scan status retain coverage/gaps. A failed location or provider does not block existing references or sync results from another project. Sync never ingests messages or resumes a session.

## Verified adapters

Codex: Linux CLI 0.160.0, existing app-server 0.161.0 and selected `CODEX_HOME`/`--profile`. Discovery uses its existing index through `thread/list`, explicit source kinds and cursor pagination; it does not start/repair the daemon. Saved names are titles; previews/prompts/turns are discarded. Coverage excludes unindexed files, subagents, other profiles and cloud/remote sessions.

OpenCode: Linux v2.0.22 and its existing local service. The adapter verifies the active data directory via `opencode debug paths`, preflights the running service, and uses its installed OpenAPI `session.list` contract (`/api/session`, root sessions, cursor pagination). Allowlisted metadata is ID/title/location.directory/created/updated/archive state. The installed profile is explicit; a different requested profile is refused without switching it. Other versions report Unsupported. Provider fields such as messages, model, costs and arbitrary metadata are discarded. No transcript endpoint is queried.

T3 Code: Linux desktop 0.1.7, existing `~/.t3/userdata/statev2.sqlite`. Read-only discovery matches thread worktree paths or project workspace roots. It excludes deleted records and child agents, with archived threads opt-in. Select T3 Code in the discovery picker; linked sync uses the same metadata adapter. Session discovery does not open a thread. See [the provider contract](SESSION-DISCOVERY.md#t3-code-threads).

Directory means the provider's recorded current location, not proof of every project a conversation has worked on. Manual references remain available across all provider/platform versions.

## Launches and SSH

### T3 Code threads

**New thread** opens a native draft on the desktop’s primary environment. T3 Code chooses the provider, model and permissions. Harbor sends no prompt and creates no saved thread. T3 Code can add or unarchive the local project when it opens the checkout.

1. Configure the [local companion](#harbor-local-companion) for the working copy’s environment. Include `t3` in the capabilities and start `harbor companion serve` on the desktop computer.
2. In the project’s **Environments** tab, choose **Set up local drafts**.
3. Enter the companion port and pairing key under **New thread on this computer**. Select **Connect companion**. This key gives access to the companion’s enabled capabilities. Harbor stores it in this browser until disconnect or sign-out.
4. Go back to **Environments** and select **New thread**. All working copies in that environment share the connection. A T3 server token alone cannot open a blank native draft.

**Continue in T3 Code** connects directly to a T3 Code server using orchestration protocol 2. This also works for remote environments. The desktop client must already have access to the target environment.

1. Open **Settings → T3 Code** and select a Harbor environment.
2. Enter the T3 server URL. Use HTTPS for remote servers or HTTP on loopback, including a local SSH tunnel.
3. Run `t3 auth pairing create --scope orchestration:read --json` on that server.
4. Paste the returned `credential` value into **One-time pairing token** and select **Connect T3 Code**.
5. Open a project’s **Environments** tab. The working directory must match one active T3 project root. Harbor ignores trailing directory separators and preserves the saved path.

**Continue in T3 Code** opens the most recently updated non-archived top-level thread. If the browser blocks opening the desktop client, click **Open thread again**.

Each environment needs its own pairing. Harbor reads the server ID automatically. To restrict an environment to a specific ID, set **T3 Code environment ID** in **Edit environment** before pairing. Harbor verifies the ID before sending the access token. T3 credentials stay in browser local storage for this browser and account. **Disconnect** or signing out clears the local connection. Revoke server access in T3 Code. If the token expires, disconnect and pair again.

### Local companion launches

Enable the optional `t3` capability and restart the companion for local path launches through the companion API or CLI. The host needs the `t3 app PATH` command and a running desktop client.

The companion retrieves the registered copy by project and copy IDs, verifies the host and restricts the canonical path to allowed roots. It runs `t3 app` with that path as a single argument. This opens a checkout. It does not resume a thread or select a remote T3 environment. Copy path remains available without pairing.

Only registered capabilities run. Folder uses `xdg-open`, editor uses `code`, terminal uses `x-terminal-emulator`; Codex/OpenCode run inside the terminal with argument arrays and a root-bounded working directory. Missing applications produce an error. Launches identify the source host. Saved session resume additionally requires its project/copy/location to match; Codex resume on another profile is refused with CLI guidance. Connection notes are never executed.

```sh
harbor companion launch --path /absolute/Projects/example --capability editor
harbor companion launch --path /absolute/Projects/example --capability Codex --session SAVED_ID
harbor companion ssh --host OWNER_SSH_ALIAS --config /absolute/remote/companion.json
```

SSH uses the installed SSH client's alias, keys, config and host verification; BatchMode avoids hidden interactive prompts. Supply an absolute remote config path without shell characters. Remote CLI/backend credentials stay on that host. This beta's SSH command returns a remote scan for review; configure/run linked sync on the remote companion. The browser pairs with the local machine only. Never put keys/passwords in Harbor connection notes.

## KDE and optional service installation

KDE's folder capability opens the configured default file manager through xdg-open. Register `code` and `x-terminal-emulator` alternatives if you want editor/provider launches; Konsole can serve as the terminal alternative on your distribution. Verify these applications from the intended source location first.

An owner may opt into a systemd user service after manual setup. Create `~/.config/systemd/user/harbor-companion.service` using the absolute installed binary path (find with `command -v harbor`):

```ini
[Unit]
Description=Harbor local companion
After=network.target

[Service]
Type=simple
ExecStart=/absolute/path/to/harbor companion serve --interval 300
Restart=on-failure
RestartSec=10
UMask=0077

[Install]
WantedBy=default.target
```

Then `systemctl --user daemon-reload` and `systemctl --user enable --now harbor-companion`. Disable with `systemctl --user disable --now harbor-companion`. Harbor does not install or enable this service automatically. Keep the companion on the source machine; hosting the web app does not give it access to private local folders. Hosted web deployment/storage/auth setup remains in OPERATIONS.md.
