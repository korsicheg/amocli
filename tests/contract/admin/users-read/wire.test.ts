import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import {
  compileUsersReadRequest,
  composeUsersRead,
  createUsersReadWorkflowHandlers,
  parseUsersReadResponse,
  userOperationIds,
} from '../../../../src/operations/admin/users-read/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import type { BoundedHttpResponse, TransportRequest } from '../../../../src/transport/client.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
const signal = new AbortController().signal;
const list = userOperationIds.Users_list;
const get = userOperationIds.Users_getById;

function response(
  value: unknown,
  status = 200,
  contentType = 'application/json',
): BoundedHttpResponse {
  const body = new TextEncoder().encode(JSON.stringify(value));
  return {
    status,
    statusText: status === 200 ? 'OK' : 'Unavailable',
    headers: new Headers({ 'content-type': contentType }),
    url: 'https://example.amocrm.com/api/v4/users',
    body,
    attempts: 1,
    text: () => new TextDecoder().decode(body),
    json: () => JSON.parse(new TextDecoder().decode(body)) as unknown,
  };
}

describe('user read wire workflows', () => {
  it('emits exact read paths, evidenced query parameters and safe retry policy', () => {
    const listRequest = compileUsersReadRequest(
      list,
      { limit: 50, page: 2, with: 'groups,roles' },
      account.identity.accountId,
      signal,
    );
    expect(listRequest).toMatchObject({
      accountId: '12345',
      method: 'GET',
      path: '/api/v4/users',
      effect: 'read',
      operationId: list,
      headers: { accept: 'application/json' },
      signal,
    });
    expect(listRequest.query).toBeInstanceOf(URLSearchParams);
    if (!(listRequest.query instanceof URLSearchParams)) throw new Error('user list query missing');
    expect(listRequest.query.toString()).toBe('limit=50&page=2&with=groups%2Croles');
    expect(listRequest.retryPolicy).toMatchObject({
      mode: 'safe-only',
      maxAttempts: 3,
      retryableMethods: ['GET'],
      retryableEffects: ['read'],
      retryableStatusCodes: [408, 429, 500, 502, 503, 504],
    });

    const getRequest = compileUsersReadRequest(
      get,
      { id: Number.MAX_SAFE_INTEGER, with: 'groups,roles' },
      account.identity.accountId,
      signal,
    );
    expect(getRequest).toMatchObject({
      method: 'GET',
      path: '/api/v4/users/9007199254740991',
      headers: { accept: 'application/json' },
    });
    expect(getRequest.retryPolicy).toMatchObject({ maxAttempts: 3 });
  });

  it('uses custom read handlers and maps authentication, rights and response failures', async () => {
    const captures: TransportRequest[] = [];
    const composition = composeUsersRead(generatedRegistry, {
      request: (request, observer) => {
        captures.push(request);
        observer?.onDispatch();
        return Promise.resolve(
          request.operationId === list
            ? response({ _embedded: { users: [] }, _links: {} })
            : response({ id: 101, name: 'Alice' }),
        );
      },
    });
    const handlers = createUsersReadWorkflowHandlers(
      {
        request: (request, observer) => {
          captures.push(request);
          observer?.onDispatch();
          return Promise.resolve(response({ _embedded: { users: [] }, _links: {} }));
        },
      },
      undefined,
      composition.registry,
    );
    const operation = composition.registry.operations[list];
    if (operation === undefined) throw new Error('user list operation missing');
    const output = await handlers[list]?.({
      operation,
      arguments: { limit: 10 },
      accountId: account.identity.accountId,
      signal,
      observer: { onDispatch: () => undefined },
    });
    expect(output?.result).toMatchObject({
      outcome: 'success',
      value: { _embedded: { users: [] } },
    });
    expect(output?.dispatched).toBe(true);
    expect(captures[0]).toMatchObject({ method: 'GET', path: '/api/v4/users' });

    expect(parseUsersReadResponse(list, response({ error: 'bad credentials' }, 401))).toMatchObject(
      {
        outcome: 'error',
        error: { code: 'AUTHENTICATION_ERROR', status: 401 },
      },
    );
    expect(
      parseUsersReadResponse(list, response({ error: 'insufficient rights' }, 403)),
    ).toMatchObject({
      outcome: 'error',
      error: {
        code: 'AUTHENTICATION_ERROR',
        status: 403,
        details: { reason: 'upstream-rights' },
      },
    });
    expect(parseUsersReadResponse(list, response({ error: 'invalid' }, 422))).toMatchObject({
      outcome: 'error',
      error: { code: 'VALIDATION_ERROR', status: 422 },
    });
    expect(parseUsersReadResponse(list, response({}, 200, 'text/plain'))).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE' },
    });
    expect(
      parseUsersReadResponse(list, {
        ...response(undefined, 204),
        body: new Uint8Array(),
      }),
    ).toMatchObject({ outcome: 'success' });
  });

  it('maps a read transport failure to a bounded normalized error without throwing', async () => {
    const composition = composeUsersRead(generatedRegistry, {
      request: () => Promise.reject(new Error('read connection failed')),
    });
    const operation = composition.registry.operations[get];
    if (operation === undefined) throw new Error('user get operation missing');
    const output = await composition.customWorkflowHandlers[get]?.({
      operation,
      arguments: { id: 101 },
      accountId: account.identity.accountId,
      signal,
      observer: { onDispatch: () => undefined },
    });
    expect(output?.result).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE', details: { reason: 'read-transport-failure' } },
    });
  });
});
