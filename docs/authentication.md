# Authentication

For one account, create an integration and a long-lived token using the [official amoCRM instructions](https://www.amocrm.ru/developers/content/oauth/step-by-step). The token is shown once, expires on the date you choose, and can be revoked. It has no refresh token. Keep it secret and replace it before expiry. The [quick start](../README.md#quick-start) includes a hidden-prompt setup that refuses to overwrite an existing token file.

Set `AMOCRM_ACCOUNT_ID` to the numeric CRM account ID, not an integration ID, user ID, or chat ID. amoCRM's [account API documentation](https://www.amocrm.ru/developers/content/crm_platform/account-info) describes the account `id`; its [user guide](https://www.amocrm.ru/static/assets/education/amocrm_2_instruction.pdf) describes finding the customer number via your profile portrait. Set `AMOCRM_SUBDOMAIN` to the account subdomain.

Use exactly one credential source: an absolute `AMOCRM_TOKEN_FILE` path, recommended for interactive use, or `AMOCRM_TOKEN` supplied through a secret manager. An empty but set credential variable still conflicts with the other source; use `unset`, not an empty assignment. The token file must be a regular file owned by the current user, mode `0600`, and at most 8 KiB. Do not print tokens or include them in logs, examples, issue reports, or shell history.

You may use `AMOCRM_BASE_URL` instead of `AMOCRM_SUBDOMAIN`; it must be the exact HTTPS account origin. If both are set, they must match. See the [configuration reference](reference/configuration.md) and [security reference](reference/security.md).

Environment exports persist only in the current shell and its children. Set them in each new shell, put non-secret settings in your shell startup file, or configure them in your service's environment. Keep the token itself out of startup files. `amocli doctor` checks local setup; `amocli doctor --live` makes a read-only account GET and tests live access.
