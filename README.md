# amocli

Use the amoCRM API from a terminal or an MCP client. `amocli` is an independent, unofficial project maintained by [mxl](https://github.com/mxl).

## Install

Use Node.js 24.21 or newer in the 24.x line, or Node.js 26.x. Install the CLI and MCP server with:

```sh
npm install -g @mxl/amocli
```

See [Contributing](CONTRIBUTING.md) to build from source or [shell completion](docs/cli-completion.md) to enable suggestions.

## CLI

Explore commands without an account or API token:

```sh
amocli --help
amocli leads --help
amocli leads get --help
amocli customers --help --json
amocli leads update --help --json
```

For API requests, set `AMOCRM_ACCOUNT_ID` and `AMOCRM_SUBDOMAIN` and configure one credential source, preferably `AMOCRM_TOKEN_FILE`. See the [operator guide](docs/operator/README.md#1-setup-and-environment) for setup. Then read your account details:

```sh
amocli account get
```

Use `--dry-run` to validate a planned write without sending it. A write requires explicit confirmation. See the [operator guide](docs/operator/README.md) and [legacy migration reference](docs/cli-migration.md).

## Agent skill

The npm package includes the [amocli skill](skills/amocli/SKILL.md). It guides agents through command discovery, scoped lookups, dry runs and verification after writes. To enable it, copy the `skills/amocli` directory into your agent’s skills directory. After a global npm install, the source directory is `$(npm root -g)/@mxl/amocli/skills/amocli`.

## MCP

Set your client's local command to `amocli-mcp` for stdio. Configure the same account variables and credential source in the server's environment.

For clients that support MCP `2026-07-28`, run `amocli-mcp --transport http` and connect to `http://127.0.0.1:8768/mcp`. HTTP binds to loopback and requires a separate bearer token. See the [HTTP setup guide](docs/operator/mcp-http.md).

Both transports expose `status`, `operations_search`, `operations_describe`, and `operation_call`. Clients can discover operations before deciding whether to call them.

## Support and license

Use [GitHub Issues](https://github.com/mxl/amocli/issues) for bugs and feature requests. See [SECURITY.md](SECURITY.md) for reporting security issues. The project uses the [MIT License](LICENSE); see [third-party notices](THIRD_PARTY_NOTICES.md) for upstream attributions.
