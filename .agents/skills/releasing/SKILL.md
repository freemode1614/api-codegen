---
name: releasing
description: Use when preparing to release a new version - releasing npm packages, creating GitHub releases, or publishing changes
---

# Releasing

## Overview

This project uses **changeset** with **GitHub Actions** for automated releases. Tag pushes trigger the release workflow which builds, creates GitHub release with CHANGELOG, and publishes to npm.

## When to Use

- About to publish a new version
- Need to update CHANGELOG
- Creating a GitHub release
- Publishing to npm

## Release Flow

```
1. Ensure changes are committed
2. Create changeset file (describes what changed + bump type)
3. Run changeset version locally (updates version in package.json + CHANGELOG.md)
4. Commit version changes
5. Push to main
6. Create and push release tag
7. GitHub Actions automatically: build → release → publish
```

## Step-by-Step

### 1. Check Status

```bash
git status
# All changes should be committed before release
```

### 2. Create Changeset

```bash
pnpm changeset add
```

When prompted:
- **Select package**: `@moccona/apicodegen`
- **Select bump type**:
  - `patch` - Bug fixes
  - `minor` - New features (backwards compatible)
  - `major` - Breaking changes
- **Write description**: Brief summary of changes

### 3. Update Version Locally

```bash
pnpm changeset version
```

This will:
- Update `package.json` version
- Update `CHANGELOG.md`

### 4. Commit Version Changes

```bash
git add .
git commit -m "chore: bump version"
```

### 5. Push

```bash
git push origin main
```

### 6. Create Release Tag

```bash
git tag v0.0.4        # Replace with your version (should match package.json)
git push origin v0.0.4
```

### 7. Verify Release

Check GitHub Actions tab for release workflow run. On success:
- GitHub release created with CHANGELOG
- Package published to npm

## Version Bump Guide

| Type | When to Use | Example |
|------|-------------|---------|
| `patch` | Bug fixes | `v0.0.3` → `v0.0.4` |
| `minor` | New features | `v0.0.4` → `v0.1.0` |
| `major` | Breaking changes | `v0.1.0` → `v1.0.0` |

## Skip Release

To push to main without triggering release:

```bash
git commit -m "chore: skip release"
git push
```

The workflow checks for "skip release" in commit message.

## Staged npm publishing

This package uses npm trusted publishing. The npm configuration may require
staged publishing, which means a tag push uploads the tarball into a *staged*
state instead of making it public immediately. The release workflow then exits
with:

```
E409 Cannot publish over previously staged version "1.0.0"
```

Treat that as "waiting for maintainer approval", not as a reason to bump the
version or rebuild. A maintainer with 2FA must approve the exact stage:

```bash
npm login
npm stage list @moccona/apicodegen --json   # match packageName + version
npm stage view <stage-id> --json            # check the tarball/shasum
npm stage approve <stage-id>                # prompts for 2FA
```

The npmjs.com package page → **Staged Packages** tab does the same with 2FA.

After approval, verify `npm view @moccona/apicodegen@<version> version`, then
rerun only the failed job:

```bash
gh run rerun <run-id> --failed
```

The publish step sees the version on the registry and skips the upload; the
next step creates the GitHub Release. Do not re-run all jobs or push a new tag.

## Unattended releases (optional)

To let a tag push publish without a 2FA approval, the npm trusted publisher for
`@moccona/apicodegen` must allow **`npm publish`**. npm configurations created
after 2026-09-03 default to **stage-only**, which is why the first 1.0.0 run
staged and needed approval.

Existing trusted-publisher connections cannot be edited. If direct publishing is
wanted:

1. On npmjs.com → package → **Settings → Trusted publishing**, delete the
   GitHub Actions connection and recreate it with **Allow `npm publish`**
   checked (keep `npm stage publish` if you want a fallback).
2. Complete a successful publish within **2 days**; a new connection expires if
   its first publish does not validate it.
3. Do this right before a release, not weeks ahead.

If stage-only is preferred, keep it: the workflow still works, but the tag run
fails with E409 until a maintainer approves the staged version and reruns the
failed job.

## Troubleshooting

**Release didn't trigger?**
- Verify tag format: `v*` (e.g., `v0.0.4`)
- Check GitHub Actions logs
- Ensure `package.json` version matches the tag

**npm publish failed?**
- `E409 Cannot publish over previously staged version` → see
  [Staged npm publishing](#staged-npm-publishing).
- There is no `NPM_TOKEN` in the workflow; it uses OIDC trusted publishing.
- If `npm stage list` shows no matching stage, check
  [npm/cli#9889](https://github.com/npm/cli/issues/9889) before changing
  anything.

**Version mismatch?**
- Run `pnpm changeset version` locally before tagging
- The `package.json` version must match the git tag version
- If tag already exists with wrong version:
  ```bash
  git tag -d v0.0.4 && git tag v0.0.4 && git push origin v0.0.4 --force
  ```

## Quick Reference

| Command | Purpose |
|---------|---------|
| `pnpm changeset add` | Create changeset |
| `pnpm changeset version` | Update version in package.json + CHANGELOG.md (run locally before tagging) |
| `pnpm changeset publish` | Release (runs in CI after tag push) |

## Required Setup (One-time)

In GitHub repo → Settings → Secrets and variables → Actions:
- Add `NPM_TOKEN` with npm access token
