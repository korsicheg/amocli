# amocli agent skill

The package includes [`skills/amocli/SKILL.md`](../../skills/amocli/SKILL.md), an agent workflow for the CLI. It covers offline command discovery, scoped account reads, validated writes and reconciliation. It is separate from the [MCP server](../mcp/README.md); installing the skill does not configure MCP or authenticate an account.

After a global npm install, the skill source is `$(npm root -g)/@mxl/amocli/skills/amocli`. Copy that directory into the skills directory used by your agent, following the agent's installation instructions. Preserve `SKILL.md` and do not overwrite an existing skill without checking it first. The skill requires an installed `amocli` with JSON help. Live requests also require [account authentication](../authentication.md).

Check that the agent can discover the skill and run `amocli --help --json` without credentials. This checks installation and offline discovery, not account access or agent behaviour. For an authorized live read, confirm the account first and follow the skill's read workflow. See [error handling](../reference/errors.md) and [offline skill evaluations](../development/skill-evals.md).
