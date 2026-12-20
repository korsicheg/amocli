import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import {
  usersCreateId,
  compileUsersCreateRequest,
  composeUsersCreate,
  correlateUsersCreateArguments,
  createUsersCreateWorkflowHandlers,
  parseUsersCreateResponse,
} from '../../../../src/operations/admin/users-write/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import type { BoundedHttpResponse, TransportRequest } from '../../../../src/transport/client.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
const signal = new AbortController().signal;
const syntheticPassword = 'SyntheticPassword1';

function response(
  value: unknown,
  status = 200,
  contentType = 'application/hal+json',
): BoundedHttpResponse {
  const body =
    value === undefined ? new Uint8Array() : new TextEncoder().encode(JSON.stringify(value));
  return {
    status,
    statusText: status === 200 ? 'OK' : 'Unavailable',
    headers: new Headers(contentType === '' ? {} : { 'content-type': contentType }),
    url: 'https://example.amocrm.com/api/v4/users',
    body,
    attempts: 1,
    text: () => new TextDecoder().decode(body),
    json: () => JSON.parse(new TextDecoder().decode(body)) as unknown,
  };
}

function body(overrides: Record<string, unknown> = {}) {
  return {
    body: [
      {
        name: 'Alice Example',
        email: 'alice@example.test',
        password: syntheticPassword,
        ...overrides,
      },
    ],
  };
}

function createdUser(requestId?: string, overrides: Record<string, unknown> = {}) {
  return {
    id: 101,
    ...(requestId === undefined ? {} : { request_id: requestId }),
    name: 'Alice Example',
    email: 'alice@example.test',
    ...overrides,
  };
}

describe('users-write wire workflows', () => {
  it('emits the exact official root path, JSON batch body, correlation, and no retry policy', () => {
    const request = compileUsersCreateRequest(
      usersCreateId,
      body({ request_id: 'client-1', lang: 'en', rights: { role_id: 8, group_id: 7 } }),
      account.identity.accountId,
      signal,
    );
    expect(request).toMatchObject({
      accountId: '12345',
      method: 'POST',
      path: '/api/v4/users',
      effect: 'create-or-action',
      operationId: usersCreateId,
      headers: { accept: 'application/hal+json', 'content-type': 'application/json' },
      body: '[{"name":"Alice Example","email":"alice@example.test","password":"SyntheticPassword1","request_id":"client-1","lang":"en","rights":{"role_id":8,"group_id":7}}]',
      signal,
    });
    expect(request.retryPolicy).toBeUndefined();

    const generated = correlateUsersCreateArguments(body());
    const generatedRequest = compileUsersCreateRequest(
      usersCreateId,
      body(),
      account.identity.accountId,
      signal,
    );
    expect(generated.correlation.requestIds[0]).toEqual({
      requestId: 'amocli-t18b-1',
      provided: false,
    });
    expect(generatedRequest.body).toBe(
      '[{"name":"Alice Example","email":"alice@example.test","password":"SyntheticPassword1"}]',
    );
  });

  it('tracks explicit and generated IDs with exact, positional-only response correlation', () => {
    const mixed = correlateUsersCreateArguments({
      body: [
        {
          name: 'Explicit User',
          email: 'explicit@example.test',
          password: syntheticPassword,
          request_id: 'explicit-1',
        },
        {
          name: 'Generated User',
          email: 'generated@example.test',
          password: syntheticPassword,
        },
      ],
    });
    expect(mixed.correlation.requestIds).toEqual([
      { requestId: 'explicit-1', provided: true },
      { requestId: 'amocli-t18b-2', provided: false },
    ]);
    const exact = {
      kind: 'create' as const,
      count: 2,
      requestIds: mixed.correlation.requestIds,
    };
    const responseUsers = (requestIds: readonly string[]) => ({
      _embedded: {
        users: requestIds.map((requestId, index) => createdUser(requestId, { id: 101 + index })),
      },
    });
    expect(
      parseUsersCreateResponse(usersCreateId, response(responseUsers(['explicit-1', '1'])), exact),
    ).toMatchObject({
      outcome: 'success',
    });
    for (const requestIds of [
      ['0', '1'],
      ['explicit-1', 'amocli-t18b-2'],
      ['explicit-1', 'explicit-1'],
      ['amocli-t18b-2', '1'],
    ]) {
      expect(
        parseUsersCreateResponse(usersCreateId, response(responseUsers(requestIds)), exact),
      ).toMatchObject({
        outcome: 'error',
        error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-correlation-invalid' } },
      });
    }
    expect(
      parseUsersCreateResponse(
        usersCreateId,
        response({
          _embedded: {
            users: [createdUser('explicit-1', { id: 101 }), createdUser(undefined, { id: 102 })],
          },
        }),
        exact,
      ),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-correlation-invalid' } },
    });
  });

  it('parses correlated responses, redacts password fields, and separates known errors', () => {
    const correlation = {
      kind: 'create' as const,
      count: 1,
      requestIds: [{ requestId: 'client-1', provided: true }],
    };
    const result = parseUsersCreateResponse(
      usersCreateId,
      response({
        _embedded: {
          users: [createdUser('client-1', { password: syntheticPassword })],
        },
      }),
      correlation,
    );
    expect(result).toMatchObject({
      outcome: 'success',
      value: {
        _embedded: {
          users: [{ id: 101, request_id: 'client-1', password: '[REDACTED]' }],
        },
      },
    });
    expect(JSON.stringify(result)).not.toContain(syntheticPassword);

    expect(
      parseUsersCreateResponse(usersCreateId, response({ error: 'invalid' }, 400)),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'VALIDATION_ERROR', status: 400, retryability: 'never' },
    });
    expect(
      parseUsersCreateResponse(usersCreateId, response({ error: 'not entitled' }, 402)),
    ).toMatchObject({
      outcome: 'error',
      error: {
        code: 'FEATURE_UNAVAILABLE',
        status: 402,
        details: { reason: 'upstream-feature-unavailable' },
      },
    });
    expect(
      parseUsersCreateResponse(usersCreateId, response({ error: 'rights' }, 403)),
    ).toMatchObject({
      outcome: 'error',
      error: {
        code: 'AUTHENTICATION_ERROR',
        status: 403,
        details: { reason: 'upstream-rights' },
      },
    });
    expect(parseUsersCreateResponse(usersCreateId, response({ error: 'bad' }, 422))).toMatchObject({
      outcome: 'error',
      error: { code: 'VALIDATION_ERROR', status: 422 },
    });
  });

  it('turns malformed or mismatched mutation responses into reconciliation-required outcomes', () => {
    const correlation = {
      kind: 'create' as const,
      count: 1,
      requestIds: [{ requestId: 'client-1', provided: true }],
    };
    expect(parseUsersCreateResponse(usersCreateId, response(undefined), correlation)).toMatchObject(
      {
        outcome: 'error',
        error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
      },
    );
    expect(
      parseUsersCreateResponse(
        usersCreateId,
        response({ _embedded: { users: [createdUser('other')] } }),
        correlation,
      ),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-correlation-invalid' } },
    });
    expect(
      parseUsersCreateResponse(
        usersCreateId,
        response({ _embedded: { users: [createdUser('client-1')] } }, 200, 'text/plain'),
        correlation,
      ),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-media-type-invalid' } },
    });
  });

  it('uses the custom mutation handler and reports a dispatched transport failure as unknown', async () => {
    const captures: TransportRequest[] = [];
    const composition = composeUsersCreate(generatedRegistry, {
      request: (request, observer) => {
        captures.push(request);
        observer?.onDispatch();
        return Promise.reject(new Error('connection lost after dispatch'));
      },
    });
    const operation = composition.registry.operations[usersCreateId];
    if (operation === undefined) throw new Error('users-create operation missing');
    let observations = 0;
    const handlers = createUsersCreateWorkflowHandlers(
      {
        request: (request, observer) => {
          captures.push(request);
          observer?.onDispatch();
          return Promise.reject(new Error('connection lost after dispatch'));
        },
      },
      undefined,
      composition.registry,
    );
    const output = await handlers[usersCreateId]?.({
      operation,
      arguments: body({ request_id: 'client-1' }),
      accountId: account.identity.accountId,
      signal,
      observer: { onDispatch: () => (observations += 1) },
    });
    expect(output).toMatchObject({
      dispatched: true,
      result: {
        outcome: 'error',
        error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
      },
    });
    expect(captures).toHaveLength(1);
    expect(observations).toBe(1);
    expect(captures[0]).toMatchObject({ method: 'POST', path: '/api/v4/users' });
    expect(captures[0]?.retryPolicy).toBeUndefined();
  });
});
