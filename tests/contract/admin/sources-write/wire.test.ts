import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import {
  sourcesCreateId,
  sourcesDeleteId,
  sourcesDeleteByIdId,
  sourcesUpdateId,
  sourcesUpdateByIdId,
  compileSourcesWriteRequest,
  composeSourcesWrite,
  correlateSourcesCreateArguments,
  correlateSourcesUpdateArguments,
  createSourcesWriteWorkflowHandlers,
  parseSourcesWriteResponse,
} from '../../../../src/operations/admin/sources-write/index.js';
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
    statusText: status === 200 ? 'OK' : status === 204 ? 'No Content' : 'Unavailable',
    headers: new Headers(contentType === '' ? {} : { 'content-type': contentType }),
    url: 'https://example.amocrm.com/api/v4/sources',
    body,
    attempts: 1,
    text: () => new TextDecoder().decode(body),
    json: () => JSON.parse(new TextDecoder().decode(body)) as unknown,
  };
}

function source(id: number, requestId: string) {
  return {
    id,
    name: `Source ${id}`,
    external_id: `external-${id}`,
    request_id: requestId,
    _links: {},
  };
}

function collection(items: readonly Record<string, unknown>[]) {
  return { _embedded: { sources: items }, _links: {}, _total_items: items.length };
}

describe('sources-write wire workflows', () => {
  it('emits exact methods, paths, JSON bodies, media types, and no write retry', () => {
    const create = compileSourcesWriteRequest(
      sourcesCreateId,
      { body: [{ name: 'Source', external_id: 'external-1', request_id: 'create-1' }] },
      account.identity.accountId,
      signal,
    );
    expect(create).toMatchObject({
      method: 'POST',
      path: '/api/v4/sources',
      effect: 'create-or-action',
      operationId: sourcesCreateId,
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: '[{"name":"Source","external_id":"external-1","request_id":"create-1"}]',
      signal,
    });
    expect(create.retryPolicy).toBeUndefined();

    const generated = compileSourcesWriteRequest(
      sourcesCreateId,
      { body: [{ name: 'Source', external_id: 'external-1' }] },
      account.identity.accountId,
      signal,
    );
    expect(generated.body).toBe(
      '[{"name":"Source","external_id":"external-1","request_id":"amocli-t18f-1"}]',
    );

    const update = compileSourcesWriteRequest(
      sourcesUpdateId,
      {
        body: [
          { id: 7, name: 'Updated 7', request_id: 'update-7' },
          { id: 8, default: true, request_id: 'update-8' },
        ],
      },
      account.identity.accountId,
      signal,
    );
    expect(update).toMatchObject({
      method: 'PATCH',
      path: '/api/v4/sources',
      effect: 'update',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: '[{"id":7,"name":"Updated 7","request_id":"update-7"},{"id":8,"default":true,"request_id":"update-8"}]',
      signal,
    });
    expect(update.retryPolicy).toBeUndefined();

    const updateById = compileSourcesWriteRequest(
      sourcesUpdateByIdId,
      { id: Number.MAX_SAFE_INTEGER, body: { name: 'Updated', request_id: 'update-one' } },
      account.identity.accountId,
      signal,
    );
    expect(updateById).toMatchObject({
      method: 'PATCH',
      path: '/api/v4/sources/9007199254740991',
      effect: 'update',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: '{"name":"Updated","request_id":"update-one"}',
      signal,
    });
    expect(updateById.retryPolicy).toBeUndefined();

    const remove = compileSourcesWriteRequest(
      sourcesDeleteId,
      { body: [{ id: 7 }, { id: 8 }] },
      account.identity.accountId,
      signal,
    );
    expect(remove).toMatchObject({
      method: 'DELETE',
      path: '/api/v4/sources',
      effect: 'delete-or-unlink',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: '[{"id":7},{"id":8}]',
      signal,
    });
    expect(remove.retryPolicy).toBeUndefined();

    const removeById = compileSourcesWriteRequest(
      sourcesDeleteByIdId,
      { id: Number.MAX_SAFE_INTEGER },
      account.identity.accountId,
      signal,
    );
    expect(removeById).toMatchObject({
      method: 'DELETE',
      path: '/api/v4/sources/9007199254740991',
      effect: 'delete-or-unlink',
      headers: { accept: 'application/json' },
      signal,
    });
    expect(removeById.body).toBeUndefined();
    expect(removeById.retryPolicy).toBeUndefined();
  });

  it('correlates create and update batches by exact sets independent of response order', () => {
    const createCorrelation = correlateSourcesCreateArguments({
      body: [
        { name: 'One', external_id: 'one', request_id: 'create-1' },
        { name: 'Two', external_id: 'two', request_id: 'create-2' },
      ],
    }).correlation;
    expect(
      parseSourcesWriteResponse(
        sourcesCreateId,
        response(collection([source(2, 'create-2'), source(1, 'create-1')])),
        createCorrelation,
      ),
    ).toMatchObject({ outcome: 'success' });
    expect(
      parseSourcesWriteResponse(
        sourcesCreateId,
        response(collection([source(2, 'wrong'), source(1, 'create-1')])),
        createCorrelation,
      ),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-correlation-invalid' } },
    });

    const updateCorrelation = correlateSourcesUpdateArguments({
      body: [
        { id: 7, name: 'One', request_id: 'update-1' },
        { id: 8, name: 'Two', request_id: 'update-2' },
      ],
    }).correlation;
    expect(
      parseSourcesWriteResponse(
        sourcesUpdateId,
        response(collection([source(8, 'update-2'), source(7, 'update-1')])),
        updateCorrelation,
      ),
    ).toMatchObject({ outcome: 'success' });
    expect(
      parseSourcesWriteResponse(
        sourcesUpdateId,
        response(collection([source(8, 'update-1'), source(7, 'update-2')])),
        updateCorrelation,
      ),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-correlation-invalid' } },
    });

    expect(
      parseSourcesWriteResponse(sourcesUpdateByIdId, response(collection([source(42, 'one')])), {
        kind: 'update-by-id',
        responseShape: 'collection',
        entityId: 42,
        requestId: 'one',
      }),
    ).toMatchObject({ outcome: 'success' });
    expect(
      parseSourcesWriteResponse(sourcesUpdateByIdId, response(collection([source(43, 'one')])), {
        kind: 'update-by-id',
        responseShape: 'collection',
        entityId: 42,
        requestId: 'one',
      }),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-correlation-invalid' } },
    });
  });

  it('requires documented 200 JSON mutation responses and maps known errors separately', () => {
    const empty = { _links: {}, _embedded: {} };
    expect(parseSourcesWriteResponse(sourcesDeleteId, response(empty))).toMatchObject({
      outcome: 'success',
    });
    expect(parseSourcesWriteResponse(sourcesDeleteByIdId, response(empty))).toMatchObject({
      outcome: 'success',
    });
    for (const operationId of [
      sourcesCreateId,
      sourcesUpdateId,
      sourcesUpdateByIdId,
      sourcesDeleteId,
      sourcesDeleteByIdId,
    ]) {
      for (const status of [408, 500, 503]) {
        expect(
          parseSourcesWriteResponse(operationId, response({ error: 'ambiguous' }, status)),
        ).toMatchObject({
          outcome: 'error',
          error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation', status },
        });
      }
      expect(parseSourcesWriteResponse(operationId, response({}, 201))).toMatchObject({
        outcome: 'error',
        error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation', status: 201 },
      });
      expect(parseSourcesWriteResponse(operationId, response({}, 200, 'text/plain'))).toMatchObject(
        {
          outcome: 'error',
          error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-media-type-invalid' } },
        },
      );
      expect(parseSourcesWriteResponse(operationId, response(undefined))).toMatchObject({
        outcome: 'error',
        error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'empty-mutation-response' } },
      });
    }
    expect(
      parseSourcesWriteResponse(sourcesCreateId, response({ error: 'invalid' }, 400)),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'VALIDATION_ERROR', retryability: 'never', status: 400 },
    });
    expect(
      parseSourcesWriteResponse(sourcesCreateId, response({ error: 'rights' }, 403)),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'AUTHENTICATION_ERROR', details: { reason: 'upstream-rights' } },
    });
    expect(
      parseSourcesWriteResponse(sourcesCreateId, response({ error: 'busy' }, 429)),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'THROTTLED', retryability: 'never' },
    });
  });

  it('turns a post-dispatch transport failure into one unknown outcome without retry', async () => {
    const captures: TransportRequest[] = [];
    const composition = composeSourcesWrite(generatedRegistry, {
      request: (request, observer) => {
        captures.push(request);
        observer?.onDispatch();
        return Promise.reject(new Error('connection lost after dispatch'));
      },
    });
    const operation = composition.registry.operations[sourcesDeleteByIdId];
    if (!operation) throw new Error('source delete operation missing');
    const handlers = createSourcesWriteWorkflowHandlers(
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
    const output = await handlers[sourcesDeleteByIdId]?.({
      operation,
      arguments: { id: 42 },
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
    expect(captures[0]).toMatchObject({ method: 'DELETE', path: '/api/v4/sources/42' });
    expect(captures[0]?.retryPolicy).toBeUndefined();
  });
});
