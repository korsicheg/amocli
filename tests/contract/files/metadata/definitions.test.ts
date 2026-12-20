import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { operationIdentityFromId } from '../../../../src/contracts/operation.js';
import {
  FILES_MAX_UUID_LENGTH,
  filesGetId,
  filesGetOneId,
  filesUpdateOneId,
  composeFilesMetadataRegistry,
  compileFilesMetadataRequest,
  filesMetadataArgumentSchemas,
  fileUuidSchema,
  filesMetadataMutationFieldExtractors,
  filesMetadataOperationDefinitions,
  filesMetadataResponseValidators,
  filesOperationIds,
  normalizeFilesMetadataOverlay,
  parseFilesMetadataResponse,
} from '../../../../src/operations/files/metadata/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { validateOperationInput } from '../../../../src/registry/build.js';
import type { BoundedHttpResponse } from '../../../../src/transport/client.js';

const composed = composeFilesMetadataRegistry(generatedRegistry);
const overlay = JSON.parse(
  readFileSync(
    new URL('../../../../specs/overlays/files/metadata/operations.json', import.meta.url),
    'utf8',
  ),
) as { readonly operations: Readonly<Record<string, unknown>> };

function response(
  body: unknown,
  status = 200,
  contentType = 'application/json',
): BoundedHttpResponse {
  const serialized = body === undefined ? '' : JSON.stringify(body);
  const bytes = new TextEncoder().encode(serialized);
  return {
    status,
    statusText: status === 200 ? 'OK' : 'Error',
    headers: new Headers(contentType === '' ? {} : { 'content-type': contentType }),
    url: 'https://drive.example.amocrm.ru/v1.0/files',
    body: bytes,
    attempts: 1,
    text: () => new TextDecoder().decode(bytes),
    json: () => JSON.parse(new TextDecoder().decode(bytes)) as unknown,
  };
}

const file = {
  id: 123,
  uuid: 'file-uuid',
  version_uuid: 'version-uuid',
  name: 'report.pdf',
  size: 10,
  metadata: { extension: 'pdf', mime_type: 'application/pdf' },
};

describe('Files metadata definitions', () => {
  it('owns exactly the three Files metadata operations and consumes the pinned overlay', () => {
    expect(Object.keys(filesOperationIds)).toEqual([
      'Files_get',
      'Files_getOne',
      'Files_updateOne',
    ]);
    expect(Object.values(filesMetadataOperationDefinitions)).toHaveLength(3);
    expect(Object.keys(filesMetadataArgumentSchemas)).toHaveLength(3);
    expect(Object.keys(filesMetadataResponseValidators)).toHaveLength(3);
    expect(Object.keys(overlay.operations).sort()).toEqual(
      Object.keys(filesMetadataOperationDefinitions).sort(),
    );
    expect(normalizeFilesMetadataOverlay(overlay).operations).toEqual(
      normalizeFilesMetadataOverlay().operations,
    );
    expect(
      Object.values(filesMetadataOperationDefinitions).map(({ id }) => operationIdentityFromId(id)),
    ).toEqual([
      { product: 'amocrm', service: 'files', method: 'GET', path: '/v1.0/files' },
      { product: 'amocrm', service: 'files', method: 'GET', path: '/v1.0/files/{uuid}' },
      { product: 'amocrm', service: 'files', method: 'PATCH', path: '/v1.0/files/{uuid}' },
    ]);
    for (const definition of Object.values(filesMetadataOperationDefinitions)) {
      expect(composed.operations[definition.id]?.metadata).toMatchObject({
        implementation: 'custom-workflow',
        verification: 'wire-tested',
        family: 'files',
      });
      expect(composed.operations[definition.id]?.metadata.auth).toMatchObject({
        serviceOrigin: 'drive-subdomain',
        credentialAudience: 'files-service',
      });
      expect(composed.operations[definition.id]?.response?.schema).toBe(definition.response.schema);
    }
  });

  it('bounds UUIDs, list filters, and the trusted update body', () => {
    expect(fileUuidSchema).toMatchObject({
      type: 'string',
      minLength: 1,
      maxLength: FILES_MAX_UUID_LENGTH,
    });
    expect(validateOperationInput(composed, filesGetId, {}).success).toBe(true);
    expect(
      validateOperationInput(composed, filesGetId, {
        filter: { name: 'report', extensions: ['pdf', 'png'], deleted: true },
        limit: 50,
        page: 2,
        with: ['deleted', 'unbilled'],
      }).success,
    ).toBe(true);
    expect(validateOperationInput(composed, filesGetId, { limit: 251 }).success).toBe(false);
    expect(
      validateOperationInput(composed, filesGetId, { filter: { unsupported: true } }).success,
    ).toBe(false);
    expect(validateOperationInput(composed, filesGetOneId, { uuid: 'file-uuid' }).success).toBe(
      true,
    );
    expect(validateOperationInput(composed, filesGetOneId, { uuid: '' }).success).toBe(false);
    for (const uuid of ['.', '..', 'file/uuid', 'file\\\\uuid', 'file?uuid', 'file#uuid']) {
      expect(validateOperationInput(composed, filesGetOneId, { uuid }).success).toBe(false);
      expect(
        validateOperationInput(composed, filesUpdateOneId, { uuid, body: { name: 'x' } }).success,
      ).toBe(false);
    }
    expect(
      validateOperationInput(composed, filesUpdateOneId, {
        uuid: 'file-uuid',
        body: { name: 'renamed' },
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, filesUpdateOneId, {
        uuid: 'file-uuid',
        body: { version_uuid: 'next-version' },
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, filesUpdateOneId, {
        uuid: 'file-uuid',
        body: { name: 'renamed', version_uuid: 'next-version' },
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, filesUpdateOneId, { uuid: 'file-uuid', body: {} }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, filesUpdateOneId, {
        uuid: 'file-uuid',
        body: { size: 10 },
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, filesUpdateOneId, {
        uuid: 'file-uuid',
        body: { name: 'renamed', request_id: 'caller-controlled' },
      }).success,
    ).toBe(false);
  });

  it('compiles exact drive paths, bracketed filters, version query, JSON body, and retry policy', () => {
    const signal = new AbortController().signal;
    for (const uuid of ['.', '..', 'file/uuid', 'file\\\\uuid', 'file?uuid', 'file#uuid']) {
      expect(() => compileFilesMetadataRequest(filesGetOneId, { uuid }, '12345', signal)).toThrow(
        /files metadata arguments are invalid/u,
      );
      expect(() =>
        compileFilesMetadataRequest(
          filesUpdateOneId,
          { uuid, body: { name: 'x' } },
          '12345',
          signal,
          composed.operations[filesUpdateOneId],
        ),
      ).toThrow(/files metadata arguments are invalid/u);
    }
    const list = compileFilesMetadataRequest(
      filesGetId,
      {
        filter: { name: 'report', extensions: ['pdf', 'png'] },
        limit: 50,
        page: 2,
        with: ['deleted', 'unbilled'],
      },
      '12345',
      signal,
    );
    expect(list).toMatchObject({
      method: 'GET',
      path: '/v1.0/files',
      effect: 'read',
      headers: { accept: 'application/json' },
    });
    expect((list.query as URLSearchParams).toString()).toBe(
      'filter%5Bextensions%5D%5B%5D=pdf&filter%5Bextensions%5D%5B%5D=png&filter%5Bname%5D=report&limit=50&page=2&with=deleted%2Cunbilled',
    );
    expect(list.retryPolicy).toMatchObject({
      mode: 'safe-only',
      maxAttempts: 3,
      retryableMethods: ['GET'],
      retryableEffects: ['read'],
    });
    const deletedTrue = compileFilesMetadataRequest(
      filesGetId,
      { filter: { deleted: true } },
      '12345',
      signal,
    );
    expect((deletedTrue.query as URLSearchParams).toString()).toBe('filter%5Bdeleted%5D=1');
    const deletedFalse = compileFilesMetadataRequest(
      filesGetId,
      { filter: { deleted: false } },
      '12345',
      signal,
    );
    expect(deletedFalse.query).toBeUndefined();

    const getOne = compileFilesMetadataRequest(
      filesGetOneId,
      { uuid: 'file-uuid', with: 'deleted' },
      '12345',
      signal,
    );
    expect(getOne).toMatchObject({
      method: 'GET',
      path: '/v1.0/files/file-uuid',
      headers: { accept: 'application/json' },
    });
    expect((getOne.query as URLSearchParams).toString()).toBe('with=deleted');
    expect(getOne.retryPolicy).toBeDefined();

    const update = compileFilesMetadataRequest(
      filesUpdateOneId,
      { uuid: 'file-uuid', body: { name: 'renamed' } },
      '12345',
      signal,
      composed.operations[filesUpdateOneId],
    );
    expect(update).toMatchObject({
      method: 'PATCH',
      path: '/v1.0/files/file-uuid',
      effect: 'update',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: '{"name":"renamed"}',
    });
    expect(update.retryPolicy).toBeUndefined();
    expect(update.accountId).toBe('12345');
  });

  it('parses bounded metadata, correlates read/update UUIDs, and classifies dispatched failures', () => {
    const listValue = { _embedded: { files: [file] } };
    expect(parseFilesMetadataResponse(filesGetId, response(listValue))).toMatchObject({
      outcome: 'success',
      value: listValue,
    });
    expect(
      parseFilesMetadataResponse(filesGetOneId, response(file), { uuid: 'file-uuid' }),
    ).toMatchObject({
      outcome: 'success',
      value: file,
    });
    expect(
      parseFilesMetadataResponse(filesGetOneId, response({ ...file, uuid: 'other-file' }), {
        uuid: 'file-uuid',
      }),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE', details: { reason: 'response-correlation-invalid' } },
    });
    expect(parseFilesMetadataResponse(filesGetId, response(undefined, 204))).toMatchObject({
      outcome: 'success',
    });
    expect(parseFilesMetadataResponse(filesGetOneId, response(undefined, 404))).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE', status: 404, details: { reason: 'upstream-not-found' } },
    });
    expect(parseFilesMetadataResponse(filesGetOneId, response(file, 408))).toMatchObject({
      outcome: 'error',
      error: { code: 'TIMEOUT', retryability: 'safe' },
    });
    expect(parseFilesMetadataResponse(filesGetOneId, response({}))).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE' },
    });

    expect(
      parseFilesMetadataResponse(filesUpdateOneId, response(file), { uuid: 'file-uuid' }),
    ).toMatchObject({ outcome: 'success', value: file });
    for (const status of [408, 500, 503]) {
      expect(parseFilesMetadataResponse(filesUpdateOneId, response({}, status))).toMatchObject({
        outcome: 'error',
        error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation', status },
      });
    }
    expect(
      parseFilesMetadataResponse(filesUpdateOneId, response(file, 200, 'text/plain')),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-media-type-invalid' } },
    });
    expect(
      parseFilesMetadataResponse(filesUpdateOneId, response({ ...file, uuid: 'other' }), {
        uuid: 'file-uuid',
      }),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-correlation-invalid' } },
    });
  });

  it('extracts only trusted update fields for policy authorization', () => {
    expect(
      filesMetadataMutationFieldExtractors[filesUpdateOneId]?.(
        { body: { name: 'renamed', version_uuid: 'next-version' } },
        composed.operations[filesUpdateOneId]!,
      ),
    ).toEqual(['/body/name', '/body/version_uuid']);
    expect(() =>
      filesMetadataMutationFieldExtractors[filesUpdateOneId]?.(
        { body: { id: 123 } },
        composed.operations[filesUpdateOneId]!,
      ),
    ).toThrow(/untrusted/u);
  });
});
