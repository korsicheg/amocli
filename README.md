# amocli

Use the amoCRM API from a terminal or an MCP client. `amocli` is an independent, unofficial project maintained by [mxl](https://github.com/mxl).

## Quick start

### AI agents (recommended)

Install the skill for your AI agent:

```sh
npx skills add mxl/amocli
```

Then ask your agent, for example: “Help me configure amocli for my amoCRM account. Do not read or change any records yet.” If the CLI is needed and missing, the agent checks the prerequisites and asks permission before installing it. It can guide you through account configuration without putting credentials in chat.

See the [agent skill guide](https://github.com/mxl/amocli/blob/main/docs/agents/skill.md) for installation options and examples.

### Command line

1. Install Node.js 24.21 or newer in the 24.x line, or Node.js 26.x, then install the package:

   ```sh
   npm install -g @mxl/amocli
   ```

2. In your amoCRM account, create a private integration as an administrator. On its **Keys** tab, choose **Generate token**, select an expiry date and copy the long-lived token. amoCRM shows it only once. Follow the [official integration and long-lived token instructions](https://www.amocrm.ru/developers/content/oauth/step-by-step). Record your numeric account ID, not the integration ID: click your profile portrait and find your customer number, as described in [amoCRM's guide](https://www.amocrm.ru/static/assets/education/amocrm_2_instruction.pdf). Your subdomain is the part before `.amocrm.ru` in your account address.

3. In an interactive Bash or Zsh terminal, run this block. Paste the token at the hidden prompt and press Enter. The block keeps the token out of shell history and refuses to replace an existing file.

   ```sh
   (
     set +x
     set -C
     umask 077
     printf 'amoCRM token: ' >&2
     IFS= read -rs token </dev/tty || exit 1
     printf '\n' >&2
     [ -n "$token" ] || exit 1
     printf '%s\n' "$token" > "$HOME/.amocli-token"
   )
   ```

4. Replace the example values with your own account ID and subdomain. Select only one token source; even an empty `AMOCRM_TOKEN` conflicts with `AMOCRM_TOKEN_FILE`.

   ```sh
   unset AMOCRM_TOKEN AMOCRM_BASE_URL
   export AMOCRM_ACCOUNT_ID='12345678'
   export AMOCRM_SUBDOMAIN='example'
   export AMOCRM_TOKEN_FILE="$HOME/.amocli-token"
   ```

   These exports last for the current shell and its child processes. In a new shell, set them again or save the non-secret exports in your shell startup file. The token stays in its file. Protect your home directory and do not commit the file.

5. Check local settings. Then verify that the token belongs to the expected account. `--live` reads the account ID without printing CRM records.

   ```sh
   amocli doctor && amocli doctor --live
   ```

6. Once both checks return `"outcome": "success"`, list up to five leads. This reads live CRM data.

   ```sh
   amocli leads list --limit 5 --fields id,name --table
   ```

Need help? See [getting started](https://github.com/mxl/amocli/blob/main/docs/getting-started.md) or [troubleshooting](https://github.com/mxl/amocli/blob/main/docs/troubleshooting.md).

## Writes

Review a write using `--dry-run` alone. It validates without dispatching. After approving the exact operation, account and payload, issue a separate invocation with `--confirm` and the same payload. Confirmation sends the write; it is not a preview. Do not retry an uncertain write until you reconcile its outcome. See [CLI examples](https://github.com/mxl/amocli/blob/main/docs/cli/examples.md).

## Documentation

- [CLI guide](https://github.com/mxl/amocli/blob/main/docs/cli/README.md), [output](https://github.com/mxl/amocli/blob/main/docs/cli/output.md), [completion](https://github.com/mxl/amocli/blob/main/docs/cli/completion.md), and [troubleshooting](https://github.com/mxl/amocli/blob/main/docs/troubleshooting.md)
- Reference: [configuration](https://github.com/mxl/amocli/blob/main/docs/reference/configuration.md), [errors](https://github.com/mxl/amocli/blob/main/docs/reference/errors.md), [security](https://github.com/mxl/amocli/blob/main/docs/reference/security.md), [commands](https://github.com/mxl/amocli/blob/main/docs/reference/commands.md), and [operations](https://github.com/mxl/amocli/blob/main/docs/reference/operations.md)
- [MCP guide](https://github.com/mxl/amocli/blob/main/docs/mcp/README.md) and [agent skill](https://github.com/mxl/amocli/blob/main/docs/agents/skill.md)
- [Contributing](https://github.com/mxl/amocli/blob/main/CONTRIBUTING.md), [security reporting](https://github.com/mxl/amocli/blob/main/SECURITY.md), [license](https://github.com/mxl/amocli/blob/main/LICENSE), and [third-party notices](https://github.com/mxl/amocli/blob/main/THIRD_PARTY_NOTICES.md)

Report bugs and feature requests in [GitHub Issues](https://github.com/mxl/amocli/issues).
