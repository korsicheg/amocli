import { createHash, randomBytes } from 'node:crypto';
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { localhostAllowedHostnames, localhostAllowedOrigins } from '@modelcontextprotocol/server';
import {
  MCP_HTTP_DEFAULT_HOST,
  MCP_HTTP_DEFAULT_PORT,
  MCP_HTTP_LOOPBACK_BIND_HOSTS,
  McpHttpConfigError,
  createBearerVerifier,
  isLoopbackHost,
  loadTokenDigest,
  parseMcpHttpConfig,
  parseMcpHttpTokenSource,
  tokenMatches,
} from '../../../src/mcp/http.js';
import { SECURE_TOKEN_FILE_MAX_BYTES } from '../../../src/secrets/secure-token-file.js';

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  await Promise.all(cleanups.splice(0).map((cleanup) => cleanup()));
});

// The protected test phase runs under the Node permission model, which only
// permits writes inside the repository; keep scratch tokens under test-output.
const TEMP_PARENT = join(process.cwd(), 'test-output', 'mcp-http');

async function temporaryDirectory(): Promise<string> {
  await mkdir(TEMP_PARENT, { recursive: true });
  const directory = await mkdtemp(join(TEMP_PARENT, 'token-'));
  cleanups.push(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

async function tokenFile(mode: number): Promise<{ path: string; value: string }> {
  const directory = await temporaryDirectory();
  const path = join(directory, 'token');
  const value = randomBytes(16).toString('hex');
  await writeFile(path, `${value}\n`, { mode });
  await chmod(path, mode);
  return { path, value };
}

const TOKEN_ENV = { AMOCRM_MCP_HTTP_TOKEN: 'config-token' };

describe('MCP HTTP bind configuration', () => {
  it('defaults to loopback and the documented port', () => {
    expect(parseMcpHttpConfig({}, TOKEN_ENV)).toEqual({
      host: MCP_HTTP_DEFAULT_HOST,
      port: MCP_HTTP_DEFAULT_PORT,
    });
  });

  it('reads host and port from the environment', () => {
    expect(
      parseMcpHttpConfig(
        {},
        { ...TOKEN_ENV, AMOCRM_MCP_HTTP_HOST: 'localhost', AMOCRM_MCP_HTTP_PORT: '8771' },
      ),
    ).toEqual({ host: 'localhost', port: 8771 });
  });

  it('prefers explicit options over the environment', () => {
    expect(
      parseMcpHttpConfig(
        { host: '127.0.0.1', port: 9000 },
        { ...TOKEN_ENV, AMOCRM_MCP_HTTP_HOST: 'localhost', AMOCRM_MCP_HTTP_PORT: '8771' },
      ),
    ).toEqual({ host: '127.0.0.1', port: 9000 });
  });

  it('rejects malformed ports', () => {
    for (const port of ['-1', '65536', 'abc', '12.5', '', '0071234']) {
      expect(() => parseMcpHttpConfig({ port }, TOKEN_ENV)).toThrow(McpHttpConfigError);
    }
  });

  it('rejects hosts that are not a single name or address', () => {
    for (const host of ['', '127.0.0.1 ', 'http://127.0.0.1', '127.0.0.1/path']) {
      expect(() => parseMcpHttpConfig({ host }, TOKEN_ENV)).toThrow(McpHttpConfigError);
    }
  });

  it('accepts only loopback bind hosts', () => {
    for (const host of MCP_HTTP_LOOPBACK_BIND_HOSTS) {
      expect(parseMcpHttpConfig({ host }, TOKEN_ENV).host).toBe(host);
    }
    for (const host of ['0.0.0.0', '::', '192.168.1.10', 'example.com']) {
      expect(() => parseMcpHttpConfig({ host }, TOKEN_ENV)).toThrow(
        expect.objectContaining({ code: 'invalid-host' }),
      );
    }
  });

  it('requires a bearer token on every bind, including loopback', () => {
    for (const host of ['127.0.0.1', 'localhost', '::1']) {
      expect(() => parseMcpHttpConfig({ host }, {})).toThrow(
        expect.objectContaining({ code: 'missing-token' }),
      );
    }
    expect(parseMcpHttpConfig({ host: '127.0.0.1' }, TOKEN_ENV)).toEqual({
      host: '127.0.0.1',
      port: MCP_HTTP_DEFAULT_PORT,
    });
  });

  it('classifies loopback addresses', () => {
    for (const host of ['localhost', '127.0.0.1', '::1', '[::1]']) {
      expect(isLoopbackHost(host)).toBe(true);
    }
    for (const host of ['0.0.0.0', '::', 'example.com', '192.168.1.1', '127.1.2.3']) {
      expect(isLoopbackHost(host)).toBe(false);
    }
  });

  it('keeps the bind allowlist aligned with the SDK header allowlist', () => {
    const headerHosts = new Set(localhostAllowedHostnames().map((host) => host.toLowerCase()));
    const headerOrigins = new Set(localhostAllowedOrigins().map((host) => host.toLowerCase()));
    for (const host of MCP_HTTP_LOOPBACK_BIND_HOSTS) {
      const normalized = host === '::1' ? '[::1]' : host;
      expect(headerHosts.has(normalized)).toBe(true);
      expect(headerOrigins.has(normalized)).toBe(true);
    }
  });
});

describe('MCP HTTP bearer token source', () => {
  it('requires a token to be configured', () => {
    expect(() => parseMcpHttpTokenSource({})).toThrow(
      expect.objectContaining({ code: 'missing-token' }),
    );
  });

  it('reads the environment token', () => {
    expect(parseMcpHttpTokenSource({ AMOCRM_MCP_HTTP_TOKEN: 'abc-123' })).toEqual({
      kind: 'environment',
      token: 'abc-123',
    });
  });

  it('accepts an absolute token file path', () => {
    expect(parseMcpHttpTokenSource({ AMOCRM_MCP_HTTP_TOKEN_FILE: '/run/secrets/token' })).toEqual({
      kind: 'file',
      path: '/run/secrets/token',
    });
  });

  it('refuses to combine both sources', () => {
    expect(() =>
      parseMcpHttpTokenSource({
        AMOCRM_MCP_HTTP_TOKEN: 'abc',
        AMOCRM_MCP_HTTP_TOKEN_FILE: '/run/secrets/token',
      }),
    ).toThrow(expect.objectContaining({ code: 'conflicting-token' }));
  });

  it('rejects non-opaque environment tokens', () => {
    for (const token of ['', 'with space', 'line\nbreak', 'tab\tvalue']) {
      expect(() => parseMcpHttpTokenSource({ AMOCRM_MCP_HTTP_TOKEN: token })).toThrow(
        expect.objectContaining({ code: 'invalid-token' }),
      );
    }
  });

  it('rejects relative token file paths', () => {
    expect(() => parseMcpHttpTokenSource({ AMOCRM_MCP_HTTP_TOKEN_FILE: 'secrets/token' })).toThrow(
      expect.objectContaining({ code: 'token-file-insecure' }),
    );
  });
});

describe('MCP HTTP bearer verification', () => {
  it('accepts the configured environment token and rejects others', async () => {
    const digest = await loadTokenDigest({ kind: 'environment', token: 'correct-horse' });
    const verify = createBearerVerifier({ expectedDigest: digest });
    const accepted = await verify('Bearer correct-horse');
    expect(accepted).toMatchObject({ clientId: 'amocrm-mcp-http', scopes: [] });
    expect(accepted?.token).toBe('correct-horse');
    expect(await verify('Bearer wrong-horse')).toBeUndefined();
    expect(await verify('bearer correct-horse')).toMatchObject({ token: 'correct-horse' });
    expect(await verify('Basic correct-horse')).toBeUndefined();
    expect(await verify(null)).toBeUndefined();
    expect(await verify('')).toBeUndefined();
  });

  it('compares tokens in constant time on matching digests', () => {
    const digest = createHash('sha256').update('expected-token', 'utf8').digest();
    expect(tokenMatches('expected-token', digest)).toBe(true);
    expect(tokenMatches('other-token', digest)).toBe(false);
  });

  it('loads a 0600 token file and rejects any other mode', async () => {
    const ownerOnly = await tokenFile(0o600);
    expect(await loadTokenDigest({ kind: 'file', path: ownerOnly.path })).toEqual(
      createHash('sha256').update(ownerOnly.value, 'utf8').digest(),
    );
    for (const mode of [0o400, 0o640, 0o644, 0o604, 0o660, 0o700, 0o1600]) {
      const loose = await tokenFile(mode);
      await expect(loadTokenDigest({ kind: 'file', path: loose.path })).rejects.toMatchObject({
        code: 'token-file-insecure',
      });
    }
  });

  it('accepts the byte limit and rejects an oversized token file', async () => {
    const file = await tokenFile(0o600);
    const token = 'x'.repeat(SECURE_TOKEN_FILE_MAX_BYTES);
    await writeFile(file.path, token);
    expect(await loadTokenDigest({ kind: 'file', path: file.path })).toEqual(
      createHash('sha256').update(token).digest(),
    );
    await writeFile(file.path, `${token}x`);
    await expect(loadTokenDigest({ kind: 'file', path: file.path })).rejects.toMatchObject({
      code: 'token-file-insecure',
      message: 'token file is too large',
    });
  });

  it('refuses a token path that is not a regular file', async () => {
    const directory = await temporaryDirectory();
    await expect(loadTokenDigest({ kind: 'file', path: directory })).rejects.toMatchObject({
      code: 'token-file-insecure',
    });
  });
});
