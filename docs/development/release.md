# Publish an npm release

The `Publish npm package` workflow publishes `@mxl/amocli` to the public npm registry through GitHub OIDC trusted publishing. It never uses an npm token. Configure the package trusted publisher for owner `mxl`, repository `amocli`, workflow filename `publish.yml`, and GitHub environment `npm`, with publish permission. Configure that environment to allow `v*` tags and `main` for manual recovery; protect `main`, release tags, and environment access. A GitHub-hosted runner and npm 11.5.1 or later are required. The package must already exist and the npm account needs permission to configure its publisher. Confirm the trusted-publishing configuration and disable token-based publishing if appropriate for the account.

## Release

1. Merge the reviewed release commit into `main`, including the version in `package.json`. Run the full release checks. Update any version-specific package tests as part of the release.
2. From a clean checkout of that commit, install locked dependencies, clean and build, then run `npm pack --ignore-scripts`. Attach the resulting `mxl-amocli-VERSION.tgz` to a non-draft, non-prerelease GitHub release tagged `vVERSION` on that commit. Publish the release only after attaching the asset. Do not edit the tag or asset after publication.
3. The workflow checks the tag points to a commit on `main`, runs release tests without OIDC privileges, builds again, and compares every archive member and its bytes to the attached tarball. It checks allowed paths and common secret patterns, including the bundled skill. The publish job downloads that exact verified tarball, checks its SHA-256, and publishes it using OIDC. It checks the registry's `latest` and hashes the registry tarball against the release asset after bounded propagation retries. Pattern scanning is not a guarantee that every secret is detectable; review release contents before publishing.

Only stable `vMAJOR.MINOR.PATCH` releases are supported. A candidate must exceed every already published version, including prerelease base versions; a pre-existing identical version is accepted only if it is already `latest` and its registry tarball matches. Older releases, mismatched artifacts, missing registry metadata, and registry errors fail closed. npm itself enforces version immutability. GitHub serializes running publications, but its concurrency queue may replace an older pending run; inspect skipped runs and recover manually where safe.

## Recovery

After investigating a failed run, dispatch this workflow **from `main`**, providing the exact existing published release tag. The same main ancestry, clean-build, asset and registry checks apply. If the identical version is already `latest`, recovery verifies it without republishing. If publication succeeded but registry verification has not propagated, retry later; never create or change an asset to force a match. If `latest` moved forward, do not replay an old release. Fix forward with a new version instead. A failed or timed-out publish can have succeeded remotely, so inspect the registry and workflow log before recovery.

Offline verifier tests: `node --test scripts/release/*.test.mjs`. These do not contact GitHub or npm and do not publish.
