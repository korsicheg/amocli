# Output and pagination

The CLI returns JSON by default. Check `outcome` before reading `value`. Use `--fields` to select columns on supported commands. These examples read live records:

```sh
amocli leads list --limit 5 --fields id,name --table
amocli leads list --limit 5 --fields id,name --plain
```

`--table` includes a header. `--plain` omits it. Both use tabs. Example table with synthetic data:

```text
id      name
101     Acme renewal
102     Studio subscription
```

## Request another page

```sh
amocli leads list --page 2 --limit 10
amocli leads list --all --max-items 50
```

Use `--page` for a particular page or `--all` to start at page one. Limit the total with `--max-items`. The CLI stops after 100 pages and limits output to 64 KiB. Check for `partial`, `__truncated` or `[TRUNCATED]` before reporting a total. Use a narrower filter or a smaller page if the response is too large.

Treat an error envelope as a failed operation, not as an empty result. Check the error code and retryability before acting. A timeout or unknown outcome after a write does not prove that the write failed; reconcile it with a safe read before retrying. Partial batch results require item-by-item reconciliation.

Output can contain CRM data. Redact personal data, tokens, and sensitive account information before sharing logs. See the [errors reference](../reference/errors.md) and [security reference](../reference/security.md).
