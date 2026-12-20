import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../../src/account/index.js';
import {
  createOperationExecutor,
  type ExecutorTransport,
} from '../../../../../src/executor/index.js';
import { normalizeOverlay } from '../../../../../src/registry/overlay.js';
import { generatedRegistry } from '../../../../../src/registry/generated/registry.js';
import { validateOperationInput } from '../../../../../src/registry/build.js';
import type { BoundedHttpResponse } from '../../../../../src/transport/client.js';
import {
  composeEntityNotes,
  createEntityNotesWorkflowHandlers,
  entityNotesCreateId,
  entityNotesGetByIdId,
  entityNotesListId,
  noteByEntityTypeMutationFieldExtractors,
  entityNotesOperationDefinitions,
  entityNotesOperationIds,
  entityNotesResponseValidators,
  entityNotesUpdateByIdId,
  entityNotesUpdateId,
  normalizeEntityNotesOverlay,
  compileEntityNotesRequest,
  parseEntityNotesResponse,
  noteTypeKeys,
} from '../../../../../src/operations/activity/notes/by-entity-type/index.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
const composition = composeEntityNotes(generatedRegistry, {
  request: () => Promise.reject(new Error('unused')),
});
const composed = composition.registry;
const overlay = JSON.parse(
  readFileSync(
    new URL(
      '../../../../../specs/overlays/activity/notes/by-entity-type/operations.json',
      import.meta.url,
    ),
    'utf8',
  ),
) as unknown;

function response(
  body: unknown,
  status = 200,
  contentType = 'application/json',
): BoundedHttpResponse {
  const bytes =
    body === undefined ? new Uint8Array() : new TextEncoder().encode(JSON.stringify(body));
  return {
    status,
    statusText: status === 200 ? 'OK' : 'No Content',
    headers: new Headers(contentType === '' ? {} : { 'content-type': contentType }),
    url: 'https://example.amocrm.ru/api/v4/leads/notes',
    body: bytes,
    attempts: 1,
    text: () => new TextDecoder().decode(bytes),
    json: () => JSON.parse(new TextDecoder().decode(bytes)) as unknown,
  };
}

const commonNote = { entity_id: 9001, note_type: 'common', params: { text: 'hello' } };

describe('entity-type note definitions', () => {
  it('owns exactly the five routes and consumes the checked-in overlay', () => {
    expect(noteTypeKeys).toEqual([
      'common',
      'call_in',
      'call_out',
      'service_message',
      'message_cashier',
      'geolocation',
      'sms_in',
      'sms_out',
      'extended_service_message',
      'attachment',
    ]);
    expect(Object.keys(entityNotesOperationDefinitions)).toEqual([
      entityNotesListId,
      entityNotesGetByIdId,
      entityNotesUpdateId,
      entityNotesUpdateByIdId,
      entityNotesCreateId,
    ]);
    expect(normalizeEntityNotesOverlay()).toEqual(
      normalizeOverlay(overlay, 't13d-notes-by-entity-type'),
    );
    for (const operationId of Object.values(entityNotesOperationIds)) {
      expect(composed.operations[operationId]?.metadata.implementation).toBe('custom-workflow');
      expect(composed.operations[operationId]?.metadata.verification).toBe('wire-tested');
    }
    for (const [operationId, correction] of Object.entries(
      normalizeOverlay(overlay, 't13d-notes-by-entity-type').operations,
    )) {
      expect(composed.operations[operationId]?.request.body?.schema).toEqual(
        correction.requestBodySchema,
      );
    }
  });

  it('validates entity types, filters, ordering, with, and strict note variants', () => {
    expect(
      validateOperationInput(composed, entityNotesListId, {
        entity_type: 'leads',
        filter: {
          id: [101],
          entity_id: [9001],
          note_type: ['common'],
          updated_at: { from: 1, to: 2 },
        },
        limit: 250,
        order: { id: 'asc', updated_at: 'desc' },
        page: 2,
        with: 'is_pinned',
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, entityNotesGetByIdId, {
        entity_type: 'contacts',
        id: Number.MAX_SAFE_INTEGER,
        with: 'is_pinned',
      }).success,
    ).toBe(true);
    for (const value of [
      { entity_type: 'person' },
      { entity_type: 'leads', filter: { entity_id: 9001 } },
      { entity_type: 'leads', filter: { entity_id: [] } },
      { entity_type: 'leads', filter: { entity_id: [0] } },
      { entity_type: 'leads', filter: { made_up: 1 } },
      { entity_type: 'leads', order: { created_at: 'desc' } },
      { entity_type: 'leads', with: 'made_up' },
      { entity_type: 'leads', limit: 251 },
      { entity_type: 'leads', id: 0 },
      { entity_type: 'leads', id: Number.MAX_SAFE_INTEGER + 1 },
    ]) {
      expect(validateOperationInput(composed, entityNotesListId, value).success).toBe(false);
    }
    expect(
      validateOperationInput(composed, entityNotesCreateId, {
        entity_type: 'leads',
        body: [{ ...commonNote, request_id: 'create-1' }],
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, entityNotesCreateId, {
        entity_type: 'leads',
        body: [{ ...commonNote, created_by: 0, responsible_user_id: 1 }],
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, entityNotesCreateId, {
        entity_type: 'leads',
        body: [{ ...commonNote, created_by: -1 }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, entityNotesCreateId, {
        entity_type: 'leads',
        body: [{ ...commonNote, responsible_user_id: -1 }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, entityNotesCreateId, {
        entity_type: 'leads',
        body: [{ note_type: 'common', params: { text: 'hello' } }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, entityNotesCreateId, {
        entity_type: 'leads',
        body: [
          {
            entity_id: 9001,
            note_type: 'message_cashier',
            params: { status: 'shown', text: 'hello' },
          },
        ],
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, entityNotesCreateId, {
        entity_type: 'leads',
        body: [
          {
            entity_id: 9001,
            note_type: 'attachment',
            params: { file_uuid: 'file', file_name: 'name' },
          },
        ],
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, entityNotesCreateId, {
        entity_type: 'leads',
        body: [
          { entity_id: 9001, note_type: 'site_visit', params: { url: 'https://example.test' } },
        ],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, entityNotesUpdateId, {
        entity_type: 'leads',
        body: [{ id: 101, entity_id: 9001, note_type: 'common', params: { text: 'new' } }],
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, entityNotesUpdateId, {
        entity_type: 'leads',
        body: [
          { id: 101, entity_id: 9001, note_type: 'common', params: { text: 'new', made_up: true } },
        ],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, entityNotesUpdateByIdId, {
        entity_type: 'leads',
        id: 101,
        body: { entity_id: 9001, note_type: 'common', params: { text: 'new' } },
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, entityNotesUpdateByIdId, {
        entity_type: 'leads',
        id: 101,
        body: { entity_id: 9001 },
      }).success,
    ).toBe(true);
  });

  it('compiles the five paths, deep filters, correlation, read retry, and no write retry', () => {
    const list = compileEntityNotesRequest(
      entityNotesListId,
      {
        entity_type: 'leads',
        filter: { entity_id: [9001, 9002] },
        limit: 50,
        order: { updated_at: 'desc' },
        page: 2,
        with: 'is_pinned',
      },
      '12345',
      new AbortController().signal,
    );
    expect(list).toMatchObject({ method: 'GET', path: '/api/v4/leads/notes', effect: 'read' });
    expect((list.query as URLSearchParams).toString()).toBe(
      'filter%5Bentity_id%5D%5B%5D=9001&filter%5Bentity_id%5D%5B%5D=9002&limit=50&order%5Bupdated_at%5D=desc&page=2&with=is_pinned',
    );
    expect(list.retryPolicy).toMatchObject({
      mode: 'safe-only',
      maxAttempts: 3,
      retryableMethods: ['GET'],
      retryableEffects: ['read'],
    });
    const get = compileEntityNotesRequest(
      entityNotesGetByIdId,
      { entity_type: 'contacts', id: 101, with: 'is_pinned' },
      '12345',
      new AbortController().signal,
    );
    expect(get).toMatchObject({ method: 'GET', path: '/api/v4/contacts/notes/101' });
    const create = compileEntityNotesRequest(
      entityNotesCreateId,
      { entity_type: 'leads', body: [{ ...commonNote, request_id: 'one' }] },
      '12345',
      new AbortController().signal,
    );
    expect(create).toMatchObject({
      method: 'POST',
      path: '/api/v4/leads/notes',
      effect: 'create-or-action',
      body: '[{"entity_id":9001,"note_type":"common","params":{"text":"hello"},"request_id":"one"}]',
    });
    expect(create.retryPolicy).toBeUndefined();
    const mixedBody = [commonNote, { ...commonNote, request_id: 'explicit-one' }];
    const mixedCreate = compileEntityNotesRequest(
      entityNotesCreateId,
      { entity_type: 'leads', body: mixedBody },
      '12345',
      new AbortController().signal,
    );
    expect(mixedCreate.body).toBe(JSON.stringify(mixedBody));
    for (const collisionBody of [
      [commonNote, { ...commonNote, request_id: '0' }],
      [{ ...commonNote, request_id: '1' }, commonNote],
      [commonNote, commonNote, { ...commonNote, request_id: '1' }],
    ]) {
      expect(() =>
        compileEntityNotesRequest(
          entityNotesCreateId,
          { entity_type: 'leads', body: collisionBody },
          '12345',
          new AbortController().signal,
        ),
      ).toThrow(/collide with implicit ordinal/iu);
    }
    const update = compileEntityNotesRequest(
      entityNotesUpdateId,
      {
        entity_type: 'leads',
        body: [{ id: 101, entity_id: 9001, note_type: 'common', params: { text: 'new' } }],
      },
      '12345',
      new AbortController().signal,
    );
    expect(update).toMatchObject({ method: 'PATCH', path: '/api/v4/leads/notes' });
    expect(update.retryPolicy).toBeUndefined();
    const updateById = compileEntityNotesRequest(
      entityNotesUpdateByIdId,
      { entity_type: 'leads', id: 101, body: { note_type: 'common', params: { text: 'newer' } } },
      '12345',
      new AbortController().signal,
    );
    expect(updateById).toMatchObject({ method: 'PATCH', path: '/api/v4/leads/notes/101' });
    expect(() =>
      compileEntityNotesRequest(
        entityNotesCreateId,
        {
          entity_type: 'leads',
          body: [
            { ...commonNote, request_id: 'same' },
            { ...commonNote, request_id: 'same' },
          ],
        },
        '12345',
        new AbortController().signal,
      ),
    ).toThrow(/request IDs must be unique/iu);
  });

  it('extracts semantic params, validates sparse responses, correlation, 204, and errors', () => {
    const operation = composed.operations[entityNotesCreateId];
    expect(operation).toBeDefined();
    expect(
      noteByEntityTypeMutationFieldExtractors[entityNotesCreateId]?.(
        {
          body: [
            {
              entity_id: 9001,
              created_by: 0,
              responsible_user_id: 1,
              note_type: 'message_cashier',
              params: { status: 'created', text: 'hello' },
            },
          ],
        },
        operation!,
      ),
    ).toEqual([
      '/body/created_by',
      '/body/params/status',
      '/body/params/text',
      '/body/responsible_user_id',
    ]);
    expect(
      noteByEntityTypeMutationFieldExtractors[entityNotesCreateId]?.(
        {
          body: [
            { entity_id: 9001, note_type: 'common', params: { text: 'hello', ignored: true } },
          ],
        },
        operation!,
      ),
    ).toEqual(['/body/params/text']);
    const sparse = {
      _embedded: {
        notes: [
          {
            id: 101,
            entity_id: 9001,
            note_type: 'common',
            params: { text: 'hello' },
            additive: true,
          },
        ],
      },
      additive_root: true,
    };
    expect(entityNotesResponseValidators[entityNotesListId]?.(sparse).success).toBe(true);
    expect(parseEntityNotesResponse(entityNotesListId, response(sparse))).toMatchObject({
      outcome: 'success',
      value: sparse,
    });
    expect(parseEntityNotesResponse(entityNotesListId, response(undefined, 204))).toMatchObject({
      outcome: 'success',
    });
    expect(
      parseEntityNotesResponse(entityNotesListId, response({ error: 'bad' }, 400)),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'VALIDATION_ERROR', status: 400 },
    });
    expect(
      parseEntityNotesResponse(entityNotesListId, response({ error: 'busy' }, 429)),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'THROTTLED', retryability: 'safe' },
    });
    expect(
      parseEntityNotesResponse(entityNotesListId, response({}, 200, 'text/plain')),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE' },
    });
    expect(
      parseEntityNotesResponse(
        entityNotesCreateId,
        response({ _embedded: { notes: [{ id: 201, entity_id: 9001, request_id: 'one' }] } }),
        { count: 1, items: [{ mode: 'explicit', requestId: 'one' }] },
      ),
    ).toMatchObject({ outcome: 'success' });
    expect(
      parseEntityNotesResponse(
        entityNotesCreateId,
        response({ _embedded: { notes: [{ id: 201, entity_id: 9001, request_id: 'other' }] } }),
        ['one'],
      ),
    ).toMatchObject({ outcome: 'error', error: { code: 'UPSTREAM_FAILURE' } });
    const mixedCorrelation = {
      count: 2,
      items: [
        { mode: 'implicit', ordinal: 0 },
        { mode: 'explicit', requestId: 'explicit-1' },
      ],
    } as const;
    expect(
      parseEntityNotesResponse(
        entityNotesCreateId,
        response({
          _embedded: {
            notes: [
              { id: 201, entity_id: 9001, request_id: '0' },
              { id: 202, entity_id: 9002, request_id: 'explicit-1' },
            ],
          },
        }),
        mixedCorrelation,
      ),
    ).toMatchObject({ outcome: 'success' });
    expect(
      parseEntityNotesResponse(
        entityNotesCreateId,
        response({
          _embedded: {
            notes: [
              { id: 201, entity_id: 9001, request_id: '2' },
              { id: 202, entity_id: 9002, request_id: 'explicit-1' },
            ],
          },
        }),
        mixedCorrelation,
      ),
    ).toMatchObject({ outcome: 'error', error: { code: 'UPSTREAM_FAILURE' } });
    expect(
      parseEntityNotesResponse(
        entityNotesCreateId,
        response({
          _embedded: {
            notes: [
              { id: 201, entity_id: 9001, request_id: '0' },
              { id: 202, entity_id: 9002 },
            ],
          },
        }),
        mixedCorrelation,
      ),
    ).toMatchObject({ outcome: 'error', error: { code: 'UPSTREAM_FAILURE' } });
    expect(
      parseEntityNotesResponse(
        entityNotesCreateId,
        response({
          _embedded: {
            notes: [
              { id: 201, entity_id: 9001, request_id: '0' },
              { id: 202, entity_id: 9002, request_id: '0' },
            ],
          },
        }),
        {
          count: 2,
          items: [
            { mode: 'explicit', requestId: '0' },
            { mode: 'explicit', requestId: '0' },
          ],
        },
      ),
    ).toMatchObject({ outcome: 'error', error: { code: 'UPSTREAM_FAILURE' } });
    expect(
      parseEntityNotesResponse(
        entityNotesCreateId,
        response({
          _embedded: {
            notes: [
              { id: 201, entity_id: 9001, request_id: 'first' },
              { id: 202, entity_id: 9002, request_id: 'first' },
            ],
          },
        }),
        {
          count: 2,
          items: [
            { mode: 'explicit', requestId: 'first' },
            { mode: 'explicit', requestId: 'second' },
          ],
        },
      ),
    ).toMatchObject({ outcome: 'error', error: { code: 'UPSTREAM_FAILURE' } });
  });

  it('maps exhausted read failures, preserves write unknown outcomes, and keeps policy ahead of dispatch', async () => {
    const requests: Array<{ readonly retryPolicy: unknown }> = [];
    const readTransport: ExecutorTransport = {
      request: (request, observer) => {
        requests.push({ retryPolicy: request.retryPolicy });
        observer?.onDispatch();
        return Promise.reject(new Error('socket closed'));
      },
    };
    const listHandler = createEntityNotesWorkflowHandlers(readTransport)[entityNotesListId];
    if (listHandler === undefined) throw new Error('list handler is missing');
    const read = await listHandler({
      operation: composed.operations[entityNotesListId]!,
      arguments: { entity_type: 'leads' },
      accountId: '12345',
      signal: new AbortController().signal,
      observer: { onDispatch: () => undefined },
    });
    expect(read).toMatchObject({
      dispatched: true,
      result: { outcome: 'error', error: { code: 'UPSTREAM_FAILURE', retryability: 'never' } },
    });
    expect(requests[0]?.retryPolicy).toMatchObject({
      retryableMethods: ['GET'],
      retryableEffects: ['read'],
    });
    let dispatches = 0;
    const writeTransport: ExecutorTransport = {
      request: (_request, observer) => {
        dispatches += 1;
        observer?.onDispatch();
        return Promise.reject(new Error('connection lost after dispatch'));
      },
    };
    const handlers = createEntityNotesWorkflowHandlers(writeTransport);
    const executor = createOperationExecutor({
      account,
      registry: composed,
      transport: writeTransport,
      customWorkflowHandlers: handlers,
      mutationFieldExtractors: composition.mutationFieldExtractors,
      now: () => 0,
      createCorrelationId: () => 't13d-correlation',
    });
    const denied = await executor.execute({
      operationId: entityNotesCreateId,
      arguments: { entity_type: 'leads', body: [commonNote] },
    });
    expect(denied).toMatchObject({ outcome: 'error', error: { code: 'POLICY_DENIED' } });
    expect(dispatches).toBe(0);
    const unknown = await executor.execute({
      operationId: entityNotesCreateId,
      confirmationProvided: true,
      arguments: { entity_type: 'leads', body: [commonNote] },
    });
    expect(unknown).toMatchObject({ outcome: 'error', error: { code: 'UNKNOWN_OUTCOME' } });
    expect(dispatches).toBe(1);
  });

  it('exposes handlers for exactly the five canonical operations', () => {
    const handlers = createEntityNotesWorkflowHandlers({
      request: () => Promise.reject(new Error('unused')),
    });
    expect(Object.keys(handlers).sort()).toEqual(
      Object.keys(entityNotesOperationDefinitions).sort(),
    );
  });
});
