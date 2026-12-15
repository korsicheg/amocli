import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import { createHostPolicy } from '../../../../src/transport/index.js';
import {
  compileAmmaAgentsReadRequest,
  composeAmmaAgentsRead,
  createAmmaAgentsReadWorkflowHandlers,
  ammaAgentsReadOperationIds,
  parseAmmaAgentsReadResponse,
} from '../../../../src/operations/amma/reads/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import type { BoundedHttpResponse, TransportRequest } from '../../../../src/transport/client.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
const signal = new AbortController().signal;
const list = ammaAgentsReadOperationIds.AmmaAgents_list;
const get = ammaAgentsReadOperationIds.AmmaAgents_getById;
const agentId = 'b1f2c3d4-0000-4a5b-8c9d-000000000001';

function response(
  value: unknown,
  status = 200,
  contentType = 'application/json',
): BoundedHttpResponse {
  const body =
    value === undefined ? new Uint8Array() : new TextEncoder().encode(JSON.stringify(value));
  return {
    status,
    statusText: status === 200 ? 'OK' : status === 204 ? 'No Content' : 'Unavailable',
    headers: new Headers(contentType === '' ? {} : { 'content-type': contentType }),
    url: 'https://example.amocrm.ru/api/v4/amma/agents',
    body,
    attempts: 1,
    text: () => new TextDecoder().decode(body),
    json: () => JSON.parse(new TextDecoder().decode(body)) as unknown,
  };
}

const agent = {
  id: agentId,
  name: 'Booking assistant',
  description: 'Checks appointments',
  avatar: 'https://drive-b.amocrm.ru/avatar.png',
  model_size: 'M',
  mcp: { url: 'https://mcp.example.test/booking', transport: 'streamable-http', has_headers: true },
  is_active: true,
  client_uuid: 'a0c11111-2222-4333-8444-555566667777',
  created_at: 1_753_305_600,
  updated_at: 1_753_305_600,
  _links: { self: { href: `https://example.amocrm.ru/api/v4/amma/agents/${agentId}` } },
};
const detail = {
  ...agent,
  system_prompt: 'You are a booking assistant.',
  ai_instructions: 'Use for booking questions.',
  created_by: 123456,
};
const collection = {
  _total_items: 1,
  _page: 1,
  _page_count: 1,
  _links: { self: { href: 'https://example.amocrm.ru/api/v4/amma/agents?page=1&limit=50' } },
  _embedded: { agents: [agent] },
};

describe('Amma agent read wire workflows', () => {
  it('emits exact account-CRM paths and bounded page/limit query defaults', () => {
    const listRequest = compileAmmaAgentsReadRequest(list, {}, account.identity.accountId, signal);
    expect(listRequest).toMatchObject({
      accountId: '12345',
      method: 'GET',
      path: '/api/v4/amma/agents',
      effect: 'read',
      operationId: list,
      headers: { accept: 'application/json' },
      signal,
    });
    expect(listRequest.query).toBeInstanceOf(URLSearchParams);
    if (!(listRequest.query instanceof URLSearchParams)) throw new Error('list query missing');
    expect(listRequest.query.toString()).toBe('page=1&limit=50');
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

    const boundedRequest = compileAmmaAgentsReadRequest(
      list,
      { page: 2, limit: 10 },
      account.identity.accountId,
      signal,
    );
    expect(boundedRequest.query).toBeInstanceOf(URLSearchParams);
    if (!(boundedRequest.query instanceof URLSearchParams)) throw new Error('query missing');
    expect(boundedRequest.query.toString()).toBe('page=2&limit=10');

    const getRequest = compileAmmaAgentsReadRequest(
      get,
      { id: agentId },
      account.identity.accountId,
      signal,
    );
    expect(getRequest).toMatchObject({
      accountId: '12345',
      method: 'GET',
      path: `/api/v4/amma/agents/${agentId}`,
      headers: { accept: 'application/json' },
      signal,
    });
    expect(getRequest.query).toBeUndefined();
    expect(getRequest.body).toBeUndefined();
    expect(getRequest.retryPolicy).toMatchObject({ maxAttempts: 3 });
  });

  it('requires exact JSON success bodies, accepts empty list 204, and maps status semantics', () => {
    expect(parseAmmaAgentsReadResponse(list, response(collection))).toMatchObject({
      outcome: 'success',
      value: collection,
    });
    const emptyList = parseAmmaAgentsReadResponse(list, response(undefined, 204));
    expect(emptyList).toMatchObject({ outcome: 'success', operationId: list });
    expect(emptyList).not.toHaveProperty('value');
    expect(parseAmmaAgentsReadResponse(get, response(detail), agentId)).toMatchObject({
      outcome: 'success',
      value: detail,
    });
    expect(
      parseAmmaAgentsReadResponse(get, response({ ...detail, id: agentId.toUpperCase() }), agentId),
    ).toMatchObject({
      outcome: 'success',
      value: { id: agentId.toUpperCase() },
    });
    expect(
      parseAmmaAgentsReadResponse(
        get,
        response({ ...detail, id: 'c1f2c3d4-0000-4a5b-8c9d-000000000001' }),
        agentId,
      ),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE', details: { reason: 'response-correlation-invalid' } },
    });
    for (const unavailableStatus of [402, 403]) {
      expect(
        parseAmmaAgentsReadResponse(list, response({ error: 'unavailable' }, unavailableStatus)),
      ).toMatchObject({
        outcome: 'error',
        error: { code: 'FEATURE_UNAVAILABLE', status: unavailableStatus, retryability: 'never' },
      });
    }
    expect(parseAmmaAgentsReadResponse(list, response({ error: 'bad' }, 401))).toMatchObject({
      outcome: 'error',
      error: { code: 'AUTHENTICATION_ERROR', status: 401 },
    });
    expect(
      parseAmmaAgentsReadResponse(get, response({ error: 'not found' }, 404), agentId),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE', status: 404, details: { reason: 'upstream-not-found' } },
    });
    expect(parseAmmaAgentsReadResponse(list, response({ error: 'unexpected' }, 404))).toMatchObject(
      {
        outcome: 'error',
        error: { code: 'UPSTREAM_FAILURE', status: 404 },
      },
    );
    expect(parseAmmaAgentsReadResponse(list, response(undefined, 200))).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE', details: { reason: 'response-body-empty' } },
    });
    expect(
      parseAmmaAgentsReadResponse(list, response(collection, 200, 'application/hal+json')),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE', details: { reason: 'response-media-type-invalid' } },
    });
    expect(parseAmmaAgentsReadResponse(get, response({}, 204), agentId)).toMatchObject({
      outcome: 'error',
      error: {
        code: 'UPSTREAM_FAILURE',
        status: 204,
        details: { reason: 'response-status-invalid' },
      },
    });
    const secret = parseAmmaAgentsReadResponse(
      get,
      response({ ...detail, mcp: { ...detail.mcp, headers: { Authorization: 'secret-value' } } }),
      agentId,
    );
    expect(secret).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE', details: { reason: 'response-schema-invalid' } },
    });
    expect(JSON.stringify(secret)).not.toContain('secret-value');
  });

  it('uses the existing account CRM transport, snapshots UUID before await, and preserves binding failures', async () => {
    const captures: TransportRequest[] = [];
    const composition = composeAmmaAgentsRead(generatedRegistry, {
      request: (request, observer) => {
        captures.push(request);
        observer?.onDispatch();
        return Promise.resolve(response(collection));
      },
    });
    const handlers = createAmmaAgentsReadWorkflowHandlers(
      {
        request: (request, observer) => {
          captures.push(request);
          observer?.onDispatch();
          return Promise.resolve(
            request.operationId === get ? response(detail) : response(collection),
          );
        },
      },
      undefined,
      composition.registry,
    );
    const operation = composition.registry.operations[get];
    if (operation === undefined) throw new Error('Amma agent get operation missing');
    const argumentsValue: Record<string, unknown> = { id: agentId };
    const outputPromise = handlers[get]?.({
      operation,
      arguments: argumentsValue,
      accountId: account.identity.accountId,
      signal,
      observer: { onDispatch: () => undefined },
    });
    argumentsValue['id'] = 'c1f2c3d4-0000-4a5b-8c9d-000000000001';
    const output = await outputPromise;
    expect(output).toMatchObject({
      dispatched: true,
      result: { outcome: 'success', value: detail },
    });
    expect(captures[0]).toMatchObject({
      accountId: '12345',
      method: 'GET',
      path: `/api/v4/amma/agents/${agentId}`,
    });

    const multiOriginAccount = createSingleAccountConfig({
      accountId: '12345',
      subdomain: 'example',
      origins: [
        {
          serviceOrigin: 'account-subdomain',
          credentialAudience: 'crm-service',
          baseUrl: 'https://example.amocrm.ru',
        },
        {
          serviceOrigin: 'api-domain',
          credentialAudience: 'account-domain-service',
          baseUrl: 'https://api.amocrm.ru',
        },
      ],
    });
    const mismatchedCaptures: TransportRequest[] = [];
    const mismatchedHandlers = createAmmaAgentsReadWorkflowHandlers(
      {
        hostPolicy: createHostPolicy(multiOriginAccount, 'api-domain'),
        request: (request) => {
          mismatchedCaptures.push(request);
          return Promise.resolve(response(collection));
        },
      },
      undefined,
      composition.registry,
    );
    const mismatched = await mismatchedHandlers[list]?.({
      operation: composition.registry.operations[list]!,
      arguments: {},
      accountId: account.identity.accountId,
      signal,
      observer: { onDispatch: () => undefined },
    });
    expect(mismatched).toMatchObject({
      dispatched: false,
      result: {
        outcome: 'error',
        error: { code: 'VALIDATION_ERROR', details: { reason: 'amma-transport-binding-invalid' } },
      },
    });
    expect(mismatchedCaptures).toHaveLength(0);

    const failingComposition = composeAmmaAgentsRead(generatedRegistry, {
      request: () => Promise.reject(new Error('read connection failed')),
    });
    const failed = await failingComposition.customWorkflowHandlers[get]?.({
      operation: failingComposition.registry.operations[get]!,
      arguments: { id: agentId },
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
