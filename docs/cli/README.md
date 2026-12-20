# CLI guide

Use `amocli --help`, `amocli leads --help`, or `amocli leads create --help --json` to discover commands and input shapes without an API request. The [command reference](../reference/commands.md) and [operation index](../reference/operations.md) describe the available surface; discovery does not guarantee that an account has access to a feature.

`amocli doctor` checks local configuration offline. `amocli doctor --live` makes a read-only account GET. [Getting started](../getting-started.md) covers installation and credentials.

Commands accept options or a complete JSON arguments object via `--stdin`, `--input -`, or `--input <file>`. Do not combine complete input with argument flags or combine file input with stdin. JSON bodies belong under `body`; path and query arguments remain top-level. Inspect command help for the schema. `--input` reads JSON arguments, not upload file contents. The input file must be a current-user-owned, owner-readable regular file; no path component may be a symlink. See [troubleshooting](../troubleshooting.md).

Use `--dry-run` alone to validate a write without sending it. After approval, execute a separate command with `--confirm` and the same payload. See [examples](examples.md), [output](output.md), and [shell completion](completion.md).
