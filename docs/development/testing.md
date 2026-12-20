# Test a change

From a checkout, install the [development dependencies](../../CONTRIBUTING.md). Use synthetic data for routine checks.

| Command              | When to run it                                                                       |
| -------------------- | ------------------------------------------------------------------------------------ |
| `pnpm check:fast`    | During development. Runs static checks, builds the project and runs the test suites. |
| `pnpm check`         | Before opening a pull request. Adds CLI and MCP smoke tests.                         |
| `pnpm check:release` | Before a release. Also packs and installs the npm archive in isolation.              |
| `pnpm test:skill`    | To run the [offline skill scenarios](skill-evals.md).                                |

After changing command metadata, run `pnpm build` and `pnpm docs:operations`. Review the generated [CLI reference](../reference/commands.md) and [operation catalog](../reference/operations.md). Run `pnpm docs:operations:check` to check for drift.

`pnpm check` checks local links and runs shell examples from the quick start and CLI guides against synthetic responses. To run these checks alone after building, use `node --import ./scripts/network-guard.mjs --test scripts/docs/examples.test.mjs`.

The [read-only account checks](live-readonly.md) contact real accounts. Get permission for each account before running them. Keep private configuration outside the checkout.
