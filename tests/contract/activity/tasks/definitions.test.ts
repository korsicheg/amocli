import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import { operationIdentityFromId } from '../../../../src/contracts/operation.js';
import type { CredentialProvider } from '../../../../src/contracts/index.js';
import { createOperationExecutor, type ExecutorTransport } from '../../../../src/executor/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { validateOperationInput } from '../../../../src/registry/build.js';
import {
  composeTasks,
  compileTaskRequest,
  createTaskWorkflowHandlers,
  parseTaskResponse,
  taskArgumentSchemas,
  taskOperationDefinitions,
  taskOperationIds,
  taskResponseValidators,
} from '../../../../src/operations/activity/tasks/index.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
const composition = composeTasks(generatedRegistry, {
  request: () => Promise.reject(new Error('unused transport')),
});
const composed = composition.registry;
const definitions = Object.values(taskOperationDefinitions);
const maxSafeInteger = Number.MAX_SAFE_INTEGER;
const taskOverlay = JSON.parse(
  readFileSync(
    new URL('../../../../specs/overlays/activity/tasks/tasks.json', import.meta.url),
    'utf8',
  ),
) as {
  readonly operations: Readonly<Record<string, { readonly requestBodySchema: unknown }>>;
};

function definition(name: keyof typeof taskOperationIds) {
  const item = taskOperationDefinitions[taskOperationIds[name]];
  if (item === undefined) throw new Error(`missing task definition ${name}`);
  return item;
}

function response(body: unknown, status = 200, contentType = 'application/json') {
  const bytes =
    body === undefined ? new Uint8Array() : new TextEncoder().encode(JSON.stringify(body));
  return {
    status,
    statusText: 'OK',
    headers: new Headers(contentType === '' ? {} : { 'content-type': contentType }),
    url: 'https://example.amocrm.ru/api/v4/tasks',
    body: bytes,
    attempts: 1,
    text: () => new TextDecoder().decode(bytes),
    json: () => JSON.parse(new TextDecoder().decode(bytes)) as unknown,
  };
}

class SyntheticCredentialProvider implements CredentialProvider {
  describe() {
    return {
      providerType: 'out-of-band' as const,
      name: 'tasks-contract',
      audiences: ['crm-service' as const],
    };
  }

  getCredential() {
    return Promise.resolve({
      audience: 'crm-service' as const,
      scheme: 'bearer' as const,
      secret: 'tasks-contract-token',
    });
  }
}

describe('task operation definitions', () => {
  it('owns exactly the five inventory task identities', () => {
    expect(definitions).toHaveLength(5);
    expect(Object.keys(taskArgumentSchemas)).toHaveLength(5);
    expect(Object.keys(taskResponseValidators)).toHaveLength(5);
    expect(definitions.map((item) => operationIdentityFromId(item.id))).toEqual([
      { product: 'amocrm', service: 'crm', method: 'GET', path: '/api/v4/tasks' },
      { product: 'amocrm', service: 'crm', method: 'GET', path: '/api/v4/tasks/{id}' },
      { product: 'amocrm', service: 'crm', method: 'PATCH', path: '/api/v4/tasks' },
      { product: 'amocrm', service: 'crm', method: 'PATCH', path: '/api/v4/tasks/{id}' },
      { product: 'amocrm', service: 'crm', method: 'POST', path: '/api/v4/tasks' },
    ]);
    for (const item of definitions) {
      expect(composed.operations[item.id]?.metadata.implementation).toBe('custom-workflow');
      expect(composed.operations[item.id]?.metadata.verification).toBe('wire-tested');
    }
  });

  it('keeps the runtime body projections identical to the owned overlay', () => {
    for (const operationId of [
      taskOperationIds.Tasks_create,
      taskOperationIds.Tasks_update,
      taskOperationIds.Tasks_updateById,
    ]) {
      const operation = composed.operations[operationId];
      const overlayOperation = taskOverlay.operations[operationId];
      expect(operation?.request.body?.schema).toEqual(overlayOperation?.requestBodySchema);
    }
    expect(Object.keys(taskOverlay.operations).sort()).toEqual(
      [
        taskOperationIds.Tasks_create,
        taskOperationIds.Tasks_update,
        taskOperationIds.Tasks_updateById,
      ].sort(),
    );
  });

  it('uses safe integer IDs, timestamps, enums, target pairs, and completion rules', () => {
    const list = definition('Tasks_list');
    const get = definition('Tasks_getById');
    const create = definition('Tasks_create');
    const update = definition('Tasks_update');
    const updateById = definition('Tasks_updateById');

    expect(validateOperationInput(composed, list.id, { filter: { task_type: 2 } }).success).toBe(
      true,
    );
    expect(
      validateOperationInput(composed, list.id, { order: { complete_till: 'asc' } }).success,
    ).toBe(true);
    expect(validateOperationInput(composed, list.id, { order: { id: 'asc' } }).success).toBe(false);
    expect(
      validateOperationInput(composed, list.id, { order: { updated_at: 'desc' } }).success,
    ).toBe(false);
    expect(validateOperationInput(composed, list.id, { filter: { created_by: 7 } }).success).toBe(
      false,
    );
    expect(
      validateOperationInput(composed, list.id, { filter: { lead_statuses: [] } }).success,
    ).toBe(false);
    expect(validateOperationInput(composed, list.id, { filter: { updated_at: 1 } }).success).toBe(
      false,
    );
    expect(validateOperationInput(composed, list.id, { query: 'Call' }).success).toBe(false);

    expect(validateOperationInput(composed, get.id, { id: 1 }).success).toBe(true);
    expect(validateOperationInput(composed, get.id, { id: maxSafeInteger }).success).toBe(true);
    expect(validateOperationInput(composed, get.id, { id: 0 }).success).toBe(false);
    expect(validateOperationInput(composed, get.id, { id: maxSafeInteger + 1 }).success).toBe(
      false,
    );
    expect(validateOperationInput(composed, get.id, { id: 1.5 }).success).toBe(false);
    expect(validateOperationInput(composed, get.id, { id: '1' }).success).toBe(false);

    const validCreate = {
      body: [
        {
          entity_type: 'leads',
          entity_id: 101,
          task_type_id: 1,
          text: 'Call',
          complete_till: 1714694400,
          request_id: 'one',
        },
      ],
    };
    expect(validateOperationInput(composed, create.id, validCreate).success).toBe(true);
    expect(
      validateOperationInput(composed, create.id, {
        body: [{ text: 'Call', complete_till: 1714694400, created_by: 7, updated_by: 8 }],
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, create.id, {
        body: [{ text: 'Call' }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, create.id, {
        body: [{ entity_type: 'leads', text: 'Call' }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, create.id, {
        body: [{ entity_id: 101, text: 'Call' }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, create.id, {
        body: [{ entity_type: 'tasks', entity_id: 101, text: 'Call' }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, create.id, {
        body: [{ entity_type: 'leads', entity_id: 101, text: 'Call', complete_till: -1 }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, create.id, {
        body: [
          {
            entity_type: 'leads',
            entity_id: 101,
            text: 'Call',
            complete_till: maxSafeInteger + 1,
          },
        ],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, create.id, {
        body: [
          {
            entity_type: 'leads',
            entity_id: 101,
            text: 'Call',
            is_completed: true,
          },
        ],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, create.id, {
        body: [
          {
            entity_type: 'leads',
            entity_id: 101,
            text: 'Call',
            complete_till: 1714694400,
            is_completed: true,
            result: { text: '' },
          },
        ],
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, create.id, {
        body: [{ entity_type: 'leads', entity_id: 101, text: 'Call', made_up: true }],
      }).success,
    ).toBe(false);
    expect(validateOperationInput(composed, create.id, { body: [] }).success).toBe(false);
    expect(
      validateOperationInput(composed, create.id, {
        body: Array.from({ length: 51 }, () => ({ text: 'Call' })),
      }).success,
    ).toBe(false);

    expect(
      validateOperationInput(composed, update.id, {
        body: [{ id: 101, entity_type: 'contacts', entity_id: 202, text: 'Email' }],
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, update.id, {
        body: [{ id: 101, entity_type: 'contacts' }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, update.id, {
        body: [{ id: 101, duration: 30 }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, update.id, {
        body: [{ id: 101, created_by: 7 }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, updateById.id, {
        id: 101,
        body: { is_completed: true, result: { text: 'done' } },
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, updateById.id, {
        id: 101,
        body: { entity_id: 202 },
      }).success,
    ).toBe(false);
  });

  it('compiles golden task requests with root-array bytes and read-only retry policy', () => {
    const list = compileTaskRequest(
      taskOperationIds.Tasks_list,
      {
        filter: {
          entity_type: 'leads',
          entity_id: 101,
          is_completed: false,
          responsible_user_id: [4, 5],
          task_type: 1,
        },
        limit: 50,
        order: { complete_till: 'asc' },
        page: 2,
      },
      '12345',
      new AbortController().signal,
    );
    expect(list).toMatchObject({
      method: 'GET',
      path: '/api/v4/tasks',
      effect: 'read',
      headers: { accept: 'application/json' },
    });
    expect(list.retryPolicy).toMatchObject({
      mode: 'safe-only',
      maxAttempts: 3,
      retryableMethods: ['GET'],
      retryableEffects: ['read'],
    });
    expect(list.query).toBeInstanceOf(URLSearchParams);
    expect((list.query as URLSearchParams).toString()).toBe(
      'filter%5Bentity_id%5D=101&filter%5Bentity_type%5D=leads&filter%5Bis_completed%5D=false&filter%5Bresponsible_user_id%5D=4&filter%5Bresponsible_user_id%5D=5&filter%5Btask_type%5D=1&limit=50&order%5Bcomplete_till%5D=asc&page=2',
    );

    const create = compileTaskRequest(
      taskOperationIds.Tasks_create,
      {
        body: [
          {
            entity_type: 'leads',
            entity_id: 101,
            task_type_id: 1,
            text: 'Call',
            complete_till: 1714694400,
            is_completed: false,
            request_id: 'one',
          },
        ],
      },
      '12345',
      new AbortController().signal,
    );
    expect(create).toMatchObject({
      method: 'POST',
      path: '/api/v4/tasks',
      effect: 'create-or-action',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: '[{"entity_type":"leads","entity_id":101,"task_type_id":1,"text":"Call","complete_till":1714694400,"is_completed":false,"request_id":"one"}]',
    });
    expect(create.retryPolicy).toBeUndefined();

    const implicit = compileTaskRequest(
      taskOperationIds.Tasks_create,
      {
        body: [
          { text: 'Call', complete_till: 1714694400 },
          { text: 'Meet', complete_till: 1714694401 },
        ],
      },
      '12345',
      new AbortController().signal,
    );
    expect(implicit.body).toBe(
      '[{"text":"Call","complete_till":1714694400,"request_id":"0"},{"text":"Meet","complete_till":1714694401,"request_id":"1"}]',
    );

    const update = compileTaskRequest(
      taskOperationIds.Tasks_updateById,
      { id: 9007199254740991, body: { is_completed: true, result: { text: 'done' } } },
      '12345',
      new AbortController().signal,
    );
    expect(update).toMatchObject({
      method: 'PATCH',
      path: '/api/v4/tasks/9007199254740991',
      effect: 'update',
      body: '{"is_completed":true,"result":{"text":"done"}}',
    });
    expect(update.retryPolicy).toBeUndefined();
  });

  it('rejects duplicate, mixed, and ambiguous create correlations', () => {
    expect(() =>
      compileTaskRequest(
        taskOperationIds.Tasks_create,
        {
          body: [
            { text: 'one', complete_till: 1, request_id: 'same' },
            { text: 'two', complete_till: 2, request_id: 'same' },
          ],
        },
        '12345',
        new AbortController().signal,
      ),
    ).toThrow(/request IDs must be unique/iu);
    expect(() =>
      compileTaskRequest(
        taskOperationIds.Tasks_create,
        {
          body: [
            { text: 'one', complete_till: 1, request_id: 'one' },
            { text: 'two', complete_till: 2 },
          ],
        },
        '12345',
        new AbortController().signal,
      ),
    ).toThrow(/task arguments are invalid|explicit for every item/iu);
    expect(
      validateOperationInput(composed, taskOperationIds.Tasks_list, {
        filter: { task_type_id: 2 },
      }).success,
    ).toBe(false);
  });

  it('exposes handlers for exactly the canonical task definitions', () => {
    const handlers = createTaskWorkflowHandlers({
      request: () => Promise.reject(new Error('unused')),
    });
    expect(Object.keys(handlers).sort()).toEqual(Object.keys(taskOperationDefinitions).sort());
  });

  it('keeps policy confirmation ahead of custom workflow dispatch and preserves unknown writes', async () => {
    const operationId = taskOperationIds.Tasks_updateById;
    let dispatches = 0;
    const transport: ExecutorTransport = {
      request: (_request, observer) => {
        dispatches += 1;
        observer?.onDispatch();
        return Promise.reject(new Error('synthetic write failure'));
      },
    };
    const handlers = createTaskWorkflowHandlers(transport);
    const executor = createOperationExecutor({
      account,
      registry: composed,
      mutationFieldExtractors: composition.mutationFieldExtractors,
      transport,
      customWorkflowHandlers: handlers,
      now: () => 0,
      createCorrelationId: () => 'tasks-contract-correlation',
    });

    const denied = await executor.execute({
      operationId,
      arguments: { id: 101, body: { text: 'change' } },
    });
    expect(denied).toMatchObject({ outcome: 'error', error: { code: 'POLICY_DENIED' } });
    expect(dispatches).toBe(0);

    const unknown = await executor.execute({
      operationId,
      confirmationProvided: true,
      arguments: { id: 101, body: { text: 'change' } },
    });
    expect(unknown).toMatchObject({ outcome: 'error', error: { code: 'UNKNOWN_OUTCOME' } });
    expect(dispatches).toBe(1);
  });

  it('accepts additive sparse HAL, null fields, result arrays, and 204 responses', () => {
    const list = taskOperationIds.Tasks_list;
    const create = taskOperationIds.Tasks_create;
    const validator = taskResponseValidators[list];
    expect(validator).toBeDefined();
    const sparse = {
      _embedded: {
        tasks: [
          {
            id: 101,
            entity_type: null,
            entity_id: null,
            group_id: 0,
            created_by: 0,
            created_at: 1714521600,
            updated_at: 1714521601,
            duration: 30,
            result: [{ text: 'done' }],
            updated_by: null,
            additive: true,
          },
        ],
      },
      _links: { self: { href: '/api/v4/tasks' } },
      additive_root: true,
    };
    expect(validator?.(sparse).success).toBe(true);
    expect(validator?.({ _embedded: {} }).success).toBe(true);
    expect(validator?.({}).success).toBe(true);
    expect(
      validator?.({ _embedded: { tasks: [{ group_id: 0, created_by: 0, result: null }] } }).success,
    ).toBe(true);
    expect(validator?.({ _embedded: { tasks: [{ id: '101' }] } }).success).toBe(false);
    expect(parseTaskResponse(list, response(sparse))).toMatchObject({
      outcome: 'success',
      value: sparse,
    });
    expect(parseTaskResponse(list, response(undefined, 204))).toMatchObject({ outcome: 'success' });
    expect(parseTaskResponse(list, response(undefined))).toMatchObject({ outcome: 'success' });

    const represented = {
      _embedded: {
        tasks: [
          { id: 11, request_id: 'first' },
          { id: 12, request_id: 'second' },
        ],
      },
    };
    expect(parseTaskResponse(create, response(represented), ['first', 'second'])).toMatchObject({
      outcome: 'success',
      value: represented,
    });
    expect(
      parseTaskResponse(
        create,
        response({ _embedded: { tasks: [{ id: 11, request_id: 'first' }] } }),
        ['first', 'second'],
      ),
    ).toMatchObject({ outcome: 'error', error: { code: 'UPSTREAM_FAILURE' } });
    expect(
      parseTaskResponse(create, response({ _embedded: { tasks: [{ id: 11 }] } }), ['first']),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE' },
    });
  });

  it('constructs the credential provider without reading live credentials', () => {
    const provider = new SyntheticCredentialProvider();
    expect(provider.describe().audiences).toEqual(['crm-service']);
  });
});
