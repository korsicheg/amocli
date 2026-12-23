import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../../src/account/index.js';
import type {} from '../../../../../src/contracts/index.js';
import type { ExecutorTransport } from '../../../../../src/executor/types.js';
import { createOperationExecutor } from '../../../../../src/executor/index.js';
import {
  compileEntityLinksRequest,
  composeEntityLinks,
  entityLinksBatchLimits,
  entityLinksOperationDefinitions,
  entityLinksResponseValidators,
} from '../../../../../src/operations/contacts-companies/associations/entity-links/index.js';
import { normalizeOverlay } from '../../../../../src/registry/overlay.js';
import { generatedRegistry } from '../../../../../src/registry/generated/registry.js';
import type { BoundedHttpResponse, TransportRequest } from '../../../../../src/transport/client.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
const overlayDocument = JSON.parse(
  readFileSync(
    new URL(
      '../../../../../specs/overlays/contacts-companies/associations/entity-links/overlay.json',
      import.meta.url,
    ),
    'utf8',
  ),
) as unknown;
const definitions = Object.values(entityLinksOperationDefinitions);
const scopedList = definitions.find((item) =>
  item.id.includes('/{entity_type}/{entity_id}/links'),
)!;
const bulkList = definitions.find((item) => item.id.endsWith('/{entity_type}/links"]'))!;
const scopedLink = definitions.find((item) =>
  item.id.includes('/{entity_type}/{entity_id}/link"]'),
)!;
const scopedUnlink = definitions.find((item) =>
  item.id.includes('/{entity_type}/{entity_id}/unlink"]'),
)!;
const bulkLink = definitions.find((item) => item.id.endsWith('/{entity_type}/link"]'))!;
const bulkUnlink = definitions.find((item) => item.id.endsWith('/{entity_type}/unlink"]'))!;

class CaptureTransport implements ExecutorTransport {
  readonly requests: TransportRequest[] = [];

  request(
    request: TransportRequest,
    observer?: { onDispatch(): void },
  ): Promise<BoundedHttpResponse> {
    this.requests.push(request);
    observer?.onDispatch();
    const body = new TextEncoder().encode(
      JSON.stringify({
        _embedded: {
          links: [
            {
              entity_id: 42,
              entity_type: 'contacts',
              to_entity_id: 77,
              to_entity_type: 'catalog_elements',
              metadata: { catalog_id: 9, quantity: 1 },
            },
            {
              entity_id: 42,
              entity_type: 'contacts',
              to_entity_id: 78,
              to_entity_type: 'contacts',
              metadata: { main_contact: true },
            },
          ],
        },
        _links: {
          self: { href: 'https://example.amocrm.ru/api/v4/links?page=1&limit=50' },
          next: null,
        },
        _page: 1,
        _total_items: 0,
      }),
    );
    return Promise.resolve({
      status: 200,
      statusText: 'OK',
      headers: new Headers({ 'content-type': 'application/json' }),
      url: 'https://example.amocrm.ru',
      body,
      attempts: 1,
      text: () => new TextDecoder().decode(body),
      json: () => JSON.parse(new TextDecoder().decode(body)) as unknown,
    });
  }
}

function executor(transport: CaptureTransport) {
  const composition = composeEntityLinks(generatedRegistry, transport);
  return createOperationExecutor({
    account,
    registry: composition.registry,
    mutationFieldExtractors: composition.mutationFieldExtractors,
    transport,
    customWorkflowHandlers: composition.customWorkflowHandlers,
    now: () => 0,
    createCorrelationId: () => 't12c-entity-links-correlation',
  });
}

function queryOf(request: TransportRequest): string {
  return request.query instanceof URLSearchParams ? request.query.toString() : '';
}

describe('entity-link association workflows', () => {
  it('composes all six operations with golden paths, query bytes, body bytes, and no mutation retry', async () => {
    const transport = new CaptureTransport();
    const operationExecutor = executor(transport);

    const scopedResult = await operationExecutor.execute({
      operationId: scopedList.id,
      arguments: {
        entity_type: 'contacts',
        entity_id: 42,
        filter: {
          to_entity_id: 77,
          to_entity_type: 'companies',
          to_catalog_id: 9,
        },
        limit: 50,
        page: 2,
      },
    });
    const bulkResult = await operationExecutor.execute({
      operationId: bulkList.id,
      arguments: {
        entity_type: 'leads',
        filter: {
          entity_id: [42, 43],
          to_entity_id: 77,
          to_entity_type: 'contacts',
          to_catalog_id: 9,
        },
        limit: 100,
        page: 3,
      },
    });
    const scopedLinkResult = await operationExecutor.execute({
      operationId: scopedLink.id,
      confirmationProvided: true,
      arguments: {
        entity_type: 'contacts',
        entity_id: 42,
        body: [
          {
            to_entity_id: 77,
            to_entity_type: 'catalog_elements',
            metadata: { catalog_id: 9, quantity: 1, price_id: null, updated_by: 8 },
          },
        ],
      },
    });
    const scopedUnlinkResult = await operationExecutor.execute({
      operationId: scopedUnlink.id,
      confirmationProvided: true,
      arguments: {
        entity_type: 'contacts',
        entity_id: 42,
        body: [{ to_entity_id: 77, to_entity_type: 'companies', metadata: null }],
      },
    });
    const bulkLinkResult = await operationExecutor.execute({
      operationId: bulkLink.id,
      confirmationProvided: true,
      arguments: {
        entity_type: 'leads',
        body: [
          {
            entity_id: 42,
            to_entity_id: 77,
            to_entity_type: 'contacts',
            metadata: { is_main: true, updated_by: 8 },
          },
        ],
      },
    });
    const bulkUnlinkResult = await operationExecutor.execute({
      operationId: bulkUnlink.id,
      confirmationProvided: true,
      arguments: {
        entity_type: 'leads',
        body: [
          {
            entity_id: 42,
            to_entity_id: 77,
            to_entity_type: 'contacts',
            metadata: { updated_by: 8 },
          },
          {
            entity_id: 42,
            to_entity_id: 79,
            to_entity_type: 'catalog_elements',
            metadata: { catalog_id: 9, updated_by: 8 },
          },
        ],
      },
    });

    expect(
      [
        scopedResult,
        bulkResult,
        scopedLinkResult,
        scopedUnlinkResult,
        bulkLinkResult,
        bulkUnlinkResult,
      ].every((result) => result.outcome === 'success'),
    ).toBe(true);
    expect(transport.requests).toHaveLength(6);
    expect(
      transport.requests.map((request) => [
        request.method,
        request.path,
        queryOf(request),
        request.body,
      ]),
    ).toEqual([
      [
        'GET',
        '/api/v4/contacts/42/links',
        'filter%5Bto_catalog_id%5D=9&filter%5Bto_entity_id%5D=77&filter%5Bto_entity_type%5D=companies&limit=50&page=2',
        undefined,
      ],
      [
        'GET',
        '/api/v4/leads/links',
        'filter%5Bentity_id%5D%5B%5D=42&filter%5Bentity_id%5D%5B%5D=43&filter%5Bto_catalog_id%5D=9&filter%5Bto_entity_id%5D=77&filter%5Bto_entity_type%5D=contacts&limit=100&page=3',
        undefined,
      ],
      [
        'POST',
        '/api/v4/contacts/42/link',
        '',
        '[{"to_entity_id":77,"to_entity_type":"catalog_elements","metadata":{"catalog_id":9,"quantity":1,"price_id":null,"updated_by":8}}]',
      ],
      [
        'POST',
        '/api/v4/contacts/42/unlink',
        '',
        '[{"to_entity_id":77,"to_entity_type":"companies","metadata":null}]',
      ],
      [
        'POST',
        '/api/v4/leads/link',
        '',
        '[{"entity_id":42,"to_entity_id":77,"to_entity_type":"contacts","metadata":{"is_main":true,"updated_by":8}}]',
      ],
      [
        'POST',
        '/api/v4/leads/unlink',
        '',
        '[{"entity_id":42,"to_entity_id":77,"to_entity_type":"contacts","metadata":{"updated_by":8}},{"entity_id":42,"to_entity_id":79,"to_entity_type":"catalog_elements","metadata":{"catalog_id":9,"updated_by":8}}]',
      ],
    ]);
    expect(transport.requests[2]?.retryPolicy).toBeUndefined();
    expect(transport.requests[3]?.retryPolicy).toBeUndefined();
    expect(transport.requests[4]?.retryPolicy).toBeUndefined();
    expect(transport.requests[5]?.retryPolicy).toBeUndefined();
  });

  it('accepts a link to one entity answered without the entity itself', () => {
    const answer = {
      _links: { self: { href: 'https://example.amocrm.ru/api/v4/leads/42/links' } },
      _embedded: { links: [{ to_entity_id: 77, to_entity_type: 'contacts', metadata: null }] },
    };
    expect(entityLinksResponseValidators[scopedLink.id]?.(answer).success).toBe(true);
  });

  it('consumes the owned overlay and keeps its body schemas and batch limits aligned with runtime', () => {
    const normalizedOverlay = normalizeOverlay(overlayDocument, 't12c-entity-links');
    const composition = composeEntityLinks(generatedRegistry, new CaptureTransport());
    for (const [operationId, correction] of Object.entries(normalizedOverlay.operations)) {
      expect(correction.requestBodySchema).toBeDefined();
      expect(composition.registry.operations[operationId]?.request.body?.schema).toEqual(
        correction.requestBodySchema,
      );
    }
    const scopedFilter = composition.registry.operations[scopedList.id]?.request.parameters.find(
      (parameter) => parameter.name === 'filter',
    );
    expect(scopedFilter?.location).toBe('query');
    expect(scopedFilter?.schema).toMatchObject({
      type: 'object',
      properties: {
        to_entity_id: { type: 'integer', minimum: 1 },
        to_entity_type: {
          enum: ['leads', 'contacts', 'companies', 'customers', 'catalog_elements'],
        },
        to_catalog_id: { type: 'integer', minimum: 1 },
      },
      dependentRequired: {
        to_entity_id: ['to_entity_type'],
        to_entity_type: ['to_entity_id'],
      },
    });
    expect(scopedFilter?.schema).not.toHaveProperty('allOf');
    expect(composition.registry.operations[scopedList.id]?.response?.schema ?? {}).toMatchObject({
      properties: {
        _embedded: {
          properties: {
            links: {
              items: {
                oneOf: [
                  { required: ['to_entity_id', 'to_entity_type', 'metadata'] },
                  { required: ['to_entity_id', 'to_entity_type', 'metadata'] },
                  { required: ['to_entity_id', 'to_entity_type', 'metadata'] },
                ],
              },
            },
          },
        },
      },
    });
    expect(composition.registry.operations[bulkList.id]?.response?.schema ?? {}).toMatchObject({
      properties: {
        _embedded: {
          properties: {
            links: {
              items: {
                oneOf: [
                  {
                    required: [
                      'entity_id',
                      'entity_type',
                      'to_entity_id',
                      'to_entity_type',
                      'metadata',
                    ],
                  },
                  {
                    required: [
                      'entity_id',
                      'entity_type',
                      'to_entity_id',
                      'to_entity_type',
                      'metadata',
                    ],
                  },
                  {
                    required: [
                      'entity_id',
                      'entity_type',
                      'to_entity_id',
                      'to_entity_type',
                      'metadata',
                    ],
                  },
                ],
              },
            },
          },
        },
      },
    });
    expect(entityLinksBatchLimits).toEqual({ apiMaxItems: 250, recommendedDefaultItems: 50 });
    const overlayMetadata = overlayDocument as {
      batch_limits: { api_max_items: number; recommended_default_items: number };
      source_metadata: {
        local_schema: { revision: string };
        catalog_elements: { source: string; evidence: string[] };
      };
      composition: { consumer: string; registry: string; handlers: string };
    };
    expect(overlayMetadata.batch_limits).toEqual({
      api_max_items: 250,
      recommended_default_items: 50,
    });
    expect(overlayMetadata.source_metadata.local_schema.revision).toBe(
      '5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3',
    );
    expect(overlayMetadata.source_metadata.catalog_elements.evidence).toContain(
      'catalog_id is documented catalog-element metadata',
    );
    expect(overlayMetadata.source_metadata.catalog_elements.evidence).toContain(
      'response metadata documents main_contact, quantity, catalog_id, and price_id',
    );
    expect(overlayMetadata.source_metadata.catalog_elements.evidence).toContain(
      'link request metadata documents quantity, is_main, updated_by, price_id, and catalog_id',
    );
    expect(overlayMetadata.source_metadata.catalog_elements.evidence).toContain(
      'unlink request metadata documents catalog_id and updated_by',
    );
    expect(overlayMetadata.composition).toEqual({
      consumer: 'operation registry',
      registry: 'composeEntityLinksRegistry',
      handlers: 'createEntityLinksWorkflowHandlers',
    });
    expect(Object.keys(composition.customWorkflowHandlers).sort()).toEqual(
      definitions.map((definition) => definition.id).sort(),
    );
  });

  it('uses closed types, safe IDs, exact body variants, bounds batches, and never accepts a URL path', async () => {
    const transport = new CaptureTransport();
    const operationExecutor = executor(transport);

    const invalidInputs = [
      {
        operationId: scopedList.id,
        arguments: { entity_type: 'leads/../../account', entity_id: 1 },
      },
      {
        operationId: scopedList.id,
        arguments: { entity_type: 'https://evil.example', entity_id: 1 },
      },
      {
        operationId: scopedList.id,
        arguments: { entity_type: 'catalog_elements', entity_id: 1 },
      },
      {
        operationId: scopedList.id,
        arguments: { entity_type: 'leads', entity_id: 0 },
      },
      {
        operationId: scopedList.id,
        arguments: { entity_type: 'leads', entity_id: Number.MAX_SAFE_INTEGER + 1 },
      },
      {
        operationId: bulkList.id,
        arguments: {
          entity_type: 'leads',
          filter: { entity_id: [1], to_entity_type: 'companies' },
        },
      },
      {
        operationId: scopedLink.id,
        arguments: {
          entity_type: 'leads',
          entity_id: 1,
          body: [{ to_entity_id: 2, to_entity_type: 'users' }],
        },
      },
      {
        operationId: scopedLink.id,
        arguments: {
          entity_type: 'leads',
          entity_id: 1,
          body: [{ to_entity_id: 2, to_entity_type: 'catalog_elements', metadata: null }],
        },
      },
      {
        operationId: scopedLink.id,
        arguments: {
          entity_type: 'leads',
          entity_id: 1,
          body: [{ to_entity_id: 2, to_entity_type: 'catalog_elements', metadata: {} }],
        },
      },
      {
        operationId: scopedLink.id,
        arguments: {
          entity_type: 'leads',
          entity_id: 1,
          body: [{ to_entity_id: 2, to_entity_type: 'companies', metadata: { catalog_id: 9 } }],
        },
      },
      {
        operationId: scopedLink.id,
        arguments: {
          entity_type: 'leads',
          entity_id: 1,
          body: [{ to_entity_id: 2, to_entity_type: 'companies', metadata: { is_main: true } }],
        },
      },
      {
        operationId: scopedLink.id,
        arguments: {
          entity_type: 'leads',
          entity_id: 1,
          body: [{ to_entity_id: 2, to_entity_type: 'contacts', metadata: { main_contact: true } }],
        },
      },
      {
        operationId: scopedLink.id,
        arguments: {
          entity_type: 'leads',
          entity_id: 1,
          body: [{ to_entity_id: 2, to_entity_type: 'companies', metadata: { is_main: true } }],
        },
      },
      {
        operationId: scopedLink.id,
        arguments: {
          entity_type: 'leads',
          entity_id: 1,
          body: [{ to_entity_id: 2, to_entity_type: 'companies', metadata: { price_id: 9 } }],
        },
      },
      {
        operationId: scopedUnlink.id,
        arguments: {
          entity_type: 'leads',
          entity_id: 1,
          body: [{ to_entity_id: 2, to_entity_type: 'contacts', metadata: { is_main: true } }],
        },
      },
      {
        operationId: scopedUnlink.id,
        arguments: {
          entity_type: 'leads',
          entity_id: 1,
          body: [
            {
              to_entity_id: 2,
              to_entity_type: 'catalog_elements',
              metadata: { catalog_id: 9, quantity: 1 },
            },
          ],
        },
      },
      {
        operationId: scopedUnlink.id,
        arguments: {
          entity_type: 'leads',
          entity_id: 1,
          body: [{ entity_id: 3, to_entity_id: 2, to_entity_type: 'contacts' }],
        },
      },
      {
        operationId: bulkLink.id,
        arguments: {
          entity_type: 'leads',
          body: [{ to_entity_id: 2, to_entity_type: 'contacts' }],
        },
      },
      {
        operationId: scopedLink.id,
        arguments: {
          entity_type: 'leads',
          entity_id: 1,
          body: [],
        },
      },
      {
        operationId: bulkUnlink.id,
        arguments: {
          entity_type: 'leads',
          body: Array.from({ length: 251 }, () => ({
            entity_id: 1,
            to_entity_id: 2,
            to_entity_type: 'contacts',
          })),
        },
      },
    ];

    for (const input of invalidInputs) {
      const result = await operationExecutor.execute(input);
      expect(result).toMatchObject({ outcome: 'error', error: { code: 'VALIDATION_ERROR' } });
    }
    expect(transport.requests).toHaveLength(0);
    expect(() =>
      compileEntityLinksRequest(
        scopedList.id,
        { entity_type: 'https://evil.example', entity_id: 1 },
        account.identity.accountId,
        new AbortController().signal,
      ),
    ).toThrow();
  });

  it('requires policy confirmation for association changes and preserves association-only unlink risk', async () => {
    const transport = new CaptureTransport();
    const operationExecutor = executor(transport);

    const denied = await operationExecutor.execute({
      operationId: scopedUnlink.id,
      arguments: {
        entity_type: 'contacts',
        entity_id: 42,
        body: [{ to_entity_id: 77, to_entity_type: 'companies' }],
      },
    });

    expect(denied).toMatchObject({
      outcome: 'error',
      error: { code: 'POLICY_DENIED', details: { reason: 'confirmation-required' } },
    });
    expect(transport.requests).toHaveLength(0);
    expect(entityLinksOperationDefinitions[scopedLink.id]?.risk).toMatchObject({
      effect: 'link-or-replace',
      externalEffect: 'association-change',
      confirmation: 'conditional',
    });
    expect(entityLinksOperationDefinitions[scopedUnlink.id]?.risk).toMatchObject({
      effect: 'delete-or-unlink',
      externalEffect: 'association-change',
      confirmation: 'conditional',
    });
  });
});
