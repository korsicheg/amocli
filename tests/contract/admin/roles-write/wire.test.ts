import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import {
  rolesCreateId,
  rolesDeleteByIdId,
  rolesUpdateByIdId,
  compileRolesWriteRequest,
  composeRolesWrite,
  createRolesWriteWorkflowHandlers,
  correlateRolesCreateArguments,
  parseRolesWriteResponse,
} from '../../../../src/operations/admin/roles-write/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import type { BoundedHttpResponse, TransportRequest } from '../../../../src/transport/client.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
const signal = new AbortController().signal;
const rolesDeleteAuthoritativeEvidence = Object.freeze({
  path: 'https://github.com/Hexlet/amocrm-api/blob/5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3/tsp-output/schema/openapi.yaml',
  operationId: 'Roles_deleteById',
  responseStatus: 200,
  responseMediaType: 'application/json',
  responseSchema: 'EmptyResponse',
});

function response(
  value: unknown,
  status = 200,
  contentType = 'application/json',
): BoundedHttpResponse {
  const body = status === 204 ? new Uint8Array() : new TextEncoder().encode(JSON.stringify(value));
  return {
    status,
    statusText: status === 200 ? 'OK' : status === 204 ? 'No Content' : 'Unavailable',
    headers: new Headers(contentType === '' ? {} : { 'content-type': contentType }),
    url: 'https://example.amocrm.com/api/v4/roles',
    body,
    attempts: 1,
    text: () => new TextDecoder().decode(body),
    json: () => JSON.parse(new TextDecoder().decode(body)) as unknown,
  };
}

function createBody(overrides: Record<string, unknown> = {}) {
  return {
    body: [
      {
        name: 'Manager',
        rights: { future_privilege: { enabled: true } },
        ...overrides,
      },
    ],
  };
}

function role(overrides: Record<string, unknown> = {}) {
  return {
    id: 8,
    name: 'Manager',
    rights: { future_privilege: { enabled: true } },
    _embedded: { users: [{ id: 101 }] },
    _links: {},
    ...overrides,
  };
}

describe('roles-write wire workflows', () => {
  it('emits exact create, update-by-id, and delete-by-id requests without retries', () => {
    const create = compileRolesWriteRequest(
      rolesCreateId,
      createBody({ request_id: 'role-1' }),
      account.identity.accountId,
      signal,
    );
    expect(create).toMatchObject({
      accountId: '12345',
      method: 'POST',
      path: '/api/v4/roles',
      effect: 'create-or-action',
      operationId: rolesCreateId,
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: '[{"name":"Manager","rights":{"future_privilege":{"enabled":true}},"request_id":"role-1"}]',
      signal,
    });
    expect(create.retryPolicy).toBeUndefined();

    const generated = compileRolesWriteRequest(
      rolesCreateId,
      createBody(),
      account.identity.accountId,
      signal,
    );
    expect(generated.body).toBe(
      '[{"name":"Manager","rights":{"future_privilege":{"enabled":true}}}]',
    );

    const update = compileRolesWriteRequest(
      rolesUpdateByIdId,
      { id: Number.MAX_SAFE_INTEGER, body: { name: 'Updated', rights: null } },
      account.identity.accountId,
      signal,
    );
    expect(update).toMatchObject({
      method: 'PATCH',
      path: '/api/v4/roles/9007199254740991',
      effect: 'update',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: '{"name":"Updated","rights":null}',
      signal,
    });
    expect(update.retryPolicy).toBeUndefined();

    const remove = compileRolesWriteRequest(
      rolesDeleteByIdId,
      { id: Number.MAX_SAFE_INTEGER },
      account.identity.accountId,
      signal,
    );
    expect(remove).toMatchObject({
      method: 'DELETE',
      path: '/api/v4/roles/9007199254740991',
      effect: 'delete-or-unlink',
      headers: { accept: 'application/json' },
      signal,
    });
    expect(remove.body).toBeUndefined();
    expect(remove.retryPolicy).toBeUndefined();
  });

  it(`follows the 200 JSON EmptyResponse for DELETE in ${rolesDeleteAuthoritativeEvidence.path}`, () => {
    expect(rolesDeleteAuthoritativeEvidence).toEqual({
      path: 'https://github.com/Hexlet/amocrm-api/blob/5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3/tsp-output/schema/openapi.yaml',
      operationId: 'Roles_deleteById',
      responseStatus: 200,
      responseMediaType: 'application/json',
      responseSchema: 'EmptyResponse',
    });
    expect(
      parseRolesWriteResponse(
        rolesDeleteByIdId,
        response({ _links: {}, _embedded: {} }, rolesDeleteAuthoritativeEvidence.responseStatus),
      ),
    ).toMatchObject({ outcome: 'success' });
    expect(parseRolesWriteResponse(rolesDeleteByIdId, response(undefined, 204))).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'delete-response-invalid' } },
    });
    expect(parseRolesWriteResponse(rolesDeleteByIdId, response([], 200))).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-schema-invalid' } },
    });
    expect(
      parseRolesWriteResponse(
        rolesDeleteByIdId,
        response({ _links: {}, _embedded: {} }, 200, 'text/plain'),
      ),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-media-type-invalid' } },
    });
  });

  it('enforces strict create and update response correlation', () => {
    const correlation = correlateRolesCreateArguments(
      createBody({ request_id: 'role-1' }),
    ).correlation;
    expect(
      parseRolesWriteResponse(
        rolesCreateId,
        response({ _embedded: { roles: [role({ request_id: 'role-1' })] }, _links: {} }),
        correlation,
      ),
    ).toMatchObject({ outcome: 'success' });
    expect(
      parseRolesWriteResponse(
        rolesCreateId,
        response({ _embedded: { roles: [role({ request_id: 'wrong' })] }, _links: {} }),
        correlation,
      ),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-correlation-invalid' } },
    });
    const generatedCorrelation = correlateRolesCreateArguments(createBody()).correlation;
    expect(
      parseRolesWriteResponse(
        rolesCreateId,
        response({ _embedded: { roles: [role({ request_id: '0' })] }, _links: {} }),
        generatedCorrelation,
      ),
    ).toMatchObject({ outcome: 'success' });
    expect(
      parseRolesWriteResponse(rolesUpdateByIdId, response(role()), {
        kind: 'update-by-id',
        entityId: 8,
      }),
    ).toMatchObject({ outcome: 'success' });
    expect(
      parseRolesWriteResponse(rolesUpdateByIdId, response(role({ id: 9 })), {
        kind: 'update-by-id',
        entityId: 8,
      }),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-correlation-invalid' } },
    });
  });

  it('maps validation, authentication, rights, feature, and mutation transport failures', async () => {
    expect(
      parseRolesWriteResponse(rolesCreateId, response({ error: 'invalid' }, 400)),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'VALIDATION_ERROR', status: 400, retryability: 'never' },
    });
    expect(parseRolesWriteResponse(rolesCreateId, response({ error: 'auth' }, 401))).toMatchObject({
      outcome: 'error',
      error: { code: 'AUTHENTICATION_ERROR', status: 401 },
    });
    expect(
      parseRolesWriteResponse(rolesCreateId, response({ error: 'rights' }, 403)),
    ).toMatchObject({
      outcome: 'error',
      error: {
        code: 'AUTHENTICATION_ERROR',
        status: 403,
        details: { reason: 'upstream-rights' },
      },
    });
    expect(
      parseRolesWriteResponse(rolesCreateId, response({ error: 'feature' }, 402)),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'FEATURE_UNAVAILABLE', status: 402 },
    });
    for (const operationId of [rolesCreateId, rolesUpdateByIdId, rolesDeleteByIdId]) {
      expect(
        parseRolesWriteResponse(operationId, response({ error: 'timeout' }, 408)),
      ).toMatchObject({
        outcome: 'error',
        error: {
          code: 'UNKNOWN_OUTCOME',
          retryability: 'after-reconciliation',
          status: 408,
          details: { reason: 'upstream-timeout' },
        },
      });
    }

    const captures: TransportRequest[] = [];
    const composition = composeRolesWrite(generatedRegistry, {
      request: (request, observer) => {
        captures.push(request);
        observer?.onDispatch();
        return Promise.reject(new Error('connection lost after dispatch'));
      },
    });
    const operation = composition.registry.operations[rolesDeleteByIdId];
    if (!operation) throw new Error('role delete operation missing');
    const handlers = createRolesWriteWorkflowHandlers(
      {
        request: (request, observer) => {
          captures.push(request);
          observer?.onDispatch();
          return Promise.reject(new Error('connection lost after dispatch'));
        },
      },
      undefined,
      composition.registry,
    );
    const output = await handlers[rolesDeleteByIdId]?.({
      operation,
      arguments: { id: 8 },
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
    expect(captures).toHaveLength(1);
    expect(captures[0]).toMatchObject({ method: 'DELETE', path: '/api/v4/roles/8' });
    expect(captures[0]?.retryPolicy).toBeUndefined();
  });
});
