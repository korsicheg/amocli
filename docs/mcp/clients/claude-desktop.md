# Claude Desktop

Complete [stdio setup](../stdio.md). In Claude Desktop, open Settings → Developer → Edit Config. Merge this example into `claude_desktop_config.json`, preserving other entries. Replace the executable and token paths with absolute paths and use your account ID and subdomain.

```json
{
  "mcpServers": {
    "amocli": {
      "command": "/absolute/path/to/amocli-mcp",
      "args": [],
      "env": {
        "AMOCRM_ACCOUNT_ID": "12345678",
        "AMOCRM_SUBDOMAIN": "example",
        "AMOCRM_TOKEN_FILE": "/absolute/path/to/account-token"
      }
    }
  }
}
```

On macOS the config is `~/Library/Application Support/Claude/claude_desktop_config.json`; on Windows it is `%APPDATA%\Claude\claude_desktop_config.json`. Use paths appropriate for the host. Quit and restart Claude Desktop to load the configuration. Add separate named entries with separate account bindings for additional accounts. Ensure the desktop process does not inherit a conflicting credential variable.

See the [official Claude Desktop quickstart](https://modelcontextprotocol.io/quickstart/user), then [verify discovery and account access](../README.md#verify-in-two-stages). For HTTP, use [stdio](../stdio.md) unless your client explicitly supports the required `2026-07-28` revision and secure bearer headers; see [HTTP requirements](../http.md).
