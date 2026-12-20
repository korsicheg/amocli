import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { operationIdentityFromId } from '../../../../src/contracts/operation.js';
import {
  tagsCreateId,
  tagsListId,
  composeTagsRegistry,
  createTagsWorkflowHandlers,
  normalizeTagsOverlay,
  parseTagsResponse,
  tagArgumentSchemas,
  tagColors,
  tagOperationDefinitions,
  tagResponseValidators,
  tagsMutationFieldExtractors,
  tagsOperationIds,
  compileTagsRequest,
} from '../../../../src/operations/metadata/tags/index.js';
import { tagsOverlayOperations } from '../../../../src/operations/metadata/tags/overlay.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { validateOperationInput } from '../../../../src/registry/build.js';
import type { BoundedHttpResponse } from '../../../../src/transport/client.js';

const composed = composeTagsRegistry(generatedRegistry);
const overlay = JSON.parse(
  readFileSync(
    new URL('../../../../specs/overlays/metadata/tags/operations.json', import.meta.url),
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
    url: 'https://example.amocrm.ru/api/v4/leads/tags',
    body: bytes,
    attempts: 1,
    text: () => new TextDecoder().decode(bytes),
    json: () => JSON.parse(new TextDecoder().decode(bytes)) as unknown,
  };
}

describe('tag definitions', () => {
  it('owns exactly the two tag operations and consumes the overlay', () => {
    expect(Object.values(tagOperationDefinitions)).toHaveLength(2);
    expect(Object.keys(tagsOperationIds)).toEqual(['Tags_list', 'Tags_create']);
    expect(Object.keys(overlay.operations).sort()).toEqual(
      Object.keys(tagOperationDefinitions).sort(),
    );
    expect(normalizeTagsOverlay(overlay).operations).toEqual(normalizeTagsOverlay().operations);
    expect(
      Object.values(tagOperationDefinitions).map((item) => operationIdentityFromId(item.id)),
    ).toEqual([
      {
        product: 'amocrm',
        service: 'crm',
        method: 'GET',
        path: '/api/v4/{entity_type}/tags',
      },
      {
        product: 'amocrm',
        service: 'crm',
        method: 'POST',
        path: '/api/v4/{entity_type}/tags',
      },
    ]);
    expect(Object.keys(tagsOverlayOperations).sort()).toEqual(
      Object.keys(tagOperationDefinitions).sort(),
    );
    expect(Object.keys(tagArgumentSchemas)).toHaveLength(2);
    expect(Object.keys(tagResponseValidators)).toHaveLength(2);
    for (const definition of Object.values(tagOperationDefinitions)) {
      expect(composed.operations[definition.id]?.metadata.implementation).toBe('custom-workflow');
      expect(composed.operations[definition.id]?.metadata.verification).toBe('wire-tested');
      expect(composed.operations[definition.id]?.response?.schema).toBe(definition.response.schema);
    }
  });

  it('validates strict entity types, IDs, query filters, root arrays, colors, and fields', () => {
    expect(
      validateOperationInput(composed, tagsListId, {
        entity_type: 'leads',
        page: 2,
        limit: 50,
        query: 'vip',
        filter: { id: [1, 2], name: 'VIP' },
      }).success,
    ).toBe(true);
    expect(validateOperationInput(composed, tagsListId, { entity_type: 'segments' }).success).toBe(
      false,
    );
    expect(
      validateOperationInput(composed, tagsListId, { entity_type: 'leads', filter: { id: 0 } })
        .success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, tagsListId, {
        entity_type: 'leads',
        filter: { unsupported: true },
      }).success,
    ).toBe(false);
    expect(tagColors).toEqual([
      'EBEBEB',
      'D0D0D0',
      'F2DDF7',
      'D1A4DC',
      'FF8F92',
      'FFC8C8',
      'C7DB8C',
      'DDEBB5',
      '8699DA',
      'AABDFF',
      'FFCE5A',
      'FFE193',
      '90CDB0',
      'C6F4DE',
      'A9A5D7',
      'D8D5FF',
      '86C0FC',
      '832161',
      '6A0F49',
      '0C7C59',
      '10599D',
      '9D2B32',
      '247BA0',
    ]);
    expect(
      validateOperationInput(composed, tagsCreateId, {
        entity_type: 'companies',
        body: [{ name: 'VIP', color: '10599D', request_id: 'tag-1' }],
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, tagsCreateId, {
        entity_type: 'companies',
        body: [{ name: 'VIP', color: '#00ff00' }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, tagsCreateId, { entity_type: 'leads', body: [] }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, tagsCreateId, {
        entity_type: 'leads',
        body: [{ name: 'VIP', id: 1 }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, tagsCreateId, {
        entity_type: 'leads',
        body: [{ name: 'VIP', unsupported: true }],
      }).success,
    ).toBe(false);
  });

  it('compiles exact paths, filters, correlation IDs, and retry policy', () => {
    const signal = new AbortController().signal;
    const list = compileTagsRequest(
      tagsListId,
      { entity_type: 'contacts', page: 2, limit: 25, query: 'vip', filter: { id: [3, 4] } },
      '12345',
      signal,
    );
    expect(list).toMatchObject({
      method: 'GET',
      path: '/api/v4/contacts/tags',
      effect: 'read',
      headers: { accept: 'application/json' },
    });
    expect((list.query as URLSearchParams).toString()).toBe(
      'page=2&limit=25&query=vip&filter%5Bid%5D=3&filter%5Bid%5D=4',
    );
    expect(list.retryPolicy).toMatchObject({ maxAttempts: 3, retryableMethods: ['GET'] });

    const create = compileTagsRequest(
      tagsCreateId,
      { entity_type: 'companies', body: [{ name: 'VIP', color: '10599D' }] },
      '12345',
      signal,
    );
    expect(create).toMatchObject({
      method: 'POST',
      path: '/api/v4/companies/tags',
      effect: 'create-or-action',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: '[{"name":"VIP","color":"10599D","request_id":"amocli-t14e-1"}]',
    });
    expect(create.retryPolicy).toBeUndefined();
  });

  it('parses HAL, correlated writes, errors, and exports handlers and extractors', () => {
    const listValue = { _embedded: { tags: [{ id: 1, name: 'VIP', color: '10599D' }] } };
    expect(
      parseTagsResponse(tagsListId, response(listValue, 200, 'application/hal+json')),
    ).toMatchObject({ outcome: 'success', value: listValue });
    const createValue = {
      _embedded: { tags: [{ id: 2, name: 'New', request_id: 'amocli-t14e-1' }] },
    };
    expect(
      parseTagsResponse(tagsCreateId, response(createValue), {
        responseKey: 'tags',
        responseShape: 'collection',
        count: 1,
        requestIds: ['amocli-t14e-1'],
      }),
    ).toMatchObject({ outcome: 'success', value: createValue });
    const shuffledCreateValue = {
      _embedded: {
        tags: [
          { id: 3, name: 'Second', request_id: 'tag-2' },
          { id: 4, name: 'First', request_id: 'tag-1' },
        ],
      },
    };
    const shuffledCorrelation = {
      responseKey: 'tags' as const,
      responseShape: 'collection' as const,
      count: 2,
      requestIds: ['tag-1', 'tag-2'],
    };
    expect(
      parseTagsResponse(tagsCreateId, response(shuffledCreateValue), shuffledCorrelation),
    ).toMatchObject({ outcome: 'success', value: shuffledCreateValue });
    for (const requestIds of [
      ['tag-1', 'unknown'],
      ['tag-1', 'tag-1'],
    ]) {
      expect(
        parseTagsResponse(
          tagsCreateId,
          response({
            _embedded: {
              tags: [
                { id: 3, name: 'First', request_id: requestIds[0] },
                { id: 4, name: 'Second', request_id: requestIds[1] },
              ],
            },
          }),
          shuffledCorrelation,
        ),
      ).toMatchObject({
        outcome: 'error',
        error: { details: { reason: 'response-correlation-invalid' } },
      });
    }
    expect(
      parseTagsResponse(
        tagsCreateId,
        response({ _embedded: { tags: [{ id: 3, name: 'First', request_id: 'tag-1' }] } }),
        shuffledCorrelation,
      ),
    ).toMatchObject({
      outcome: 'error',
      error: { details: { reason: 'response-correlation-invalid' } },
    });
    expect(parseTagsResponse(tagsCreateId, response(undefined))).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
    });
    expect(parseTagsResponse(tagsListId, response({ error: 'bad' }, 422))).toMatchObject({
      outcome: 'error',
      error: { code: 'VALIDATION_ERROR', retryability: 'never' },
    });
    expect(
      parseTagsResponse(tagsCreateId, response(createValue), {
        responseKey: 'tags',
        responseShape: 'collection',
        count: 1,
        requestIds: ['wrong'],
      }),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE', details: { reason: 'response-correlation-invalid' } },
    });
    expect(Object.keys(tagsMutationFieldExtractors)).toEqual([tagsCreateId]);
    const handlers = createTagsWorkflowHandlers({
      request: () => Promise.reject(new Error('unused')),
    });
    expect(Object.keys(handlers).sort()).toEqual(Object.keys(tagOperationDefinitions).sort());
  });
});
