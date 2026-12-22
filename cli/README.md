# Harbor CLI

An authenticated client for Harbor's project portfolio API. Requires Node.js 22 or newer. The installed CLI works independently of the web application's source checkout; its metadata validation and local socket dependencies ship through npm.

```sh
npm install -g @krisspyw/harbor-cli
harbor --help
harbor --version
```

Create a revocable client token in Harbor's **Settings & access**. Choose read-only access for viewing, or read/write access for changes. This is a client token, separate from the owner's access key.

```sh
harbor login --url https://your-harbor.example
# Paste the client token at the hidden prompt. Login is saved for future shells.
harbor auth status
harbor projects list --json
harbor github repositories --json
harbor projects create --name 'An idea' --key fixed-retry-key --json
harbor register repository --repository owner/repo --key fixed-repository-key --json
harbor projects context PROJECT_ID --json
harbor projects update PROJECT_ID --version 1 --data '{"description":"Updated context"}' --json
harbor export --json > harbor-export.json
```

Use the version from your last read for edits. On a conflict, reload the record and deliberately reapply your changes. If a creation result is uncertain, retry with its original `--key`; the generated key is printed to stderr before the request.

Record activity for work that has no commit with `projects update --data '{"manualLastWorkedAt":"2026-10-09T12:00:00Z"}'`, using the current project `--version`. Send `{"manualLastWorkedAt":null}` to clear it. The effective Last worked date is the later of recorded activity and detected human commits; dates cannot be in the future. Existing CLI versions support this through generic project updates. See [the API contract](../docs/API.md#manual-last-worked) for provenance and permissions.

All commands support `--json` for machine-readable output. `--data` accepts a JSON object or `@/absolute/file.json`. Run `harbor --help` for resources, working copies, session references, locations, views, Trash, refresh, and raw API requests.

`harbor login` verifies the token before saving it. Credentials are stored in `$XDG_CONFIG_HOME/harbor/config.json` or `~/.config/harbor/config.json`; Windows uses `%APPDATA%/harbor/config.json` when available. On Unix new directories are owner-only (`0700`) and the file is owner-readable/writable (`0600`); existing directory permissions are preserved. The token is stored locally in this private file, not encrypted. `HARBOR_CONFIG_PATH` can select another config file.

`harbor logout` deletes saved credentials; revoke the client token separately in Harbor Settings if needed. `harbor auth login` and `harbor auth logout` are aliases. For automation, `harbor login --url URL --token-stdin` accepts a token through stdin. Login, logout, and status also support `--json` and never print the token.

Existing `HARBOR_URL` and `HARBOR_TOKEN` environment variables take precedence over saved credentials for CI or temporary use. If only `HARBOR_URL` is overridden to a different backend, the CLI requires a matching `HARBOR_TOKEN` rather than sending the saved token to another host.

Exit codes: `0` success, `1` request/command failure, `2` missing/invalid configuration or an incomplete/unsupported/unavailable discovery preview, and `3` a conflict. Remote backends require HTTPS; localhost HTTP is supported for development. Tokens and portfolio records are never bundled with this package.

## First beta: session discovery and bulk import

From a source checkout, run `npm pack --pack-destination /tmp` inside `cli/` to build a package for local installation. Deploy the additive server contract before upgrading the CLI.

Run on the machine containing a saved working copy. Codex discovery is verified on Linux with CLI 0.160.0, existing app-server 0.161.0, and the default local profile. OpenCode discovery explicitly reports unsupported; manual references still work. No provider service is installed/started, and no conversation is resumed or parsed.

```sh
harbor sessions discover PROJECT_ID --copy COPY_ID --provider Codex --json > preview.json
# Optional: --profile /absolute/codex/home and --include-archived
harbor projects get PROJECT_ID --json  # Read the current parent version.
harbor sessions import PROJECT_ID --from preview.json --all --version CURRENT_VERSION --key stable-key --json
# Selection alternative: --ids ID1,ID2 instead of --all
```

Review the preview's folder, location, profile, coverage and allowlisted metadata first. Discovery requires read access; import requires read/write access and explicit selection. A declared complete scan covers only the existing index's listed sources. Unindexed files, subagents, cloud/remote histories and other profiles are outside coverage. Incomplete scans retain known matches with visible gaps.

Imports deduplicate by project/location/provider/profile/provider ID and preserve owner edits. Legacy manual matches are reported for explicit reconciliation. Larger selections use bounded 100-record/262,144-byte batches and locally persisted progress with distinct retry keys. An uncertain response must be resumed with the same original command, preview, initial version, key and progress file (`--progress PATH` can override the default). A genuine conflict stops pending batches; the CLI never guesses a newer version. Multi-batch imports are not atomic as a whole. The server must advertise the beta import contract before writes; old servers return an actionable upgrade error.

See [provider limitations, allowed metadata and recovery](../docs/SESSION-DISCOVERY.md). `views add/update --data '{"layout":"board",...}'`, view reads and exports retain layout; omitted PATCH layout preserves it.

## Second beta

`2.0.0-beta.2` adds the remaining V2 portfolio/companion/finance/access work. Use the beta npm tag after publication (`npm install -g @krisspyw/harbor-cli@beta`), or pack/install the reviewed local tarball. See [second beta workflows](../docs/V2-SECOND-BETA.md) and [configured-root companion setup](../docs/COMPANION.md). Its OpenCode adapter verifies installed Linux v2.0.22 metadata, root-session pagination and archive state; other versions remain explicit Unsupported.

The development entry point and published package share these commands. Finance provider previews keep credentials local, require explicit allocation/tax/query scope, and preserve unknown coverage. Obsidian export writes one-way generated notes. Run `harbor --help` for command syntax.

## T3 Code sessions

Use `harbor sessions discover PROJECT_ID --copy COPY_ID --provider "T3 Code" --json > preview.json` on the source Linux machine. The adapter reads the existing T3 Code 0.1.7 `~/.t3/userdata/statev2.sqlite` metadata index. Use `--profile /absolute/t3/userdata` for another local profile, or `--include-archived` for archived threads. Review and import with the normal commands above. Child agents and deleted threads are excluded; settled threads remain included. Manual T3 Code references, linked-folder sync and portable export/import are supported. Resume is unavailable. See [the verified T3 Code contract](../docs/SESSION-DISCOVERY.md#t3-code-threads).

### Open a checkout in T3 Code

Enable `t3` in the companion capabilities on the registered host. With T3 Code running, use `harbor companion launch --path /absolute/Projects/example --capability t3`. This requires a CLI that supports `t3 app PATH`. The path must be inside an allowed root. The command cannot resume a thread. See [browser pairing](../docs/COMPANION.md#launches-and-ssh).
