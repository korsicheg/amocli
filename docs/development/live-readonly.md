# Check connected accounts in read-only mode

`pnpm smoke:live:readonly` reads real CRM data. Run it only with explicit permission for every account. It is separate from the mutation-capable live verifier. No live access is needed for the offline tests below.

## Private configuration

Set `AMOCLI_READONLY_CONFIG` to an **absolute path outside the repository**. The file must be a regular file owned by the current user, with no group or world permissions (for example `chmod 600`). It contains a nonempty JSON array; the first account is the pilot:

```json
[
  {
    "name": "Local alias",
    "accountId": "123456",
    "subdomain": "example",
    "tokenFile": "/absolute/private/path/to/token"
  }
]
```

`name` is a local alias only; binding checks use the numeric account ID and amoCRM subdomain returned by the account API. The subdomain resolves to `https://<subdomain>.amocrm.ru`. Each token file must be an absolute path outside the repository, a regular file owned by the current user with permissions exactly `0600`, containing only the token and at most 8 KiB. Do not commit the config or token files. Multiple accounts run in array order; each subdomain must be unique.

```sh
AMOCLI_READONLY_CONFIG=/absolute/private/config.json pnpm smoke:live:readonly
```

Node 24 (as required by the project) and installed development dependencies are needed; the harness loads the current TypeScript source using `jiti`, not `dist`, and does not build it. Temporary transport state is created in the system temporary directory and removed at the end.

## Scope and outcomes

`pipelines:compact` or `statuses:compact` indicates that the CLI shortened the list or its fields. The check requires a numeric ID on each retained stage and looks up the selected deal’s stage separately. A shortened list cannot establish that a stage is missing.

For each account, the harness checks structured help effects, verifies account ID and subdomain, verifies nested pipeline status items survived serialization, then checks one lead and task list. Lead and task lists explicitly request `limit=1`. It verifies the fetched lead's and listed task's account IDs, then lists and gets the actual lead's pipeline and status, even if the status is absent from the list. Missing leads, an absent listed stage, or an upstream HTTP 404 on the status get are reported as `missing-reference` and make the result incomplete; other errors fail. The first account is the pilot; accounts run sequentially, and any harness or operation failure stops the run before further accounts. Incomplete accounts do not stop the remaining accounts.

An injected transport fetch checks the exact HTTPS origin, the concrete path for the current command, GET only, no body, and the permitted query; lead/task list queries must be exactly `limit=1`. Redirects and additional fetch attempts, including runtime retries, are rejected before delegation. This applies to every live command invoked by this harness, not to other invocations of the CLI. API responses and error messages are not printed or saved. The JSON summary contains account positions and fixed check or failure-step names only, never account names, IDs, hosts, paths, tokens or CRM records.

Exit codes: `0` all checks passed; `2` one or more reference-dependent checks could not run; `1` configuration, boundary, operation, cleanup or harness failure. The generic error intentionally omits upstream details to avoid disclosure. No real account has been tested by the synthetic tests.

## Offline self-tests

```sh
node --test scripts/live/readonly.test.mjs
```

These use synthetic accounts and a fake fetch injected into the real CLI/runtime. They also exercise the boundary and pilot stop behavior without network access.
