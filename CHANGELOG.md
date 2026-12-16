# Changelog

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
