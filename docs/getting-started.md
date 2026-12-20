# Getting started

Follow the [quick start](../README.md#quick-start) to install, obtain a token and account ID, and configure your shell. The setup uses a token file and does not place the token in shell history. Exports apply to the current shell and child processes; set them again in a new shell or add the non-secret values and token-file path to your shell startup file.

Explore the CLI without credentials or network access:

```sh
amocli --help
amocli leads --help
amocli leads create --help --json
amocli doctor
```

`amocli doctor` checks local configuration without an API request. `amocli doctor --live` also sends a read-only account GET. Once configured, `amocli account get` and `amocli leads list --limit 10` read data from the configured account. Check the account before proceeding with any changes.

For writes, use `--dry-run` without `--confirm`, inspect the result, and obtain approval. Run a separate `--confirm` invocation with the same payload only after approval. See [examples](cli/examples.md), [authentication](authentication.md), and [troubleshooting](troubleshooting.md).

For other interfaces, see [MCP](mcp/README.md) and the [agent skill](agents/skill.md).
