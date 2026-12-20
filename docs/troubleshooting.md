# Troubleshooting

Start with `amocli doctor` for offline checks. `amocli doctor --live` also sends a read-only account GET, so use it only when network access is intended. Never include a token or full CRM response in a support report.

- **Missing or conflicting credentials:** Set exactly one of `AMOCRM_TOKEN_FILE` and `AMOCRM_TOKEN`. An empty environment variable still counts as set; `unset` the unused source. Check the token-file owner, regular-file type, `0600` permissions, absolute path and 8 KiB limit.
- **Account or authentication error:** Check the numeric account ID, subdomain, integration permissions, token expiry and revocation. An integration ID is not an account ID. See [authentication](authentication.md).
- **Invalid input:** Read the command's `--help --json`. A complete input object cannot be combined with argument flags or another input source. An `--input` file must be owned and readable by the current user, be a regular file, and have no symlink in any path component. On macOS, use a physical path rather than an alias such as `/tmp` when it resolves through a symlink.
- **Confirmation denied:** Review the intended payload with `--dry-run` alone. A separate `--confirm` invocation executes a protected write after approval; do not use it to bypass a different validation or access error.
- **Feature unavailable:** Check account permissions and feature availability. A listed operation is not necessarily callable on your account.
- **Timeout, unknown outcome, or partial batch:** Do not replay a write blindly. Reconcile the affected records by a safe read and handle each batch item separately. A lost response does not prove that a write failed.

See the [errors](reference/errors.md), [configuration](reference/configuration.md), and [security](reference/security.md) references for details.
