import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EnvironmentCredentialProvider } from '../../../src/account/index.js';
import {
  SafeHttpTransport,
  createHostPolicy,
  operationUrl,
  type FetchImplementation,
} from '../../../src/transport/index.js';
import { createSingleAccountConfig } from '../../../src/account/index.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
const credentials = new EnvironmentCredentialProvider('secret-token-123456789');
const policy = createHostPolicy(account);

function createTransport(
  fetchImplementation: FetchImplementation,
  options: Partial<ConstructorParameters<typeof SafeHttpTransport>[0]> = {},
): SafeHttpTransport {
  return new SafeHttpTransport({
    account,
    credentials,
    fetch: fetchImplementation,
    defaultTimeoutMs: 1000,
    lockDirectory: join(process.cwd(), 'test-output', 't05-client', randomUUID()),
    ...options,
  });
}

function response(status: number, body = '', headers?: Record<string, string>): Response {
  const init: ResponseInit = headers === undefined ? { status } : { status, headers };
  return new Response(body, init);
}

describe('bounded account-bound native fetch transport', () => {
  it('constructs exact bytes, query, authorization audience, and manual redirect requests', async () => {
    const calls: Array<{ input: string | URL; init: RequestInit | undefined }> = [];
    const fetchImplementation: FetchImplementation = async (input, init) => {
      await Promise.resolve();
      calls.push({ input, init });
      return response(200, '\u0000\u0001payload');
    };
    const transport = createTransport(fetchImplementation);
    const result = await transport.request({
      method: 'GET',
      path: '/api/v4/leads',
      query: { limit: 2, filter: ['open', 'new'] },
      effect: 'read',
      headers: { accept: 'application/json' },
    });
    expect(result.status).toBe(200);
    expect([...result.body]).toEqual([0, 1, 112, 97, 121, 108, 111, 97, 100]);
    expect(String(calls[0]?.input)).toBe(
      'https://example.amocrm.ru/api/v4/leads?limit=2&filter=open&filter=new',
    );
    expect(calls[0]?.init?.redirect).toBe('manual');
    expect(new Headers(calls[0]?.init?.headers).get('authorization')).toBe(
      'Bearer secret-token-123456789',
    );
    expect(new Headers(calls[0]?.init?.headers).get('accept')).toBe('application/json');
  });

  it('rejects unsafe operation paths and caller credential headers before dispatch', async () => {
    let dispatches = 0;
    const transport = createTransport(async () => {
      await Promise.resolve();
      dispatches += 1;
      return response(200);
    });
    for (const path of [
      'https://example.amocrm.ru/api/v4/account',
      '//example.amocrm.ru/api/v4/account',
      '/api/v4/account?next=https://evil.test',
      '/api/v4/account#fragment',
      '/api\\v4\\account',
    ]) {
      await expect(
        transport.request({ method: 'GET', path, effect: 'read' }),
      ).rejects.toMatchObject({
        code: 'VALIDATION_ERROR',
      });
    }
    await expect(
      transport.request({
        method: 'GET',
        path: '/api/v4/account',
        effect: 'read',
        headers: { authorization: 'Bearer attacker-token-123456789' },
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(dispatches).toBe(0);
    expect(operationUrl(policy, '/api/v4/account').origin).toBe('https://example.amocrm.ru');
    expect(() => operationUrl(policy, '/api/v4/account')).not.toThrow();
  });

  it('reconstructs credentials on same-origin redirects and rejects suffix-confusion redirects', async () => {
    const calls: Array<{ input: string | URL; init: RequestInit | undefined }> = [];
    let count = 0;
    const transport = createTransport(async (input, init) => {
      await Promise.resolve();
      calls.push({ input, init });
      count += 1;
      return count === 1
        ? response(302, '', { location: '/api/v4/account?page=2' })
        : response(200, 'ok');
    });
    const result = await transport.request({
      method: 'GET',
      path: '/api/v4/account',
      effect: 'read',
    });
    expect(result.text()).toBe('ok');
    expect(calls).toHaveLength(2);
    expect(new Headers(calls[0]?.init?.headers).get('authorization')).toBe(
      new Headers(calls[1]?.init?.headers).get('authorization'),
    );

    const neverCalls: Array<RequestInit | undefined> = [];
    const neverTransport = createTransport(
      async (_input, init) => {
        await Promise.resolve();
        neverCalls.push(init);
        return neverCalls.length === 1
          ? response(302, '', { location: '/api/v4/account?page=2' })
          : response(200, 'ok');
      },
      {
        hostPolicy: createHostPolicy(account, 'account-subdomain', {
          credentialForwarding: 'never',
        }),
      },
    );
    await neverTransport.request({ method: 'GET', path: '/api/v4/account', effect: 'read' });
    expect(new Headers(neverCalls[0]?.headers).get('authorization')).toBe(
      'Bearer secret-token-123456789',
    );
    expect(new Headers(neverCalls[1]?.headers).get('authorization')).toBeNull();

    const evil = createTransport(async () => {
      await Promise.resolve();
      return response(302, '', {
        location: 'https://example.amocrm.ru.evil.test/api/v4/account',
      });
    });
    await expect(
      evil.request({ method: 'GET', path: '/api/v4/account', effect: 'read' }),
    ).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
    const mutationRedirect = createTransport(async () => {
      await Promise.resolve();
      return response(302, '', {
        location: 'https://example.amocrm.ru.evil.test/api/v4/account',
      });
    });
    await expect(
      mutationRedirect.request({ method: 'POST', path: '/api/v4/account', effect: 'update' }),
    ).rejects.toMatchObject({ code: 'UNKNOWN_OUTCOME' });
  });

  it('bounds response bodies, handles 204, and does not retry mutations', async () => {
    const oversized = createTransport(
      async () => {
        await Promise.resolve();
        return response(200, '12345');
      },
      { maxResponseBytes: 4 },
    );
    await expect(
      oversized.request({ method: 'GET', path: '/api/v4/account', effect: 'read' }),
    ).rejects.toMatchObject({
      code: 'UPSTREAM_FAILURE',
    });
    const noContent = createTransport(async () => {
      await Promise.resolve();
      return new Response(null, { status: 204 });
    });
    const empty = await noContent.request({
      method: 'POST',
      path: '/api/v4/account',
      effect: 'update',
    });
    expect(empty.body.byteLength).toBe(0);

    let attempts = 0;
    const mutation = createTransport(async () => {
      await Promise.resolve();
      attempts += 1;
      return response(503, 'retry me');
    });
    const result = await mutation.request({
      method: 'POST',
      path: '/api/v4/account',
      effect: 'update',
      retryPolicy: {
        mode: 'safe-only',
        maxAttempts: 3,
        totalDeadlineMs: 1000,
        baseDelayMs: 1,
        maxDelayMs: 5,
        retryableMethods: ['GET'],
        retryableEffects: ['read'],
        retryableStatusCodes: [503],
        honorRetryAfter: true,
      },
    });
    expect(result.status).toBe(503);
    expect(attempts).toBe(1);
  });

  it('retries classified safe reads and honors Retry-After without exposing bodies', async () => {
    let attempts = 0;
    const sleeps: number[] = [];
    const transport = createTransport(
      async () => {
        await Promise.resolve();
        attempts += 1;
        return attempts === 1
          ? response(429, 'secret upstream body', { 'retry-after': '0' })
          : response(200, 'ok');
      },
      {
        sleep: (milliseconds) => {
          sleeps.push(milliseconds);
          return Promise.resolve();
        },
      },
    );
    const result = await transport.request({
      method: 'GET',
      path: '/api/v4/account',
      effect: 'read',
      retryPolicy: {
        mode: 'safe-only',
        maxAttempts: 2,
        totalDeadlineMs: 1000,
        baseDelayMs: 500,
        maxDelayMs: 500,
        retryableMethods: ['GET'],
        retryableEffects: ['read'],
        retryableStatusCodes: [429],
        honorRetryAfter: true,
      },
    });
    expect(result.text()).toBe('ok');
    expect(attempts).toBe(2);
    expect(sleeps.some((milliseconds) => milliseconds > 0 && milliseconds < 500)).toBe(true);
  });

  it('reports unknown outcome after a dispatched mutation loses its response', async () => {
    const transport = createTransport(async () => {
      await Promise.resolve();
      throw new Error('socket closed');
    });
    await expect(
      transport.request({ method: 'POST', path: '/api/v4/leads', effect: 'create-or-action' }),
    ).rejects.toMatchObject({
      code: 'UNKNOWN_OUTCOME',
      retryability: 'after-reconciliation',
    });
  });

  it('maps mutation cancellation after dispatch to unknown outcome and preserves pre-dispatch cancellation', async () => {
    const controller = new AbortController();
    let markStarted: (() => void) | undefined;
    const requestStarted = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    const dispatched = createTransport(async (_input, init) => {
      markStarted?.();
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener(
          'abort',
          () => reject(new DOMException('aborted', 'AbortError')),
          { once: true },
        );
      });
    });
    const dispatchedRequest = dispatched.request({
      method: 'POST',
      path: '/api/v4/leads',
      effect: 'create-or-action',
      signal: controller.signal,
    });
    await requestStarted;
    controller.abort(new DOMException('caller cancelled', 'AbortError'));
    await expect(dispatchedRequest).rejects.toMatchObject({ code: 'UNKNOWN_OUTCOME' });

    const preCancelled = new AbortController();
    preCancelled.abort(new DOMException('caller cancelled', 'AbortError'));
    let preDispatches = 0;
    const preDispatch = createTransport(() => {
      preDispatches += 1;
      return Promise.resolve(response(200));
    });
    await expect(
      preDispatch.request({
        method: 'POST',
        path: '/api/v4/leads',
        effect: 'create-or-action',
        signal: preCancelled.signal,
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(preDispatches).toBe(0);
  });

  it('keeps a pre-dispatch deadline bounded while waiting for the account lock', async () => {
    const lock = {
      acquire: (signal?: AbortSignal) =>
        new Promise<{
          readonly path: string;
          release(): Promise<void>;
        }>((_resolve, reject) => {
          signal?.addEventListener(
            'abort',
            () =>
              reject(
                signal.reason instanceof Error
                  ? signal.reason
                  : new DOMException('aborted', 'AbortError'),
              ),
            { once: true },
          );
        }),
    };
    let dispatches = 0;
    const transport = createTransport(
      () => {
        dispatches += 1;
        return Promise.resolve(response(200));
      },
      { accountLock: lock, defaultTimeoutMs: 10 },
    );
    await expect(
      transport.request({ method: 'POST', path: '/api/v4/leads', effect: 'create-or-action' }),
    ).rejects.toMatchObject({ code: 'TIMEOUT' });
    expect(dispatches).toBe(0);
  });

  it('times out a safe read without treating a caller cancellation as a retry', async () => {
    let attempts = 0;
    const transport = createTransport(
      async (_input, init) => {
        attempts += 1;
        await new Promise<void>((resolve, reject) => {
          init?.signal?.addEventListener(
            'abort',
            () => reject(new DOMException('aborted', 'AbortError')),
            {
              once: true,
            },
          );
        });
        return response(200);
      },
      {
        defaultTimeoutMs: 10,
        accountLock: {
          acquire: () =>
            Promise.resolve({
              path: 'test-lock',
              reserveDispatch: () => Promise.resolve(),
              release: () => Promise.resolve(),
            }),
        },
      },
    );
    await expect(
      transport.request({
        method: 'GET',
        path: '/api/v4/account',
        effect: 'read',
        retryPolicy: {
          mode: 'safe-only',
          maxAttempts: 2,
          totalDeadlineMs: 20,
          baseDelayMs: 1,
          maxDelayMs: 2,
          retryableMethods: ['GET'],
          retryableEffects: ['read'],
          retryableStatusCodes: [408],
          honorRetryAfter: true,
        },
      }),
    ).rejects.toMatchObject({ code: 'TIMEOUT' });
    expect(attempts).toBeGreaterThanOrEqual(1);
  });
});
