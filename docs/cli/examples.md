# CLI examples

These discovery commands work offline:

```sh
amocli leads list --help
amocli leads create --help --json
```

## Check the connection

Run `amocli status` to see the local version and runtime. Run `amocli doctor` to check configuration. Neither contacts amoCRM. The following commands read live account data:

```sh
amocli doctor --live
amocli account get
```

## Find a deal

amoCRM calls deals “leads” in the API. Search by name and check the ID before opening a record. Replace `123` with the ID you found.

```sh
amocli leads search "Acme"
amocli leads get 123
amocli leads show 123
```

Use `get` for the record itself. Use `show` to include contacts, tasks and notes. Check for incomplete sections before concluding that a deal has no related records.

## Look up a stage or owner

```sh
amocli pipelines list
amocli statuses list 456
amocli users list
```

Replace `456` with the deal’s `pipeline_id`. Match its `status_id` within that pipeline. To check a specific stage or limit the list to deals in that stage:

```sh
amocli statuses get 456 789
amocli leads list --pipeline 456 --status 789 --limit 5
```

## Review a write

The following is a dry run: it validates the complete JSON arguments and does not send the write. It does not need `--confirm`.

```sh
amocli leads create --name "Example lead" --dry-run
```

For scripts, you can pass the same request as JSON:

```sh
printf '%s\n' '{"body":[{"name":"Example lead"}]}' | amocli leads create --stdin --dry-run
```

Check the `value` object in the successful response:

```json
{ "dryRun": true, "readsPerformed": false, "wouldDispatch": false }
```

Before a real write, choose the intended account and payload, inspect the dry-run result, and obtain authorization. Then invoke the same operation with the exact same payload and `--confirm` instead of `--dry-run`. That separate invocation sends a real request and can change CRM data. This guide deliberately omits a copy-and-run live write.

Keep the payload unchanged between review and execution. If it changes, dry-run and approve it again. A dry-run does not reserve account state or guarantee that a later request will succeed. If a write times out or has an unknown outcome, read back and reconcile it before considering a retry. See [errors](../reference/errors.md) and [security](../reference/security.md).
