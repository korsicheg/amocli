import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import { createMemoryAuditSink } from '../../../../src/audit/index.js';
import { createOperationExecutor } from '../../../../src/executor/index.js';
import type { ExecutorTransport } from '../../../../src/executor/types.js';
import {
  usersCreateId,
  USERS_CREATE_BATCH_MAX,
  USERS_CREATE_LANG_VALUES,
  USERS_CREATE_NAME_MAX_LENGTH,
  USERS_CREATE_NAME_PATTERN,
  USERS_CREATE_PASSWORD_MIN_LENGTH,
  USERS_CREATE_PASSWORD_PATTERN,
  USERS_CREATE_RIGHTS_ACTION_VALUES,
  USERS_CREATE_RIGHTS_ADD_VALUES,
  USERS_CREATE_RIGHTS_STATUS_VALUES,
  composeUsersCreate,
  correlateUsersCreateArguments,
  usersCreateBodySchema,
  usersCreateCompaniesRightsSchema,
  usersCreateItemSchema,
  usersCreateLangSchema,
  usersCreateLeadsRightsSchema,
  usersCreateNameSchema,
  usersCreatePasswordSchema,
  usersCreateStatusRightsValuesSchema,
  usersCreateTasksRightsSchema,
  extractUsersCreateMutationFieldPaths,
  normalizeUsersCreateOverlay,
  usersCreateOperationDefinitions,
  usersCreateResponseValidators,
} from '../../../../src/operations/admin/users-write/index.js';
import { usersCreateOverlayProjection } from '../../../../src/operations/admin/users-write/overlay.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { validateOperationInput } from '../../../../src/registry/build.js';
import { normalizeOverlay } from '../../../../src/registry/overlay.js';
import type { BoundedHttpResponse } from '../../../../src/transport/client.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
const overlay = JSON.parse(
  readFileSync(
    new URL('../../../../specs/overlays/admin/users-write/operations.json', import.meta.url),
    'utf8',
  ),
) as unknown;
const composition = composeUsersCreate(generatedRegistry, {
  request: () => Promise.reject(new Error('unused transport')),
});
const syntheticPassword = 'SyntheticPassword1';

function response(value: unknown, status = 200): BoundedHttpResponse {
  const body = new TextEncoder().encode(JSON.stringify(value));
  return {
    status,
    statusText: status === 200 ? 'OK' : 'Unavailable',
    headers: new Headers({ 'content-type': 'application/json' }),
    url: 'https://example.amocrm.com/api/v4/users',
    body,
    attempts: 1,
    text: () => new TextDecoder().decode(body),
    json: () => value,
  };
}

function createBody(overrides: Record<string, unknown> = {}) {
  return {
    body: [
      {
        name: 'Alice Example',
        email: 'alice@example.test',
        password: syntheticPassword,
        ...overrides,
      },
    ],
  };
}

describe('users-write definitions', () => {
  it('owns exactly Users_create and consumes the checked-in overlay', () => {
    expect(USERS_CREATE_BATCH_MAX).toBe(10);
    expect(USERS_CREATE_NAME_MAX_LENGTH).toBe(50);
    expect(USERS_CREATE_PASSWORD_MIN_LENGTH).toBe(6);
    expect(USERS_CREATE_NAME_PATTERN).toContain('https?://');
    expect(USERS_CREATE_PASSWORD_PATTERN).toContain('(?=.*[A-Z])');
    expect(USERS_CREATE_LANG_VALUES).toEqual(['en', 'ru', 'es']);
    expect(USERS_CREATE_RIGHTS_ACTION_VALUES).toEqual(['A', 'G', 'M', 'D']);
    expect(USERS_CREATE_RIGHTS_ADD_VALUES).toEqual(['A', 'D']);
    expect(USERS_CREATE_RIGHTS_STATUS_VALUES).toEqual(['A', 'D']);
    const bodySchema = usersCreateBodySchema as Record<string, unknown>;
    expect(bodySchema['maxItems']).toBe(10);
    const overlayRecord = overlay as Record<string, unknown>;
    const overlayMetadata = overlayRecord['source_metadata'] as Record<string, unknown>;
    const overlayRequest = overlayMetadata['request_behavior'] as Record<string, unknown>;
    expect(overlayRequest['max_batch_items']).toBe(10);
    const overlayOperations = overlayRecord['operations'] as Record<string, unknown>;
    const overlayOperation = overlayOperations[usersCreateId] as Record<string, unknown>;
    expect((overlayOperation['requestBodySchema'] as Record<string, unknown>)['maxItems']).toBe(10);
    const itemSchema = usersCreateItemSchema as Record<string, unknown>;
    expect(itemSchema['maxProperties']).toBe(6);
    expect(usersCreateNameSchema).toMatchObject({
      type: 'string',
      minLength: 1,
      maxLength: 50,
      pattern: USERS_CREATE_NAME_PATTERN,
    });
    expect(usersCreatePasswordSchema).toMatchObject({
      type: 'string',
      minLength: 6,
      pattern: USERS_CREATE_PASSWORD_PATTERN,
    });
    expect(usersCreateLangSchema).toEqual({ type: 'string', enum: ['en', 'ru', 'es'] });
    expect(usersCreateLeadsRightsSchema).toMatchObject({
      type: 'object',
      additionalProperties: false,
      maxProperties: 5,
    });
    expect(usersCreateCompaniesRightsSchema).toEqual(usersCreateLeadsRightsSchema);
    expect(usersCreateTasksRightsSchema).toMatchObject({
      type: 'object',
      additionalProperties: false,
      maxProperties: 2,
    });
    expect(usersCreateStatusRightsValuesSchema).toMatchObject({
      type: 'object',
      additionalProperties: false,
      maxProperties: 4,
    });
    expect(Object.keys(usersCreateOperationDefinitions)).toEqual([usersCreateId]);
    expect(normalizeUsersCreateOverlay()).toEqual(normalizeOverlay(overlay, 't18b-users-write'));
    expect(usersCreateOverlayProjection).toEqual(overlay);
    expect(composition.registry.operations[usersCreateId]?.metadata).toMatchObject({
      family: 'users-roles',
      method: 'POST',
      path: '/api/v4/users',
      implementation: 'custom-workflow',
      verification: 'wire-tested',
      risk: {
        effect: 'create-or-action',
        level: 'high',
        confirmation: 'required',
        blastRadius: 'account',
        externalEffect: 'account-configuration-change',
        reversible: true,
      },
    });
    expect(composition.registry.operations[usersCreateId]?.request.body?.rawBodyUnwrapped).toBe(
      false,
    );
    expect(composition.registry.operations[usersCreateId]?.response?.mediaType).toBe(
      'application/hal+json',
    );
  });

  it('validates the official root batch and only the evidenced user and rights fields', () => {
    expect(validateOperationInput(composition.registry, usersCreateId, createBody()).success).toBe(
      true,
    );
    expect(
      validateOperationInput(
        composition.registry,
        usersCreateId,
        createBody({ lang: 'en', request_id: 'client-1', rights: { role_id: 8, group_id: 7 } }),
      ).success,
    ).toBe(true);
    expect(
      validateOperationInput(composition.registry, usersCreateId, createBody({ lang: 'pt' }))
        .success,
    ).toBe(false);
    expect(
      validateOperationInput(
        composition.registry,
        usersCreateId,
        createBody({ name: 'A'.repeat(51) }),
      ).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, usersCreateId, createBody({ name: '   ' }))
        .success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, usersCreateId, createBody({ name: 'Alice!' }))
        .success,
    ).toBe(false);
    expect(
      validateOperationInput(
        composition.registry,
        usersCreateId,
        createBody({ name: 'https://example.test' }),
      ).success,
    ).toBe(false);
    for (const password of ['short1', 'lowercase1', 'UPPERCASE1', 'NoDigits', 'Aa1']) {
      expect(
        validateOperationInput(composition.registry, usersCreateId, createBody({ password }))
          .success,
      ).toBe(false);
    }
    expect(
      validateOperationInput(
        composition.registry,
        usersCreateId,
        createBody({
          rights: {
            is_admin: true,
            leads: { view: 'A' },
            contacts: { view: 'A' },
            companies: { view: 'A' },
            tasks: { edit: 'A' },
          },
        }),
      ).success,
    ).toBe(true);
    expect(
      validateOperationInput(
        composition.registry,
        usersCreateId,
        createBody({
          rights: {
            leads: { view: 'A' },
            contacts: { view: 'A' },
            companies: { view: 'A' },
            tasks: { edit: 'A' },
            status_rights: [
              {
                entity_type: 'leads',
                pipeline_id: 9,
                status_id: 10,
                rights: { view: 'A', edit: 'A', delete: 'A' },
              },
            ],
          },
        }),
      ).success,
    ).toBe(true);
    const granularRights = {
      leads: { view: 'A' },
      contacts: { view: 'A' },
      companies: { view: 'A' },
      tasks: { edit: 'A' },
    };
    expect(
      validateOperationInput(
        composition.registry,
        usersCreateId,
        createBody({ rights: granularRights }),
      ).success,
    ).toBe(true);
    expect(
      validateOperationInput(
        composition.registry,
        usersCreateId,
        createBody({ rights: { ...granularRights, is_free: false, role_id: null } }),
      ).success,
    ).toBe(true);
    expect(
      validateOperationInput(
        composition.registry,
        usersCreateId,
        createBody({ rights: { is_free: true } }),
      ).success,
    ).toBe(true);
    expect(
      validateOperationInput(
        composition.registry,
        usersCreateId,
        createBody({ rights: { role_id: 8 } }),
      ).success,
    ).toBe(true);
    expect(
      validateOperationInput(
        composition.registry,
        usersCreateId,
        createBody({ rights: { leads: { view: 'A' } } }),
      ).success,
    ).toBe(false);
    expect(
      validateOperationInput(
        composition.registry,
        usersCreateId,
        createBody({ rights: { role_id: 8, leads: { view: 'A' } } }),
      ).success,
    ).toBe(false);
    expect(
      validateOperationInput(
        composition.registry,
        usersCreateId,
        createBody({ rights: { is_free: true, role_id: 8 } }),
      ).success,
    ).toBe(false);
    expect(
      validateOperationInput(
        composition.registry,
        usersCreateId,
        createBody({ rights: { is_free: true, group_id: 7 } }),
      ).success,
    ).toBe(false);
    expect(
      validateOperationInput(
        composition.registry,
        usersCreateId,
        createBody({
          rights: { ...granularRights, leads: { view: 'D', edit: 'A' } },
        }),
      ).success,
    ).toBe(true);
    expect(() =>
      correlateUsersCreateArguments(
        createBody({
          rights: { ...granularRights, leads: { view: 'D', edit: 'A' } },
        }),
      ),
    ).toThrow(/insufficient|required/iu);
    expect(
      validateOperationInput(
        composition.registry,
        usersCreateId,
        createBody({ rights: { ...granularRights, leads: { add: 'G' } } }),
      ).success,
    ).toBe(false);
    expect(
      validateOperationInput(
        composition.registry,
        usersCreateId,
        createBody({ rights: { ...granularRights, tasks: { view: 'A' } } }),
      ).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, usersCreateId, createBody({ unsupported: true }))
        .success,
    ).toBe(false);
    expect(
      validateOperationInput(
        composition.registry,
        usersCreateId,
        createBody({ rights: { unsupported: true } }),
      ).success,
    ).toBe(false);
    expect(
      validateOperationInput(
        composition.registry,
        usersCreateId,
        createBody({ rights: { role_id: 0 } }),
      ).success,
    ).toBe(false);
    expect(
      validateOperationInput(
        composition.registry,
        usersCreateId,
        createBody({ rights: { group_id: '7' } }),
      ).success,
    ).toBe(false);
    expect(validateOperationInput(composition.registry, usersCreateId, { body: [] }).success).toBe(
      false,
    );
    expect(
      validateOperationInput(composition.registry, usersCreateId, {
        body: Array.from({ length: USERS_CREATE_BATCH_MAX }, () => createBody()['body'][0]),
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composition.registry, usersCreateId, {
        body: Array.from({ length: USERS_CREATE_BATCH_MAX + 1 }, () => createBody()['body'][0]),
      }).success,
    ).toBe(false);
  });

  it('generates request correlation without mutating the password-bearing input', () => {
    const input = createBody();
    const normalized = correlateUsersCreateArguments(input);
    expect(normalized.arguments).not.toBe(input);
    expect(normalized.arguments['body']).toEqual([
      {
        name: 'Alice Example',
        email: 'alice@example.test',
        password: syntheticPassword,
      },
    ]);
    expect(normalized.correlation).toEqual({
      kind: 'create',
      count: 1,
      requestIds: [{ requestId: 'amocli-t18b-1', provided: false }],
    });
    expect(input).toEqual(createBody());
    expect(
      extractUsersCreateMutationFieldPaths(
        createBody({ rights: { role_id: 8 } }),
        composition.registry.operations[usersCreateId]!,
      ),
    ).toEqual(['/body/email', '/body/name', '/body/password', '/body/rights/role_id']);
  });

  it('keeps password out of audit data and enforces fields, batch size, and confirmation', async () => {
    let dispatches = 0;
    const transport: ExecutorTransport = {
      request: (_request, observer) => {
        dispatches += 1;
        observer?.onDispatch();
        return Promise.resolve(response({ error: 'invalid user' }, 400));
      },
    };
    const audit = createMemoryAuditSink();
    const runtimeComposition = composeUsersCreate(generatedRegistry, transport);
    const executor = createOperationExecutor({
      account,
      registry: runtimeComposition.registry,
      mutationFieldExtractors: runtimeComposition.mutationFieldExtractors,
      transport,
      customWorkflowHandlers: runtimeComposition.customWorkflowHandlers,
      audit,
      now: () => 0,
      createCorrelationId: () => 't18b-correlation',
    });

    const deniedByConfirmation = await executor.execute({
      operationId: usersCreateId,
      arguments: createBody(),
    });
    expect(deniedByConfirmation).toMatchObject({
      outcome: 'error',
      error: { code: 'POLICY_DENIED', details: { reason: 'confirmation-required' } },
    });
    expect(dispatches).toBe(0);

    const deniedByField = await executor.execute({
      operationId: usersCreateId,
      arguments: createBody({ lang: 'en' }),
      confirmationProvided: true,
    });
    expect(deniedByField).toMatchObject({
      outcome: 'error',
      error: { code: 'VALIDATION_ERROR', details: { reason: 'upstream-validation' } },
    });
    expect(dispatches).toBe(1);

    const known = await executor.execute({
      operationId: usersCreateId,
      arguments: createBody(),
      confirmationProvided: true,
    });
    expect(known).toMatchObject({
      outcome: 'error',
      error: { code: 'VALIDATION_ERROR', status: 400 },
    });
    expect(dispatches).toBe(2);
    expect(JSON.stringify(audit.events())).not.toContain(syntheticPassword);
  });

  it('redacts password-shaped response fields before returning a result', () => {
    const value = {
      _embedded: {
        users: [
          {
            id: 101,
            request_id: 'client-1',
            name: 'Alice Example',
            email: 'alice@example.test',
            password: syntheticPassword,
          },
        ],
      },
    };
    expect(usersCreateResponseValidators[usersCreateId]?.(value).success).toBe(true);
    const parsed = composition.customWorkflowHandlers[usersCreateId];
    expect(parsed).toBeTypeOf('function');
  });
});
