import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { operationIdentityFromId } from '../../../../src/contracts/operation.js';
import {
  PipelineStatuses_create,
  PipelineStatuses_deleteById,
  PipelineStatuses_update,
  PipelineStatuses_updateById,
  composePipelineStatusesRegistry,
  createPipelineStatusesWorkflowHandlers,
  mutationFieldExtractors,
  pipelineStatusMutationFieldExtractors,
  normalizePipelineStatusesOverlay,
  parsePipelineStatusesResponse,
  pipelineStatusMutationOperationDefinitions,
  pipelineStatusResponseValidators,
  pipelineStatusesArgumentSchemas,
  compilePipelineStatusesRequest,
} from '../../../../src/operations/metadata/pipeline-statuses/index.js';
import { pipelineStatusOverlayOperations } from '../../../../src/operations/metadata/pipeline-statuses/overlay.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { validateOperationInput } from '../../../../src/registry/build.js';
import type { BoundedHttpResponse } from '../../../../src/transport/client.js';

const composed = composePipelineStatusesRegistry(generatedRegistry);
const definitions = Object.values(pipelineStatusMutationOperationDefinitions);
const maxSafeInteger = Number.MAX_SAFE_INTEGER;
const specOverlay = JSON.parse(
  readFileSync(
    new URL(
      '../../../../specs/overlays/metadata/pipeline-statuses/operations.json',
      import.meta.url,
    ),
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
    url: 'https://example.amocrm.ru/api/v4/leads/pipelines/10/statuses',
    body: bytes,
    attempts: 1,
    text: () => new TextDecoder().decode(bytes),
    json: () => JSON.parse(new TextDecoder().decode(bytes)) as unknown,
  };
}

const updateResponse = {
  _embedded: {
    statuses: [{ id: 501, request_id: 'amocli-t14b-1', updated_at: 1714694400 }],
  },
  _links: {},
};
const updateByIdResponse = { id: 501, updated_at: 1714694401, _links: {} };

function definition(name: keyof typeof pipelineStatusesArgumentSchemas) {
  const item = pipelineStatusMutationOperationDefinitions[name];
  if (item === undefined) throw new Error(`missing pipeline-status definition ${name}`);
  return item;
}

describe('pipeline status mutation operation definitions', () => {
  it('owns exactly the four authoritative status mutation routes and consumes the overlay', () => {
    expect(definitions).toHaveLength(4);
    expect(Object.keys(pipelineStatusesArgumentSchemas)).toHaveLength(4);
    expect(Object.keys(pipelineStatusResponseValidators)).toHaveLength(4);
    expect(definitions.map((item) => operationIdentityFromId(item.id))).toEqual([
      {
        product: 'amocrm',
        service: 'crm',
        method: 'PATCH',
        path: '/api/v4/leads/pipelines/{pipeline_id}/statuses',
      },
      {
        product: 'amocrm',
        service: 'crm',
        method: 'PATCH',
        path: '/api/v4/leads/pipelines/{pipeline_id}/statuses/{id}',
      },
      {
        product: 'amocrm',
        service: 'crm',
        method: 'POST',
        path: '/api/v4/leads/pipelines/{pipeline_id}/statuses',
      },
      {
        product: 'amocrm',
        service: 'crm',
        method: 'DELETE',
        path: '/api/v4/leads/pipelines/{pipeline_id}/statuses/{id}',
      },
    ]);
    expect(Object.keys(specOverlay.operations).sort()).toEqual(
      Object.keys(pipelineStatusMutationOperationDefinitions).sort(),
    );
    expect(Object.keys(pipelineStatusOverlayOperations).sort()).toEqual(
      Object.keys(pipelineStatusMutationOperationDefinitions).sort(),
    );
    expect(normalizePipelineStatusesOverlay(specOverlay).operations).toEqual(
      normalizePipelineStatusesOverlay().operations,
    );
    for (const item of definitions) {
      expect(composed.operations[item.id]?.metadata.implementation).toBe('custom-workflow');
      expect(composed.operations[item.id]?.metadata.verification).toBe('wire-tested');
      expect(composed.operations[item.id]?.response?.schema).toBe(item.response.schema);
    }
    expect(composed.operations[PipelineStatuses_deleteById]?.metadata.risk).toMatchObject({
      effect: 'delete-or-unlink',
      level: 'high',
      confirmation: 'required',
      reversible: false,
    });
  });

  it('validates strict parent/status IDs, official mutable fields, root arrays, and protected fields', () => {
    const update = definition(PipelineStatuses_update);
    const updateById = definition(PipelineStatuses_updateById);
    const create = definition(PipelineStatuses_create);
    const remove = definition(PipelineStatuses_deleteById);

    expect(
      validateOperationInput(composed, update.id, {
        pipeline_id: 10,
        body: [{ id: 501, name: 'Qualified' }],
      }).success,
    ).toBe(true);
    expect(validateOperationInput(composed, update.id, { pipeline_id: 10, body: [] }).success).toBe(
      false,
    );
    expect(
      validateOperationInput(composed, update.id, {
        pipeline_id: 10,
        body: [{ id: 501 }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, update.id, {
        pipeline_id: 10,
        body: [{ id: 501, is_editable: false }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, update.id, {
        pipeline_id: 0,
        body: [{ id: 501, name: 'Qualified' }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, update.id, {
        pipeline_id: 10,
        body: [{ id: 0, name: 'Qualified' }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, updateById.id, {
        pipeline_id: 10,
        id: 501,
        body: { color: '#00ff00' },
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, updateById.id, {
        pipeline_id: 10,
        id: 501,
        body: {},
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, updateById.id, {
        pipeline_id: 10,
        id: 501,
        body: { pipeline_id: 10, name: 'Qualified' },
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, create.id, {
        pipeline_id: 10,
        body: [
          {
            name: 'Qualified',
            sort: 1,
            color: '#00ff00',
            descriptions: [{ id: 7, level: 'ru', description: 'Qualified' }],
          },
        ],
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, create.id, {
        pipeline_id: 10,
        body: [{ name: 'Qualified', is_editable: false }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, remove.id, {
        pipeline_id: maxSafeInteger,
        id: maxSafeInteger,
      }).success,
    ).toBe(true);
    expect(validateOperationInput(composed, remove.id, { pipeline_id: 0, id: 501 }).success).toBe(
      false,
    );
  });

  it('compiles parent-targeted requests with root-array correlation and no mutation retry policy', () => {
    const signal = new AbortController().signal;
    const requests = [
      compilePipelineStatusesRequest(
        PipelineStatuses_update,
        { pipeline_id: 10, body: [{ id: 501, name: 'Qualified' }] },
        '12345',
        signal,
      ),
      compilePipelineStatusesRequest(
        PipelineStatuses_updateById,
        { pipeline_id: 10, id: 501, body: { name: 'Qualified v2' } },
        '12345',
        signal,
      ),
      compilePipelineStatusesRequest(
        PipelineStatuses_create,
        { pipeline_id: 10, body: [{ name: 'New status', sort: 1 }] },
        '12345',
        signal,
      ),
      compilePipelineStatusesRequest(
        PipelineStatuses_deleteById,
        { pipeline_id: 10, id: 501 },
        '12345',
        signal,
      ),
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
        path: '/api/v4/leads/pipelines/10/statuses',
        effect: 'update',
        query: undefined,
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        body: '[{"id":501,"name":"Qualified","request_id":"amocli-t14b-1"}]',
        retryPolicy: undefined,
      },
      {
        method: 'PATCH',
        path: '/api/v4/leads/pipelines/10/statuses/501',
        effect: 'update',
        query: undefined,
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        body: '{"name":"Qualified v2"}',
        retryPolicy: undefined,
      },
      {
        method: 'POST',
        path: '/api/v4/leads/pipelines/10/statuses',
        effect: 'create-or-action',
        query: undefined,
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        body: '[{"name":"New status","sort":1,"request_id":"amocli-t14b-1"}]',
        retryPolicy: undefined,
      },
      {
        method: 'DELETE',
        path: '/api/v4/leads/pipelines/10/statuses/501',
        effect: 'delete-or-unlink',
        query: undefined,
        headers: { accept: 'application/json' },
        body: undefined,
        retryPolicy: undefined,
      },
    ]);
  });

  it('parses collection/direct responses, DELETE 204, known errors, and unknown outcomes', () => {
    expect(
      parsePipelineStatusesResponse(PipelineStatuses_update, response(updateResponse), {
        responseKey: 'statuses',
        responseShape: 'collection',
        count: 1,
        entityIds: [501],
        requestIds: ['amocli-t14b-1'],
      }),
    ).toMatchObject({ outcome: 'success', value: updateResponse });
    expect(
      parsePipelineStatusesResponse(PipelineStatuses_updateById, response(updateByIdResponse), {
        responseKey: 'statuses',
        responseShape: 'entity',
        count: 1,
        entityIds: [501],
      }),
    ).toMatchObject({ outcome: 'success', value: updateByIdResponse });
    expect(
      parsePipelineStatusesResponse(
        PipelineStatuses_create,
        response({
          _embedded: { statuses: [{ id: 502, request_id: 'amocli-t14b-1' }] },
          _links: {},
        }),
        {
          responseKey: 'statuses',
          responseShape: 'collection',
          count: 1,
          requestIds: ['amocli-t14b-1'],
        },
      ),
    ).toMatchObject({ outcome: 'success' });
    expect(
      parsePipelineStatusesResponse(PipelineStatuses_deleteById, response(undefined, 204)),
    ).toMatchObject({
      outcome: 'success',
    });
    expect(
      parsePipelineStatusesResponse(PipelineStatuses_update, response(undefined)),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
    });
    expect(
      parsePipelineStatusesResponse(PipelineStatuses_update, response({ error: 'bad' }, 422)),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'VALIDATION_ERROR', retryability: 'never' },
    });
    expect(
      parsePipelineStatusesResponse(PipelineStatuses_update, response(updateResponse), {
        responseKey: 'statuses',
        responseShape: 'collection',
        count: 1,
        entityIds: [999],
        requestIds: ['amocli-t14b-1'],
      }),
    ).toMatchObject({ outcome: 'error', error: { code: 'UPSTREAM_FAILURE' } });
  });

  it('exports exactly four handlers and an action extractor for required deletion confirmation', () => {
    expect(Object.keys(mutationFieldExtractors).sort()).toEqual(
      Object.keys(pipelineStatusMutationOperationDefinitions).sort(),
    );
    const deleteOperation = composed.operations[PipelineStatuses_deleteById];
    if (deleteOperation === undefined) throw new Error('delete operation is missing');
    expect(
      pipelineStatusMutationFieldExtractors[PipelineStatuses_deleteById]?.({}, deleteOperation),
    ).toEqual(['/action']);
    const handlers = createPipelineStatusesWorkflowHandlers({
      request: () => Promise.reject(new Error('unused')),
    });
    expect(Object.keys(handlers).sort()).toEqual(
      Object.keys(pipelineStatusMutationOperationDefinitions).sort(),
    );
  });
});
