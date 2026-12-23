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

## Request rate

| Variable                         | What to set                                                                                   |
| -------------------------------- | --------------------------------------------------------------------------------------------- |
| `AMOCRM_MAX_REQUESTS_PER_SECOND` | Highest request rate for this machine: a number above 0 and below 7, such as `3`. Default: 6. |

amoCRM allows [7 requests per second per integration and 50 per account](https://www.amocrm.ru/developers/content/api/recommendations). All `amocli` and `amocli-mcp` processes that use the same account and state directory share one limit, but separate machines do not coordinate. Lower the value when several people work through the same integration.

## Change author

| Variable                | What to set                                                                                                     |
| ----------------------- | --------------------------------------------------------------------------------------------------------------- |
| `AMOCRM_AUTHOR_USER_ID` | Numeric ID of the amoCRM user to show as the author of changes. If it is not set, amoCRM shows the integration. |

`amocli account get` returns the ID of the token's user as `current_user_id`. `amocli` and `amocli-mcp` add the author when you create or change leads, contacts, companies, customers and tasks, when you add notes, calls and customer transactions, and when you link records. If your input already names an author, amocli keeps it.

amoCRM still shows the integration for other changes, such as deletions, removed links and account settings, and for contacts and companies that `leads create-complex` creates along with a lead.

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

## Windows

`amocli` and `amocli-mcp` run on Windows if you pass the token in `AMOCRM_TOKEN`. Token files, `--input` files and Files transfers do not work there, because amocli cannot check who else can read those files. Pass JSON through `--stdin` instead. amocli cannot check the permissions of the state directory either, so keep it inside your user profile, which is the default.

## MCP over HTTP

For [HTTP setup](../mcp/http.md), choose one of `AMOCRM_MCP_HTTP_TOKEN_FILE` and `AMOCRM_MCP_HTTP_TOKEN`. Use a separate secret for the local client connection. The same file rules apply. `AMOCRM_MCP_HTTP_HOST` defaults to `127.0.0.1` and `AMOCRM_MCP_HTTP_PORT` to `8768`. The `--host` and `--port` flags take precedence. Stdio ignores these HTTP settings.
