import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { operationIdentityFromId } from '../../../../src/contracts/operation.js';
import {
  Pipelines_create,
  Pipelines_deleteById,
  Pipelines_update,
  Pipelines_updateById,
  composePipelinesRegistry,
  createPipelineWorkflowHandlers,
  mutationFieldExtractors,
  pipelineMutationFieldExtractors,
  normalizePipelinesOverlay,
  pipelineArgumentSchemas,
  pipelineMutationOperationDefinitions,
  pipelineOperationIds,
  pipelineResponseValidators,
  parsePipelineResponse,
  compilePipelineRequest,
} from '../../../../src/operations/metadata/pipelines/index.js';
import { pipelineOverlayOperations } from '../../../../src/operations/metadata/pipelines/overlay.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { validateOperationInput } from '../../../../src/registry/build.js';
import type { BoundedHttpResponse } from '../../../../src/transport/client.js';

const composed = composePipelinesRegistry(generatedRegistry);
const definitions = Object.values(pipelineMutationOperationDefinitions);
const maxSafeInteger = Number.MAX_SAFE_INTEGER;
const specOverlay = JSON.parse(
  readFileSync(
    new URL('../../../../specs/overlays/metadata/pipelines/operations.json', import.meta.url),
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
    url: 'https://example.amocrm.ru/api/v4/leads/pipelines',
    body: bytes,
    attempts: 1,
    text: () => new TextDecoder().decode(bytes),
    json: () => JSON.parse(new TextDecoder().decode(bytes)) as unknown,
  };
}

function definition(name: keyof typeof pipelineOperationIds) {
  const item = pipelineMutationOperationDefinitions[pipelineOperationIds[name]];
  if (item === undefined) throw new Error(`missing pipeline definition ${name}`);
  return item;
}

const updateResponse = {
  _embedded: {
    pipelines: [{ id: 101, request_id: 'amocli-t14a-1', updated_at: 1714694400 }],
  },
  _links: {},
};

const updateByIdResponse = { id: 101, updated_at: 1714694401, _links: {} };

describe('pipeline mutation operation definitions', () => {
  it('owns exactly the four authoritative mutation routes and consumes the overlay', () => {
    expect(definitions).toHaveLength(4);
    expect(Object.keys(pipelineArgumentSchemas)).toHaveLength(4);
    expect(Object.keys(pipelineResponseValidators)).toHaveLength(4);
    expect(definitions.map((item) => operationIdentityFromId(item.id))).toEqual([
      { product: 'amocrm', service: 'crm', method: 'PATCH', path: '/api/v4/leads/pipelines' },
      { product: 'amocrm', service: 'crm', method: 'PATCH', path: '/api/v4/leads/pipelines/{id}' },
      { product: 'amocrm', service: 'crm', method: 'POST', path: '/api/v4/leads/pipelines' },
      { product: 'amocrm', service: 'crm', method: 'DELETE', path: '/api/v4/leads/pipelines/{id}' },
    ]);
    expect(Object.keys(specOverlay.operations).sort()).toEqual(
      Object.keys(pipelineMutationOperationDefinitions).sort(),
    );
    expect(Object.keys(pipelineOverlayOperations).sort()).toEqual(
      Object.keys(pipelineMutationOperationDefinitions).sort(),
    );
    expect(normalizePipelinesOverlay(specOverlay).operations).toEqual(
      normalizePipelinesOverlay().operations,
    );
    for (const item of definitions) {
      expect(composed.operations[item.id]?.metadata.implementation).toBe('custom-workflow');
      expect(composed.operations[item.id]?.metadata.verification).toBe('wire-tested');
      expect(composed.operations[item.id]?.response?.schema).toBe(item.response.schema);
    }
    const deleteOperation = composed.operations[Pipelines_deleteById];
    if (deleteOperation === undefined) throw new Error('delete operation is missing');
    expect(deleteOperation.metadata.risk).toMatchObject({
      effect: 'delete-or-unlink',
      level: 'high',
      confirmation: 'required',
      reversible: false,
    });
  });

  it('validates strict IDs, root arrays, nested pipeline statuses, and delete confirmation metadata', () => {
    const update = definition('Pipelines_update');
    const updateById = definition('Pipelines_updateById');
    const create = definition('Pipelines_create');
    const remove = definition('Pipelines_deleteById');

    expect(
      validateOperationInput(composed, update.id, { body: [{ id: 101, name: 'Sales' }] }).success,
    ).toBe(true);
    expect(validateOperationInput(composed, update.id, { body: [] }).success).toBe(false);
    expect(validateOperationInput(composed, update.id, { body: [{ id: 101 }] }).success).toBe(
      false,
    );
    expect(
      validateOperationInput(composed, update.id, { body: [{ id: 101, unsupported: true }] })
        .success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, update.id, { body: [{ id: 0, name: 'Sales' }] }).success,
    ).toBe(false);
    expect(validateOperationInput(composed, update.id, { body: [{ id: 1.5 }] }).success).toBe(
      false,
    );
    expect(
      validateOperationInput(composed, updateById.id, { id: 101, body: { name: 'Sales' } }).success,
    ).toBe(true);
    expect(validateOperationInput(composed, updateById.id, { id: 101, body: {} }).success).toBe(
      false,
    );
    expect(
      validateOperationInput(composed, updateById.id, { id: 101, body: { request_id: 'only-id' } })
        .success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, updateById.id, { id: 101, body: { unsupported: true } })
        .success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, updateById.id, { id: 0, body: { name: 'Sales' } }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, create.id, {
        body: [
          {
            name: 'Sales',
            sort: 1,
            is_main: true,
            is_unsorted_on: true,
            _embedded: {
              statuses: [
                { name: 'New', descriptions: [{ id: 5, level: 'ru', description: 'New' }] },
              ],
            },
          },
        ],
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, create.id, { body: [{ name: 'Sales', unknown: true }] })
        .success,
    ).toBe(false);
    expect(validateOperationInput(composed, remove.id, { id: maxSafeInteger }).success).toBe(true);
    expect(validateOperationInput(composed, remove.id, { id: maxSafeInteger + 1 }).success).toBe(
      false,
    );
    expect(validateOperationInput(composed, remove.id, { id: 0 }).success).toBe(false);
  });

  it('compiles golden mutation requests with root-array correlation and no retry policy', () => {
    const signal = new AbortController().signal;
    const requests = [
      compilePipelineRequest(
        Pipelines_update,
        { body: [{ id: 101, name: 'Sales' }] },
        '12345',
        signal,
      ),
      compilePipelineRequest(
        Pipelines_updateById,
        { id: 101, body: { name: 'Sales' } },
        '12345',
        signal,
      ),
      compilePipelineRequest(
        Pipelines_create,
        { body: [{ name: 'Sales', sort: 1, is_main: true, is_unsorted_on: true }] },
        '12345',
        signal,
      ),
      compilePipelineRequest(Pipelines_deleteById, { id: 101 }, '12345', signal),
    ];
    expect(
      requests.map(({ method, path, effect, query, headers, body, retryPolicy }) => ({
        method,
        path,
        effect,
        query,
        headers,
        body,
        retryPolicy,
      })),
    ).toEqual([
      {
        method: 'PATCH',
        path: '/api/v4/leads/pipelines',
        effect: 'update',
        query: undefined,
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        body: '[{"id":101,"name":"Sales","request_id":"amocli-t14a-1"}]',
        retryPolicy: undefined,
      },
      {
        method: 'PATCH',
        path: '/api/v4/leads/pipelines/101',
        effect: 'update',
        query: undefined,
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        body: '{"name":"Sales"}',
        retryPolicy: undefined,
      },
      {
        method: 'POST',
        path: '/api/v4/leads/pipelines',
        effect: 'create-or-action',
        query: undefined,
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        body: '[{"name":"Sales","sort":1,"is_main":true,"is_unsorted_on":true,"request_id":"amocli-t14a-1"}]',
        retryPolicy: undefined,
      },
      {
        method: 'DELETE',
        path: '/api/v4/leads/pipelines/101',
        effect: 'delete-or-unlink',
        query: undefined,
        headers: { accept: 'application/json' },
        body: undefined,
        retryPolicy: undefined,
      },
    ]);
  });

  it('parses correlated responses, DELETE 204, known errors, and unknown empty outcomes', () => {
    expect(
      parsePipelineResponse(Pipelines_update, response(updateResponse), {
        responseKey: 'pipelines',
        responseShape: 'collection',
        count: 1,
        entityIds: [101],
        requestIds: ['amocli-t14a-1'],
      }),
    ).toMatchObject({ outcome: 'success', value: updateResponse });
    expect(
      parsePipelineResponse(Pipelines_updateById, response(updateByIdResponse), {
        responseKey: 'pipelines',
        responseShape: 'entity',
        count: 1,
        entityIds: [101],
      }),
    ).toMatchObject({ outcome: 'success', value: updateByIdResponse });
    expect(parsePipelineResponse(Pipelines_deleteById, response(undefined, 204))).toMatchObject({
      outcome: 'success',
    });
    expect(parsePipelineResponse(Pipelines_update, response(undefined))).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
    });
    expect(parsePipelineResponse(Pipelines_update, response({ error: 'bad' }, 422))).toMatchObject({
      outcome: 'error',
      error: { code: 'VALIDATION_ERROR', retryability: 'never' },
    });
    expect(
      parsePipelineResponse(Pipelines_deleteById, response({ error: 'auth' }, 401)),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'AUTHENTICATION_ERROR', retryability: 'never' },
    });
    expect(
      parsePipelineResponse(Pipelines_update, response({ error: 'bad-correlation' })),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE' },
    });
  });

  it('exports mutation extractors and custom handlers for exactly all four routes', () => {
    expect(Object.keys(mutationFieldExtractors).sort()).toEqual(
      Object.keys(pipelineMutationOperationDefinitions).sort(),
    );
    expect(pipelineMutationFieldExtractors[Pipelines_deleteById]).toBeDefined();
    const deleteOperation = composed.operations[Pipelines_deleteById];
    if (deleteOperation === undefined) throw new Error('delete operation is missing');
    expect(pipelineMutationFieldExtractors[Pipelines_deleteById]?.({}, deleteOperation)).toEqual([
      '/action',
    ]);
    const handlers = createPipelineWorkflowHandlers({
      request: () => Promise.reject(new Error('unused')),
    });
    expect(Object.keys(handlers).sort()).toEqual(
      Object.keys(pipelineMutationOperationDefinitions).sort(),
    );
  });
});
