# Changelog

## 0.3.3

- User lists and individual user lookups now accept `rights.group_id: 0`. Previously, one user with this value could cause the entire response to fail validation.

## 0.3.2

- `amocli pipelines list` now preserves nested stage objects in JSON. For large responses, the CLI marks shortened records with `__truncated` to stay within the 64 KiB output limit.
- The bundled agent skill now checks a deal’s stage by pipeline and stage ID when the list is incomplete. If the stage returns HTTP 404, the agent reports the unavailable stage and keeps its ID.
- Contributors can run [read-only account checks](https://github.com/mxl/amocli/blob/v0.3.2/docs/live-readonly.md) and [offline skill scenarios](https://github.com/mxl/amocli/blob/v0.3.2/docs/skill-evals.md). Release checks compare the archive with a clean build before publishing to npm through GitHub Actions.

## 0.3.1

- The npm package now includes the [amocli agent skill](https://github.com/mxl/amocli/blob/v0.3.1/skills/amocli/SKILL.md). It uses JSON help to discover commands, checks planned writes with `--dry-run` and verifies changes by reading records back.
- To enable the skill after a global npm install, copy `$(npm root -g)/@mxl/amocli/skills/amocli` into your agent’s skills directory.

## 0.3.0

- Use resource commands for all 160 callable operations, including customers, transactions, files, webhooks and roles.
- Explore commands offline with `amocli --help --json`. Add `--help --json` to a resource or action to inspect its inputs, examples and confirmation requirements.
- Pass complete arguments through `--input` or `--stdin` without repeating record IDs on the command line.
- Help and shell completions now focus on resource commands. Existing `operations`, `ops`, `schema` and `call` invocations still work. See the [migration guide](https://github.com/mxl/amocli/blob/v0.3.0/docs/cli-migration.md).

## 0.2.0

- Use resource commands for deals, contacts, companies, tasks and account data. Existing scripts can keep using canonical operation IDs.
- Find operations with `amocli ops list --family leads`, inspect inputs with `amocli schema leads.update --example` and get help for individual commands.
- View a deal’s contacts, tasks and notes with `amocli leads show <id>`. Preview stage and owner changes before writing.
- Select fields, print tables or plain text, and fetch multiple pages with `--all` and `--max-items`.
- Generate shell completions for Bash, Zsh and Fish.

## 0.1.0

- CLI for discovering and calling registered amoCRM API operations.
- MCP server with stdio and authenticated loopback Streamable HTTP transports.
- Dry-run validation and explicit confirmation for writes.
