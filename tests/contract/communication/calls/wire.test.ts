import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import {
  callsCreateId,
  compileCallsRequest,
  composeCalls,
  correlateCallsArguments,
  createCallsWorkflowHandlers,
  parseCallsResponse,
} from '../../../../src/operations/communication/calls/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import type { BoundedHttpResponse, TransportRequest } from '../../../../src/transport/client.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
const signal = new AbortController().signal;

function response(
  value: unknown,
  status = 200,
  contentType = 'application/json',
): BoundedHttpResponse {
  const body =
    value === undefined ? new Uint8Array() : new TextEncoder().encode(JSON.stringify(value));
  return {
    status,
    statusText: status === 200 ? 'OK' : 'Unavailable',
    headers: new Headers(contentType === '' ? {} : { 'content-type': contentType }),
    url: 'https://example.amocrm.ru/api/v4/calls',
    body,
    attempts: 1,
    text: () => new TextDecoder().decode(body),
    json: () => JSON.parse(new TextDecoder().decode(body)) as unknown,
  };
}

function callResponse(requestId = 'call-1', accountId = 12345) {
  return {
    _total_items: 1,
    errors: [],
    _embedded: {
      calls: [
        {
          id: 201,
          entity_id: 101,
          entity_type: 'contacts',
          account_id: accountId,
          request_id: requestId,
          _embedded: {
            entity: {
              id: 101,
              _links: { self: { href: 'https://example.amocrm.ru/api/v4/contacts/101' } },
            },
          },
        },
      ],
    },
  };
}

function argumentsValue(overrides: Record<string, unknown> = {}) {
  return {
    body: [
      {
        direction: 'inbound',
        duration: 148,
        source: 'integration name',
        phone: '+7912312321',
        request_id: 'call-1',
        link: 'https://example.test/test.mp3',
        ...overrides,
      },
    ],
  };
}

describe('calls wire workflows', () => {
  it('emits the exact logging route, JSON root-array body, and no retry policy', () => {
    const request = compileCallsRequest(
      callsCreateId,
      argumentsValue(),
      account.identity.accountId,
      signal,
    );
    expect(request).toMatchObject({
      accountId: '12345',
      method: 'POST',
      path: '/api/v4/calls',
      effect: 'create-or-action',
      operationId: callsCreateId,
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify(argumentsValue().body),
      signal,
    });
    expect(request.retryPolicy).toBeUndefined();
    expect(correlateCallsArguments(argumentsValue())).toEqual({
      count: 1,
      requestIds: ['call-1'],
    });
  });

  it('forwards an audio URL as opaque data without fetching it', () => {
    const request = compileCallsRequest(
      callsCreateId,
      argumentsValue({ link: 'https://audio.example.test/recording.mp3' }),
      account.identity.accountId,
      signal,
    );
    expect(request.body).toContain('https://audio.example.test/recording.mp3');
  });

  it('correlates response count, request IDs, and the bound account', () => {
    expect(
      parseCallsResponse(callsCreateId, response(callResponse()), {
        count: 1,
        requestIds: ['call-1'],
        expectedAccountId: '12345',
      }),
    ).toMatchObject({ outcome: 'success', value: { _embedded: { calls: [{ id: 201 }] } } });
    expect(
      parseCallsResponse(callsCreateId, response(callResponse('other')), {
        count: 1,
        requestIds: ['call-1'],
        expectedAccountId: '12345',
      }),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-correlation-invalid' } },
    });
    expect(
      parseCallsResponse(callsCreateId, response(callResponse('call-1', 99999)), {
        count: 1,
        requestIds: ['call-1'],
        expectedAccountId: '12345',
      }),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-correlation-invalid' } },
    });
    expect(
      parseCallsResponse(callsCreateId, response({ _embedded: { calls: [{ id: 201 }] } }), {
        count: 2,
        requestIds: [undefined, undefined],
      }),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-correlation-invalid' } },
    });
    expect(
      parseCallsResponse(
        callsCreateId,
        response({ _embedded: { calls: [{ id: 201 }] }, errors: [{}] }),
        {
          count: 1,
        },
      ),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-correlation-invalid' } },
    });
  });

  it('requires the documented 200 JSON response and separates known failures', () => {
    expect(parseCallsResponse(callsCreateId, response(callResponse(), 400))).toMatchObject({
      outcome: 'error',
      error: { code: 'VALIDATION_ERROR', retryability: 'never', status: 400 },
    });
    expect(parseCallsResponse(callsCreateId, response(callResponse(), 401))).toMatchObject({
      outcome: 'error',
      error: { code: 'AUTHENTICATION_ERROR', status: 401 },
    });
    expect(parseCallsResponse(callsCreateId, response(callResponse(), 402))).toMatchObject({
      outcome: 'error',
      error: { code: 'FEATURE_UNAVAILABLE', status: 402 },
    });
    expect(parseCallsResponse(callsCreateId, response(callResponse(), 429))).toMatchObject({
      outcome: 'error',
      error: { code: 'THROTTLED', retryability: 'never', status: 429 },
    });
    for (const status of [408, 500, 502, 503, 504]) {
      expect(parseCallsResponse(callsCreateId, response(callResponse(), status))).toMatchObject({
        outcome: 'error',
        error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation', status },
      });
    }
    for (const invalid of [
      response(undefined),
      response(callResponse(), 201),
      response(callResponse(), 200, 'text/plain'),
      response({}),
      response({ _embedded: { calls: [{}] } }),
    ]) {
      expect(parseCallsResponse(callsCreateId, invalid, { count: 1 })).toMatchObject({
        outcome: 'error',
        error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
      });
    }
  });

  it('accepts the HAL JSON media type amoCRM answers with', () => {
    expect(
      parseCallsResponse(callsCreateId, response(callResponse(), 200, 'application/hal+json'), {
        count: 1,
      }),
    ).toMatchObject({ outcome: 'success' });
  });

  it('reports one dispatch and preserves unknown outcome after a dispatched failure', async () => {
    const captures: TransportRequest[] = [];
    const composition = composeCalls(generatedRegistry, {
      request: (request, observer) => {
        captures.push(request);
        observer?.onDispatch();
        return Promise.resolve(response(callResponse()));
      },
    });
    const output = await composition.customWorkflowHandlers[callsCreateId]?.({
      operation: composition.registry.operations[callsCreateId]!,
      arguments: argumentsValue(),
      accountId: account.identity.accountId,
      signal,
      observer: { onDispatch: () => undefined },
    });
    expect(output).toMatchObject({ dispatched: true, result: { outcome: 'success' } });
    expect(captures).toHaveLength(1);

    const failing = createCallsWorkflowHandlers(
      {
        request: (_request, observer) => {
          observer?.onDispatch();
          return Promise.reject(new Error('connection lost after dispatch'));
        },
      },
      undefined,
      composition.registry,
    );
    const failure = await failing[callsCreateId]?.({
      operation: composition.registry.operations[callsCreateId]!,
      arguments: argumentsValue(),
      accountId: account.identity.accountId,
      signal,
      observer: { onDispatch: () => undefined },
    });
    expect(failure).toMatchObject({
      dispatched: true,
      result: { outcome: 'error', error: { code: 'UNKNOWN_OUTCOME' } },
    });
  });
});
