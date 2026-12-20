# Cursor

Complete [stdio setup](../stdio.md). Merge this example into the project `.cursor/mcp.json` or global `~/.cursor/mcp.json`, preserving other entries. Replace the executable and token paths with absolute paths and use your account ID and subdomain.

```json
{
  "mcpServers": {
    "amocli": {
      "type": "stdio",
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

Use separate named entries with separate account bindings for additional accounts. Ensure the client process does not inherit a conflicting credential variable. Check the server in Cursor's MCP settings, then [verify discovery and account access](../README.md#verify-in-two-stages).

See [Cursor MCP documentation](https://cursor.com/docs/context/mcp) for configuration locations and interpolation. For HTTP, use [stdio](../stdio.md) unless your client explicitly supports the required `2026-07-28` revision and secure bearer headers; see [HTTP requirements](../http.md).
