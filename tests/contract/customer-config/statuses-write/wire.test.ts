import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import {
  compileCustomerStatusesWriteRequest,
  composeCustomerStatusesWrite,
  createCustomerStatusesWriteWorkflowHandlers,
  customerStatusesWriteOperationIds,
  parseCustomerStatusesWriteResponse,
} from '../../../../src/operations/customer-config/statuses-write/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import type { BoundedHttpResponse, TransportRequest } from '../../../../src/transport/client.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
const signal = new AbortController().signal;
const create = customerStatusesWriteOperationIds.CustomerStatuses_create;
const updateById = customerStatusesWriteOperationIds.CustomerStatuses_updateById;
const deleteById = customerStatusesWriteOperationIds.CustomerStatuses_deleteById;

function response(
  value: unknown,
  status = 200,
  contentType = 'application/hal+json',
): BoundedHttpResponse {
  const body =
    value === undefined ? new Uint8Array() : new TextEncoder().encode(JSON.stringify(value));
  return {
    status,
    statusText: status === 200 ? 'OK' : status === 408 ? 'Request Timeout' : 'Unavailable',
    headers: new Headers(contentType === '' ? {} : { 'content-type': contentType }),
    url: 'https://example.amocrm.com/api/v4/customers/statuses',
    body,
    attempts: 1,
    text: () => new TextDecoder().decode(body),
    json: () => JSON.parse(new TextDecoder().decode(body)) as unknown,
  };
}

function created(requestId = 'amocli-t17d-1') {
  return {
    _embedded: { statuses: [{ id: 301, request_id: requestId, _links: {} }] },
    _links: {},
  };
}

function updated(overrides: Record<string, unknown> = {}) {
  return {
    id: 301,
    name: 'Qualified',
    sort: 20,
    is_default: false,
    conditions: [],
    color: '#0000ff',
    type: 0,
    account_id: 12345,
    request_id: 'status-update-1',
    _links: {},
    ...overrides,
  };
}

describe('customer status mutation wire workflows', () => {
  it('emits exact create, update, and explicit delete requests without retries', () => {
    const createRequest = compileCustomerStatusesWriteRequest(
      create,
      { body: [{ name: 'Qualified', sort: 10, color: '#00ff00' }] },
      account.identity.accountId,
      signal,
    );
    expect(createRequest).toMatchObject({
      method: 'POST',
      path: '/api/v4/customers/statuses',
      effect: 'create-or-action',
      operationId: create,
      headers: { accept: 'application/hal+json', 'content-type': 'application/json' },

      body: '[{"name":"Qualified","sort":10,"color":"#00ff00","request_id":"amocli-t17d-1"}]',
      signal,
    });
    expect(createRequest.retryPolicy).toBeUndefined();

    const updateRequest = compileCustomerStatusesWriteRequest(
      updateById,
      { id: 301, body: { sort: 20, color: '#0000ff' } },
      account.identity.accountId,
      signal,
    );
    expect(updateRequest).toMatchObject({
      method: 'PATCH',
      path: '/api/v4/customers/statuses/301',
      effect: 'update',
      operationId: updateById,
      headers: { accept: 'application/hal+json', 'content-type': 'application/json' },

      body: '{"sort":20,"color":"#0000ff"}',
      signal,
    });
    expect(updateRequest.retryPolicy).toBeUndefined();

    const deleteRequest = compileCustomerStatusesWriteRequest(
      deleteById,
      { id: Number.MAX_SAFE_INTEGER },
      account.identity.accountId,
      signal,
    );
    expect(deleteRequest).toMatchObject({
      method: 'DELETE',
      path: '/api/v4/customers/statuses/9007199254740991',
      effect: 'delete-or-unlink',
      operationId: deleteById,
      headers: { accept: 'application/hal+json' },

      signal,
    });
    expect(deleteRequest.body).toBeUndefined();
    expect(deleteRequest.retryPolicy).toBeUndefined();
  });

  it('requires create ID/request-id batch correlation, validates bare updates, and accepts 204 deletes', () => {
    expect(
      parseCustomerStatusesWriteResponse(create, response(created()), {
        responseShape: 'collection',
        count: 1,
        requestIds: [{ requestId: 'amocli-t17d-1', provided: false }],
      }),
    ).toMatchObject({ outcome: 'success', value: { _embedded: { statuses: [{ id: 301 }] } } });
    expect(
      parseCustomerStatusesWriteResponse(updateById, response(updated()), {
        responseShape: 'entity',
        targetId: 301,
        requestId: 'status-update-1',
      }),
    ).toMatchObject({
      outcome: 'success',
    });
    for (const responseValue of [updated({ id: 302 }), updated({ request_id: 'wrong' })]) {
      expect(
        parseCustomerStatusesWriteResponse(updateById, response(responseValue), {
          responseShape: 'entity',
          targetId: 301,
          requestId: 'status-update-1',
        }),
      ).toMatchObject({
        outcome: 'error',
        error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-correlation-invalid' } },
      });
    }
    expect(parseCustomerStatusesWriteResponse(deleteById, response(undefined, 204))).toMatchObject({
      outcome: 'success',
    });
    expect(
      parseCustomerStatusesWriteResponse(create, response(created('wrong')), {
        responseShape: 'collection',
        count: 1,
        requestIds: [{ requestId: 'amocli-t17d-1', provided: false }],
      }),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
    });
    expect(
      parseCustomerStatusesWriteResponse(
        create,
        response({
          _embedded: { statuses: [{ id: 301, request_id: 'wrong' }] },
        }),
        {
          responseShape: 'collection',
          count: 1,
          requestIds: [{ requestId: 'amocli-t17d-1', provided: false }],
        },
      ),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-correlation-invalid' } },
    });
    expect(parseCustomerStatusesWriteResponse(deleteById, response(undefined, 200))).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'delete-response-invalid' } },
    });
    expect(parseCustomerStatusesWriteResponse(updateById, response({}, 201))).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
    });
  });

  it('matches create request IDs as an exact set independent of response order', () => {
    const correlation = {
      responseShape: 'collection' as const,
      count: 2,
      requestIds: [
        { requestId: 'status-a', provided: true },
        { requestId: 'status-b', provided: true },
      ],
    };
    const reordered = {
      _embedded: {
        statuses: [
          { id: 302, request_id: 'status-b' },
          { id: 301, request_id: 'status-a' },
        ],
      },
      _links: {},
    };
    expect(
      parseCustomerStatusesWriteResponse(create, response(reordered), correlation),
    ).toMatchObject({
      outcome: 'success',
    });

    expect(
      parseCustomerStatusesWriteResponse(
        create,
        response({ _embedded: { statuses: [{ id: 301, request_id: 'status-a' }, { id: 302 }] } }),
        correlation,
      ),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-schema-invalid' } },
    });

    for (const statuses of [
      [
        { id: 301, request_id: 'status-a' },
        { id: 302, request_id: 'unknown' },
      ],
      [
        { id: 301, request_id: 'status-a' },
        { id: 302, request_id: 'status-a' },
      ],
      [
        { id: 301, request_id: 'status-a' },
        { id: 301, request_id: 'status-b' },
      ],
    ]) {
      expect(
        parseCustomerStatusesWriteResponse(
          create,
          response({ _embedded: { statuses } }),
          correlation,
        ),
      ).toMatchObject({
        outcome: 'error',
        error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-correlation-invalid' } },
      });
    }
  });

  it('maps feature gates and known validation/throttle failures', () => {
    for (const operationId of [create, updateById, deleteById]) {
      expect(parseCustomerStatusesWriteResponse(operationId, response({}, 402))).toMatchObject({
        outcome: 'error',
        error: { code: 'FEATURE_UNAVAILABLE', status: 402, retryability: 'never' },
      });
      expect(parseCustomerStatusesWriteResponse(operationId, response({}, 404))).toMatchObject({
        outcome: 'error',
        error: { code: 'UPSTREAM_FAILURE', status: 404, retryability: 'never' },
      });
    }
    expect(parseCustomerStatusesWriteResponse(create, response({}, 403))).toMatchObject({
      outcome: 'error',
      error: { code: 'AUTHENTICATION_ERROR', status: 403, details: { reason: 'upstream-rights' } },
    });
    expect(parseCustomerStatusesWriteResponse(create, response({}, 422))).toMatchObject({
      outcome: 'error',
      error: { code: 'VALIDATION_ERROR', status: 422, retryability: 'never' },
    });
    expect(parseCustomerStatusesWriteResponse(deleteById, response({}, 429))).toMatchObject({
      outcome: 'error',
      error: { code: 'THROTTLED', status: 429, retryability: 'never' },
    });
  });

  it('returns UNKNOWN_OUTCOME for ambiguous HTTP dispatch results and invalid mutation readbacks', () => {
    for (const status of [408, 500, 502, 503, 504]) {
      expect(parseCustomerStatusesWriteResponse(updateById, response({}, status))).toMatchObject({
        outcome: 'error',
        error: { code: 'UNKNOWN_OUTCOME', status, retryability: 'after-reconciliation' },
      });
    }
    expect(
      parseCustomerStatusesWriteResponse(create, response(created(), 200, 'text/plain')),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-media-type-invalid' } },
    });
    expect(
      parseCustomerStatusesWriteResponse(create, response({ _embedded: { statuses: [{}] } })),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-schema-invalid' } },
    });
    expect(parseCustomerStatusesWriteResponse(deleteById, response(undefined))).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'delete-response-invalid' } },
    });
  });

  it('preserves pre-dispatch failures and converts post-dispatch failures to unknown outcome', async () => {
    const captures: TransportRequest[] = [];
    const composition = composeCustomerStatusesWrite(generatedRegistry, {
      request: (request, observer) => {
        captures.push(request);
        observer?.onDispatch();
        return Promise.reject(new Error('connection lost'));
      },
    });
    const handlers = createCustomerStatusesWriteWorkflowHandlers(
      {
        request: (request, observer) => {
          captures.push(request);
          observer?.onDispatch();
          return Promise.reject(new Error('connection lost'));
        },
      },
      undefined,
      composition.registry,
    );
    const operation = composition.registry.operations[deleteById];
    if (operation === undefined) throw new Error('customer status delete operation missing');
    const output = await handlers[deleteById]?.({
      operation,
      arguments: { id: 301 },
      accountId: account.identity.accountId,
      signal,
      observer: { onDispatch: () => undefined },
    });
    expect(output).toMatchObject({
      dispatched: true,
      result: {
        outcome: 'error',
        error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
      },
    });
    expect(captures).toHaveLength(1);

    const updateOperation = composition.registry.operations[updateById];
    if (updateOperation === undefined) throw new Error('customer status update operation missing');
    let resolveUpdateResponse: (value: BoundedHttpResponse) => void = () => undefined;
    const updateResponsePromise = new Promise<BoundedHttpResponse>((resolve) => {
      resolveUpdateResponse = resolve;
    });
    const snapshotUpdateHandlers = createCustomerStatusesWriteWorkflowHandlers(
      {
        request: (_request, observer) => {
          observer?.onDispatch();
          return updateResponsePromise;
        },
      },
      undefined,
      composition.registry,
    );
    const snapshotUpdateArguments: {
      id: number;
      body: { name: string; request_id: string };
    } = { id: 301, body: { name: 'Qualified', request_id: 'status-update-1' } };
    const snapshotUpdatePending = snapshotUpdateHandlers[updateById]?.({
      operation: updateOperation,
      arguments: snapshotUpdateArguments,
      accountId: account.identity.accountId,
      signal,
      observer: { onDispatch: () => undefined },
    });
    if (snapshotUpdatePending === undefined)
      throw new Error('customer status update handler missing');
    snapshotUpdateArguments.id = 302;
    snapshotUpdateArguments.body.request_id = 'changed-after-dispatch';
    resolveUpdateResponse(response(updated()));
    await expect(snapshotUpdatePending).resolves.toMatchObject({
      dispatched: true,
      result: { outcome: 'success' },
    });

    const preDispatch = createCustomerStatusesWriteWorkflowHandlers(
      { request: () => Promise.reject(new Error('not dispatched')) },
      undefined,
      composition.registry,
    );
    await expect(
      preDispatch[updateById]?.({
        operation: composition.registry.operations[updateById]!,
        arguments: { id: 301, body: { name: 'Qualified' } },
        accountId: account.identity.accountId,
        signal,
        observer: { onDispatch: () => undefined },
      }),
    ).rejects.toThrow('not dispatched');
  });
});
