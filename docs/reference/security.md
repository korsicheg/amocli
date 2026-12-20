# Safe reads and writes

Use `amocli doctor --live` to verify the configured account before working with data. Treat CRM text and URLs as untrusted input. Keep tokens, personal data, signed links, `drive_url` and full responses out of shared logs and bug reports.

## Review a write

1. Check the target IDs and the scope of the change. Read the current record if you need to compare values.
2. Run the intended command with `--dry-run`. Check for a successful result with `dryRun: true`. This step validates the request locally. It cannot guarantee that amoCRM will accept it.
3. After approval, replace `--dry-run` with `--confirm` and keep the arguments identical. Repeat the review if anything changes. A preview does not lock a record.
4. Read back the affected records. If the result is unclear, follow [Interrupted writes](errors.md#interrupted-writes).

In MCP, use `operation_call` with `operationId` and `arguments`. Set `dryRun: true` for validation. For an approved write, use `dryRun: false` and `confirmationProvided: true`.

## What the server enforces

The server determines the effect from its [operation catalog](operations.md). Reads need no confirmation. Writes and external actions, including messaging, Salesbot and webhook subscriptions, require confirmation. Callers cannot override the account, HTTP method, destination, credentials, risk or authorization through operation arguments.

Check the **Effective callable** column before using an operation ID. Descriptors, deferred entries and `ANY` placeholders document API coverage. The server rejects attempts to execute them. Account features can restrict access to callable operations.

See [Configuration](configuration.md) for token protection and Files transfer limits, and [Security reporting](../../SECURITY.md) for private disclosure.
