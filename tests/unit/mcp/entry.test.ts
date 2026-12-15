import { describe, expect, it } from 'vitest';
import {
  McpEntryUsageError,
  MCP_USAGE,
  parseMcpEntryOptions,
  runMcpEntry,
} from '../../../src/mcp/entry.js';

describe('MCP entry options', () => {
  it('keeps stdio as the default transport', () => {
    expect(parseMcpEntryOptions([])).toEqual({ transport: 'stdio' });
  });

  it('parses the http transport, host, and port', () => {
    expect(
      parseMcpEntryOptions(['--transport', 'http', '--host', 'localhost', '--port', '8771']),
    ).toEqual({ transport: 'http', host: 'localhost', port: '8771' });
  });

  it('supports --option=value syntax', () => {
    expect(parseMcpEntryOptions(['--transport=http', '--port=8772'])).toEqual({
      transport: 'http',
      port: '8772',
    });
  });

  it('recognises help flags', () => {
    expect(parseMcpEntryOptions(['--help'])).toBe('help');
    expect(parseMcpEntryOptions(['-h'])).toBe('help');
  });

  it('rejects unknown options, missing values, and bad transports', () => {
    expect(() => parseMcpEntryOptions(['--bogus'])).toThrow(McpEntryUsageError);
    expect(() => parseMcpEntryOptions(['--port'])).toThrow(McpEntryUsageError);
    expect(() => parseMcpEntryOptions(['--transport', 'carrier-pigeon'])).toThrow(
      McpEntryUsageError,
    );
  });
});

describe('runMcpEntry transport selection', () => {
  it('prints usage and does not start a server when help is requested', async () => {
    let output = '';
    await runMcpEntry({
      args: ['--help'],
      environment: {},
      writeStdout: (text) => void (output += text),
    });
    expect(output).toBe(MCP_USAGE);
    expect(output).toContain('--transport');
    expect(output).toContain('Every HTTP bind requires a bearer token');
  });

  it('ignores HTTP configuration in stdio mode', async () => {
    // No token, an invalid port, and a non-loopback host would all be rejected
    // for the HTTP transport; stdio ignores them entirely.
    await expect(
      runMcpEntry({
        args: ['--transport', 'stdio'],
        environment: {
          AMOCRM_MCP_HTTP_PORT: 'not-a-port',
          AMOCRM_MCP_HTTP_HOST: '0.0.0.0',
        },
        writeStdout: () => undefined,
      }),
    ).resolves.toBeUndefined();
  });

  it('rejects an HTTP bind without a token before listening', async () => {
    await expect(
      runMcpEntry({ args: ['--transport', 'http', '--host', '127.0.0.1'], environment: {} }),
    ).rejects.toMatchObject({ code: 'missing-token' });
  });
});
