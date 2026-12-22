# Source releases

Harbor's application repository is currently private. Operators need upstream source or release-asset access. These workflows do not make the repository public, publish to npm, or deploy an application. An unauthenticated installation cannot download private GitHub assets. Configure access as described in [self-hosted updates](SELF-HOSTED-UPDATES.md).

## Release procedure

1. Set the application SemVer in `package.json` and `package-lock.json`. The CLI keeps its own version; its package and lockfile must agree.
2. Update [operations](OPERATIONS.md) and [self-hosted updates](SELF-HOSTED-UPDATES.md) for migration or recovery changes.
3. Write a release commit message that explains operator-visible changes and required upgrade actions.
4. Run `npm ci`, `npm run typecheck`, `npm test`, `npm ci --prefix cli`, `npm test --prefix cli`, and `npm run build` with isolated storage.
5. Commit the release files.
6. Create a tag named `v<version>` on that commit. Push the commit and tag after normal review.
7. Inspect the successful `Release source` workflow and its two uploaded assets.

Use Node 24 and GNU tar. Keep the existing database and configuration outside the source tree. The release workflow runs all source validation before packaging. It supplies only fixed CI credentials and a runner-local SQLite path. It does not load production secrets.

Tag creation triggers release publication. Protect `v*` tags with repository rules that restrict release creation to maintainers. Protect changes to `.github/workflows/` through normal review. The release job has repository contents write permission; validation jobs have read permission. Fork pull requests use `pull_request`, never `pull_request_target`.

Both external actions are pinned to full commit SHAs. The pins were checked against the official `actions/checkout` v4.3.1 and `actions/setup-node` v4.4.0 tag refs. Follow GitHub's [secure use guidance](https://docs.github.com/en/actions/reference/security/secure-use) when updating them.

## Package contract

Run a local package check on an existing release tag:

```sh
node scripts/package-release.mjs v2.0.0-beta.2 /tmp/harbor-release-check
```

The command requires that the tag resolves to `HEAD`. It reads the Git tree and blob contents at `HEAD`, so local edits, untracked files, and build output cannot enter the archive. Commit changes before packaging them. Packaging requires the updater, service units, build scripts, lockfiles, source, public assets, and migration/recovery documentation.

The command produces:

- `harbor-<version>.tar.gz`, with one top-level `harbor/` directory.
- `harbor-release.json`, with the archive checksum, byte size, and release identity.

The outer manifest has exactly this shape:

```json
{
  "format": 1,
  "version": "2.0.0-beta.2",
  "commit": "0123456789012345678901234567890123456789",
  "schemaVersion": 1,
  "archive": {
    "name": "harbor-2.0.0-beta.2.tar.gz",
    "sha256": "0123456789012345678901234567890123456789012345678901234567890123",
    "size": 12345
  }
}
```

`harbor/release.json` contains exactly `format`, `version`, `commit`, and `schemaVersion` from the outer manifest. It omits `archive` to avoid a checksum cycle. Schema version 1 matches the current registry schema. A future schema change must update the package contract and include an explicit migration and recovery plan.

The package includes only committed files from the explicit source-directory and root-file allowlists in `scripts/package-release.mjs`. Hidden paths, environment files, secret/credential files, database files, backups, dependency directories, compiled output, screenshots, logs, Vercel state, and temporary files are excluded even when tracked. Symlinks and Git submodules in allowed paths are rejected. This file policy cannot detect a secret embedded in ordinary application code. Review source before creating a release tag.

File order, timestamps, owners, and gzip headers are fixed. The archive preserves executable source-file modes. Package bytes are reproducible with the same Git tree and toolchain. `tests/release-package.test.ts` uses temporary Git repositories to verify contents, exclusions, identity, executable modes, checksums, deterministic bytes, and rejected inputs.

## GitHub release metadata and notes

The GitHub release name and `tag_name` are both `v<version>`. Versions with a SemVer prerelease suffix set `prerelease: true`; build metadata alone does not. The workflow passes the full source commit as `target_commitish`. Consumers must resolve the tag reference to its commit rather than treating `target_commitish` as a guaranteed SHA.

The release body includes the source commit, schema version, upgrade-document pointers, the release commit message, and GitHub-generated change notes. Maintainers must put upgrade actions in the release commit and update migration documents before tagging. GitHub documents the notes and tag flags in [`gh release create`](https://cli.github.com/manual/gh_release_create).

The workflow creates a draft with both assets, then publishes it after uploads succeed. A failed upload leaves a draft for inspection. It never replaces an existing release or overwrites existing assets. If publication fails, inspect the draft and workflow logs before removing the incomplete draft or publishing it manually. Do not move a published tag or replace its assets. Use a new version for corrections.
