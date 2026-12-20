import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { operationIdentityFromId } from '../../../../../src/contracts/operation.js';
import {
  entityFilesGetId,
  ENTITY_FILES_COLLECTION_MAX,
  ENTITY_FILES_MAX_BEFORE_ID,
  ENTITY_FILES_MAX_UUID_LENGTH,
  ENTITY_FILES_OPAQUE_MAX_DEPTH,
  ENTITY_FILES_OPAQUE_MAX_NODES,
  ENTITY_FILES_OPAQUE_MAX_STRING_LENGTH,
  composeEntityFilesReadRegistry,
  compileEntityFilesReadRequest,
  entityFilesBeforeIdSchema,
  entityFilesEntityIdSchema,
  entityFilesEntityTypeSchema,
  entityFilesGetResponseSchema,
  entityFilesReadOperationDefinitions,
  entityFilesReadResponseValidators,
  entityFilesReadRetryPolicy,
  normalizeEntityFilesReadOverlay,
  parseEntityFilesReadResponse,
} from '../../../../../src/operations/files/entity-attachments/read/index.js';
import { generatedRegistry } from '../../../../../src/registry/generated/registry.js';
import { validateOperationInput } from '../../../../../src/registry/build.js';
import { validateJsonValue } from '../../../../../src/registry/validator.js';
import type { BoundedHttpResponse } from '../../../../../src/transport/client.js';

const composed = composeEntityFilesReadRegistry(generatedRegistry);
const overlay = JSON.parse(
  readFileSync(
    new URL(
      '../../../../../specs/overlays/files/entity-attachments/read/operations.json',
      import.meta.url,
    ),
    'utf8',
  ),
) as { readonly operations: Readonly<Record<string, unknown>> };

function response(
  body: unknown,
  status = 200,
  contentType = 'application/hal+json',
): BoundedHttpResponse {
  const bytes =
    body === undefined ? new Uint8Array() : new TextEncoder().encode(JSON.stringify(body));
  return {
    status,
    statusText: status === 200 ? 'OK' : 'Error',
    headers: new Headers(contentType === '' ? {} : { 'content-type': contentType }),
    url: 'https://example.amocrm.ru/api/v4/leads/123/files',
    body: bytes,
    attempts: 1,
    text: () => new TextDecoder().decode(bytes),
    json: () => JSON.parse(new TextDecoder().decode(bytes)) as unknown,
  };
}

const collection = {
  _links: { self: { href: '/api/v4/leads/123/files?limit=50' } },
  _embedded: {
    files: [
      {
        file_uuid: 'file-one',
        id: 987654,
        version_uuid: 'version-one',
        versions: [{ uuid: 'version-one' }],
        server_added_field: { retained: true },
      },
    ],
  },
};

describe('entity file-link read definitions', () => {
  it('owns exactly EntityFiles_get and switches the inventory row to CRM routing', () => {
    expect(Object.keys(entityFilesReadOperationDefinitions)).toEqual([entityFilesGetId]);
    expect(normalizeEntityFilesReadOverlay(overlay).operations).toEqual(
      normalizeEntityFilesReadOverlay().operations,
    );
    expect(operationIdentityFromId(entityFilesGetId)).toEqual({
      product: 'amocrm',
      service: 'crm',
      method: 'GET',
      path: '/api/v4/{entity_type}/{entity_id}/files',
    });
    expect(composed.operations[entityFilesGetId]).toMatchObject({
      dispatchable: true,
      metadata: {
        implementation: 'custom-workflow',
        verification: 'wire-tested',
        family: 'entity-files',
        auth: { serviceOrigin: 'account-subdomain', credentialAudience: 'crm-service' },
        risk: {
          effect: 'read',
          level: 'medium',
          blastRadius: 'single',
          externalEffect: 'none',
          confirmation: 'never',
        },
      },
      routing: { serviceOrigin: 'account-subdomain', credentialAudience: 'crm-service' },
    });
    expect(composed.operations[entityFilesGetId]?.response?.schema).toBe(
      entityFilesGetResponseSchema,
    );
  });

  it('bounds the four documented entity kinds, IDs, and before_id pagination', () => {
    expect(entityFilesEntityTypeSchema).toBeDefined();
    expect(entityFilesBeforeIdSchema).toBeDefined();
    expect(
      validateOperationInput(composed, entityFilesGetId, {
        entity_type: 'leads',
        entity_id: 123,
        limit: ENTITY_FILES_COLLECTION_MAX,
        before_id: ENTITY_FILES_MAX_BEFORE_ID,
      }).success,
    ).toBe(true);
    for (const entityType of ['catalogs:1001', 'contacts/../leads', 'users']) {
      expect(
        validateOperationInput(composed, entityFilesGetId, {
          entity_type: entityType,
          entity_id: 1,
        }).success,
      ).toBe(false);
    }
    for (const entityId of [0, -1, Number.MAX_SAFE_INTEGER + 1, 1.5]) {
      expect(
        validateOperationInput(composed, entityFilesGetId, {
          entity_type: 'leads',
          entity_id: entityId,
        }).success,
      ).toBe(false);
    }
    expect(
      validateOperationInput(composed, entityFilesGetId, {
        entity_type: 'leads',
        entity_id: 1,
        limit: ENTITY_FILES_COLLECTION_MAX + 1,
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, entityFilesGetId, {
        entity_type: 'leads',
        entity_id: 1,
        before_id: ENTITY_FILES_MAX_BEFORE_ID + 1,
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, entityFilesGetId, {
        entity_type: 'leads',
        entity_id: 1,
        page: 2,
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, entityFilesGetId, {
        entity_type: 'leads',
        entity_id: 1,
        filter: { unsupported: true },
      }).success,
    ).toBe(false);
    expect(ENTITY_FILES_MAX_UUID_LENGTH).toBe(128);
  });

  it('rejects catalogs at runtime even when a composed schema is widened', () => {
    const operation = composed.operations[entityFilesGetId]!;
    const widenedOperation = {
      ...operation,
      request: {
        ...operation.request,
        inputSchema: {
          type: 'object',
          properties: {
            entity_type: { type: 'string' },
            entity_id: entityFilesEntityIdSchema,
          },
          required: ['entity_type', 'entity_id'],
          additionalProperties: false,
        },
      },
    } as typeof operation;
    expect(() =>
      compileEntityFilesReadRequest(
        entityFilesGetId,
        { entity_type: 'catalogs:1001', entity_id: 42 },
        '12345',
        new AbortController().signal,
        widenedOperation,
      ),
    ).toThrow(/one of leads, contacts, companies, customers/u);
  });

  it('compiles CRM paths, only the documented query parameters, and safe retries', () => {
    const signal = new AbortController().signal;
    const list = compileEntityFilesReadRequest(
      entityFilesGetId,
      { entity_type: 'leads', entity_id: 123, limit: 50, before_id: 900 },
      '12345',
      signal,
      composed.operations[entityFilesGetId],
    );
    expect(list).toMatchObject({
      accountId: '12345',
      method: 'GET',
      path: '/api/v4/leads/123/files',
      effect: 'read',
      operationId: entityFilesGetId,
      headers: { accept: 'application/hal+json' },
    });
    expect((list.query as URLSearchParams).toString()).toBe('limit=50&before_id=900');
    expect(list.retryPolicy).toBe(entityFilesReadRetryPolicy);
    expect(entityFilesReadRetryPolicy).toMatchObject({
      mode: 'safe-only',
      maxAttempts: 3,
      retryableMethods: ['GET'],
      retryableEffects: ['read'],
    });
  });

  it('models file links as file_uuid records with bounded additive unknown fields', () => {
    expect(entityFilesReadResponseValidators[entityFilesGetId]!(collection).success).toBe(true);
    expect(validateJsonValue(collection, entityFilesGetResponseSchema).success).toBe(true);
    expect(
      entityFilesReadResponseValidators[entityFilesGetId]!({
        _links: {},
        _embedded: { files: [{ file_uuid: 'file-one' }] },
      }).success,
    ).toBe(false);
    expect(
      entityFilesReadResponseValidators[entityFilesGetId]!({
        _embedded: { files: [{ version_uuid: 'version-only' }] },
      }).success,
    ).toBe(false);
    expect(
      entityFilesReadResponseValidators[entityFilesGetId]!({
        _embedded: { files: [{ file_uuid: 'file-one', id: 987654 }] },
        _links: {},
        unknown_top_level: { retained: true },
      }).success,
    ).toBe(true);
    expect(
      entityFilesReadResponseValidators[entityFilesGetId]!({
        _embedded: { files: [{ file_uuid: 'file-one', id: 987654 }] },
        _links: {},
        unknown_top_level: { a: { b: { c: { d: true } } } },
      }).success,
    ).toBe(true);
    expect(
      entityFilesReadResponseValidators[entityFilesGetId]!({
        _embedded: { files: [{ file_uuid: 'file-one', id: 987654 }] },
        _links: {},
        unknown_top_level: { a: { b: { c: { d: { e: true } } } } },
      }).success,
    ).toBe(false);
    expect(
      entityFilesReadResponseValidators[entityFilesGetId]!({
        _embedded: { files: [{ file_uuid: 'file-one', id: 987654 }] },
        _links: {},
        unknown_top_level: { value: 'x'.repeat(ENTITY_FILES_OPAQUE_MAX_STRING_LENGTH + 1) },
      }).success,
    ).toBe(false);
    expect(
      entityFilesReadResponseValidators[entityFilesGetId]!({
        _embedded: { files: [{ file_uuid: 'file-one', id: 987654 }] },
        _links: {},
        unknown_top_level: {
          values: Array.from({ length: ENTITY_FILES_OPAQUE_MAX_NODES + 1 }, () => true),
        },
      }).success,
    ).toBe(false);
    expect(ENTITY_FILES_OPAQUE_MAX_DEPTH).toBe(4);
  });

  it('enforces exact documented statuses and media types', () => {
    expect(parseEntityFilesReadResponse(entityFilesGetId, response(collection))).toMatchObject({
      outcome: 'success',
      value: collection,
    });
    expect(
      parseEntityFilesReadResponse(entityFilesGetId, response(undefined, 204, '')),
    ).toMatchObject({
      outcome: 'success',
      value: [],
    });
    expect(
      parseEntityFilesReadResponse(entityFilesGetId, response(undefined, 200, '')),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE', details: { reason: 'response-body-empty' } },
    });
    expect(parseEntityFilesReadResponse(entityFilesGetId, response(collection, 204))).toMatchObject(
      {
        outcome: 'error',
        error: { code: 'UPSTREAM_FAILURE', details: { reason: 'response-body-nonempty' } },
      },
    );
    for (const status of [201, 202]) {
      expect(
        parseEntityFilesReadResponse(entityFilesGetId, response(collection, status)),
      ).toMatchObject({
        outcome: 'error',
        error: { code: 'UPSTREAM_FAILURE', status, details: { reason: 'response-status-invalid' } },
      });
    }
    expect(
      parseEntityFilesReadResponse(entityFilesGetId, response(collection, 200, 'text/plain')),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE', details: { reason: 'response-media-type-invalid' } },
    });
    expect(
      parseEntityFilesReadResponse(
        entityFilesGetId,
        response(collection, 400, 'application/problem+json'),
      ),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'VALIDATION_ERROR', status: 400 },
    });
    expect(
      parseEntityFilesReadResponse(
        entityFilesGetId,
        response(collection, 408, 'application/problem+json'),
      ),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'TIMEOUT', retryability: 'safe', status: 408 },
    });
    expect(
      parseEntityFilesReadResponse(
        entityFilesGetId,
        response(collection, 429, 'application/problem+json'),
      ),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'THROTTLED', retryability: 'safe', status: 429 },
    });
    expect(
      parseEntityFilesReadResponse(
        entityFilesGetId,
        response(collection, 402, 'application/problem+json'),
      ),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'FEATURE_UNAVAILABLE', status: 402 },
    });
    expect(
      parseEntityFilesReadResponse(entityFilesGetId, response(collection, 404, 'application/json')),
    ).toMatchObject({
      outcome: 'error',
      error: {
        code: 'UPSTREAM_FAILURE',
        status: 404,
        details: { reason: 'response-media-type-invalid' },
      },
    });
  });
});
