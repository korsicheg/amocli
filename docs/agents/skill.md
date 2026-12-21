# amocli agent skill

The [`amocli` skill](../../skills/amocli/SKILL.md) gives an AI agent a workflow for installing and configuring the CLI, discovering commands, reading account data and making changes. It is separate from the [MCP server](../mcp/README.md). Installing the skill does not install the CLI, configure MCP or authenticate an account.

## Install the skill

With Node.js and npm available, run the interactive installer in your project directory:

```sh
npx skills add mxl/amocli
```

Select the `amocli` skill, your agent and the project scope when prompted. For use across projects, select global scope or pass `-g`:

```sh
npx skills add mxl/amocli -g
```

You can select a specific agent, such as OpenCode, Claude Code or Codex:

```sh
npx skills add mxl/amocli --skill amocli -a opencode
npx skills add mxl/amocli --skill amocli -a claude-code
npx skills add mxl/amocli --skill amocli -a codex
```

Add `-g` to any of these commands for global scope. See the [skills CLI reference](https://github.com/vercel-labs/skills/blob/main/docs/commands.md) and its [supported agents](https://github.com/vercel-labs/skills/blob/main/docs/agents.md) for more options.

## First run

Start your agent in the project where you installed the skill, or use a global installation. Ask it:

> Help me configure amocli for my amoCRM account. Do not read or change any records yet.

The agent can answer questions that do not need the CLI without installing it. When it needs the CLI, it checks the installed version and JSON help. If the CLI is missing, it checks Node.js and npm, offers the official global installation and asks permission unless you requested installation. It verifies the installation before continuing.

For account access, the agent checks configuration and helps you supply missing details. Keep credentials out of chat and use a private token file as described in the [authentication guide](../authentication.md). The agent asks before persisting configuration. Before an authorized live request, it verifies the connection and confirms the account identity.

To check offline discovery, ask the agent to run `amocli --help --json`. A successful result does not verify account access or guarantee agent behaviour. For a live read, authorize account access and confirm the account first.

## Example requests

- “Explain how to list leads with amocli. Do not access my account.”
- “List up to five leads in my account, showing only their IDs and names.”
- “Find the deal named Example and show its current stage. Ask me if more than one matches.”
- “Prepare a change to the owner of deal 123, but do not apply it.”

The skill directs the agent to validate writes before dispatch and reconcile uncertain outcomes. For bulk, destructive or ambiguous changes, it asks for approval of the exact scope. See [error handling](../reference/errors.md) and [offline skill evaluations](../development/skill-evals.md).

## Update or remove

From the project directory, check for updates and update the project skill:

```sh
npx skills check
npx skills update amocli -p
```

For a global installation, use `npx skills update amocli -g`. Updating the skill is separate from updating the CLI; ask your agent to update amocli when you want a CLI update.

To remove the skill, run `npx skills remove amocli` for the project or `npx skills remove amocli -g` for the global installation. Removing the skill does not uninstall the CLI or remove account configuration.
