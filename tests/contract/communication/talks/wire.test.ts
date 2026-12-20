import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import {
  talksCloseId,
  talksGetByIdId,
  compileTalksRequest,
  composeTalks,
  createTalksWorkflowHandlers,
  parseTalksResponse,
} from '../../../../src/operations/communication/talks/index.js';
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
    url: 'https://example.amocrm.ru/api/v4/talks/114',
    body,
    attempts: 1,
    text: () => new TextDecoder().decode(body),
    json: () => JSON.parse(new TextDecoder().decode(body)) as unknown,
  };
}

const talk = {
  talk_id: 114,
  account_id: 12345,
  chat_id: 'chat-114',
  contact_id: 101,
  created_at: 1_700_000_000,
  updated_at: 1_700_000_001,
  entity_id: null,
  entity_type: null,
  is_in_work: true,
  is_read: true,
  missed_at: null,
  origin: 'widget',
  rate: 0,
  _embedded: { contacts: [], leads: [], customers: [] },
  _links: {},
};

function capturesTransport(
  captures: TransportRequest[],
  result: BoundedHttpResponse,
): {
  request: (
    request: TransportRequest,
    observer?: { onDispatch(): void },
  ) => Promise<BoundedHttpResponse>;
} {
  return {
    request: (request, observer) => {
      captures.push(request);
      observer?.onDispatch();
      return Promise.resolve(result);
    },
  };
}

describe('talks wire workflows', () => {
  it('emits exact get and close routes, JSON media, correlation inputs, and no mutation retry', () => {
    const get = compileTalksRequest(
      talksGetByIdId,
      { id: 114 },
      account.identity.accountId,
      signal,
    );
    expect(get).toMatchObject({
      accountId: '12345',
      method: 'GET',
      path: '/api/v4/talks/114',
      effect: 'read',
      operationId: talksGetByIdId,
      headers: { accept: 'application/json' },
      signal,
    });
    expect(get.retryPolicy).toMatchObject({
      mode: 'safe-only',
      maxAttempts: 3,
      retryableMethods: ['GET'],
      retryableEffects: ['read'],
      retryableStatusCodes: [408, 429, 500, 502, 503, 504],
    });

    const closeBody = { force_close: true };
    const close = compileTalksRequest(
      talksCloseId,
      { id: 114, body: closeBody },
      account.identity.accountId,
      signal,
    );
    expect(close).toMatchObject({
      method: 'POST',
      path: '/api/v4/talks/114/close',
      effect: 'create-or-action',
      operationId: talksCloseId,
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify(closeBody),
      signal,
    });
    expect(close.retryPolicy).toBeUndefined();
  });

  it('correlates reads and maps exact success or safe/unknown outcomes', () => {
    expect(
      parseTalksResponse(talksGetByIdId, response(talk), { expectedTalkId: 114 }),
    ).toMatchObject({
      outcome: 'success',
      value: { talk_id: 114 },
    });
    expect(
      parseTalksResponse(talksGetByIdId, response({ ...talk, talk_id: 115 }), {
        expectedTalkId: 114,
      }),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE', details: { reason: 'response-correlation-invalid' } },
    });
    expect(parseTalksResponse(talksCloseId, response({ _embedded: {}, _links: {} }))).toMatchObject(
      {
        outcome: 'success',
      },
    );
    expect(parseTalksResponse(talksGetByIdId, response({}, 408))).toMatchObject({
      outcome: 'error',
      error: { code: 'TIMEOUT', retryability: 'safe', status: 408 },
    });
    expect(parseTalksResponse(talksCloseId, response({}, 408))).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation', status: 408 },
    });
    for (const status of [500, 502, 503, 504]) {
      expect(parseTalksResponse(talksCloseId, response({}, status))).toMatchObject({
        outcome: 'error',
        error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation', status },
      });
    }
    expect(parseTalksResponse(talksCloseId, response(undefined))).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'empty-mutation-response' } },
    });
    expect(parseTalksResponse(talksCloseId, response({}, 200, 'text/plain'))).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-media-type-invalid' } },
    });
    expect(parseTalksResponse(talksGetByIdId, response(talk, 200, 'text/plain'))).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE' },
    });
  });

  it('dispatches through the supplied account transport and reports one dispatch', async () => {
    const captures: TransportRequest[] = [];
    const composition = composeTalks(
      generatedRegistry,
      capturesTransport(captures, response(talk)),
    );
    const output = await composition.customWorkflowHandlers[talksGetByIdId]?.({
      operation: composition.registry.operations[talksGetByIdId]!,
      arguments: { id: 114 },
      accountId: account.identity.accountId,
      signal,
      observer: { onDispatch: () => undefined },
    });
    expect(output).toMatchObject({ dispatched: true, result: { outcome: 'success' } });
    expect(captures).toHaveLength(1);
    expect(captures[0]).toMatchObject({ method: 'GET', path: '/api/v4/talks/114' });
  });

  it('captures the validated requested talk ID before an await in the direct handler', async () => {
    const captures: TransportRequest[] = [];
    const argumentsValue = { id: 114 };
    const composition = composeTalks(generatedRegistry, {
      request: () => Promise.reject(new Error('unused transport')),
    });
    const handlers = createTalksWorkflowHandlers(
      {
        request: (request, observer) => {
          captures.push(request);
          observer?.onDispatch();
          argumentsValue.id = 115;
          return Promise.resolve(response(talk));
        },
      },
      undefined,
      composition.registry,
    );
    const output = await handlers[talksGetByIdId]?.({
      operation: composition.registry.operations[talksGetByIdId]!,
      arguments: argumentsValue,
      accountId: account.identity.accountId,
      signal,
      observer: { onDispatch: () => undefined },
    });
    expect(output).toMatchObject({ dispatched: true, result: { outcome: 'success' } });
    expect(captures[0]).toMatchObject({ path: '/api/v4/talks/114' });
  });
});
