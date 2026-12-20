import { parseAccountConfigFromEnvironment } from '../account/index.js';
import {
  loadTokenDigest,
  McpHttpConfigError,
  parseMcpHttpConfig,
  parseMcpHttpTokenSource,
} from '../mcp/http.js';
import { checkAccountConfiguration, type RuntimeEnvironment } from '../runtime/index.js';
import { stableStringify } from '../registry/index.js';
import type { CliResult } from './command.js';

export async function runDoctor(
  live: boolean,
  environment: RuntimeEnvironment,
  readAccount: () => Promise<CliResult>,
): Promise<CliResult> {
  const checks: { name: string; status: 'ok' | 'failed' | 'skipped'; message: string }[] = [];
  const account = await checkAccountConfiguration(environment);
  checks.push({
    name: 'account_configuration',
    status: account.ok ? 'ok' : 'failed',
    message: account.ok
      ? 'Account configuration and credential source are valid locally.'
      : account.message,
  });
  const mcpNames = [
    'AMOCRM_MCP_HTTP_HOST',
    'AMOCRM_MCP_HTTP_PORT',
    'AMOCRM_MCP_HTTP_TOKEN',
    'AMOCRM_MCP_HTTP_TOKEN_FILE',
  ];
  if (!mcpNames.some((name) => environment[name] !== undefined)) {
    checks.push({
      name: 'mcp_http',
      status: 'skipped',
      message: 'MCP HTTP settings are not configured; no server was started.',
    });
  } else {
    try {
      parseMcpHttpConfig({}, environment);
      await loadTokenDigest(parseMcpHttpTokenSource(environment));
      checks.push({
        name: 'mcp_http',
        status: 'ok',
        message: 'MCP HTTP bind and credential settings are valid locally; no server was started.',
      });
    } catch (error) {
      checks.push({
        name: 'mcp_http',
        status: 'failed',
        message:
          error instanceof McpHttpConfigError
            ? error.message
            : 'MCP HTTP configuration could not be validated.',
      });
    }
  }
  if (!live || !account.ok) {
    checks.push({
      name: 'account_live',
      status: 'skipped',
      message: live
        ? 'Fix account configuration before running the live check.'
        : 'Not checked; use --live to verify the account ID.',
    });
  } else {
    const result = await readAccount();
    let matches = false;
    if (result.exitCode === 0 && result.stdout) {
      try {
        const envelope = JSON.parse(result.stdout) as { value?: { id?: unknown } };
        const expected = parseAccountConfigFromEnvironment(environment).identity.accountId;
        const id = envelope.value?.id;
        matches =
          ((typeof id === 'number' && Number.isSafeInteger(id) && id > 0) ||
            (typeof id === 'string' && /^[1-9][0-9]*$/.test(id))) &&
          String(id) === expected;
      } catch {
        /* Invalid responses fail closed. */
      }
    }
    checks.push({
      name: 'account_live',
      status: matches ? 'ok' : 'failed',
      message: matches
        ? 'Account GET succeeded and the account ID matches.'
        : 'Account GET failed or returned a different or invalid account ID; check credentials, network and AMOCRM_ACCOUNT_ID.',
    });
  }
  const failed = checks.some((check) => check.status === 'failed');
  return {
    exitCode: failed ? 1 : 0,
    stdout: stableStringify({
      outcome: failed ? 'error' : 'success',
      mode: live ? 'live' : 'offline',
      checks,
    }),
  };
}
