# MCP over stdio

Stdio is the default transport. Your client starts `amocli-mcp` and communicates over its standard input and output; do not run it in a terminal and expect a prompt. HTTP-specific environment variables do not affect stdio.

1. Install the package and find the absolute executable path with `command -v amocli-mcp`. Use an absolute path accessible to the client process, including its Node.js runtime.
2. Set up the account and an owner-only token file as described in [authentication](../authentication.md).
3. Configure the client's server environment with `AMOCRM_ACCOUNT_ID`, `AMOCRM_SUBDOMAIN` and the absolute `AMOCRM_TOKEN_FILE` path. Set only one credential source; ensure the client does not inherit a conflicting `AMOCRM_TOKEN`. You may use `AMOCRM_BASE_URL` instead of the subdomain as described in the authentication guide.
4. Follow a client example for [OpenCode](clients/opencode.md), [Claude Desktop](clients/claude-desktop.md) or [Cursor](clients/cursor.md), then [verify](README.md#verify-in-two-stages).

Replace the example executable, account ID, subdomain and token file paths with your own. JSON does not perform shell expansion: use full paths, not `~` or `$HOME`. Desktop apps may not inherit the environment or `PATH` from your terminal. Never paste the API token into the client configuration.

For multiple accounts, add a separately named server entry for each account with its own account ID, subdomain and credential file. Check the selected server before any CRM read or write. Server names are labels, not account authorization.
