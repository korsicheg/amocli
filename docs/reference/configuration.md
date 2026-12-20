# Configuration

Set these variables in the process that runs `amocli` or `amocli-mcp`. If you start a client from the desktop, check its server environment: it may lack the variables you exported in a terminal. See [Authentication](../authentication.md) for setup.

## Account

| Variable            | What to set                                                                                                                                                            |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AMOCRM_ACCOUNT_ID` | Required. The numeric ID of the amoCRM account.                                                                                                                        |
| `AMOCRM_SUBDOMAIN`  | The `example` part of `https://example.amocrm.ru/`.                                                                                                                    |
| `AMOCRM_BASE_URL`   | Alternative to the subdomain. Use the exact HTTPS origin without a port, path, query, credentials or fragment. If you supply both, they must identify the same origin. |
| `AMOCRM_TOKEN_FILE` | Absolute path to a regular file you own. Set mode `0600`. The file must contain one token, fit within 8 KiB and have no symlink at the final component.                |
| `AMOCRM_TOKEN`      | Alternative to the file. Inject the value through your secret manager.                                                                                                 |

Choose one token source. An empty variable still counts as set. Use `unset AMOCRM_TOKEN` when switching to a token file in Bash or Zsh.

## Local files

| Variable                          | What to set                                                                                                                       |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `AMOCRM_STATE_DIR`                | Absolute path for local state and account locks. Defaults to `$HOME/.local/state/amocli`. Choose a private directory you control. |
| `AMOCRM_FILES_ALLOWED_LOCAL_ROOT` | Absolute path to a private directory for Files transfers. Omit it if you do not transfer local files.                             |

To prepare a directory for transfers:

```sh
export AMOCRM_FILES_ALLOWED_LOCAL_ROOT="$HOME/Documents/amocli-upload-root"
mkdir -p -m 700 "$AMOCRM_FILES_ALLOWED_LOCAL_ROOT"
```

Check permissions on an existing directory: `mkdir -p` leaves them unchanged. Use paths inside this directory for transfers. The client obtains the Files host from the account’s `drive_url`.

For `--input`, choose a regular JSON file you own and can read. Avoid symlinks in any part of the path. The input limit is 1 MiB. You can also pipe JSON via `--stdin` or `--input -`.

## MCP over HTTP

For [HTTP setup](../mcp/http.md), choose one of `AMOCRM_MCP_HTTP_TOKEN_FILE` and `AMOCRM_MCP_HTTP_TOKEN`. Use a separate secret for the local client connection. The same file rules apply. `AMOCRM_MCP_HTTP_HOST` defaults to `127.0.0.1` and `AMOCRM_MCP_HTTP_PORT` to `8768`. The `--host` and `--port` flags take precedence. Stdio ignores these HTTP settings.
