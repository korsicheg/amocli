# Security

Do not post suspected vulnerabilities in public issues. If the repository's [private vulnerability reporting form](https://github.com/mxl/amocli/security/advisories/new) is available, use it to contact the maintainer. If the form is unavailable, contact [mxl](https://github.com/mxl) privately and agree on a channel before sending details.

Include the affected release, relevant command or transport, expected behavior, and observed impact. Use synthetic data and omit tokens, authorization headers, private URLs, account identifiers, and CRM records.

## Running amocli

- Use a dedicated API credential with the permissions you need. Keep secrets out of command arguments, configuration committed to Git, and support logs.
- Bind the MCP HTTP server to loopback and set a separate bearer token. Do not expose the endpoint through a public proxy or tunnel.
- Review a dry run before approving a write. If a call returns an unknown outcome, read back the affected records before considering a retry.
