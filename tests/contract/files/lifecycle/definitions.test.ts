import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { operationIdentityFromId } from '../../../../src/contracts/operation.js';
import {
  filesDeleteId,
  filesUploadSessionId,
  composeFilesLifecycleRegistry,
  compileFilesDeleteRequest,
  filesLifecycleArgumentSchemas,
  filesLifecycleMutationFieldExtractors,
  fileLifecycleUploadSessionBodySchema,
  filesDeleteResponseSchema,
  filesLifecycleOperationDefinitions,
  filesLifecycleResponseValidators,
  filesUploadResponseSchema,
  normalizeFilesLifecycleOverlay,
  parseFilesDeleteResponse,
  parseFilesUploadResponse,
} from '../../../../src/operations/files/lifecycle/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { validateOperationInput } from '../../../../src/registry/build.js';
import { validateJsonValue } from '../../../../src/registry/validator.js';
import type { BoundedHttpResponse } from '../../../../src/transport/client.js';

const composed = composeFilesLifecycleRegistry(generatedRegistry);
const overlay = JSON.parse(
  readFileSync(
    new URL('../../../../specs/overlays/files/lifecycle/operations.json', import.meta.url),
    'utf8',
  ),
) as { readonly operations: Readonly<Record<string, unknown>> };

function response(body: unknown, status = 200): BoundedHttpResponse {
  const serialized = body === undefined ? '' : JSON.stringify(body);
  const bytes = new TextEncoder().encode(serialized);
  return {
    status,
    statusText: status === 200 ? 'OK' : 'Error',
    headers: new Headers({ 'content-type': 'application/json' }),
    url: 'https://drive.example.amocrm.ru/v1.0/files',
    body: bytes,
    attempts: 1,
    text: () => new TextDecoder().decode(bytes),
    json: () => JSON.parse(new TextDecoder().decode(bytes)) as unknown,
  };
}

describe('Files lifecycle definitions', () => {
  it('owns exactly the upload-session and batch-delete operations from the pinned overlay', () => {
    expect(Object.keys(filesLifecycleOperationDefinitions)).toEqual([
      filesUploadSessionId,
      filesDeleteId,
    ]);
    expect(normalizeFilesLifecycleOverlay(overlay).operations).toEqual(
      normalizeFilesLifecycleOverlay().operations,
    );
    expect(
      Object.values(filesLifecycleOperationDefinitions).map(({ id }) =>
        operationIdentityFromId(id),
      ),
    ).toEqual([
      { product: 'amocrm', service: 'files', method: 'POST', path: '/v1.0/sessions' },
      { product: 'amocrm', service: 'files', method: 'DELETE', path: '/v1.0/files' },
    ]);
    expect(composed.operations[filesUploadSessionId]?.metadata).toMatchObject({
      implementation: 'custom-workflow',
      verification: 'wire-tested',
      family: 'files',
      method: 'POST',
      risk: {
        effect: 'create-or-action',
        confirmation: 'conditional',
        level: 'medium',
        blastRadius: 'batch-or-account',
        externalEffect: 'internal-crm-change',
      },
    });
    expect(composed.operations[filesDeleteId]?.metadata).toMatchObject({
      implementation: 'custom-workflow',
      verification: 'wire-tested',
      family: 'files',
      method: 'DELETE',
      auth: { serviceOrigin: 'drive-subdomain', credentialAudience: 'files-service' },
      risk: {
        effect: 'delete-or-unlink',
        confirmation: 'required',
        level: 'high',
        reversible: false,
        blastRadius: 'batch-or-account',
        externalEffect: 'file-data-change',
      },
    });
  });

  it('requires a local upload source and preserves the exact UUID-only delete body', () => {
    expect(
      validateJsonValue(
        { file_name: 'report.pdf', file_size: 0 },
        fileLifecycleUploadSessionBodySchema,
      ).success,
    ).toBe(true);
    expect(
      validateJsonValue(
        { file_name: 'report.pdf', file_size: 0, created_by: { id: 1, type: 'internal' } },
        fileLifecycleUploadSessionBodySchema,
      ).success,
    ).toBe(false);
    expect(validateOperationInput(composed, filesUploadSessionId, {}).success).toBe(false);
    expect(
      validateOperationInput(composed, filesUploadSessionId, {
        source_path: '/safe/inbox/report.pdf',
        name: 'report.pdf',
        content_type: 'application/pdf',
        max_parts: 10,
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, filesUploadSessionId, {
        source_path: '/safe/inbox/report.pdf',
        allowed_local_root: '/safe',
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, filesUploadSessionId, {
        source_path: 'https://evil.example/file',
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, filesDeleteId, {
        body: [{ uuid: 'file-one' }, { uuid: 'file-two' }],
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, filesDeleteId, {
        body: [{ uuid: 'file/one' }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, filesDeleteId, {
        body: [{ uuid: 'file-one', id: 123 }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, filesDeleteId, {
        body: [{ uuid: 'file-one' }, { uuid: 'file-one' }],
      }).success,
    ).toBe(true);
    expect(filesLifecycleArgumentSchemas[filesUploadSessionId]).toBeDefined();
    expect(filesLifecycleArgumentSchemas[filesDeleteId]).toBeDefined();
  });

  it('compiles no-retry DELETE JSON and exposes bounded response projections', () => {
    const request = compileFilesDeleteRequest(
      { body: [{ uuid: 'file-one' }, { uuid: 'file-two' }] },
      '12345',
      new AbortController().signal,
      composed.operations[filesDeleteId],
    );
    expect(request).toMatchObject({
      method: 'DELETE',
      path: '/v1.0/files',
      effect: 'delete-or-unlink',
      operationId: filesDeleteId,
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: '[{"uuid":"file-one"},{"uuid":"file-two"}]',
      accountId: '12345',
    });
    expect(request.retryPolicy).toBeUndefined();
    expect(
      filesLifecycleResponseValidators[filesUploadSessionId]!({
        file: { uuid: 'uploaded', version_uuid: 'uploaded-version' },
        bytes_uploaded: 3,
        parts: 1,
      }).success,
    ).toBe(true);
    expect(filesLifecycleResponseValidators[filesDeleteId]!(undefined).success).toBe(true);
    expect(filesUploadResponseSchema).toBeDefined();
    expect(filesDeleteResponseSchema).toBe(false);
    expect(() =>
      compileFilesDeleteRequest(
        { body: [{ uuid: 'file-one' }, { uuid: 'file-one' }] },
        '12345',
        new AbortController().signal,
      ),
    ).toThrow(/unique/u);
  });

  it('correlates the delete batch and extracts only trusted mutation fields', () => {
    expect(
      filesLifecycleMutationFieldExtractors[filesDeleteId]?.(
        { body: [{ uuid: 'file-one' }, { uuid: 'file-two' }] },
        composed.operations[filesDeleteId]!,
      ),
    ).toEqual(['/body/uuid']);
    expect(
      filesLifecycleMutationFieldExtractors[filesUploadSessionId]?.(
        { source_path: '/safe/inbox/report.pdf', name: 'report.pdf', max_parts: 4 },
        composed.operations[filesUploadSessionId]!,
      ),
    ).toEqual(['/name', '/source_path']);
    expect(() =>
      filesLifecycleMutationFieldExtractors[filesDeleteId]?.(
        { body: [{ uuid: 'file-one', id: 1 }] },
        composed.operations[filesDeleteId]!,
      ),
    ).toThrow(/untrusted/u);
    expect(
      parseFilesDeleteResponse(response(undefined, 204), { uuids: ['file-one'] }),
    ).toMatchObject({ outcome: 'success' });
    expect(
      parseFilesDeleteResponse(response({ error: 'forbidden' }, 403), { uuids: ['file-one'] }),
    ).toMatchObject({
      outcome: 'error',
      error: {
        code: 'AUTHENTICATION_ERROR',
        status: 403,
        details: { reason: 'upstream-deletion-scope', required_scope: 'Удаление файлов' },
      },
    });
    expect(
      parseFilesDeleteResponse(response({ result: true }, 204), { uuids: ['file-one'] }),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
    });
    expect(
      parseFilesDeleteResponse(response({ result: true }, 202), { uuids: ['file-one'] }),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', status: 202, retryability: 'after-reconciliation' },
    });
    expect(
      parseFilesUploadResponse(response({ uuid: 'uploaded', version_uuid: 'version' }, 200), {
        bytesUploaded: 1,
        parts: 1,
      }),
    ).toMatchObject({
      outcome: 'success',
      value: { file: { uuid: 'uploaded', version_uuid: 'version' } },
    });
    expect(
      parseFilesUploadResponse(response({ uuid: 'uploaded', version_uuid: 'version' }, 203), {
        bytesUploaded: 1,
        parts: 1,
      }),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
    });
  });
});
