# Getting started

Choose how you want to use amocli:

- **AI agent:** Install the [agent skill](agents/skill.md) and ask your agent to help with setup.
- **Command line:** Follow the [command-line quick start](../README.md#command-line) to install and configure the CLI yourself.
- **MCP server:** Follow the [MCP guide](mcp/README.md) to connect an MCP client.

## Command-line setup

The command-line quick start explains how to obtain a token and account ID and configure your shell. The setup uses a token file and does not place the token in shell history. Exports apply to the current shell and child processes; set them again in a new shell or add the non-secret values and token-file path to your shell startup file.

Explore the CLI without credentials or network access:

```sh
amocli --help
amocli leads --help
amocli leads create --help --json
amocli doctor
```

`amocli doctor` checks local configuration without an API request. `amocli doctor --live` also sends a read-only account GET. Once configured, `amocli account get` and `amocli leads list --limit 10` read data from the configured account. Check the account before proceeding with any changes.

For writes, use `--dry-run` without `--confirm`, inspect the result, and obtain approval. Run a separate `--confirm` invocation with the same payload only after approval. See [examples](cli/examples.md), [authentication](authentication.md), and [troubleshooting](troubleshooting.md).
