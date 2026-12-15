import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import {
  compileCustomerSegmentsWriteRequest,
  composeCustomerSegmentsWrite,
  createCustomerSegmentsWriteWorkflowHandlers,
  customerSegmentsWriteOperationIds,
  parseCustomerSegmentsWriteResponse,
} from '../../../../src/operations/customer-config/segments-write/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import type { BoundedHttpResponse, TransportRequest } from '../../../../src/transport/client.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
const signal = new AbortController().signal;
const create = customerSegmentsWriteOperationIds.CustomerSegments_create;
const updateById = customerSegmentsWriteOperationIds.CustomerSegments_updateById;
const deleteById = customerSegmentsWriteOperationIds.CustomerSegments_deleteById;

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
    url: 'https://example.amocrm.com/api/v4/customers/segments',
    body,
    attempts: 1,
    text: () => new TextDecoder().decode(body),
    json: () => JSON.parse(new TextDecoder().decode(body)) as unknown,
  };
}

function created(overrides: Record<string, unknown> = {}) {
  return {
    id: 301,
    created_at: 1714694400,
    updated_at: 1714694400,
    account_id: 12345,
    name: 'VIP',
    color: 'ae003f',
    available_products_price_types: [],
    customers_count: 0,
    custom_fields_values: [],
    _links: {},
    ...overrides,
  };
}

describe('customer segment mutation wire workflows', () => {
  it('emits exact create, replacement update, and explicit delete requests without retries', () => {
    const createRequest = compileCustomerSegmentsWriteRequest(
      create,
      { body: { name: 'VIP', color: '#00ff00', available_products_price_types: [] } },
      account.identity.accountId,
      signal,
    );
    expect(createRequest).toMatchObject({
      method: 'POST',
      path: '/api/v4/customers/segments',
      effect: 'create-or-action',
      operationId: create,
      headers: { accept: 'application/hal+json', 'content-type': 'application/json' },
      body: '{"name":"VIP","color":"#00ff00","available_products_price_types":[]}',

      signal,
    });
    expect(createRequest.retryPolicy).toBeUndefined();

    const updateRequest = compileCustomerSegmentsWriteRequest(
      updateById,
      { id: 301, body: { custom_fields_values: [] } },
      account.identity.accountId,
      signal,
    );
    expect(updateRequest).toMatchObject({
      method: 'PATCH',
      path: '/api/v4/customers/segments/301',
      effect: 'update',
      operationId: updateById,
      headers: { accept: 'application/hal+json', 'content-type': 'application/json' },
      body: '{"custom_fields_values":[]}',
      signal,
    });
    expect(updateRequest.retryPolicy).toBeUndefined();

    const deleteRequest = compileCustomerSegmentsWriteRequest(
      deleteById,
      { id: Number.MAX_SAFE_INTEGER },
      account.identity.accountId,
      signal,
    );
    expect(deleteRequest).toMatchObject({
      method: 'DELETE',
      path: '/api/v4/customers/segments/9007199254740991',
      effect: 'delete-or-unlink',
      operationId: deleteById,
      headers: { accept: 'application/hal+json' },

      signal,
    });
    expect(deleteRequest.body).toBeUndefined();
    expect(deleteRequest.retryPolicy).toBeUndefined();
  });

  it('requires bare create/update readbacks and treats an empty 204 delete as success', () => {
    expect(parseCustomerSegmentsWriteResponse(create, response(created()))).toMatchObject({
      outcome: 'success',
      value: { id: 301, name: 'VIP' },
    });
    expect(
      parseCustomerSegmentsWriteResponse(updateById, response(created()), {
        responseShape: 'entity',
        targetId: 301,
      }),
    ).toMatchObject({
      outcome: 'success',
    });
    for (const responseValue of [created({ id: 302 }), created({ request_id: 'wrong' })]) {
      expect(
        parseCustomerSegmentsWriteResponse(updateById, response(responseValue), {
          responseShape: 'entity',
          targetId: 301,
          requestId: 'segment-update-1',
        }),
      ).toMatchObject({
        outcome: 'error',
        error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-correlation-invalid' } },
      });
    }
    expect(parseCustomerSegmentsWriteResponse(deleteById, response(undefined, 204))).toMatchObject({
      outcome: 'success',
    });
    expect(
      parseCustomerSegmentsWriteResponse(
        create,
        response({ _embedded: { segments: [{ id: 301 }] } }),
      ),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
    });
    expect(parseCustomerSegmentsWriteResponse(deleteById, response({}))).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'delete-response-invalid' } },
    });
    expect(parseCustomerSegmentsWriteResponse(updateById, response({}, 201))).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
    });
  });

  it('maps feature gates and known validation/throttle failures', () => {
    for (const operationId of [create, updateById, deleteById]) {
      expect(parseCustomerSegmentsWriteResponse(operationId, response({}, 402))).toMatchObject({
        outcome: 'error',
        error: { code: 'FEATURE_UNAVAILABLE', status: 402, retryability: 'never' },
      });
      expect(parseCustomerSegmentsWriteResponse(operationId, response({}, 404))).toMatchObject({
        outcome: 'error',
        error: { code: 'UPSTREAM_FAILURE', status: 404, retryability: 'never' },
      });
    }
    expect(parseCustomerSegmentsWriteResponse(create, response({}, 403))).toMatchObject({
      outcome: 'error',
      error: { code: 'AUTHENTICATION_ERROR', status: 403, details: { reason: 'upstream-rights' } },
    });
    expect(parseCustomerSegmentsWriteResponse(create, response({}, 422))).toMatchObject({
      outcome: 'error',
      error: { code: 'VALIDATION_ERROR', status: 422, retryability: 'never' },
    });
    expect(parseCustomerSegmentsWriteResponse(deleteById, response({}, 429))).toMatchObject({
      outcome: 'error',
      error: { code: 'THROTTLED', status: 429, retryability: 'never' },
    });
  });

  it('returns UNKNOWN_OUTCOME for ambiguous HTTP dispatch results and invalid mutation readbacks', () => {
    for (const status of [408, 500, 502, 503, 504]) {
      expect(parseCustomerSegmentsWriteResponse(updateById, response({}, status))).toMatchObject({
        outcome: 'error',
        error: { code: 'UNKNOWN_OUTCOME', status, retryability: 'after-reconciliation' },
      });
    }
    expect(
      parseCustomerSegmentsWriteResponse(create, response(created(), 200, 'text/plain')),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-media-type-invalid' } },
    });
    expect(
      parseCustomerSegmentsWriteResponse(create, response({ _embedded: { segments: [{}] } })),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-schema-invalid' } },
    });
  });

  it('preserves pre-dispatch failures and converts post-dispatch failures to unknown outcome', async () => {
    const captures: TransportRequest[] = [];
    const composition = composeCustomerSegmentsWrite(generatedRegistry, {
      request: (request, observer) => {
        captures.push(request);
        observer?.onDispatch();
        return Promise.reject(new Error('connection lost'));
      },
    });
    const handlers = createCustomerSegmentsWriteWorkflowHandlers(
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
    if (operation === undefined) throw new Error('customer segment delete operation missing');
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
    if (updateOperation === undefined) throw new Error('customer segment update operation missing');
    let resolveUpdateResponse: (value: BoundedHttpResponse) => void = () => undefined;
    const updateResponsePromise = new Promise<BoundedHttpResponse>((resolve) => {
      resolveUpdateResponse = resolve;
    });
    const snapshotUpdateHandlers = createCustomerSegmentsWriteWorkflowHandlers(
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
    } = { id: 301, body: { name: 'VIP', request_id: 'segment-update-1' } };
    const snapshotUpdatePending = snapshotUpdateHandlers[updateById]?.({
      operation: updateOperation,
      arguments: snapshotUpdateArguments,
      accountId: account.identity.accountId,
      signal,
      observer: { onDispatch: () => undefined },
    });
    if (snapshotUpdatePending === undefined)
      throw new Error('customer segment update handler missing');
    snapshotUpdateArguments.id = 302;
    snapshotUpdateArguments.body.request_id = 'changed-after-dispatch';
    resolveUpdateResponse(response(created({ request_id: 'segment-update-1' })));
    await expect(snapshotUpdatePending).resolves.toMatchObject({
      dispatched: true,
      result: { outcome: 'success' },
    });

    const preDispatch = createCustomerSegmentsWriteWorkflowHandlers(
      { request: () => Promise.reject(new Error('not dispatched')) },
      undefined,
      composition.registry,
    );
    await expect(
      preDispatch[updateById]?.({
        operation: composition.registry.operations[updateById]!,
        arguments: { id: 301, body: { name: 'VIP' } },
        accountId: account.identity.accountId,
        signal,
        observer: { onDispatch: () => undefined },
      }),
    ).rejects.toThrow('not dispatched');
  });
});
