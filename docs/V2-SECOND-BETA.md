# Harbor 2.0.0-beta.2

This beta implements the remaining V2 roadmap after Part 1. The owner selected the full remaining scope on 2026-10-08; this document supersedes the earlier deferral language in the broad roadmap. V1 behavior and Part 1's activity policy remain: Last worked comes from eligible GitHub commits, manual lifecycle intent is preserved, and sessions are references rather than transcripts. MCP remains removed.

## Portfolio and identity

Projects have persistent Tabler Outline or Devicon icons and one of five appearance colors. Existing projects capture their original color before renaming. The picker loads its catalog on demand, supports search/categories/recent choices and keyboard navigation, and falls back to Folder for unavailable portable icon references. Metadata chips retain their text labels; labels do not become technology logos. Pinned asset versions and licenses are in `public/icons/README.md`.

Table, Board and Timeline share search and filters. All/Any rules and per-rule NOT are saved with views. Sidebar lifecycle selections remain a separate constraint when matching Any rule. Fuzzy name search is optional. Typed custom properties support table columns, sorting, grouping, filters and Tracking edits. Multivalue table grouping can repeat projects; the lifecycle board and timeline show each project once.

Rename inline with the pencil or F2. Bulk edits report each project's conflict individually. Board card fields are configurable. Lifecycle menus and optional dragging set existing manual states; computed Active/Paused require clearing manual intent. Undo uses the version resulting from the move and refuses to replace a subsequent edit.

The lifecycle review inbox alerts for a new eligible commit after Finished was set, or an observed true-to-false repository archive transition after Archived intent. First observations and failures do not fabricate unarchive events. Acknowledge, dismiss or snooze events without changing intent.

## Finance

Tracking contains a ledger in integer currency minor units. It reports UTC calendar months and keeps currencies separate; there is no exchange-rate assumption. No income defaults to known zero revenue. Tracking income requires explicit revenue coverage; missing costs or incomplete periods remain Unknown. Complete cost/revenue coverage enables an operating balance. The ledger shows allocation and estimated provider entries. Amounts outside JavaScript's safe integer range produce Unknown totals rather than imprecise sums.

Monthly recurrence is materialized deliberately, clamps month-end dates and records occurrence tombstones. Removing an occurrence does not recreate it on a later retry. Removing an imported entry excludes its source identity from later imports. Owner changes to imported financial amounts become manual overrides; provider refreshes retain owner notes/categories.

CSV files use this exact header (column order may vary):

```csv
externalId,kind,amount,currency,date,category,source,allocationBps,notes
hosting-2026-09,cost,12000,USD,2026-09-01,Hosting,Manual ledger,10000,
```

`amount` is a nonnegative integer minor-unit amount, `allocationBps` is 0–10000, dates are YYYY-MM-DD, and kinds are `revenue`, `refund`, `cost`, `paymentFee`, `costCredit`. Stable `(source,externalId)` identities prevent duplicate imports. The UI reviews at most 1,000 rows; the CLI splits larger previews into resumable 500-row batches. Multi-batch imports are not atomic as a whole. Resume an uncertain response using the original preview, initial version, key and progress file; reload and deliberately reconcile a real conflict. Importing does not declare full coverage.

```sh
harbor finance csv-preview --from ledger.csv > preview.json
harbor finance import PROJECT_ID --from preview.json --version CURRENT_VERSION --key ledger-september
harbor finance export PROJECT_ID > ledger.csv
```

### Stripe

The importer only makes GET requests to the account and balance-transaction endpoints. Provide a live restricted key with read-only account and balance-transaction permissions through `HARBOR_STRIPE_READ_KEY`; it is never uploaded to Harbor, logged or placed in the preview. The account returned by Stripe must match `--account`. Test keys are refused for portfolio finance.

```sh
harbor finance stripe-preview --period 2026-09 --account acct_YOUR_ACCOUNT --allocation-bps 10000 --no-sales-tax > stripe-preview.json
```

Choose `--no-sales-tax` only when the selected transactions collected no sales tax, VAT or GST. Otherwise use `--tax-file /absolute/taxes.json`, mapping each eligible balance-transaction ID to its nonnegative tax component in Stripe's minor units, including refunds/reversals. Missing or invalid mappings leave those principal amounts out and mark coverage incomplete. Fees remain separately known. Allocation is an explicit share of the selected account, not automatic product attribution.

Payments and available refunds/reversals use balance-transaction identities; invoice objects are not imported again. Payouts, transfers, reserves and top-ups are excluded from revenue. Fees are costs; returned fees are cost credits. Unknown adjustments/types and pending transactions are reported as gaps. Disputes are recognized through the reporting category. Re-import a month after pending balances settle. Entries use settlement currency and transaction-created UTC dates for available transactions. Collected revenue is not MRR or recognized revenue. ISK/UGX compatibility units are normalized to the ledger's currency denomination.

Primary contracts: [balance transactions](https://docs.stripe.com/api/balance_transactions/list), [transaction types](https://docs.stripe.com/reports/balance-transaction-types), [currency units](https://docs.stripe.com/currencies).

### AWS

The importer uses the installed AWS CLI and its existing credentials/profile with Cost Explorer read permission. It requires an explicit linked account, active cost allocation tag and value, metric, period and allocation. No credentials are uploaded.

```sh
harbor finance aws-preview --period 2026-09 --account 123456789012 --tag-key Project --tag-value Harbor --allocation-bps 10000 --profile finance-read > aws-preview.json
```

Costs are grouped by SERVICE and RECORD_TYPE. Negative costs become cost credits. Source identities include the account, tag/metric basis, period, service, record type and currency, so later estimated revisions update the same entries. Reconcile groups disappearing from later results manually; imports preserve previously known records. Different tag queries can overlap, so select one consistent query basis and explicitly allocate shared/untagged costs. The importer refuses an unresolved next-page token rather than calling a partial query complete. Declare full coverage separately after reconciliation.

Primary contracts: [GetCostAndUsage](https://docs.aws.amazon.com/aws-cost-management/latest/APIReference/API_GetCostAndUsage.html), [CLI query](https://docs.aws.amazon.com/cli/latest/reference/ce/get-cost-and-usage.html).

## Monorepos and GitHub

A repository can be shared by projects with explicit disjoint relative subdirectory scopes. Shared paths include common development changes. Overlap requires both associations to acknowledge it; unscoped repositories retain the original uniqueness rule. Paths cannot escape the repository. Changing a scope clears observations and requires refresh. Issue counts and PR/release/CI summaries are repository-wide; eligible commit activity is path-scoped across branches. An older in-flight scope observation cannot replace the edited scope.

New GitHub App manifests enable signed webhooks and request contents, issues, metadata, pull-request and Actions read permissions. The manifest conversion's webhook secret is encrypted with App credentials. Existing Apps can enable webhook delivery to `/api/github/webhook`, subscribe to push/repository/issues, and set the matching `HARBOR_GITHUB_WEBHOOK_SECRET`; adding PR and Actions read permissions enables the optional summaries. Existing installations may need to approve expanded permissions. A summary failure is visible and does not erase activity observations.

Webhook deliveries use HMAC-SHA256 and bounded replay history. Events queue observation refresh; they do not trust payloads as activity observations. Configure a scheduler to GET `/api/cron` with `Authorization: Bearer $CRON_SECRET` for recovery. It refreshes due GitHub observations and up to four provider integrations overdue by one hour. No external messaging is sent.

## Provider destinations

Owner Settings supports Vercel, Neon, Supabase and Cloudflare Pages read credentials. Tokens are encrypted in persistent storage using the session secret and never appear in public responses or portable exports. Discover destinations, map reviewed identities to projects, and sync. Vercel team ID and optional account slug identify its dashboard; Neon supports organization ID; Cloudflare requires account ID.

Generated resources carry provenance. Owner name/URL edits are retained. Removing a generated resource excludes it from future syncs. Unmapping/disconnecting marks provenance rather than deleting owner records. Changing a mapping can create the resource in the newly selected project while retaining the old resource marked Unmapped. A complete scan can report a disappeared destination as Unavailable; incomplete/failing scans retain last successful destinations. Periodic recovery requires the cron scheduler above. Provider writes are never made.

## Access and portability

The owner invites a stable numeric GitHub account ID, chooses Viewer/Editor and project scope, and can grant creation. Invitations expire after seven days. Editors update shared projects; global locations/views/property definitions/integrations and member administration remain owner operations. GitHub user access is verified for every attached repository before exposing a shared project, rechecked after fifteen minutes, and fails closed if verification is unavailable. Revoking membership takes effect on the next request.

Client tokens may be limited to project IDs. Scoped tokens cannot create projects or manage global workspace records. Unscoped tokens retain the original portfolio API behavior. Cookie writes require a matching origin.

Portable export includes projects, relationships, scopes, appearance, custom definitions/values, finance/occurrence/exclusion data, views, review states and member access descriptions. Import merges graph records and refuses existing IDs with different data. Credentials, token grants, webhook replay state, integration credentials and active invitation authority are excluded. Imported member descriptions are disabled: create fresh invitations to recheck identity/repository access. Reconnect provider credentials on a migrated instance and retain the original session secret when restoring an encrypted database backup.

## PWA, sharing and local notes

Install Harbor through the browser's install control. The service worker caches a generic capture page and its scripts/styles plus static assets. Registry/auth responses are never cached. Offline portfolio navigation presents a generic fallback with capture access; it does not persist the private portfolio.

Open `/capture` or share a title/text/URL through the installed PWA. Queued ideas live in this device's IndexedDB and can be reviewed/removed. Send them explicitly after signing in; retry keys create the Inbox project and link atomically without duplicate projects. Failed submissions remain queued. Sending uses the currently signed-in portfolio.

```sh
harbor obsidian export --directory /absolute/vault/Harbor
# Existing generated notes are skipped. Explicit --replace updates them.
```

Obsidian export is one-way and contains context and session references, never transcripts or credentials. Files use stable project IDs and reject symlink targets. Timeline groups each project by its last eligible GitHub activity month, with an explicit Unknown activity group.

See [companion setup](COMPANION.md), [API contract](API.md), [operations](OPERATIONS.md), and [verification evidence](V2-SECOND-BETA-VERIFICATION.md).
