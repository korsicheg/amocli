# Changelog

## 0.6.0

- Set the request rate for `amocli` and `amocli-mcp` with `AMOCRM_MAX_REQUESTS_PER_SECOND`, including CRM and Files requests. Values must be above 0 and below 7; the default stays at 6. Invalid values stop the command before dispatch, and `amocli doctor` reports the variable name.

## 0.5.0

- The bundled amocli skill now guides agents through checking prerequisites, installing `@mxl/amocli` globally with permission, verifying the installation, configuring an account securely and updating the CLI when needed. It resumes the original task after setup.
- Skill prompts, examples, file permission labels and evaluation fixtures are now in English. The skill continues to reply in the user's language.

## 0.4.0

- Remove legacy `ops`, `operations`, `schema` and `call` commands, global `--status` and `--human`, duplicate API aliases, Salesbot v2 and `AMOCRM_ACCESS_TOKEN`. Use resource commands, JSON help and `AMOCRM_TOKEN` or `AMOCRM_TOKEN_FILE`. CRM and MCP HTTP token files require exact `0600` permissions and a maximum size of 8 KiB.
- Add `amocli doctor` for offline configuration checks and `amocli doctor --live` for a read-only account ID check. Default CLI live commands report actionable configuration errors before dispatch.
- Validate writes with `--dry-run` alone; it does not require `--confirm`, read credentials or dispatch. Real writes still require explicit confirmation.
- Add a quick start, [authentication guide](https://github.com/mxl/amocli/blob/main/docs/authentication.md), [CLI examples](https://github.com/mxl/amocli/blob/main/docs/cli/examples.md), [MCP client setup](https://github.com/mxl/amocli/blob/main/docs/mcp/README.md), [troubleshooting](https://github.com/mxl/amocli/blob/main/docs/troubleshooting.md) and a generated [command reference](https://github.com/mxl/amocli/blob/main/docs/reference/commands.md).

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
- Help and shell completions focus on resource commands.

## 0.2.0

- Use resource commands for deals, contacts, companies, tasks and account data.
- Discover commands and inspect their inputs with JSON help.
- View a deal’s contacts, tasks and notes with `amocli leads show <id>`. Preview stage and owner changes before writing.
- Select fields, print tables or plain text, and fetch multiple pages with `--all` and `--max-items`.
- Generate shell completions for Bash, Zsh and Fish.

## 0.1.0

- CLI for discovering and calling registered amoCRM API operations.
- MCP server with stdio and authenticated loopback Streamable HTTP transports.
- Dry-run validation and explicit confirmation for writes.
