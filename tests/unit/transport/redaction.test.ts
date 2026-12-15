import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  EnvironmentCredentialProvider,
  createSingleAccountConfig,
} from '../../../src/account/index.js';
import { SafeHttpTransport, type FetchImplementation } from '../../../src/transport/index.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
const secret = 'redaction-secret-123456789';

function createTransport(fetchImplementation: FetchImplementation): SafeHttpTransport {
  return new SafeHttpTransport({
    account,
    credentials: new EnvironmentCredentialProvider(secret),
    fetch: fetchImplementation,
    lockDirectory: join(process.cwd(), 'test-output', 't05-redaction', randomUUID()),
    maxResponseBytes: 4,
  });
}

describe('transport secret and body redaction boundaries', () => {
  it('does not copy upstream bodies or thrown secret-bearing errors into transport errors', async () => {
    const oversized = createTransport(() =>
      Promise.resolve(new Response(`upstream body ${secret}`, { status: 200 })),
    );
    await expect(
      oversized.request({ method: 'GET', path: '/api/v4/account', effect: 'read' }),
    ).rejects.toSatisfy((error: unknown) => {
      expect(String(error)).not.toContain(secret);
      return true;
    });

    const thrown = createTransport(() => Promise.reject(new Error(`socket detail ${secret}`)));
    await expect(
      thrown.request({ method: 'GET', path: '/api/v4/account', effect: 'read' }),
    ).rejects.toSatisfy((error: unknown) => {
      expect(String(error)).not.toContain(secret);
      return true;
    });
  });

  it('does not echo caller credentials from validation failures', async () => {
    const transport = createTransport(() => Promise.resolve(new Response(null, { status: 204 })));
    await expect(
      transport.request({
        method: 'GET',
        path: '/api/v4/account',
        effect: 'read',
        headers: { authorization: `Bearer ${secret}` },
      }),
    ).rejects.toSatisfy((error: unknown) => {
      expect(String(error)).not.toContain(secret);
      return true;
    });
  });
});
