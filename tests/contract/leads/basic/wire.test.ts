import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import type { ExecutorTransport } from '../../../../src/executor/types.js';
import {
  composeLeadBasic,
  compileLeadBasicRequest,
  createLeadBasicWorkflowHandlers,
  leadsCreateId,
  leadsUpdateByIdId,
  leadsUpdateId,
  parseLeadBasicResponse,
} from '../../../../src/operations/leads/basic/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import type {
  BoundedHttpResponse,
  TransportDispatchObserver,
  TransportRequest,
} from '../../../../src/transport/client.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
const signal = new AbortController().signal;

function response(value: unknown, status = 200): BoundedHttpResponse {
  const body = new TextEncoder().encode(JSON.stringify(value));
  return {
    status,
    statusText: status === 200 ? 'OK' : 'Bad Request',
    headers: new Headers({ 'content-type': 'application/hal+json' }),
    url: 'https://example.amocrm.com/api/v4/leads',
    body,
    attempts: 1,
    text: () => new TextDecoder().decode(body),
    json: () => JSON.parse(new TextDecoder().decode(body)) as unknown,
  };
}

function captureTransport(
  result: BoundedHttpResponse,
  captures: TransportRequest[],
): ExecutorTransport {
  return {
    request: (request, observer?: TransportDispatchObserver) => {
      captures.push(request);
      observer?.onDispatch();
      return Promise.resolve(result);
    },
  };
}

describe('lead basic wire workflows', () => {
  it('emits exact methods, paths, headers, root-array bytes, and no retry policy', () => {
    const createBody = [
      {
        custom_fields_values: null,
        _embedded: {
          tags: null,
          contacts: [{ id: 7, first_name: 'Ada' }],
          companies: [{ id: 8, name: 'Company' }],
          source: { type: 'widget', external_id: 'source' },
        },
        created_by: 0,
        updated_by: 0,
        responsible_user_id: 0,
      },
      { request_id: 'r-2' },
    ];
    const create = compileLeadBasicRequest(
      leadsCreateId,
      { body: createBody },
      account.identity.accountId,
      signal,
    );
    expect(create).toEqual({
      accountId: '12345',
      method: 'POST',
      path: '/api/v4/leads',
      effect: 'create-or-action',
      operationId: leadsCreateId,
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify(createBody),
      signal,
    });
    expect(create.retryPolicy).toBeUndefined();

    const update = compileLeadBasicRequest(
      leadsUpdateId,
      { body: [{ id: 101, name: 'Updated', custom_fields_values: null }] },
      account.identity.accountId,
      signal,
    );
    expect(update.method).toBe('PATCH');
    expect(update.path).toBe('/api/v4/leads');
    expect(update.body).toBe(
      JSON.stringify([{ id: 101, name: 'Updated', custom_fields_values: null }]),
    );

    const single = compileLeadBasicRequest(
      leadsUpdateByIdId,
      { id: 101, body: { name: 'Updated', custom_fields_values: null } },
      account.identity.accountId,
      signal,
    );
    expect(single).toEqual({
      accountId: '12345',
      method: 'PATCH',
      path: '/api/v4/leads/101',
      effect: 'update',
      operationId: leadsUpdateByIdId,
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Updated', custom_fields_values: null }),
      signal,
    });
  });

  it('uses an injected transport and dispatch observer for all three handlers', async () => {
    const captures: TransportRequest[] = [];
    const composition = composeLeadBasic(
      generatedRegistry,
      captureTransport(
        response({
          _embedded: { leads: [{ id: 101, request_id: 'r-1', updated_at: 1700000000 }] },
        }),
        captures,
      ),
    );
    const handlers = createLeadBasicWorkflowHandlers(
      {
        request: (request, observer) => {
          captures.push(request);
          observer?.onDispatch();
          return Promise.resolve(
            request.method === 'POST'
              ? response({
                  _embedded: { leads: [{ id: 101, request_id: 'r-1', updated_at: 1700000000 }] },
                })
              : request.operationId === leadsUpdateByIdId
                ? response({ id: 101, updated_at: 1700000000 })
                : response({ _embedded: { leads: [{ id: 101, updated_at: 1700000000 }] } }),
          );
        },
      },
      undefined,
      composition.registry,
    );
    const operationIds = [leadsCreateId, leadsUpdateId, leadsUpdateByIdId] as const;
    const argumentsByOperation = [
      { body: [{ request_id: 'r-1' }] },
      { body: [{ id: 101, name: 'Acme' }] },
      { id: 101, body: { name: 'Acme' } },
    ] as const;
    for (const [index, operationId] of operationIds.entries()) {
      const operation = composition.registry.operations[operationId];
      if (operation === undefined) throw new Error('composed operation missing');
      const output = await handlers[operationId]?.({
        operation,
        arguments: argumentsByOperation[index],
        accountId: account.identity.accountId,
        signal,
        observer: { onDispatch: () => undefined },
      });
      expect(output?.result.outcome).toBe('success');
      expect(output?.dispatched).toBe(true);
    }
    expect(captures).toHaveLength(3);
    expect(captures.map((request) => [request.method, request.path])).toEqual([
      ['POST', '/api/v4/leads'],
      ['PATCH', '/api/v4/leads'],
      ['PATCH', '/api/v4/leads/101'],
    ]);
  });

  it('requires HAL embedded leads and consumed response fields', () => {
    const created = parseLeadBasicResponse(
      leadsCreateId,
      response({
        _embedded: {
          leads: [{ id: 101, request_id: 'r-1', custom_fields_values: null }],
        },
        _links: { self: { href: '/api/v4/leads' } },
      }),
    );
    expect(created).toMatchObject({
      outcome: 'success',
      value: {
        _embedded: { leads: [{ id: 101, request_id: 'r-1', custom_fields_values: null }] },
      },
    });

    const updated = parseLeadBasicResponse(
      leadsUpdateId,
      response({ _embedded: { leads: [{ id: 101, updated_at: 1700000000 }] } }),
    );
    expect(updated.outcome).toBe('success');

    const missingEmbedded = parseLeadBasicResponse(leadsCreateId, response({ leads: [] }));
    expect(missingEmbedded).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
    });
    const missingCreateRequestId = parseLeadBasicResponse(
      leadsCreateId,
      response({ _embedded: { leads: [{ id: 101 }] } }),
      { count: 1, requestIds: ['r-1'] },
    );
    expect(missingCreateRequestId).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-correlation-invalid' } },
    });
    const missingUpdateTimestamp = parseLeadBasicResponse(
      leadsUpdateId,
      response({ _embedded: { leads: [{ id: 101 }] } }),
    );
    expect(missingUpdateTimestamp).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-schema-invalid' } },
    });
  });

  it('uses the bare exact-ID update response and preserves batch HAL correlation', () => {
    const single = parseLeadBasicResponse(
      leadsUpdateByIdId,
      response({ id: 101, updated_at: 1700000000 }),
      { count: 1, entityIds: [101] },
    );
    expect(single).toMatchObject({
      outcome: 'success',
      value: { id: 101, updated_at: 1700000000 },
    });

    const mismatchedSingle = parseLeadBasicResponse(
      leadsUpdateByIdId,
      response({ id: 102, updated_at: 1700000000 }),
      { count: 1, entityIds: [101] },
    );
    expect(mismatchedSingle).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-correlation-invalid' } },
    });

    const wrappedSingle = parseLeadBasicResponse(
      leadsUpdateByIdId,
      response({ _embedded: { leads: [{ id: 101, updated_at: 1700000000 }] } }),
      { count: 1, entityIds: [101] },
    );
    expect(wrappedSingle).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-schema-invalid' } },
    });

    const batch = parseLeadBasicResponse(
      leadsUpdateId,
      response({ _embedded: { leads: [{ id: 101, updated_at: 1700000000 }] } }),
      { count: 1, entityIds: [101] },
    );
    expect(batch.outcome).toBe('success');
  });

  it('does not retry a dispatched malformed exact-ID response', async () => {
    let requests = 0;
    const composition = composeLeadBasic(generatedRegistry, {
      request: (_request, observer) => {
        requests += 1;
        observer?.onDispatch();
        return Promise.resolve(response({ id: 101 }));
      },
    });
    const operation = composition.registry.operations[leadsUpdateByIdId];
    if (operation === undefined) throw new Error('composed lead operation missing');
    const output = await composition.customWorkflowHandlers[leadsUpdateByIdId]?.({
      operation,
      arguments: { id: 101, body: { name: 'Updated' } },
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
    expect(requests).toBe(1);
  });

  it('snapshots the exact target before awaiting transport', async () => {
    const argumentsValue = { id: 101, body: { name: 'Updated' } };
    let seenPath: unknown;
    const composition = composeLeadBasic(generatedRegistry, {
      request: (request, observer) => {
        seenPath = request.path;
        argumentsValue.id = 102;
        observer?.onDispatch();
        return Promise.resolve(response({ id: 102, updated_at: 1700000000 }));
      },
    });
    const operation = composition.registry.operations[leadsUpdateByIdId];
    if (operation === undefined) throw new Error('composed lead operation missing');
    const output = await composition.customWorkflowHandlers[leadsUpdateByIdId]?.({
      operation,
      arguments: argumentsValue,
      accountId: account.identity.accountId,
      signal,
      observer: { onDispatch: () => undefined },
    });
    expect(seenPath).toBe('/api/v4/leads/101');
    expect(output).toMatchObject({
      result: {
        outcome: 'error',
        error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-correlation-invalid' } },
      },
    });

    const batchArguments = { body: [{ id: 101, name: 'Updated' }] };
    const batchComposition = composeLeadBasic(generatedRegistry, {
      request: (_request, observer) => {
        batchArguments.body[0]!.id = 102;
        observer?.onDispatch();
        return Promise.resolve(response({ _embedded: { leads: [{ id: 102, updated_at: 1 }] } }));
      },
    });
    const batchOperation = batchComposition.registry.operations[leadsUpdateId];
    if (batchOperation === undefined) throw new Error('composed lead batch operation missing');
    const batchOutput = await batchComposition.customWorkflowHandlers[leadsUpdateId]?.({
      operation: batchOperation,
      arguments: batchArguments,
      accountId: account.identity.accountId,
      signal,
      observer: { onDispatch: () => undefined },
    });
    expect(batchOutput).toMatchObject({
      result: {
        outcome: 'error',
        error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-correlation-invalid' } },
      },
    });
  });

  it('correlates create request IDs independently of response order and fallback form', () => {
    const correlation = { count: 2, requestIds: ['first', undefined] } as const;
    expect(
      parseLeadBasicResponse(
        leadsCreateId,
        response({
          _embedded: {
            leads: [
              { id: 102, request_id: '1' },
              { id: 101, request_id: 'first' },
            ],
          },
        }),
        correlation,
      ).outcome,
    ).toBe('success');
    const missingOnly = { count: 2, requestIds: [undefined, undefined] } as const;
    for (const leads of [
      [{ id: 101 }, { id: 102, request_id: '1' }],
      [{ id: 102, request_id: '1' }, { id: 101 }],
    ]) {
      expect(
        parseLeadBasicResponse(leadsCreateId, response({ _embedded: { leads } }), missingOnly)
          .outcome,
      ).toBe('success');
    }
    expect(
      parseLeadBasicResponse(
        leadsCreateId,
        response({
          _embedded: {
            leads: [{ id: 102 }, { id: 101, request_id: 'first' }],
          },
        }),
        correlation,
      ).outcome,
    ).toBe('success');
    expect(
      parseLeadBasicResponse(
        leadsCreateId,
        response({
          _embedded: {
            leads: [
              { id: 101, request_id: 'first' },
              { id: 102, request_id: 'first' },
            ],
          },
        }),
        correlation,
      ),
    ).toMatchObject({
      error: { details: { reason: 'response-correlation-invalid' } },
    });
  });

  it('relies on upstream errors and executor unknown-outcome handling', async () => {
    const upstreamError = parseLeadBasicResponse(
      leadsCreateId,
      response({ title: 'Bad Request', detail: 'invalid lead' }, 400),
    );
    expect(upstreamError).toMatchObject({
      outcome: 'error',
      error: { code: 'VALIDATION_ERROR', status: 400 },
    });

    let observedDispatches = 0;
    const composition = composeLeadBasic(generatedRegistry, {
      request: (_request, observer) => {
        observer?.onDispatch();
        observer?.onDispatch();
        return Promise.resolve(response({ title: 'Bad Request' }, 400));
      },
    });
    const operation = composition.registry.operations[leadsCreateId];
    const output = await composition.customWorkflowHandlers[leadsCreateId]?.({
      operation: operation!,
      arguments: { body: [{ request_id: 'r-1' }] },
      accountId: account.identity.accountId,
      signal,
      observer: {
        onDispatch: () => {
          observedDispatches += 1;
        },
      },
    });
    expect(observedDispatches).toBe(1);
    expect(output).toMatchObject({
      dispatched: true,
      result: { outcome: 'error', error: { code: 'VALIDATION_ERROR' } },
    });
  });
});
