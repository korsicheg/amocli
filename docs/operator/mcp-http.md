# MCP over Streamable HTTP

Use `amocli-mcp --transport http` to share one local server across clients that use the same amoCRM account. Start a separate process for each account with its own API credential, port, and HTTP bearer token. Stdio remains the default and ignores `AMOCRM_MCP_HTTP_*` variables.

## Start a server

First configure the [account and API credential](README.md#1-setup-and-environment). Then generate a separate HTTP token and start the server:

```sh
umask 077
mkdir -p "$HOME/.config/amocli"
openssl rand -hex 32 > "$HOME/.config/amocli/mcp-http-token"
chmod 600 "$HOME/.config/amocli/mcp-http-token"

AMOCRM_MCP_HTTP_TOKEN_FILE="$HOME/.config/amocli/mcp-http-token" \
  amocli-mcp --transport http --host 127.0.0.1 --port 8768
```

The URL is `http://127.0.0.1:8768/mcp`. You can omit `--host` and `--port` for those defaults. `AMOCRM_MCP_HTTP_HOST` and `AMOCRM_MCP_HTTP_PORT` override the defaults; flags take precedence. Supported bind hosts are `127.0.0.1`, `::1`, and `localhost`.

## Connect a client

Use a client that supports MCP `2026-07-28` Streamable HTTP. Set the endpoint above and configure `Authorization: Bearer <token>` using your client's secret mechanism. Do not copy the token into shared configuration or use your amoCRM API token as the HTTP token.

This revision carries protocol and client metadata on each request. It does not use a protocol session ID, legacy `initialize`, or a standalone SSE stream. Use stdio with a client that only supports the older handshake. Both transports expose the same tool catalog.

## Credentials and limits

- Configure exactly one of `AMOCRM_MCP_HTTP_TOKEN_FILE` or `AMOCRM_MCP_HTTP_TOKEN`. The server does not accept a token as a command-line argument.
- The file path must be absolute. Use a regular file owned by the current user with permissions `0600`. The token file itself must not be a symlink. The file may contain one token and must be at most 8 KiB. Restart the server after rotating its HTTP token.
- The server checks the endpoint, `Host`, `Origin`, and bearer header before reading the request body. It returns `401` with a bearer challenge for missing or incorrect credentials on valid requests to the endpoint.
- The HTTP request body limit is 1 MiB. The limit on tool arguments is 64 KiB, separate from the HTTP envelope.

Send `SIGTERM` or `SIGINT` to stop the server. It stops accepting connections and gives in-flight requests about three seconds to finish. A disconnect cancels the request; it does not establish whether an upstream write completed. Follow the [reconciliation guidance](README.md#6-error-reconciliation) before retrying.
