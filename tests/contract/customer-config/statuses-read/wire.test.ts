import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import {
  compileCustomerStatusesReadRequest,
  composeCustomerStatusesRead,
  createCustomerStatusesReadWorkflowHandlers,
  customerStatusesReadOperationIds,
  parseCustomerStatusesReadResponse,
} from '../../../../src/operations/customer-config/statuses-read/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import type { BoundedHttpResponse, TransportRequest } from '../../../../src/transport/client.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
const signal = new AbortController().signal;
const list = customerStatusesReadOperationIds.CustomerStatuses_list;
const get = customerStatusesReadOperationIds.CustomerStatuses_getById;

function response(
  value: unknown,
  status = 200,
  contentType = 'application/hal+json',
): BoundedHttpResponse {
  const body =
    value === undefined ? new Uint8Array() : new TextEncoder().encode(JSON.stringify(value));
  return {
    status,
    statusText: status === 200 ? 'OK' : status === 204 ? 'No Content' : 'Unavailable',
    headers: new Headers(contentType === '' ? {} : { 'content-type': contentType }),
    url: 'https://example.amocrm.com/api/v4/customers/statuses',
    body,
    attempts: 1,
    text: () => new TextDecoder().decode(body),
    json: () => JSON.parse(new TextDecoder().decode(body)) as unknown,
  };
}

const status = {
  id: 301,
  name: 'Qualified',
  sort: 10,
  is_default: false,
  conditions: [],
  color: '#00ff00',
  type: 0,
  account_id: 12345,
  _links: {},
};
const collection = {
  _embedded: { statuses: [status] },
  _links: { self: { href: '/api/v4/customers/statuses' } },
};

describe('customer status read wire workflows', () => {
  it('emits exact bodyless paths and safe retry policy without invented query parameters', () => {
    const listRequest = compileCustomerStatusesReadRequest(
      list,
      {},
      account.identity.accountId,
      signal,
    );
    expect(listRequest).toMatchObject({
      accountId: '12345',
      method: 'GET',
      path: '/api/v4/customers/statuses',
      effect: 'read',
      operationId: list,
      headers: { accept: 'application/hal+json' },

      signal,
    });
    expect(listRequest.query).toBeUndefined();
    expect(listRequest.body).toBeUndefined();
    expect(listRequest.retryPolicy).toMatchObject({
      mode: 'safe-only',
      maxAttempts: 3,
      totalDeadlineMs: 30_000,
      retryableMethods: ['GET'],
      retryableEffects: ['read'],
      retryableStatusCodes: [408, 429, 500, 502, 503, 504],
      honorRetryAfter: true,
    });

    const getRequest = compileCustomerStatusesReadRequest(
      get,
      { id: Number.MAX_SAFE_INTEGER },
      account.identity.accountId,
      signal,
    );
    expect(getRequest).toMatchObject({
      method: 'GET',
      path: '/api/v4/customers/statuses/9007199254740991',
      effect: 'read',
      headers: { accept: 'application/hal+json' },

      signal,
    });
    expect(getRequest.query).toBeUndefined();
    expect(getRequest.body).toBeUndefined();
    expect(getRequest.retryPolicy).toMatchObject({ maxAttempts: 3 });
  });

  it('requires documented 200 HAL bodies and maps feature-gated and malformed responses', () => {
    expect(parseCustomerStatusesReadResponse(list, response(collection))).toMatchObject({
      outcome: 'success',
      value: collection,
    });
    expect(parseCustomerStatusesReadResponse(get, response(status))).toMatchObject({
      outcome: 'success',
      value: status,
    });
    for (const operationId of [list, get]) {
      expect(
        parseCustomerStatusesReadResponse(operationId, response({ error: 'tariff' }, 402)),
      ).toMatchObject({
        outcome: 'error',
        error: { code: 'FEATURE_UNAVAILABLE', status: 402, retryability: 'never' },
      });
      expect(
        parseCustomerStatusesReadResponse(operationId, response({ error: 'upstream' }, 404)),
      ).toMatchObject({
        outcome: 'error',
        error: { code: 'UPSTREAM_FAILURE', status: 404, retryability: 'never' },
      });
    }
    expect(parseCustomerStatusesReadResponse(list, response({ error: 'bad' }, 401))).toMatchObject({
      outcome: 'error',
      error: { code: 'AUTHENTICATION_ERROR', status: 401 },
    });
    expect(
      parseCustomerStatusesReadResponse(list, response({ error: 'permission' }, 403)),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'AUTHENTICATION_ERROR', status: 403, details: { reason: 'upstream-rights' } },
    });
    expect(
      parseCustomerStatusesReadResponse(list, response({ error: 'disabled' }, 422)),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'FEATURE_UNAVAILABLE', status: 422 },
    });
    expect(parseCustomerStatusesReadResponse(list, response(undefined, 200))).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE', details: { reason: 'response-body-empty' } },
    });
    expect(
      parseCustomerStatusesReadResponse(list, response(collection, 200, 'application/json')),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE', details: { reason: 'response-media-type-invalid' } },
    });
    expect(parseCustomerStatusesReadResponse(list, response({}, 204))).toMatchObject({
      outcome: 'error',
      error: {
        code: 'UPSTREAM_FAILURE',
        status: 204,
        details: { reason: 'response-status-invalid' },
      },
    });
    expect(parseCustomerStatusesReadResponse(list, response({ _embedded: {} }))).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE', details: { reason: 'response-schema-invalid' } },
    });
    for (const ambiguousStatus of [408, 500, 502, 503, 504]) {
      expect(
        parseCustomerStatusesReadResponse(get, response({ error: 'retry' }, ambiguousStatus)),
      ).toMatchObject({
        outcome: 'error',
        error: {
          code: ambiguousStatus === 408 ? 'TIMEOUT' : 'UPSTREAM_FAILURE',
          status: ambiguousStatus,
        },
      });
    }
  });

  it('uses custom read handlers and preserves pre-dispatch transport failures', async () => {
    const captures: TransportRequest[] = [];
    const composition = composeCustomerStatusesRead(generatedRegistry, {
      request: (request, observer) => {
        captures.push(request);
        observer?.onDispatch();
        return Promise.resolve(response(collection));
      },
    });
    const handlers = createCustomerStatusesReadWorkflowHandlers(
      {
        request: (request, observer) => {
          captures.push(request);
          observer?.onDispatch();
          return Promise.resolve(response(collection));
        },
      },
      undefined,
      composition.registry,
    );
    const operation = composition.registry.operations[list];
    if (operation === undefined) throw new Error('customer status list operation missing');
    const output = await handlers[list]?.({
      operation,
      arguments: {},
      accountId: account.identity.accountId,
      signal,
      observer: { onDispatch: () => undefined },
    });
    expect(output).toMatchObject({
      dispatched: true,
      result: { outcome: 'success', value: collection },
    });
    expect(captures[0]).toMatchObject({ method: 'GET', path: '/api/v4/customers/statuses' });

    const getOperation = composition.registry.operations[get];
    if (getOperation === undefined) throw new Error('customer status get operation missing');
    const getHandlers = createCustomerStatusesReadWorkflowHandlers(
      {
        request: (request, observer) => {
          observer?.onDispatch();
          return Promise.resolve(response({ ...status, id: 302 }));
        },
      },
      undefined,
      composition.registry,
    );
    const mismatched = await getHandlers[get]?.({
      operation: getOperation,
      arguments: { id: 301 },
      accountId: account.identity.accountId,
      signal,
      observer: { onDispatch: () => undefined },
    });
    expect(mismatched).toMatchObject({
      dispatched: true,
      result: {
        outcome: 'error',
        error: { code: 'UPSTREAM_FAILURE', details: { reason: 'response-correlation-invalid' } },
      },
    });

    const matchingHandlers = createCustomerStatusesReadWorkflowHandlers(
      {
        request: (_request, observer) => {
          observer?.onDispatch();
          return Promise.resolve(response(status));
        },
      },
      undefined,
      composition.registry,
    );
    const matching = await matchingHandlers[get]?.({
      operation: getOperation,
      arguments: { id: 301 },
      accountId: account.identity.accountId,
      signal,
      observer: { onDispatch: () => undefined },
    });
    expect(matching).toMatchObject({
      dispatched: true,
      result: { outcome: 'success', value: status },
    });

    let resolveStatusResponse: (value: BoundedHttpResponse) => void = () => undefined;
    const statusResponsePromise = new Promise<BoundedHttpResponse>((resolve) => {
      resolveStatusResponse = resolve;
    });
    const snapshotGetHandlers = createCustomerStatusesReadWorkflowHandlers(
      {
        request: (_request, observer) => {
          observer?.onDispatch();
          return statusResponsePromise;
        },
      },
      undefined,
      composition.registry,
    );
    const snapshotGetArguments: { id: number } = { id: 301 };
    const snapshotGetPending = snapshotGetHandlers[get]?.({
      operation: getOperation,
      arguments: snapshotGetArguments,
      accountId: account.identity.accountId,
      signal,
      observer: { onDispatch: () => undefined },
    });
    if (snapshotGetPending === undefined) throw new Error('customer status read handler missing');
    snapshotGetArguments.id = 302;
    resolveStatusResponse(response(status));
    await expect(snapshotGetPending).resolves.toMatchObject({
      dispatched: true,
      result: { outcome: 'success' },
    });

    const failingComposition = composeCustomerStatusesRead(generatedRegistry, {
      request: () => Promise.reject(new Error('read connection failed')),
    });
    const failingOperation = failingComposition.registry.operations[get];
    if (failingOperation === undefined) throw new Error('customer status get operation missing');
    const failed = await failingComposition.customWorkflowHandlers[get]?.({
      operation: failingOperation,
      arguments: { id: 301 },
      accountId: account.identity.accountId,
      signal,
      observer: { onDispatch: () => undefined },
    });
    expect(failed).toMatchObject({
      dispatched: false,
      result: { outcome: 'error', error: { code: 'UPSTREAM_FAILURE' } },
    });
  });
});
