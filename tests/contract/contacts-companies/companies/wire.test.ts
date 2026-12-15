import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import type { ExecutorTransport } from '../../../../src/executor/types.js';
import {
  compileCompanyRequest,
  companiesCreateId,
  companiesUpdateByIdId,
  companiesUpdateId,
  composeCompanies,
  createCompanyWorkflowHandlers,
  parseCompanyResponse,
} from '../../../../src/operations/contacts-companies/companies/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import type {
  BoundedHttpResponse,
  TransportDispatchObserver,
  TransportRequest,
} from '../../../../src/transport/client.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
const signal = new AbortController().signal;

function response(
  value: unknown,
  status = 200,
  contentType = 'application/hal+json',
): BoundedHttpResponse {
  const body = new TextEncoder().encode(JSON.stringify(value));
  return {
    status,
    statusText: status === 200 ? 'OK' : 'Bad Request',
    headers: new Headers({ 'content-type': contentType }),
    url: 'https://example.amocrm.com/api/v4/companies',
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

describe('company mutation wire workflows', () => {
  it('emits exact methods, paths, headers, root-array bytes, and no retry policy', () => {
    const createBody = [
      {
        name: 'Acme Corporation',
        responsible_user_id: 0,
        custom_fields_values: [{ field_code: 'PHONE', values: [{ value: '+1 555 0100' }] }],
        _embedded: { tags: [{ name: 'vip' }] },
      },
    ];
    const create = compileCompanyRequest(
      companiesCreateId,
      { body: createBody },
      account.identity.accountId,
      signal,
    );
    expect(create).toEqual({
      accountId: '12345',
      method: 'POST',
      path: '/api/v4/companies',
      effect: 'create-or-action',
      operationId: companiesCreateId,
      headers: { accept: 'application/hal+json', 'content-type': 'application/json' },
      body: JSON.stringify([{ ...createBody[0], request_id: 'amocli-t12b-1' }]),
      signal,
    });
    expect(create.retryPolicy).toBeUndefined();

    const updateBody = [{ id: 101, name: 'Updated', tags_to_add: [{ name: 'customer' }] }];
    const update = compileCompanyRequest(
      companiesUpdateId,
      { body: updateBody },
      account.identity.accountId,
      signal,
    );
    expect(update).toEqual({
      accountId: '12345',
      method: 'PATCH',
      path: '/api/v4/companies',
      effect: 'update',
      operationId: companiesUpdateId,
      headers: { accept: 'application/hal+json', 'content-type': 'application/json' },
      body: JSON.stringify(updateBody),
      signal,
    });

    const singleBody = { name: 'Updated', custom_fields_values: null };
    const single = compileCompanyRequest(
      companiesUpdateByIdId,
      { id: 101, body: singleBody },
      account.identity.accountId,
      signal,
    );
    expect(single).toEqual({
      accountId: '12345',
      method: 'PATCH',
      path: '/api/v4/companies/101',
      effect: 'update',
      operationId: companiesUpdateByIdId,
      headers: { accept: 'application/hal+json', 'content-type': 'application/json' },
      body: JSON.stringify(singleBody),
      signal,
    });
  });

  it('uses custom workflows for all three routes and preserves route-specific response projections', async () => {
    const captures: TransportRequest[] = [];
    const composition = composeCompanies(
      generatedRegistry,
      captureTransport(
        response({ _embedded: { companies: [{ id: 101, request_id: 'create-1' }] } }),
        captures,
      ),
    );
    const handlers = createCompanyWorkflowHandlers(
      {
        request: (request, observer) => {
          captures.push(request);
          observer?.onDispatch();
          return Promise.resolve(
            request.method === 'POST'
              ? response({ _embedded: { companies: [{ id: 101, request_id: 'create-1' }] } })
              : request.operationId === companiesUpdateByIdId
                ? response({ id: 101, updated_at: 1714694400 })
                : response({ _embedded: { companies: [{ id: 101, updated_at: 1714694400 }] } }),
          );
        },
      },
      undefined,
      composition.registry,
    );
    const operationIds = [companiesCreateId, companiesUpdateId, companiesUpdateByIdId] as const;
    const argumentsByOperation = [
      { body: [{ request_id: 'create-1', _embedded: { tags: [{ name: 'vip' }] } }] },
      { body: [{ id: 101, name: 'Acme' }] },
      { id: 101, body: { name: 'Acme' } },
    ] as const;
    for (const [index, operationId] of operationIds.entries()) {
      const operation = composition.registry.operations[operationId];
      if (operation === undefined) throw new Error('composed company operation missing');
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
      ['POST', '/api/v4/companies'],
      ['PATCH', '/api/v4/companies'],
      ['PATCH', '/api/v4/companies/101'],
    ]);
    expect(captures[0]?.body).toBe(
      JSON.stringify([{ request_id: 'create-1', _embedded: { tags: [{ name: 'vip' }] } }]),
    );
  });

  it('preserves mixed request ID sources through the company workflow', async () => {
    const captures: TransportRequest[] = [];
    const handlers = createCompanyWorkflowHandlers({
      request: (request, observer) => {
        captures.push(request);
        observer?.onDispatch();
        return Promise.resolve(
          response({
            _embedded: {
              companies: [
                { id: 102, request_id: 'provided-2' },
                { id: 101, request_id: '0' },
              ],
            },
          }),
        );
      },
    });
    const operation = generatedRegistry.operations[companiesCreateId];
    if (operation === undefined) throw new Error('company operation missing');
    const output = await handlers[companiesCreateId]?.({
      operation,
      arguments: { body: [{ name: 'Generated' }, { name: 'Provided', request_id: 'provided-2' }] },
      accountId: account.identity.accountId,
      signal,
      observer: { onDispatch: () => undefined },
    });

    expect(output?.result.outcome).toBe('success');
    expect(captures[0]?.body).toBe(
      JSON.stringify([
        { name: 'Generated', request_id: 'amocli-t12b-1' },
        { name: 'Provided', request_id: 'provided-2' },
      ]),
    );
  });

  it('normalizes known upstream errors and rejects non-HAL success responses', () => {
    expect(
      parseCompanyResponse(companiesCreateId, response({ title: 'invalid' }, 422)),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'VALIDATION_ERROR', status: 422 },
    });
    expect(parseCompanyResponse(companiesCreateId, response({ title: 'auth' }, 401))).toMatchObject(
      {
        outcome: 'error',
        error: { code: 'AUTHENTICATION_ERROR', status: 401 },
      },
    );
    expect(
      parseCompanyResponse(companiesCreateId, response({ title: 'conflict' }, 409)),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE', status: 409 },
    });
    expect(parseCompanyResponse(companiesCreateId, response({ companies: [] }))).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-schema-invalid' } },
    });
    expect(
      parseCompanyResponse(
        companiesCreateId,
        response({ _embedded: { companies: [{ id: 101 }] } }, 200, 'application/json'),
      ),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-media-type-invalid' } },
    });
  });

  it('uses the bare exact-ID update response and preserves batch HAL correlation', () => {
    const single = parseCompanyResponse(
      companiesUpdateByIdId,
      response({ id: 101, updated_at: 1714694400 }),
      { count: 1, entityIds: [101] },
    );
    expect(single).toMatchObject({
      outcome: 'success',
      value: { id: 101, updated_at: 1714694400 },
    });

    const mismatchedSingle = parseCompanyResponse(
      companiesUpdateByIdId,
      response({ id: 102, updated_at: 1714694400 }),
      { count: 1, entityIds: [101] },
    );
    expect(mismatchedSingle).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-correlation-invalid' } },
    });

    const wrappedSingle = parseCompanyResponse(
      companiesUpdateByIdId,
      response({ _embedded: { companies: [{ id: 101, updated_at: 1714694400 }] } }),
      { count: 1, entityIds: [101] },
    );
    expect(wrappedSingle).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-schema-invalid' } },
    });

    const batch = parseCompanyResponse(
      companiesUpdateId,
      response({ _embedded: { companies: [{ id: 101, updated_at: 1714694400 }] } }),
      { count: 1, entityIds: [101] },
    );
    expect(batch.outcome).toBe('success');
  });

  it('does not retry a dispatched malformed exact-ID response', async () => {
    let requests = 0;
    const composition = composeCompanies(generatedRegistry, {
      request: (_request, observer) => {
        requests += 1;
        observer?.onDispatch();
        return Promise.resolve(response({ id: 101 }));
      },
    });
    const operation = composition.registry.operations[companiesUpdateByIdId];
    if (operation === undefined) throw new Error('composed company operation missing');
    const output = await composition.customWorkflowHandlers[companiesUpdateByIdId]?.({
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
    const composition = composeCompanies(generatedRegistry, {
      request: (request, observer) => {
        seenPath = request.path;
        argumentsValue.id = 102;
        observer?.onDispatch();
        return Promise.resolve(response({ id: 102, updated_at: 1714694400 }));
      },
    });
    const operation = composition.registry.operations[companiesUpdateByIdId];
    if (operation === undefined) throw new Error('composed company operation missing');
    const output = await composition.customWorkflowHandlers[companiesUpdateByIdId]?.({
      operation,
      arguments: argumentsValue,
      accountId: account.identity.accountId,
      signal,
      observer: { onDispatch: () => undefined },
    });
    expect(seenPath).toBe('/api/v4/companies/101');
    expect(output).toMatchObject({
      result: {
        outcome: 'error',
        error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-correlation-invalid' } },
      },
    });

    const batchArguments = { body: [{ id: 101, name: 'Updated' }] };
    const batchComposition = composeCompanies(generatedRegistry, {
      request: (_request, observer) => {
        batchArguments.body[0]!.id = 102;
        observer?.onDispatch();
        return Promise.resolve(
          response({ _embedded: { companies: [{ id: 102, updated_at: 1 }] } }),
        );
      },
    });
    const batchOperation = batchComposition.registry.operations[companiesUpdateId];
    if (batchOperation === undefined) throw new Error('composed company batch operation missing');
    const batchOutput = await batchComposition.customWorkflowHandlers[companiesUpdateId]?.({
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

  it('enforces response count and independently correlates mixed create batches', () => {
    expect(
      parseCompanyResponse(
        companiesCreateId,
        response({
          _embedded: {
            companies: [
              { id: 101, request_id: '0' },
              { id: 102, request_id: 'first' },
            ],
          },
        }),
        {
          count: 2,
          requestIds: [
            { requestId: 'amocli-t12b-1', provided: false },
            { requestId: 'first', provided: true },
          ],
        },
      ).outcome,
    ).toBe('success');
    expect(
      parseCompanyResponse(
        companiesCreateId,
        response({ _embedded: { companies: [{ id: 101 }] } }),
        { count: 2 },
      ),
    ).toMatchObject({
      outcome: 'error',
      error: { details: { reason: 'response-correlation-invalid' } },
    });
    expect(
      parseCompanyResponse(
        companiesCreateId,
        response({ _embedded: { companies: [{ id: 101, request_id: 'unexpected' }] } }),
        {
          count: 1,
          requestIds: [{ requestId: 'first', provided: true }],
        },
      ),
    ).toMatchObject({
      outcome: 'error',
      error: { details: { reason: 'response-correlation-invalid' } },
    });
    expect(
      parseCompanyResponse(
        companiesUpdateId,
        response({
          _embedded: {
            companies: [
              { id: 102, updated_at: 1714694400 },
              { id: 101, updated_at: 1714694400 },
            ],
          },
        }),
        { count: 2, entityIds: [101, 102] },
      ).outcome,
    ).toBe('success');
    const pairedCorrelation = {
      count: 2,
      entityIds: [101, 102],
      requestIds: [
        { requestId: 'request-a', provided: true },
        { requestId: 'request-b', provided: true },
      ],
    } as const;
    expect(
      parseCompanyResponse(
        companiesUpdateId,
        response({
          _embedded: {
            companies: [
              { id: 102, request_id: 'request-b', updated_at: 1714694400 },
              { id: 101, request_id: 'request-a', updated_at: 1714694400 },
            ],
          },
        }),
        pairedCorrelation,
      ).outcome,
    ).toBe('success');
    expect(
      parseCompanyResponse(
        companiesUpdateId,
        response({
          _embedded: {
            companies: [
              { id: 102, request_id: 'request-a', updated_at: 1714694400 },
              { id: 101, request_id: 'request-b', updated_at: 1714694400 },
            ],
          },
        }),
        pairedCorrelation,
      ),
    ).toMatchObject({
      outcome: 'error',
      error: { details: { reason: 'response-correlation-invalid' } },
    });
  });

  it('generates deterministic create IDs and rejects duplicate, missing, swapped, and unknown correlations', () => {
    const body = [{ name: 'Generated' }, { name: 'Provided', request_id: 'provided-2' }];
    const first = compileCompanyRequest(
      companiesCreateId,
      { body },
      account.identity.accountId,
      signal,
    );
    const second = compileCompanyRequest(
      companiesCreateId,
      { body },
      account.identity.accountId,
      signal,
    );
    const generatedRequestId = 'amocli-t12b-1';
    const providedRequestId = 'provided-2';
    const expectedBody = [
      { name: 'Generated', request_id: generatedRequestId },
      { name: 'Provided', request_id: providedRequestId },
    ];
    expect(first.body).toBe(JSON.stringify(expectedBody));
    expect(second.body).toBe(first.body);
    expect(() =>
      compileCompanyRequest(
        companiesCreateId,
        {
          body: [
            { name: 'One', request_id: 'duplicate' },
            { name: 'Two', request_id: 'duplicate' },
          ],
        },
        account.identity.accountId,
        signal,
      ),
    ).toThrow('request_id values must be unique');

    const expectedRequestIds = [
      { requestId: generatedRequestId, provided: false },
      { requestId: providedRequestId, provided: true },
    ];
    expect(
      parseCompanyResponse(
        companiesCreateId,
        response({
          _embedded: {
            companies: [
              { id: 101, request_id: generatedRequestId },
              { id: 102, request_id: providedRequestId },
            ],
          },
        }),
        { count: 2, requestIds: expectedRequestIds },
      ).outcome,
    ).toBe('success');
    expect(
      parseCompanyResponse(
        companiesCreateId,
        response({
          _embedded: {
            companies: [
              { id: 101, request_id: '0' },
              { id: 102, request_id: providedRequestId },
            ],
          },
        }),
        { count: 2, requestIds: expectedRequestIds },
      ).outcome,
    ).toBe('success');
    expect(
      parseCompanyResponse(
        companiesCreateId,
        response({
          _embedded: {
            companies: [
              { id: 102, request_id: providedRequestId },
              { id: 101, request_id: '0' },
            ],
          },
        }),
        { count: 2, requestIds: expectedRequestIds },
      ).outcome,
    ).toBe('success');
    for (const companies of [
      [{ id: 101 }, { id: 102, request_id: providedRequestId }],
      [
        { id: 101, request_id: 'unknown' },
        { id: 102, request_id: providedRequestId },
      ],
      [
        { id: 101, request_id: generatedRequestId },
        { id: 102, request_id: generatedRequestId },
      ],
      [
        { id: 101, request_id: generatedRequestId },
        { id: 102, request_id: '1' },
      ],
    ]) {
      expect(
        parseCompanyResponse(companiesCreateId, response({ _embedded: { companies } }), {
          count: 2,
          requestIds: expectedRequestIds,
        }),
      ).toMatchObject({
        outcome: 'error',
        error: { details: { reason: 'response-correlation-invalid' } },
      });
    }
  });
});
