# Contributing

Use the Node.js version in `.nvmrc` and the pnpm version in `package.json`. From a checkout, run:

```sh
pnpm install --frozen-lockfile
pnpm check
```

The checks use synthetic data and do not require amoCRM credentials. To run the built commands from source, use `node dist/cli/main.js` and `node dist/mcp/main.js` after `pnpm build`.

## Verification and releases

See [Testing](docs/development/testing.md) for local and CI checks, including [skill scenarios](docs/development/skill-evals.md). To check connected accounts with explicit permission, follow the [read-only smoke test guide](docs/development/live-readonly.md). For packaging and npm publication, see the [release guide](docs/development/release.md).

## Operation changes

Use the checked-in operation definitions and contract tests as a starting point. For a new operation, add a fixture without real CRM data, cite the upstream API reference for method and parameters, and test request validation and dispatch. Preserve the existing rules for account binding, allowed origins, credential audiences, and confirmation. Regenerate the operation catalog with `pnpm docs:operations` after changing the registry.

To regenerate the checked-in base registry, run `pnpm build` and `node scripts/generate/registry.mjs`. The generator uses the pinned Hexlet definition in `specs/upstream/` and checks its SHA-256. It does not need a sibling checkout. When updating that source, review the upstream revision, license, checksum, and generated diff together.

## Pull requests

Describe the user-visible change and the checks you ran. Do not include production tokens, account identifiers, API responses, logs, or local state. For a security issue, follow [SECURITY.md](SECURITY.md) instead of opening a public issue or pull request.
