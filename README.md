# Harbor

A private portfolio of software projects, repositories, web resources, environments, working copies, worktrees, and Codex, OpenCode and T3 Code session references. Responsive React UI, authenticated TypeScript API, thin CLI, and a GitHub App adapter.

## Start locally

Requires Node.js 22.17+ (Node 24 recommended).

```sh
npm ci
cp .env.example .env.local
# Generate separate random values for HARBOR_SESSION_SECRET, HARBOR_BOOTSTRAP_SECRET, and CRON_SECRET.
# Set HARBOR_OWNER_GITHUB_ID to your stable numeric GitHub ID.
npm run dev
```

Open http://localhost:3210 and use your private owner access key. SQLite persists in `data/harbor.db` by default. Owner access is also available through a configured GitHub App. App credentials are encrypted using the session secret and excluded from portable exports.

Create an Inbox idea with a name, or use **Import repositories** to bring in selected GitHub repositories. Search by name or description, select individual repositories or all matching results, then import the batch. Each repository becomes a project using its GitHub name and description. Already registered repositories, including those in Trash, are excluded. A failed request can be retried without creating duplicates; activity and issue counts arrive on the next refresh. You can still attach a repository to an existing project from its details.

Open a project from Table, Board or Timeline. **Search projects** and Ctrl+K (⌘K on Mac) open the project palette. The project fills the main pane. Back returns to the list. Board shows only names and icons until you choose **Card fields**.

**Environments** groups projects by host or execution context. A WSL instance, container and SSH host each keep their own ID. **Copy path** copies the raw path. [Connect T3 Code](docs/COMPANION.md#t3-code-threads) in Settings once per environment in this tab. Continue the latest thread through the T3 server. To open a native draft, connect the local Harbor companion with the `t3` capability.

**Packages** lists linked npm, PyPI, Obsidian Community, VS Marketplace and UserStyles.world sources. Select a registry in **Insights** to see its daily downloads or an individual source’s recorded lifetime totals. **Insights** charts downloads, latest work dates and project additions over 7, 30 or 90 days. It also shows lifecycle counts and weekly download changes. Open your profile at the bottom of navigation to change your name, layout or appearance. The owner can also rename the shared portfolio.

`Explore a sample portfolio` shows read-only demonstration records. It never creates seed records in the private database.

## Vercel

`vercel.json` selects Next.js and Singapore functions. Vercel cannot persist SQLite files in its application filesystem. Harbor supports external Postgres via `DATABASE_URL` and hosted SQLite via `LIBSQL_URL` / `LIBSQL_AUTH_TOKEN`, while keeping file SQLite for self-hosting.

Provision a dedicated database before deploying. Neon Marketplace's free plan is suitable for this single-user portfolio. The account owner must accept provider terms in the Vercel dashboard before the CLI can provision it. Use `vercel integration add neon --plan free_v3 --name harbor-db --metadata region=sin1 --metadata auth=false` to connect a dedicated database to this project.

Set production secrets: `HARBOR_SESSION_SECRET` (32+ random characters), `HARBOR_BOOTSTRAP_SECRET` (a random owner key), `HARBOR_OWNER_GITHUB_ID`, and `CRON_SECRET`. Use sensitive Vercel environment variables for secret values. `DATABASE_URL` is injected by the database integration. `HARBOR_BASE_URL` is the canonical public URL; set it after Vercel assigns the production domain. Then deploy with `vercel deploy --prod` from this linked directory.

A PostgreSQL database holds the canonical registry independently of code releases. Mutations use atomic compare-and-swap revisions, preventing lost updates across concurrent serverless instances. Registry edits also enforce the specific record's version; provider observations never increment or overwrite manual fields.

Vercel Hobby permits only daily cron schedules, so the required 15-minute refresh cadence uses an external systemd timer or equivalent scheduler, invoking `GET https://your-harbor/api/cron` with `Authorization: Bearer $CRON_SECRET`. See [operations](docs/OPERATIONS.md). On plans allowing 15-minute Vercel Cron, configure `*/15 * * * *` against `/api/cron` instead. No provider webhook is needed.

## GitHub App

Settings can create an App using GitHub's manifest registration flow, or accept an existing App's credentials. The owner performs GitHub's registration/install authorization. Required permissions: read-only Contents, Issues, and Metadata. Select repositories rather than all-repository access where possible.

The owner stable numeric account ID is checked on every OAuth login. Sign-in grants Harbor identity; installation separately grants selected repository access. Re-signing in discovers authorized installations, including organization installations. App registration uses `${HARBOR_BASE_URL}/auth/github/callback`, with no issue editing or deployment permissions. See [API and observation policies](docs/API.md).

Last worked is the newest observed human committer timestamp across current GitHub branches. Branch and history scans are bounded and explicitly marked partial when incomplete; uncertainty in author attribution is visible. Issue counts exclude pull requests. Failed/rate-limited refreshes retain successful observations. Detected languages are suggestions requiring acceptance; they never overwrite declared fields.

## CLI

The standalone Node.js 22+ CLI is packaged separately in `cli/` as `@krisspyw/harbor-cli`. Install a published release with:

```sh
npm install --global @krisspyw/harbor-cli
harbor --version
```

Create a client token in Settings, then:

```sh
harbor login --url https://your-harbor.example
# Paste your client token at the hidden prompt. Login persists across shells.
harbor auth status
harbor --help
harbor projects create --name 'An idea' --key fixed-retry-key --json
harbor projects list --filters '[{"field":"languages","operator":"contains","value":"Rust"}]' --json
harbor projects context PROJECT_ID --json
harbor projects update PROJECT_ID --version 1 --data '{"description":"Updated context"}' --json
```

The CLI only calls the authenticated API. Tokens are separately revocable and enforce read/write scopes. Creation retry keys are printed before the request; save and reuse the original key on uncertain outcomes. Never retry a conflict with a guessed version.

Login saves verified credentials in a private per-user config file. `harbor logout` removes them; `HARBOR_URL` and `HARBOR_TOKEN` remain available for environment overrides. See [the CLI README](cli/README.md) for config paths and automation.

For development in this checkout, `npm run --silent harbor -- <command>` still works. Build and test the npm package with `npm --prefix cli test`; publish only the `cli/` subpackage. The web application remains private. The package allowlist includes only the compiled executable and its auth module, README, and metadata.

## Verify

```sh
npm run typecheck
npm test
npm run build
```

Tests cover lifecycle thresholds and manual intent, counts and missing observations, aliases and AND filters, persistence, concurrent writes, retry keys, relationships, Trash, client scopes/revocation, bot exclusion and branch history, failed GitHub refresh retention, and exports. Browser verification covers desktop and phone flows.

The first release implements the v1 scope in [PRD.md](PRD.md). [V2 Part 1](V2-PART-1-PLAN.md) is complete and closed: the deployed portfolio board and on-demand CLI session import are verified with the owner's registry. See the [completion audit](docs/V2-PART-1-VERIFICATION.md). CLI `2.0.0-beta.1` is installed locally; public npm publication still requires renewed publishing authentication. The broader [v2 backlog](V2-PLAN.md) is deferred beyond that beta; costs/revenue and monorepos are excluded from Part 1. API + CLI remain the agent interfaces; MCP is no longer planned.


## V2 second beta

The remaining V2 roadmap is implemented in `2.0.0-beta.2`: persistent icons/colors, lifecycle reviews, typed custom fields and Any/Not/fuzzy queries, inline/bulk editing, board lifecycle changes/undo and Timeline, explicit finance with CSV/AWS/Stripe previews, monorepo scope, configured-root local companion and linked sessions, offline/share capture, provider destinations/webhooks, scoped access/invitations and portable migration. [Usage and limits](docs/V2-SECOND-BETA.md), [companion setup](docs/COMPANION.md), [verification](docs/V2-SECOND-BETA-VERIFICATION.md).

## Builtin updates

Owners can use **Settings → Harbor updates** to check releases, read release notes, and install a selected release. Connect the hosting provider once. Routine updates then run without a CLI. Client tokens and invited members cannot administer installation updates.

Vercel installs need a token for the selected project and a GitHub connection that can read the Harbor release repository. A staged production build receives the existing production settings, passes version/workspace health checks, and is promoted without rebuilding. Failed live checks request rollback to the previous deployment. Deployments with protection also need an automation bypass secret.

Self-hosted local SQLite installs need the separate [updater service](docs/SELF-HOSTED-UPDATES.md). It builds in a staging directory, backs up the database and matching configuration, switches the current-release symlink, and verifies health. The helper restores the previous release after activation failure. Installation of that helper is a one-time operator task; Harbor does not install services or grant itself system privileges.

Independent installations fetch verified release manifests and archives from the configured GitHub repository. There is no installable update until a verified release with the required manifest and archive is published. See [release preparation and CI](docs/RELEASING.md).

The first update protocol supports registry schema 1 only. Schema-changing releases are blocked until a migration protocol is provided. Registry recovery copies exclude updater progress so restoring one cannot resume an old deployment. They contain encrypted installation credentials and token hashes: store them privately and retain the original session secret separately. They supplement provider/database and configuration backups.
