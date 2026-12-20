# OpenCode

Install and configure the account as described in [stdio setup](../stdio.md). Add this entry to `opencode.jsonc` or the global `~/.config/opencode/opencode.jsonc`, preserving existing configuration. Replace all example values with your own absolute paths and account binding.

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "amocli": {
        "type": "local",
        "command": ["/absolute/path/to/amocli-mcp"],
        "environment": {
          "AMOCRM_ACCOUNT_ID": "12345678",
          "AMOCRM_SUBDOMAIN": "example",
          "AMOCRM_TOKEN_FILE": "/absolute/path/to/account-token",
        },
      },
    },
  },
}
```

Use another named server entry and separate binding for each account. OpenCode inherits its service environment; remove conflicting credential variables there. Check `opencode mcp list` or `/mcps`, then follow [verification](../README.md#verify-in-two-stages). OpenCode V2 exposes tools through Code Mode by default. Configuration changes reload automatically.

## HTTP

Start the [HTTP server](../http.md) first. Make the separate HTTP token available as `AMOCLI_MCP_HTTP_BEARER` in the OpenCode service environment, using your secret manager. Do not paste it into the config. Add:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "amocli-http": {
        "type": "remote",
        "url": "http://127.0.0.1:8768/mcp",
        "protocol": "2026-07-28",
        "oauth": false,
        "headers": { "Authorization": "Bearer {env:AMOCLI_MCP_HTTP_BEARER}" },
      },
    },
  },
}
```

The service must see the environment variable; exporting it in a later shell does not necessarily change an already running service. Check connection status without displaying the token. [OpenCode MCP documentation](https://opencode.ai/docs/mcp-servers) describes configuration and environment substitution.
