# Operator guide

## 1. Setup and environment

Install `amocli` as described in the [project README](../../README.md#install). Set the account ID and subdomain for API calls:

```sh
export AMOCRM_ACCOUNT_ID='12345678'
export AMOCRM_SUBDOMAIN='example'
```

Replace both values with those for your account. You can set `AMOCRM_BASE_URL` to the exact HTTPS origin `https://<subdomain>.amocrm.ru/` instead of `AMOCRM_SUBDOMAIN`; `AMOCRM_ACCOUNT_ID` remains required. If you set both the subdomain and base URL, they must refer to the same account. Do not include a port, path, query, fragment, or credentials in the URL.

Save your API token to a regular file owned by your user, with no group or world permissions. Set `AMOCRM_TOKEN_FILE` to that file's absolute path. Alternatively set `AMOCRM_TOKEN` or `AMOCRM_ACCESS_TOKEN` through your secret manager. Configure only one credential source.

Set `AMOCRM_STATE_DIR` to an absolute, owner-controlled directory if you need to override the default state location.

## 2. Discover operations

These commands do not call the API:

```sh
amocli operations list
amocli operations search customers
amocli operations describe '["amocrm","crm","GET","/api/v4/account"]'
amocli schema '["amocrm","crm","GET","/api/v4/account"]'
```

The [operation catalog](operations.md) lists availability, security classification, and whether an operation can be called. Descriptors and deferred operations can appear in the catalog without accepting calls.

In MCP, use `operations_search` and `operations_describe` to explore the catalog and `status` to check the local adapter. Run `amocli-mcp` for stdio or follow the [HTTP setup guide](mcp-http.md).

## 3. Calling an operation

The CLI accepts one executor arguments object. Put an HTTP body under `body`; path and query parameters remain top-level arguments:

```sh
printf '%s\n' '{}' | amocli call '["amocrm","crm","GET","/api/v4/account"]' --stdin
```

The equivalent MCP call is `operation_call` with `operationId` and an `arguments` object. `dryRun` and `confirmationProvided` are explicit input flags; credentials, host, method, auth, risk, effect, or caller authorization data are not accepted as call arguments.

The only valid CLI call controls are:

- `--stdin` or `--input <owner-controlled-file>`: supply JSON arguments.
- `--dry-run`: validate and authorize without dispatching upstream.
- `--confirm`: provide explicit confirmation required by the immutable server-side classification.
- `--human`: opt into human-readable output; deterministic JSON is the default.

## 4. Dry-run and server-side confirmation classification

The runtime derives confirmation requirements only from immutable canonical registry metadata. Caller-supplied effect, risk, external-effect, or authorization fields are not accepted and cannot change classification. Reads do not require confirmation. Every non-read effect, external effect, messaging operation, Salesbot family operation, and webhook subscribe/unsubscribe operation requires `confirmationProvided: true` or `--confirm`. Unknown effects remain unavailable.

Use two phases for every write:

```sh
printf '%s\n' '{"body":[{"name":"review-only"}]}' \
  | amocli call '["amocrm","crm","POST","/api/v4/leads"]' --stdin --dry-run

printf '%s\n' '{"body":[{"name":"approved-fixture"}]}' \
  | amocli call '["amocrm","crm","POST","/api/v4/leads"]' --stdin --confirm
```

The first command never dispatches. The second command is safe only after the canonical registry operation is available, its argument schema validates, and the immutable server-side classification is satisfied. `--confirm` is an explicit caller acknowledgement; it does not supply or override effect, risk, external-effect, account, host, or authorization data. Reads do not need `--confirm`.

`--dry-run` is required before an operator executes a destructive or otherwise high-risk workflow. Do not retry a write with an unknown outcome without reconciling its effect first.

## 5. Confirmation classification and Files root

There is no policy file or account-bound policy configuration. Confirmation classification is server-side and uses only canonical registry metadata. The executor separately enforces account binding, credential audience, canonical method/path/origin, argument schemas, availability, host confinement, rate limits, locks, retries, and audit redaction.

Files workflows have a second local trust boundary:

```sh
export AMOCRM_FILES_ALLOWED_LOCAL_ROOT="$HOME/Documents/amocli-upload-root"
mkdir -p -m 700 "$AMOCRM_FILES_ALLOWED_LOCAL_ROOT"
```

Uploads and other local-file workflows may use only this absolute, trusted root. A missing root gates the Files lifecycle runtime. It does not authorize arbitrary local paths. Files service requests use the account's discovered `drive_url` through the built-in origin/audience policy; an operator cannot override a host in call arguments.

## 6. Error reconciliation

Treat the normalized result envelope as authoritative. Important outcomes include:

- `POLICY_DENIED`: confirmation was not supplied for the immutable server-side classification, or a compatibility denial was returned. Do not bypass it with a different host, method, effect, or caller authorization field.
- `VALIDATION_ERROR`: correct the executor arguments or schema mismatch; no upstream request was dispatched.
- `AUTHENTICATION_ERROR`: stop and correct the owner-only credential configuration or account binding. Never print or paste the credential.
- `FEATURE_UNAVAILABLE`: record the capability as gated; do not retry blindly.
- `THROTTLED` or `TIMEOUT`: follow the returned retryability and deadline guidance. Writes are not automatically retried.
- `UNKNOWN_OUTCOME`: the dispatch result is not known. Reconcile with a safe, exact-ID or exact-fixture read before considering any next action. Never repeat a create/update/delete merely because the response was lost.
- `PARTIAL_BATCH`: preserve per-item correlation and reconcile failed or unknown items separately. Do not replay the whole batch.
- `UPSTREAM_FAILURE`: preserve the bounded error context and check the operation's documented response contract before retrying.

Audit output is bounded and redacted. Do not use a complete upstream response, a token-shaped string, or an untrusted URL as a reconciliation key.

## 7. Cancellation and cleanup

CLI `SIGINT` exits with code `130`; deadline cancellation exits with code `124`. MCP request cancellation is carried by the request `AbortSignal`. Cancellation must stop waiting and propagate to the transport; it is not permission to retry a mutation. Files streaming and multipart workflows must close temporary handles and remove only their own temporary material. Account run leases and lock state are closed in `finally` paths.

After cancellation or an unknown outcome:

1. Record the operation ID and bounded correlation context.
2. Read back by exact ID or exact fixture identity when the operation contract allows it.
3. Confirm whether the intended change occurred before any further mutation.
4. Leave unrelated account data untouched; record an unresolved residual rather than using an undocumented cleanup route.

## 8. Unavailable and gated capabilities

The operation index distinguishes documented, feature-gated, and unknown availability. A feature-gated operation can return `FEATURE_UNAVAILABLE` or an authentication/permission error even when its route is documented. In particular, Files list access may be gated by a 402/403 response, and customer segments/statuses depend on the account's `customers_mode`.

Deferred operations, `ANY` method records, `@family/...` coverage placeholders, and integrated descriptors are not callable HTTP operations. The registry may describe them so that coverage and reconciliation remain visible, but the executor must reject dispatch. The CLI and MCP tools do not accept arbitrary HTTP requests.

## 9. Security boundary

amocli accepts only canonical operation IDs from the composed registry. It does not accept an arbitrary host, method, origin, path with an embedded origin, query/fragment override, bearer header, effect, risk, or raw HTTP request. Service origins and credential audiences are selected from the account and Files configuration. Keep operation arguments, receipts, and support output free of tokens, `drive_url` values, full CRM responses, and current-user identity fields.
