import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { operationIdentityFromId } from '../../../../src/contracts/operation.js';
import {
  lossReasonsAddId,
  lossReasonsDeleteOneId,
  lossReasonsGetId,
  lossReasonsGetOneId,
  lossReasonsUpdateId,
  lossReasonsUpdateOneId,
  composeLossReasonsRegistry,
  createLossReasonsWorkflowHandlers,
  lossReasonArgumentSchemas,
  lossReasonOperationDefinitions,
  lossReasonResponseValidators,
  lossReasonsMutationFieldExtractors,
  lossReasonsOperationIds,
  normalizeLossReasonsOverlay,
  parseLossReasonsResponse,
  compileLossReasonsRequest,
} from '../../../../src/operations/metadata/loss-reasons/index.js';
import { lossReasonsOverlayOperations } from '../../../../src/operations/metadata/loss-reasons/overlay.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { validateOperationInput } from '../../../../src/registry/build.js';
import type { BoundedHttpResponse } from '../../../../src/transport/client.js';

const composed = composeLossReasonsRegistry(generatedRegistry);
const overlay = JSON.parse(
  readFileSync(
    new URL('../../../../specs/overlays/metadata/loss-reasons/operations.json', import.meta.url),
    'utf8',
  ),
) as { readonly operations: Readonly<Record<string, unknown>> };

function response(
  body: unknown,
  status = 200,
  contentType = 'application/json',
): BoundedHttpResponse {
  const bytes =
    body === undefined ? new Uint8Array() : new TextEncoder().encode(JSON.stringify(body));
  return {
    status,
    statusText: status === 204 ? 'No Content' : 'OK',
    headers: new Headers(contentType === '' ? {} : { 'content-type': contentType }),
    url: 'https://example.amocrm.ru/api/v4/leads/loss_reasons',
    body: bytes,
    attempts: 1,
    text: () => new TextDecoder().decode(bytes),
    json: () => JSON.parse(new TextDecoder().decode(bytes)) as unknown,
  };
}

describe('loss-reason definitions', () => {
  it('owns exactly the six loss-reason operations and consumes the overlay', () => {
    expect(Object.values(lossReasonOperationDefinitions)).toHaveLength(6);
    expect(Object.keys(lossReasonsOperationIds)).toEqual([
      'LossReasons_get',
      'LossReasons_getOne',
      'LossReasons_update',
      'LossReasons_updateOne',
      'LossReasons_add',
      'LossReasons_deleteOne',
    ]);
    expect(Object.keys(overlay.operations).sort()).toEqual(
      Object.keys(lossReasonOperationDefinitions).sort(),
    );
    expect(normalizeLossReasonsOverlay(overlay).operations).toEqual(
      normalizeLossReasonsOverlay().operations,
    );
    expect(Object.keys(lossReasonsOverlayOperations).sort()).toEqual(
      Object.keys(lossReasonOperationDefinitions).sort(),
    );
    expect(Object.keys(lossReasonArgumentSchemas)).toHaveLength(6);
    expect(Object.keys(lossReasonResponseValidators)).toHaveLength(6);
    expect(
      Object.values(lossReasonOperationDefinitions).map((item) => operationIdentityFromId(item.id)),
    ).toEqual([
      { product: 'amocrm', service: 'crm', method: 'GET', path: '/api/v4/leads/loss_reasons' },
      {
        product: 'amocrm',
        service: 'crm',
        method: 'GET',
        path: '/api/v4/leads/loss_reasons/{id}',
      },
      { product: 'amocrm', service: 'crm', method: 'PATCH', path: '/api/v4/leads/loss_reasons' },
      {
        product: 'amocrm',
        service: 'crm',
        method: 'PATCH',
        path: '/api/v4/leads/loss_reasons/{id}',
      },
      { product: 'amocrm', service: 'crm', method: 'POST', path: '/api/v4/leads/loss_reasons' },
      {
        product: 'amocrm',
        service: 'crm',
        method: 'DELETE',
        path: '/api/v4/leads/loss_reasons/{id}',
      },
    ]);
    for (const definition of Object.values(lossReasonOperationDefinitions)) {
      expect(composed.operations[definition.id]?.metadata.implementation).toBe('custom-workflow');
      expect(composed.operations[definition.id]?.metadata.verification).toBe('wire-tested');
      expect(composed.operations[definition.id]?.response?.schema).toBe(definition.response.schema);
    }
    expect(composed.operations[lossReasonsDeleteOneId]?.metadata.risk).toMatchObject({
      effect: 'delete-or-unlink',
      level: 'high',
      confirmation: 'required',
      reversible: false,
    });
  });

  it('validates numeric IDs, root arrays, loss-reason fields, and lead-pipeline routes', () => {
    expect(validateOperationInput(composed, lossReasonsGetId, { page: 2, limit: 50 }).success).toBe(
      true,
    );
    expect(validateOperationInput(composed, lossReasonsGetId, { page: 0 }).success).toBe(false);
    expect(validateOperationInput(composed, lossReasonsGetOneId, { id: 42 }).success).toBe(true);
    expect(validateOperationInput(composed, lossReasonsGetOneId, { id: '42' }).success).toBe(false);
    expect(validateOperationInput(composed, lossReasonsGetOneId, { id: 0 }).success).toBe(false);
    expect(
      validateOperationInput(composed, lossReasonsUpdateId, {
        body: [{ id: 42, name: 'No budget', sort: 2, request_id: 'reason-1' }],
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, lossReasonsUpdateId, { body: [{ id: 42 }] }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, lossReasonsUpdateId, {
        body: [{ id: 42, unsupported: true }],
      }).success,
    ).toBe(false);
    expect(validateOperationInput(composed, lossReasonsUpdateId, { body: [] }).success).toBe(false);
    expect(
      validateOperationInput(composed, lossReasonsUpdateOneId, {
        id: 42,
        body: { name: 'Updated' },
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, lossReasonsUpdateOneId, {
        id: 42,
        body: { request_id: 'only-id' },
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, lossReasonsUpdateOneId, {
        id: 42,
        body: { id: 42, name: 'Updated' },
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, lossReasonsAddId, { body: [{ name: 'Other', sort: 3 }] })
        .success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, lossReasonsAddId, { body: [{ name: '' }] }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, lossReasonsDeleteOneId, { id: Number.MAX_SAFE_INTEGER })
        .success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, lossReasonsDeleteOneId, {
        id: Number.MAX_SAFE_INTEGER + 1,
      }).success,
    ).toBe(false);
  });

  it('compiles exact paths, root-array bodies, retry policy, and delete semantics', () => {
    const signal = new AbortController().signal;
    const requests = [
      compileLossReasonsRequest(lossReasonsGetId, { page: 2, limit: 25 }, '12345', signal),
      compileLossReasonsRequest(lossReasonsGetOneId, { id: 42 }, '12345', signal),
      compileLossReasonsRequest(
        lossReasonsUpdateId,
        { body: [{ id: 42, name: 'Updated' }] },
        '12345',
        signal,
      ),
      compileLossReasonsRequest(
        lossReasonsUpdateOneId,
        { id: 42, body: { sort: 3 } },
        '12345',
        signal,
      ),
      compileLossReasonsRequest(lossReasonsAddId, { body: [{ name: 'Other' }] }, '12345', signal),
      compileLossReasonsRequest(lossReasonsDeleteOneId, { id: 42 }, '12345', signal),
    ];
    expect(
      requests.map(({ method, path, effect, headers, body, retryPolicy, query }) => ({
        method,
        path,
        effect,
        headers,
        body,
        retryPolicy: retryPolicy === undefined ? undefined : 'present',
        query: query === undefined ? undefined : (query as URLSearchParams).toString(),
      })),
    ).toEqual([
      {
        method: 'GET',
        path: '/api/v4/leads/loss_reasons',
        effect: 'read',
        headers: { accept: 'application/hal+json' },
        body: undefined,
        retryPolicy: 'present',
        query: 'page=2&limit=25',
      },
      {
        method: 'GET',
        path: '/api/v4/leads/loss_reasons/42',
        effect: 'read',
        headers: { accept: 'application/hal+json' },
        body: undefined,
        retryPolicy: 'present',
        query: undefined,
      },
      {
        method: 'PATCH',
        path: '/api/v4/leads/loss_reasons',
        effect: 'update',
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        body: '[{"id":42,"name":"Updated","request_id":"amocli-t14e-1"}]',
        retryPolicy: undefined,
        query: undefined,
      },
      {
        method: 'PATCH',
        path: '/api/v4/leads/loss_reasons/42',
        effect: 'update',
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        body: '{"sort":3}',
        retryPolicy: undefined,
        query: undefined,
      },
      {
        method: 'POST',
        path: '/api/v4/leads/loss_reasons',
        effect: 'create-or-action',
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        body: '[{"name":"Other","request_id":"amocli-t14e-1"}]',
        retryPolicy: undefined,
        query: undefined,
      },
      {
        method: 'DELETE',
        path: '/api/v4/leads/loss_reasons/42',
        effect: 'delete-or-unlink',
        headers: { accept: 'application/json' },
        body: undefined,
        retryPolicy: undefined,
        query: undefined,
      },
    ]);
  });

  it('parses HAL, correlated writes, DELETE 204, known errors, and mutation extractors', () => {
    const listValue = { _embedded: { loss_reasons: [{ id: 1, name: 'No budget', sort: 1 }] } };
    expect(
      parseLossReasonsResponse(lossReasonsGetId, response(listValue, 200, 'application/hal+json')),
    ).toMatchObject({ outcome: 'success', value: listValue });
    const oneValue = { id: 1, name: 'No budget', sort: 1, _links: {} };
    expect(
      parseLossReasonsResponse(
        lossReasonsGetOneId,
        response(oneValue, 200, 'application/hal+json'),
      ),
    ).toMatchObject({ outcome: 'success', value: oneValue });
    const updateValue = {
      _embedded: { loss_reasons: [{ id: 1, name: 'Updated', request_id: 'amocli-t14e-1' }] },
    };
    expect(
      parseLossReasonsResponse(lossReasonsUpdateId, response(updateValue), {
        responseKey: 'loss_reasons',
        responseShape: 'collection',
        count: 1,
        entityIds: [1],
        requestIds: ['amocli-t14e-1'],
      }),
    ).toMatchObject({ outcome: 'success', value: updateValue });
    const shuffledUpdateValue = {
      _embedded: {
        loss_reasons: [
          { id: 2, name: 'Updated second', request_id: 'reason-2' },
          { id: 1, name: 'Updated first', request_id: 'reason-1' },
        ],
      },
    };
    const shuffledCorrelation = {
      responseKey: 'loss_reasons' as const,
      responseShape: 'collection' as const,
      count: 2,
      entityIds: [1, 2],
      requestIds: ['reason-1', 'reason-2'],
    };
    expect(
      parseLossReasonsResponse(
        lossReasonsUpdateId,
        response(shuffledUpdateValue),
        shuffledCorrelation,
      ),
    ).toMatchObject({ outcome: 'success', value: shuffledUpdateValue });
    for (const lossReasons of [
      [
        { id: 1, name: 'Updated first', request_id: 'reason-1' },
        { id: 2, name: 'Updated second', request_id: 'unknown' },
      ],
      [
        { id: 1, name: 'Updated first', request_id: 'reason-1' },
        { id: 2, name: 'Updated second', request_id: 'reason-1' },
      ],
      [
        { id: 1, name: 'Updated first', request_id: 'reason-1' },
        { id: 3, name: 'Updated third', request_id: 'reason-2' },
      ],
      [
        { id: 1, name: 'Updated first', request_id: 'reason-1' },
        { id: 1, name: 'Updated duplicate', request_id: 'reason-2' },
      ],
      [
        { id: 1, name: 'Updated first', request_id: 'reason-2' },
        { id: 2, name: 'Updated second', request_id: 'reason-1' },
      ],
      [{ id: 1, name: 'Updated first', request_id: 'reason-1' }],
    ]) {
      expect(
        parseLossReasonsResponse(
          lossReasonsUpdateId,
          response({ _embedded: { loss_reasons: lossReasons } }),
          shuffledCorrelation,
        ),
      ).toMatchObject({
        outcome: 'error',
        error: { details: { reason: 'response-correlation-invalid' } },
      });
    }
    expect(
      parseLossReasonsResponse(
        lossReasonsUpdateOneId,
        response({ id: 1, name: 'Updated', sort: 1 }),
        { responseKey: 'loss_reasons', responseShape: 'entity', count: 1, entityIds: [1] },
      ),
    ).toMatchObject({ outcome: 'success' });
    expect(
      parseLossReasonsResponse(lossReasonsDeleteOneId, response(undefined, 204)),
    ).toMatchObject({
      outcome: 'success',
    });
    expect(parseLossReasonsResponse(lossReasonsAddId, response(undefined))).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
    });
    expect(
      parseLossReasonsResponse(lossReasonsGetId, response({ error: 'bad' }, 422)),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'VALIDATION_ERROR', retryability: 'never' },
    });
    expect(
      parseLossReasonsResponse(lossReasonsUpdateOneId, response({ id: 2, name: 'Wrong' }), {
        responseKey: 'loss_reasons',
        responseShape: 'entity',
        count: 1,
        entityIds: [1],
      }),
    ).toMatchObject({
      outcome: 'error',
      error: { details: { reason: 'response-correlation-invalid' } },
    });
    expect(Object.keys(lossReasonsMutationFieldExtractors).sort()).toEqual(
      [
        lossReasonsAddId,
        lossReasonsDeleteOneId,
        lossReasonsUpdateId,
        lossReasonsUpdateOneId,
      ].sort(),
    );
    expect(
      lossReasonsMutationFieldExtractors[lossReasonsDeleteOneId]?.(
        {},
        composed.operations[lossReasonsDeleteOneId]!,
      ),
    ).toEqual(['/action']);
    const handlers = createLossReasonsWorkflowHandlers({
      request: () => Promise.reject(new Error('unused')),
    });
    expect(Object.keys(handlers).sort()).toEqual(
      Object.keys(lossReasonOperationDefinitions).sort(),
    );
  });
});
