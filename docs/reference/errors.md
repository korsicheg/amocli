# Errors and recovery

For setup problems, run `amocli doctor` and see [Troubleshooting](../troubleshooting.md). For API calls, inspect `outcome`, `error.code` and `error.retryability`. In scripts, capture stdout, stderr and the exit code separately.

## CLI exit codes

| Code | Meaning                                                                           |
| ---- | --------------------------------------------------------------------------------- |
| 0    | Success. Check the result for shortened data or incomplete sections.              |
| 1    | Operation failed. Inspect the error and any per-item results.                     |
| 2    | Invalid command, arguments or input. Check `--help --json`.                       |
| 3    | Configuration problem. Check the environment of the process that ran the command. |
| 4    | Output exceeded the 64 KiB limit. For reads, narrow the request.                  |
| 70   | Internal error. Record a sanitized reproduction.                                  |
| 124  | Deadline expired.                                                                 |
| 130  | Interrupted with Ctrl+C.                                                          |

## API errors

| Code                           | What to do                                                                                                                             |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| `VALIDATION_ERROR`             | Check required fields, types and the shape of `body` against the command help.                                                         |
| `AUTHENTICATION_ERROR`         | Check the account and token source. Verify access with `amocli doctor --live`.                                                         |
| `POLICY_DENIED`                | Review the reason. For a write, check the target and approval before supplying confirmation.                                           |
| `FEATURE_UNAVAILABLE`          | Check account features and permissions. Files access can return 402 or 403. Customer segments and statuses depend on `customers_mode`. |
| `THROTTLED`                    | Wait before another request. Follow the retry guidance in the result.                                                                  |
| `UPSTREAM_FAILURE`             | Check the service status and the response details. Keep credentials and CRM data out of support reports.                               |
| `TIMEOUT` or `UNKNOWN_OUTCOME` | Check whether the change took effect before deciding whether to retry.                                                                 |
| `PARTIAL_BATCH`                | Match each item to its result. Check failed and unknown items separately. Do not replay the whole batch.                               |

## Interrupted writes

A timeout, disconnect or cancellation can occur after amoCRM receives a request. Save the operation ID and any safe correlation details. Read the affected record by ID and compare it with the intended change. For a create, look for a unique identifier from the original request. If you cannot establish what happened, stop and ask the account owner to investigate. Repeating the request could create a duplicate.
