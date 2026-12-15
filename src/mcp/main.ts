#!/usr/bin/env node

import { McpHttpConfigError } from './http.js';
import { McpEntryUsageError, MCP_USAGE, runMcpEntry } from './entry.js';

// Diagnostics are fixed, safe strings. They never echo raw argv, environment
// values, tokens, or token-file paths, so misconfigurations cannot leak secrets
// into logs. The specific configuration error (which contains only static
// text) is printed for HTTP configuration failures.
const SAFE_HTTP_CONFIG_CODES = new Set([
  'invalid-port',
  'invalid-host',
  'missing-token',
  'conflicting-token',
  'invalid-token',
  'token-file-insecure',
]);

try {
  await runMcpEntry();
} catch (error) {
  if (error instanceof McpEntryUsageError) {
    process.stderr.write(`amocli-mcp: ${error.message}\n${MCP_USAGE}`);
    process.exitCode = 2;
  } else if (error instanceof McpHttpConfigError && SAFE_HTTP_CONFIG_CODES.has(error.code)) {
    process.stderr.write(`amocli-mcp: ${error.message}\n`);
    process.exitCode = 2;
  } else {
    process.stderr.write('amocli-mcp startup error\n');
    process.exitCode = 1;
  }
}
