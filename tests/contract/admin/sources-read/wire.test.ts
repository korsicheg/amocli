import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import {
  compileSourcesReadRequest,
  composeSourcesReadOperations,
  createSourcesReadWorkflowHandlers,
  parseSourcesReadResponse,
  sourcesReadOperationIds,
} from '../../../../src/operations/admin/sources-read/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import type { BoundedHttpResponse, TransportRequest } from '../../../../src/transport/client.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
const signal = new AbortController().signal;
const list = sourcesReadOperationIds.Sources_list;
const get = sourcesReadOperationIds.Sources_getById;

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
    url: 'https://example.amocrm.com/api/v4/sources',
    body,
    attempts: 1,
    text: () => new TextDecoder().decode(body),
    json: () => JSON.parse(new TextDecoder().decode(body)) as unknown,
  };
}

const source = {
  id: 42,
  name: 'Website source',
  pipeline_id: 7,
  external_id: 'website-42',
  default: false,
  origin_code: 'website',
  services: [{ type: 'whatsapp', pages: [{ id: 'page-1', link: 'https://example.test/inbox' }] }],
  _links: {},
};

describe('source read wire workflows', () => {
  it('emits the exact source filter query, no unsupported pagination, and safe retry policy', () => {
    const listRequest = compileSourcesReadRequest(
      list,
      { filter: { external_id: ['website+42', 7, false] } },
      account.identity.accountId,
      signal,
    );
    expect(listRequest).toMatchObject({
      accountId: '12345',
      method: 'GET',
      path: '/api/v4/sources',
      effect: 'read',
      operationId: list,
      headers: { accept: 'application/json' },
      signal,
    });
    expect(listRequest.body).toBeUndefined();
    expect(listRequest.query).toBeInstanceOf(URLSearchParams);
    if (!(listRequest.query instanceof URLSearchParams))
      throw new Error('source list query missing');
    expect(listRequest.query.toString()).toBe(
      'filter%5Bexternal_id%5D%5B%5D=website%2B42&filter%5Bexternal_id%5D%5B%5D=7&filter%5Bexternal_id%5D%5B%5D=false',
    );
    expect(listRequest.retryPolicy).toMatchObject({
      mode: 'safe-only',
      maxAttempts: 3,
      totalDeadlineMs: 30_000,
      retryableMethods: ['GET'],
      retryableEffects: ['read'],
      retryableStatusCodes: [408, 429, 500, 502, 503, 504],
      honorRetryAfter: true,
    });

    const scalarFilterRequest = compileSourcesReadRequest(
      list,
      { filter: { external_id: true } },
      account.identity.accountId,
      signal,
    );
    expect((scalarFilterRequest.query as URLSearchParams).toString()).toBe(
      'filter%5Bexternal_id%5D=true',
    );

    const getRequest = compileSourcesReadRequest(
      get,
      { id: Number.MAX_SAFE_INTEGER },
      account.identity.accountId,
      signal,
    );
    expect(getRequest).toMatchObject({
      method: 'GET',
      path: '/api/v4/sources/9007199254740991',
      headers: { accept: 'application/json' },
    });
    expect(getRequest.query).toBeUndefined();
    expect(getRequest.body).toBeUndefined();
    expect(getRequest.retryPolicy).toMatchObject({ maxAttempts: 3 });
  });

  it('uses custom read handlers and maps documented status, body and response failures', async () => {
    const captures: TransportRequest[] = [];
    const composition = composeSourcesReadOperations(generatedRegistry, {
      request: (request, observer) => {
        captures.push(request);
        observer?.onDispatch();
        return Promise.resolve(
          request.operationId === list
            ? response({ _embedded: { sources: [] } })
            : response(source),
        );
      },
    });
    const handlers = createSourcesReadWorkflowHandlers(
      {
        request: (request, observer) => {
          captures.push(request);
          observer?.onDispatch();
          return Promise.resolve(response({ _embedded: { sources: [] } }));
        },
      },
      undefined,
      composition.registry,
    );
    const operation = composition.registry.operations[list];
    if (operation === undefined) throw new Error('source list operation missing');
    const output = await handlers[list]?.({
      operation,
      arguments: { filter: { external_id: 'website-42' } },
      accountId: account.identity.accountId,
      signal,
      observer: { onDispatch: () => undefined },
    });
    expect(output?.result).toMatchObject({
      outcome: 'success',
      value: { _embedded: { sources: [] } },
    });
    expect(output?.dispatched).toBe(true);
    expect(captures[0]).toMatchObject({ method: 'GET', path: '/api/v4/sources' });

    expect(
      parseSourcesReadResponse(list, response({ error: 'bad credentials' }, 401)),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'AUTHENTICATION_ERROR', status: 401 },
    });
    expect(
      parseSourcesReadResponse(list, response({ error: 'insufficient rights' }, 403)),
    ).toMatchObject({
      outcome: 'error',
      error: {
        code: 'AUTHENTICATION_ERROR',
        status: 403,
        details: { reason: 'upstream-rights' },
      },
    });
    expect(
      parseSourcesReadResponse(list, response({ error: 'feature unavailable' }, 402)),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'FEATURE_UNAVAILABLE', status: 402 },
    });
    expect(parseSourcesReadResponse(list, response({ error: 'invalid' }, 422))).toMatchObject({
      outcome: 'error',
      error: { code: 'VALIDATION_ERROR', status: 422 },
    });
    expect(parseSourcesReadResponse(list, response({ error: 'missing' }, 404))).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE', status: 404 },
    });
    expect(parseSourcesReadResponse(list, response({}, 200, 'text/plain'))).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE', details: { reason: 'response-media-type-invalid' } },
    });
    expect(parseSourcesReadResponse(list, response({ _embedded: {} }))).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE', details: { reason: 'response-schema-invalid' } },
    });

    for (const [operationId, value] of [
      [list, { _embedded: { sources: [] } }],
      [get, source],
    ] as const) {
      expect(parseSourcesReadResponse(operationId, response(value))).toMatchObject({
        outcome: 'success',
        value,
      });
      expect(
        parseSourcesReadResponse(operationId, response(undefined, 200, 'application/json')),
      ).toMatchObject({
        outcome: 'error',
        error: { code: 'UPSTREAM_FAILURE', details: { reason: 'response-body-empty' } },
      });
      expect(
        parseSourcesReadResponse(
          operationId,
          response('<html>unavailable</html>', 200, 'text/html'),
        ),
      ).toMatchObject({
        outcome: 'error',
        error: { code: 'UPSTREAM_FAILURE', details: { reason: 'response-media-type-invalid' } },
      });
      expect(
        parseSourcesReadResponse(operationId, response(undefined, 200, 'text/html')),
      ).toMatchObject({
        outcome: 'error',
        error: { code: 'UPSTREAM_FAILURE', details: { reason: 'response-body-empty' } },
      });
      expect(
        parseSourcesReadResponse(operationId, response(undefined, 204, 'application/json')),
      ).toMatchObject({
        outcome: 'error',
        error: {
          code: 'UPSTREAM_FAILURE',
          status: 204,
          details: { reason: 'response-status-invalid' },
        },
      });
    }
  });

  it('maps a read transport failure to a bounded normalized error without throwing', async () => {
    const composition = composeSourcesReadOperations(generatedRegistry, {
      request: () => Promise.reject(new Error('read connection failed')),
    });
    const operation = composition.registry.operations[get];
    if (operation === undefined) throw new Error('source get operation missing');
    const output = await composition.customWorkflowHandlers[get]?.({
      operation,
      arguments: { id: 42 },
      accountId: account.identity.accountId,
      signal,
      observer: { onDispatch: () => undefined },
    });
    expect(output?.result).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE', details: { reason: 'read-transport-failure' } },
    });
    expect(output?.dispatched).toBe(false);
  });
});
