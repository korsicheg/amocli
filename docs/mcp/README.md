# MCP integration

`amocli-mcp` exposes amoCRM operations to an MCP client. Install the package as described in the [quick start](../../README.md#quick-start), then choose a transport:

- [Stdio](stdio.md): the client starts a local server. Start here for one client.
- [Streamable HTTP](http.md): run a loopback server that compatible local clients can share.

Configure the account and API credential using the [authentication guide](../authentication.md). Each server process uses one account binding; use separate server entries and credentials for different accounts. Keep secrets out of configuration files, chat and logs.

Client setup: [OpenCode](clients/opencode.md), [Claude Desktop](clients/claude-desktop.md), [Cursor](clients/cursor.md).

## Verify in two stages

Connect the client and list its MCP tools. The server exposes `status`, `operations_search`, `operations_describe` and `operation_call`. Listing tools or searching and describing operations checks local discovery, not amoCRM authentication or API access.

To verify account access, first confirm the intended account and obtain permission for a read. Use `operations_search` for the account read, inspect its exact operation ID and arguments with `operations_describe`, then call `operation_call` with that ID and the described arguments. Check the returned outcome and account identity locally; share only the minimum needed. A successful discovery alone does not establish that the credential works.

Try asking your agent: “Check that this connection belongs to my account. Read the account ID and name only. Do not change any records.” Then try “List the five most recent leads, showing only their IDs and names.”

For failures, see [errors and recovery](../reference/errors.md). Check the result of an interrupted write before you retry it.
