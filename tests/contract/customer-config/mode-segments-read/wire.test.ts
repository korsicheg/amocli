import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import {
  compileCustomerConfigModeSegmentsRequest,
  composeCustomerConfigModeSegments,
  createCustomerConfigModeSegmentsWorkflowHandlers,
  customerConfigModeSegmentsOperationIds,
  parseCustomerConfigModeSegmentsResponse,
} from '../../../../src/operations/customer-config/mode-segments-read/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import type { BoundedHttpResponse, TransportRequest } from '../../../../src/transport/client.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
const signal = new AbortController().signal;
const mode = customerConfigModeSegmentsOperationIds.CustomersMode_setMode;
const list = customerConfigModeSegmentsOperationIds.CustomerSegments_list;
const get = customerConfigModeSegmentsOperationIds.CustomerSegments_getById;

function response(
  value: unknown,
  status = 200,
  contentType = 'application/hal+json',
): BoundedHttpResponse {
  const body =
    value === undefined ? new Uint8Array() : new TextEncoder().encode(JSON.stringify(value));
  return {
    status,
    statusText: status === 204 ? 'No Content' : status === 200 ? 'OK' : 'Unavailable',
    headers: new Headers(contentType === '' ? {} : { 'content-type': contentType }),
    url: 'https://example.amocrm.com/api/v4/customers/mode',
    body,
    attempts: 1,
    text: () => new TextDecoder().decode(body),
    json: () => JSON.parse(new TextDecoder().decode(body)) as unknown,
  };
}

function segment(overrides: Record<string, unknown> = {}) {
  return {
    id: 301,
    name: 'VIP customers',
    color: '#00ff00',
    created_at: 1714694400,
    updated_at: 1714694500,
    customers_count: 12,
    ...overrides,
  };
}

describe('customer config mode and segment wire workflows', () => {
  it('emits exact paths, mode JSON body, media types, and read-only retry policy', () => {
    const modeRequest = compileCustomerConfigModeSegmentsRequest(
      mode,
      { body: { is_enabled: true, mode: 'segments' } },
      account.identity.accountId,
      signal,
    );
    expect(modeRequest).toMatchObject({
      accountId: '12345',
      method: 'PATCH',
      path: '/api/v4/customers/mode',
      effect: 'update',
      operationId: mode,
      headers: { accept: 'application/hal+json', 'content-type': 'application/json' },

      body: '{"is_enabled":true,"mode":"segments"}',
      signal,
    });
    expect(modeRequest.retryPolicy).toBeUndefined();

    const listRequest = compileCustomerConfigModeSegmentsRequest(
      list,
      {},
      account.identity.accountId,
      signal,
    );
    expect(listRequest).toMatchObject({
      method: 'GET',
      path: '/api/v4/customers/segments',
      effect: 'read',
      operationId: list,
      headers: { accept: 'application/hal+json' },
    });
    expect(listRequest.query).toBeUndefined();
    expect(listRequest.retryPolicy).toMatchObject({
      mode: 'safe-only',
      maxAttempts: 3,
      retryableMethods: ['GET'],
      retryableEffects: ['read'],
    });

    const getRequest = compileCustomerConfigModeSegmentsRequest(
      get,
      { id: Number.MAX_SAFE_INTEGER },
      account.identity.accountId,
      signal,
    );
    expect(getRequest).toMatchObject({
      method: 'GET',
      path: '/api/v4/customers/segments/9007199254740991',
      headers: { accept: 'application/hal+json' },
    });
    expect(getRequest.retryPolicy).toMatchObject({ maxAttempts: 3 });
  });

  it('accepts JSON and HAL JSON success responses and preserves response identity', () => {
    expect(
      parseCustomerConfigModeSegmentsResponse(
        mode,
        response({ is_enabled: true, mode: 'segments' }, 200, 'application/hal+json'),
        { is_enabled: true, mode: 'segments' },
      ),
    ).toMatchObject({
      outcome: 'success',
      value: { is_enabled: true, mode: 'segments' },
    });
    expect(
      parseCustomerConfigModeSegmentsResponse(
        list,
        response({ _embedded: { segments: [segment()] }, _links: {} }, 200, 'application/hal+json'),
      ),
    ).toMatchObject({ outcome: 'success', value: { _embedded: { segments: [{ id: 301 }] } } });
    expect(
      parseCustomerConfigModeSegmentsResponse(
        get,
        response(segment(), 200, 'application/hal+json'),
        undefined,
        301,
      ),
    ).toMatchObject({
      outcome: 'success',
      value: { id: 301 },
    });
    expect(
      parseCustomerConfigModeSegmentsResponse(
        get,
        response(segment({ id: 302 }), 200, 'application/hal+json'),
        undefined,
        301,
      ),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE', details: { reason: 'response-correlation-invalid' } },
    });
    expect(
      parseCustomerConfigModeSegmentsResponse(
        mode,
        response({ is_enabled: false, mode: 'periodicity' }),
        { is_enabled: true, mode: 'segments' },
      ),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-correlation-invalid' } },
    });
  });

  it('maps feature gates and known errors without making mutations retryable', () => {
    for (const operationId of [mode, list, get]) {
      expect(
        parseCustomerConfigModeSegmentsResponse(operationId, response({ error: 'tariff' }, 402)),
      ).toMatchObject({
        outcome: 'error',
        error: { code: 'FEATURE_UNAVAILABLE', status: 402, retryability: 'never' },
      });
      expect(
        parseCustomerConfigModeSegmentsResponse(operationId, response({ error: 'upstream' }, 404)),
      ).toMatchObject({
        outcome: 'error',
        error: { code: 'UPSTREAM_FAILURE', status: 404, retryability: 'never' },
      });
    }
    expect(
      parseCustomerConfigModeSegmentsResponse(mode, response({ error: 'permission' }, 403)),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'AUTHENTICATION_ERROR', status: 403, details: { reason: 'upstream-rights' } },
    });
    expect(
      parseCustomerConfigModeSegmentsResponse(mode, response({ error: 'disabled' }, 422)),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE', status: 422, retryability: 'never' },
    });
    expect(parseCustomerConfigModeSegmentsResponse(mode, response(undefined, 204))).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
    });
    for (const status of [408, 500, 502, 503, 504]) {
      expect(parseCustomerConfigModeSegmentsResponse(mode, response({}, status))).toMatchObject({
        outcome: 'error',
        error: { code: 'UNKNOWN_OUTCOME', status, retryability: 'after-reconciliation' },
      });
    }
    expect(parseCustomerConfigModeSegmentsResponse(list, response(undefined, 204))).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE', details: { reason: 'response-status-invalid' } },
    });
    expect(parseCustomerConfigModeSegmentsResponse(get, response(undefined, 200))).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE', details: { reason: 'response-body-empty' } },
    });
    expect(
      parseCustomerConfigModeSegmentsResponse(mode, response({}, 200, 'text/plain')),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-media-type-invalid' } },
    });
    expect(parseCustomerConfigModeSegmentsResponse(list, response({}, 200))).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE', details: { reason: 'response-schema-invalid' } },
    });
  });

  it('uses the custom handler and preserves dispatch boundaries for configuration writes', async () => {
    const captures: TransportRequest[] = [];
    const composition = composeCustomerConfigModeSegments(generatedRegistry, {
      request: (request, observer) => {
        captures.push(request);
        observer?.onDispatch();
        return Promise.resolve(response({ is_enabled: true, mode: 'segments' }));
      },
    });
    const operation = composition.registry.operations[mode];
    if (operation === undefined) throw new Error('customer mode operation missing');
    const handlers = createCustomerConfigModeSegmentsWorkflowHandlers(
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
    const output = await handlers[mode]?.({
      operation,
      arguments: { body: { is_enabled: true, mode: 'segments' } },
      accountId: account.identity.accountId,
      signal,
      observer: { onDispatch: () => undefined },
    });
    expect(output).toMatchObject({
      dispatched: true,
      result: { outcome: 'error', error: { code: 'UNKNOWN_OUTCOME' } },
    });
    expect(captures).toHaveLength(1);
    expect(captures[0]).toMatchObject({ method: 'PATCH', path: '/api/v4/customers/mode' });
    expect(captures[0]?.retryPolicy).toBeUndefined();

    let resolveModeResponse: (value: BoundedHttpResponse) => void = () => undefined;
    const modeResponsePromise = new Promise<BoundedHttpResponse>((resolve) => {
      resolveModeResponse = resolve;
    });
    const snapshotModeHandlers = createCustomerConfigModeSegmentsWorkflowHandlers(
      {
        request: (_request, observer) => {
          observer?.onDispatch();
          return modeResponsePromise;
        },
      },
      undefined,
      composition.registry,
    );
    const snapshotModeArguments: { body: { is_enabled: boolean; mode: string } } = {
      body: { is_enabled: true, mode: 'segments' },
    };
    const snapshotModePending = snapshotModeHandlers[mode]?.({
      operation,
      arguments: snapshotModeArguments,
      accountId: account.identity.accountId,
      signal,
      observer: { onDispatch: () => undefined },
    });
    if (snapshotModePending === undefined) throw new Error('customer mode handler missing');
    snapshotModeArguments.body.is_enabled = false;
    snapshotModeArguments.body.mode = 'periodicity';
    resolveModeResponse(response({ is_enabled: true, mode: 'segments' }));
    await expect(snapshotModePending).resolves.toMatchObject({
      dispatched: true,
      result: { outcome: 'success' },
    });

    const readOperation = composition.registry.operations[get];
    if (readOperation === undefined) throw new Error('customer segment operation missing');
    let resolveSegmentResponse: (value: BoundedHttpResponse) => void = () => undefined;
    const segmentResponsePromise = new Promise<BoundedHttpResponse>((resolve) => {
      resolveSegmentResponse = resolve;
    });
    const snapshotReadHandlers = createCustomerConfigModeSegmentsWorkflowHandlers(
      {
        request: (_request, observer) => {
          observer?.onDispatch();
          return segmentResponsePromise;
        },
      },
      undefined,
      composition.registry,
    );
    const snapshotReadArguments: { id: number } = { id: 301 };
    const snapshotReadPending = snapshotReadHandlers[get]?.({
      operation: readOperation,
      arguments: snapshotReadArguments,
      accountId: account.identity.accountId,
      signal,
      observer: { onDispatch: () => undefined },
    });
    if (snapshotReadPending === undefined) throw new Error('customer segment read handler missing');
    snapshotReadArguments.id = 302;
    resolveSegmentResponse(response(segment({ id: 301 })));
    await expect(snapshotReadPending).resolves.toMatchObject({
      dispatched: true,
      result: { outcome: 'success' },
    });
    const readHandlers = createCustomerConfigModeSegmentsWorkflowHandlers(
      { request: () => Promise.reject(new Error('read connection failed')) },
      undefined,
      composition.registry,
    );
    const readOutput = await readHandlers[get]?.({
      operation: readOperation,
      arguments: { id: 301 },
      accountId: account.identity.accountId,
      signal,
      observer: { onDispatch: () => undefined },
    });
    expect(readOutput).toMatchObject({
      dispatched: false,
      result: { outcome: 'error', error: { code: 'UPSTREAM_FAILURE' } },
    });
  });
});
