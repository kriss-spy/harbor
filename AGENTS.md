# Harbor agent instructions

Harbor is a private developer project portfolio with a web UI, authenticated API, and separately packaged CLI.

## Project context

- For setup and verification commands, read [README.md](README.md) and the scripts in the relevant `package.json`. For CLI changes, also read [cli/README.md](cli/README.md).
- Before changing domain behavior, read [CONTEXT.md](CONTEXT.md) for terminology and the relevant requirements in [PRD.md](PRD.md). Consult [QA.md](QA.md) for the reasoning behind product decisions.
- For V2 work, read the applicable release plan: [V2-PART-1-PLAN.md](V2-PART-1-PLAN.md) or [V2-SECOND-BETA-PLAN.md](V2-SECOND-BETA-PLAN.md). [V2-PLAN.md](V2-PLAN.md) contains the broader roadmap; check release-specific decisions before treating a backlog item as current scope.
- For API, authentication, concurrency, or provider observation changes, read [docs/API.md](docs/API.md).
- For UI changes, read [docs/DESIGN.md](docs/DESIGN.md).
- Before deployment, storage, migration, backup, or recovery work, read [docs/OPERATIONS.md](docs/OPERATIONS.md), including its latest migration notes. Older setup examples may describe a previous production database.
- For companion or session discovery changes, read [docs/COMPANION.md](docs/COMPANION.md) and [docs/SESSION-DISCOVERY.md](docs/SESSION-DISCOVERY.md).

## Verification

For application code changes, run `npm run typecheck`, `npm test`, and `npm run build`. For CLI changes, also run `npm --prefix cli test`, which builds and tests the standalone package. Verify changed UI flows in a browser at desktop and mobile sizes. Report any checks that could not run.

### User perspective review

For UI changes, walk through the affected task on desktop and phone without relying on implementation knowledge. Start from the first screen a user sees. Check what they can do, where they would scroll, what responds immediately, and what survives Back and reload. Try empty, populated, slow, and failed states where relevant.

Review the screenshots for wasted space, repeated labels, unnecessary explanations, and controls with no useful action. Keep errors and recovery actions visible. Check that keyboard and touch users can discover icon meanings. Record the task, findings, fixes, and remaining friction with the verification results. Distinguish this walkthrough from testing with actual users.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
