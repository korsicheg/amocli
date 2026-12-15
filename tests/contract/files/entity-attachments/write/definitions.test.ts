import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { operationIdentityFromId } from '../../../../../src/contracts/operation.js';
import {
  EntityFiles_add,
  EntityFiles_delete,
  ENTITY_FILES_WRITE_BATCH_MAX,
  composeEntityFilesWriteRegistry,
  compileEntityFilesWriteRequest,
  entityFilesEntityIdSchema,
  entityFilesWriteArgumentSchemas,
  entityFilesWriteMutationFieldExtractors,
  entityFilesWriteOperationDefinitions,
  entityFilesWriteResponseValidators,
  normalizeEntityFilesWriteOverlay,
  parseEntityFilesWriteResponse,
} from '../../../../../src/operations/files/entity-attachments/write/index.js';
import { generatedRegistry } from '../../../../../src/registry/generated/registry.js';
import { validateOperationInput } from '../../../../../src/registry/build.js';
import type { BoundedHttpResponse } from '../../../../../src/transport/client.js';

const composed = composeEntityFilesWriteRegistry(generatedRegistry);
const overlay = JSON.parse(
  readFileSync(
    new URL(
      '../../../../../specs/overlays/files/entity-attachments/write/operations.json',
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

const links = {
  _embedded: {
    files: [
      {
        file_uuid: 'file-one',
        id: 987654,
        version_uuid: 'version-one',
        server_field: { retained: true },
      },
      { file_uuid: 'file-two', id: 987655 },
    ],
  },
  _links: {},
  _page: 1,
};

const correlation = { fileUuids: ['file-one', 'file-two'] };

describe('entity file-link write definitions', () => {
  it('owns exactly the pinned PUT and DELETE operations and switches to CRM routing', () => {
    expect(Object.keys(entityFilesWriteOperationDefinitions)).toEqual([
      EntityFiles_add,
      EntityFiles_delete,
    ]);
    expect(normalizeEntityFilesWriteOverlay(overlay).operations).toEqual(
      normalizeEntityFilesWriteOverlay().operations,
    );
    expect(
      Object.values(entityFilesWriteOperationDefinitions).map(({ id }) =>
        operationIdentityFromId(id),
      ),
    ).toEqual([
      {
        product: 'amocrm',
        service: 'crm',
        method: 'PUT',
        path: '/api/v4/{entity_type}/{entity_id}/files',
      },
      {
        product: 'amocrm',
        service: 'crm',
        method: 'DELETE',
        path: '/api/v4/{entity_type}/{entity_id}/files',
      },
    ]);
    expect(composed.operations[EntityFiles_add]).toMatchObject({
      dispatchable: true,
      metadata: {
        implementation: 'custom-workflow',
        verification: 'wire-tested',
        family: 'entity-files',
        auth: { serviceOrigin: 'account-subdomain', credentialAudience: 'crm-service' },
        risk: {
          effect: 'link-or-replace',
          level: 'medium',
          reversible: true,
          blastRadius: 'single',
          externalEffect: 'association-change',
          confirmation: 'conditional',
        },
      },
      routing: { serviceOrigin: 'account-subdomain', credentialAudience: 'crm-service' },
    });
    expect(composed.operations[EntityFiles_delete]).toMatchObject({
      metadata: {
        auth: { serviceOrigin: 'account-subdomain', credentialAudience: 'crm-service' },
        risk: {
          effect: 'delete-or-unlink',
          level: 'high',
          reversible: false,
          blastRadius: 'single',
          externalEffect: 'association-change',
          confirmation: 'required',
        },
      },
    });
  });

  it('accepts only bounded file_uuid arrays for the four documented entity kinds', () => {
    const valid = { entity_type: 'leads', entity_id: 123, body: [{ file_uuid: 'file-one' }] };
    expect(validateOperationInput(composed, EntityFiles_add, valid).success).toBe(true);
    expect(validateOperationInput(composed, EntityFiles_delete, valid).success).toBe(true);
    expect(
      validateOperationInput(composed, EntityFiles_add, {
        entity_type: 'catalogs:1001',
        entity_id: 123,
        body: [{ file_uuid: 'file-one' }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, EntityFiles_add, {
        entity_type: 'leads',
        entity_id: 123,
        body: [{ file_uuid: 'file-one', version_uuid: 'version-one' }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, EntityFiles_add, {
        entity_type: 'leads',
        entity_id: 123,
        body: [],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, EntityFiles_add, {
        entity_type: 'leads',
        entity_id: 123,
        body: Array.from({ length: ENTITY_FILES_WRITE_BATCH_MAX + 1 }, () => ({
          file_uuid: 'file-one',
        })),
      }).success,
    ).toBe(false);
    expect(entityFilesWriteArgumentSchemas[EntityFiles_add]).toBeDefined();
  });

  it('rejects catalogs at runtime even when a composed schema is widened', () => {
    const operation = composed.operations[EntityFiles_add]!;
    const widenedOperation = {
      ...operation,
      request: {
        ...operation.request,
        inputSchema: {
          type: 'object',
          properties: {
            entity_type: { type: 'string' },
            entity_id: entityFilesEntityIdSchema,
            body: {
              type: 'array',
              minItems: 1,
              items: {
                type: 'object',
                properties: { file_uuid: { type: 'string' } },
                required: ['file_uuid'],
                additionalProperties: false,
              },
            },
          },
          required: ['entity_type', 'entity_id', 'body'],
          additionalProperties: false,
        },
      },
    } as typeof operation;
    expect(() =>
      compileEntityFilesWriteRequest(
        EntityFiles_add,
        { entity_type: 'catalogs:1001', entity_id: 42, body: [{ file_uuid: 'file-one' }] },
        '12345',
        new AbortController().signal,
        widenedOperation,
      ),
    ).toThrow(/one of leads, contacts, companies, customers/u);
  });

  it('compiles exact CRM paths, UUID-only bodies, and no retry policy', () => {
    const signal = new AbortController().signal;
    const add = compileEntityFilesWriteRequest(
      EntityFiles_add,
      {
        entity_type: 'leads',
        entity_id: 123,
        body: [{ file_uuid: 'file-one' }, { file_uuid: 'file-two' }],
      },
      '12345',
      signal,
      composed.operations[EntityFiles_add],
    );
    expect(add).toMatchObject({
      accountId: '12345',
      method: 'PUT',
      path: '/api/v4/leads/123/files',
      effect: 'link-or-replace',
      operationId: EntityFiles_add,
      headers: { accept: 'application/hal+json', 'content-type': 'application/json' },
      body: '[{"file_uuid":"file-one"},{"file_uuid":"file-two"}]',
    });
    expect(add.retryPolicy).toBeUndefined();

    const remove = compileEntityFilesWriteRequest(
      EntityFiles_delete,
      { entity_type: 'leads', entity_id: 123, body: [{ file_uuid: 'file-one' }] },
      '12345',
      signal,
      composed.operations[EntityFiles_delete],
    );
    expect(remove).toMatchObject({
      method: 'DELETE',
      path: '/api/v4/leads/123/files',
      effect: 'delete-or-unlink',
      headers: { accept: 'application/hal+json', 'content-type': 'application/json' },
      body: '[{"file_uuid":"file-one"}]',
    });
    expect(remove.retryPolicy).toBeUndefined();
    expect(() =>
      compileEntityFilesWriteRequest(
        EntityFiles_add,
        {
          entity_type: 'leads',
          entity_id: 123,
          body: [{ file_uuid: 'file-one' }, { file_uuid: 'file-one' }],
        },
        '12345',
        signal,
      ),
    ).toThrow(/unique/u);
  });

  it('requires exact 202 empty write responses and reconciles every dispatched failure', () => {
    expect(entityFilesWriteResponseValidators[EntityFiles_add]!(undefined).success).toBe(true);
    expect(entityFilesWriteResponseValidators[EntityFiles_delete]!(undefined).success).toBe(true);
    expect(parseEntityFilesWriteResponse(EntityFiles_add, response(undefined, 202))).toMatchObject({
      outcome: 'success',
    });
    expect(
      parseEntityFilesWriteResponse(EntityFiles_delete, response(undefined, 202)),
    ).toMatchObject({ outcome: 'success' });
    for (const contentType of ['', 'application/json']) {
      expect(
        parseEntityFilesWriteResponse(EntityFiles_add, response(undefined, 202, contentType)),
      ).toMatchObject({
        outcome: 'error',
        error: {
          code: 'UNKNOWN_OUTCOME',
          retryability: 'after-reconciliation',
          details: { reason: 'response-media-type-invalid' },
        },
      });
    }
    expect(
      parseEntityFilesWriteResponse(EntityFiles_add, response(links, 202), correlation),
    ).toMatchObject({
      outcome: 'error',
      error: {
        code: 'UNKNOWN_OUTCOME',
        retryability: 'after-reconciliation',
        details: { reason: 'response-body-nonempty' },
      },
    });
    for (const status of [200, 201, 204, 408, 500, 503]) {
      expect(
        parseEntityFilesWriteResponse(EntityFiles_add, response(undefined, status, '')),
      ).toMatchObject({
        outcome: 'error',
        error: {
          code: 'UNKNOWN_OUTCOME',
          retryability: 'after-reconciliation',
          status,
        },
      });
    }
    expect(
      parseEntityFilesWriteResponse(
        EntityFiles_add,
        response({ error: 'forbidden' }, 403, 'application/problem+json'),
        correlation,
      ),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation', status: 403 },
    });
    expect(
      parseEntityFilesWriteResponse(EntityFiles_add, response(undefined, 202, 'application/json')),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
    });
  });

  it('does not expose undocumented write response collections', () => {
    expect(entityFilesWriteResponseValidators[EntityFiles_add]!(undefined).success).toBe(true);
    expect(entityFilesWriteResponseValidators[EntityFiles_add]!(links).success).toBe(false);
    expect(
      parseEntityFilesWriteResponse(EntityFiles_add, response(links, 202), correlation),
    ).toMatchObject({
      outcome: 'error',
      error: { details: { reason: 'response-body-nonempty' } },
    });
  });

  it('treats DELETE as unlink-only and requires the documented empty 202 response', () => {
    expect(
      parseEntityFilesWriteResponse(EntityFiles_delete, response(undefined, 202), correlation),
    ).toMatchObject({ outcome: 'success' });
    expect(
      parseEntityFilesWriteResponse(EntityFiles_delete, response(undefined, 204, ''), correlation),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
    });
  });

  it('extracts only trusted file_uuid mutation fields for policy authorization', () => {
    expect(
      entityFilesWriteMutationFieldExtractors[EntityFiles_add]?.(
        { entity_type: 'leads', entity_id: 123, body: [{ file_uuid: 'file-one' }] },
        composed.operations[EntityFiles_add]!,
      ),
    ).toEqual(['/body/file_uuid']);
    expect(
      entityFilesWriteMutationFieldExtractors[EntityFiles_delete]?.(
        { entity_type: 'leads', entity_id: 123, body: [{ file_uuid: 'file-one' }] },
        composed.operations[EntityFiles_delete]!,
      ),
    ).toEqual(['/body/file_uuid']);
    expect(() =>
      entityFilesWriteMutationFieldExtractors[EntityFiles_add]?.(
        { body: [{ file_uuid: 'file-one', id: 1 }] },
        composed.operations[EntityFiles_add]!,
      ),
    ).toThrow(/untrusted/u);
  });
});
