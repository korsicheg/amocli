# MCP over Streamable HTTP

Use `amocli-mcp --transport http` to share one local server across clients using the same amoCRM account. Start a separate process for each account with its own API credential, port and HTTP bearer token. Stdio remains the default and ignores `AMOCRM_MCP_HTTP_*` variables.

## Start a server

First configure the [account and API credential](../authentication.md). Generate a separate HTTP token in a private directory. This command uses noclobber: if the file exists, it fails rather than overwriting a token in use. Choose a new filename if needed.

```sh
mkdir -p -m 700 "$HOME/.config/amocli"
( umask 077; set -C; openssl rand -hex 32 > "$HOME/.config/amocli/mcp-http-token" )
```

Check that the directory is owner-controlled and the new file is a regular file owned by you with permissions `0600`. If generation failed, stop and inspect the file before proceeding. Do not display its contents. Then start the server with the account environment configured and no conflicting `AMOCRM_MCP_HTTP_TOKEN`:

```sh
AMOCRM_MCP_HTTP_TOKEN_FILE="$HOME/.config/amocli/mcp-http-token" \
  amocli-mcp --transport http --host 127.0.0.1 --port 8768
```

The URL is `http://127.0.0.1:8768/mcp`. You can omit `--host` and `--port` for those defaults. `AMOCRM_MCP_HTTP_HOST` and `AMOCRM_MCP_HTTP_PORT` override the defaults; flags take precedence. Supported bind hosts are `127.0.0.1`, `::1` and `localhost`.

## Connect a client

The client must support MCP revision `2026-07-28` Streamable HTTP; generic HTTP or legacy MCP support alone is not enough. Configure the endpoint and `Authorization: Bearer <token>` using the client's secret mechanism. Use the separate HTTP token, not the amoCRM API token. Do not put either token in shared configuration or chat. See the [OpenCode example](clients/opencode.md#http) and [verification steps](README.md#verify-in-two-stages).

This revision carries protocol and client metadata on each request. Both transports expose the same tool catalog.

## Credentials and limits

- Configure exactly one of `AMOCRM_MCP_HTTP_TOKEN_FILE` or `AMOCRM_MCP_HTTP_TOKEN`. The server does not accept a token as a command-line argument.
- The file path must be absolute. Use a regular file owned by the current user with permissions exactly `0600`. The token file itself must not be a symlink. The file may contain one token and must be at most 8 KiB. Restart the server after rotating its HTTP token.
- The server checks the endpoint, `Host`, `Origin` and bearer header before reading the request body. It returns `401` with a bearer challenge for missing or incorrect credentials on valid requests to the endpoint.
- The HTTP request body limit is 1 MiB. The limit on tool arguments is 64 KiB, separate from the HTTP envelope.

Send `SIGTERM` or `SIGINT` to stop the server. It stops accepting connections and gives in-flight requests about three seconds to finish. A disconnect cancels the request; it does not establish whether an upstream write completed. Follow the [error reconciliation guidance](../reference/errors.md) before retrying.
