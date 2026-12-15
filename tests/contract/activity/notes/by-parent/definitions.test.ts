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
  composeNoteByParent,
  entityNotesByParentCreateId,
  entityNotesByParentGetByParentIdId,
  entityNotesByParentListId,
  entityNotesByParentOperationDefinitions,
  entityNotesByParentOperationIds,
  entityNotesByParentUpdateByParentIdId,
  entityNotesByParentUpdateId,
  noteByParentMutationFieldExtractors,
  noteByParentOperationDefinitions,
  noteByParentResponseValidators,
  noteTypeKeys,
  normalizeNoteByParentOverlay,
  compileNoteByParentRequest,
  createNoteByParentWorkflowHandlers,
  parseNoteByParentResponse,
} from '../../../../../src/operations/activity/notes/by-parent/index.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
const composition = composeNoteByParent(generatedRegistry, {
  request: () => Promise.reject(new Error('unused')),
});
const composed = composition.registry;
const overlay = JSON.parse(
  readFileSync(
    new URL(
      '../../../../../specs/overlays/activity/notes/by-parent/operations.json',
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
    url: 'https://example.amocrm.ru/api/v4/leads/9001/notes',
    body: bytes,
    attempts: 1,
    text: () => new TextDecoder().decode(bytes),
    json: () => JSON.parse(new TextDecoder().decode(bytes)) as unknown,
  };
}

const commonNote = { note_type: 'common', params: { text: 'hello' } };

describe('parent-scoped note definitions', () => {
  it('owns exactly the five operations and consumes the checked-in overlay', () => {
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
    expect(Object.keys(entityNotesByParentOperationDefinitions)).toEqual([
      entityNotesByParentListId,
      entityNotesByParentGetByParentIdId,
      entityNotesByParentUpdateId,
      entityNotesByParentUpdateByParentIdId,
      entityNotesByParentCreateId,
    ]);
    expect(noteByParentOperationDefinitions).toBe(entityNotesByParentOperationDefinitions);
    expect(normalizeNoteByParentOverlay()).toEqual(
      normalizeOverlay(overlay, 't13c-notes-by-parent'),
    );
    for (const operationId of Object.values(entityNotesByParentOperationIds)) {
      expect(composed.operations[operationId]?.metadata.implementation).toBe('custom-workflow');
      expect(composed.operations[operationId]?.metadata.verification).toBe('wire-tested');
    }
    for (const [operationId, correction] of Object.entries(
      normalizeOverlay(overlay, 't13c-notes-by-parent').operations,
    )) {
      expect(composed.operations[operationId]?.request.body?.schema).toEqual(
        correction.requestBodySchema,
      );
    }
  });

  it('validates closed parent types, safe IDs, pagination, ordering, and note payloads', () => {
    expect(
      validateOperationInput(composed, entityNotesByParentListId, {
        entity_type: 'leads',
        entity_id: 9001,
        filter: { id: [101], note_type: ['common', 'call_in'], updated_at: { from: 1, to: 2 } },
        limit: 250,
        order: { id: 'asc', updated_at: 'desc' },
        page: 2,
        with: 'is_pinned',
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, entityNotesByParentGetByParentIdId, {
        entity_type: 'contacts',
        entity_id: Number.MAX_SAFE_INTEGER,
        note_id: Number.MAX_SAFE_INTEGER,
        with: 'is_pinned',
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, entityNotesByParentListId, {
        entity_type: 'person',
        entity_id: 1,
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, entityNotesByParentListId, {
        entity_type: 'leads',
        entity_id: 0,
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, entityNotesByParentListId, {
        entity_type: 'leads',
        entity_id: Number.MAX_SAFE_INTEGER + 1,
      }).success,
    ).toBe(false);
    for (const filter of [
      { created_at: 1 },
      { entity_id: 1 },
      { responsible_user_id: 1 },
      { query: 'hello' },
    ]) {
      expect(
        validateOperationInput(composed, entityNotesByParentListId, {
          entity_type: 'leads',
          entity_id: 1,
          filter,
        }).success,
      ).toBe(false);
    }
    expect(
      validateOperationInput(composed, entityNotesByParentListId, {
        entity_type: 'leads',
        entity_id: 1,
        with: 'made_up',
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, entityNotesByParentListId, {
        entity_type: 'leads',
        entity_id: 1,
        limit: 251,
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, entityNotesByParentListId, {
        entity_type: 'leads',
        entity_id: 1,
        order: { created_at: 'desc' },
      }).success,
    ).toBe(false);

    expect(
      validateOperationInput(composed, entityNotesByParentCreateId, {
        entity_type: 'leads',
        entity_id: 9001,
        body: [{ ...commonNote, request_id: 'create-1' }],
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, entityNotesByParentCreateId, {
        entity_type: 'leads',
        entity_id: 9001,
        body: [
          {
            note_type: 'call_in',
            params: {
              uniq: 'u',
              duration: 30,
              source: 'phone',
              link: 'https://example.test/call',
              phone: '+70000000000',
            },
          },
        ],
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, entityNotesByParentCreateId, {
        entity_type: 'leads',
        entity_id: 9001,
        body: [
          {
            note_type: 'call_in',
            params: {
              uniq: 'u',
              duration: 30,
              source: 'phone',
              call_responsible: 'Ada',
            },
          },
        ],
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, entityNotesByParentCreateId, {
        entity_type: 'leads',
        entity_id: 9001,
        body: [
          {
            note_type: 'call_in',
            params: {
              uniq: 'u',
              duration: 30,
              source: 'phone',
              link: 'https://example.test/call',
              phone: '+70000000000',
              call_result: 'connected',
              made_up: true,
            },
          },
        ],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, entityNotesByParentCreateId, {
        entity_type: 'leads',
        entity_id: 9001,
        body: [
          {
            note_type: 'attachment',
            params: { file_uuid: 'file', version_uuid: 'version', file_name: 'name' },
          },
        ],
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, entityNotesByParentCreateId, {
        entity_type: 'leads',
        entity_id: 9001,
        body: [{ note_type: 'attachment', params: { file_uuid: 'file', file_name: 'name' } }],
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, entityNotesByParentCreateId, {
        entity_type: 'leads',
        entity_id: 9001,
        body: [{ entity_id: 9001, ...commonNote }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, entityNotesByParentCreateId, {
        entity_type: 'leads',
        entity_id: 9001,
        body: [{ note_type: 'common' }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, entityNotesByParentCreateId, {
        entity_type: 'leads',
        entity_id: 9001,
        body: [{ note_type: 'site_visit', params: { url: 'https://example.test' } }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, entityNotesByParentCreateId, {
        entity_type: 'leads',
        entity_id: 9001,
        body: [{ note_type: 'service_message', params: { service: 'integration', text: 'hello' } }],
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, entityNotesByParentCreateId, {
        entity_type: 'leads',
        entity_id: 9001,
        body: [{ note_type: 'message_cashier', params: { status: 'created', text: 'hello' } }],
      }).success,
    ).toBe(true);
    for (const status of ['created', 'shown', 'canceled']) {
      expect(
        validateOperationInput(composed, entityNotesByParentCreateId, {
          entity_type: 'leads',
          entity_id: 9001,
          body: [{ note_type: 'message_cashier', params: { status, text: 'hello' } }],
        }).success,
      ).toBe(true);
    }
    expect(
      validateOperationInput(composed, entityNotesByParentCreateId, {
        entity_type: 'leads',
        entity_id: 9001,
        body: [{ note_type: 'message_cashier', params: { service: 'cashier', text: 'hello' } }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, entityNotesByParentCreateId, {
        entity_type: 'leads',
        entity_id: 9001,
        body: [{ note_type: 'message_cashier', params: { status: 'queued', text: 'hello' } }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, entityNotesByParentCreateId, {
        entity_type: 'leads',
        entity_id: 9001,
        body: [
          {
            note_type: 'geolocation',
            params: { address: 'Main', text: 'Here', latitude: '55', longitude: '37' },
          },
        ],
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, entityNotesByParentCreateId, {
        entity_type: 'leads',
        entity_id: 9001,
        body: [{ note_type: 'sms_in', params: { text: 'Hi', phone: '+70000000000' } }],
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, entityNotesByParentCreateId, {
        entity_type: 'leads',
        entity_id: 9001,
        body: [{ note_type: 'common', params: { text: 'hello', made_up: true } }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, entityNotesByParentCreateId, {
        entity_type: 'leads',
        entity_id: 9001,
        body: [{ note_type: 'common', params: { text: '' } }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, entityNotesByParentCreateId, {
        entity_type: 'leads',
        entity_id: 9001,
        body: [],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, entityNotesByParentCreateId, {
        entity_type: 'leads',
        entity_id: 9001,
        body: Array.from({ length: 51 }, () => commonNote),
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, entityNotesByParentUpdateId, {
        entity_type: 'leads',
        entity_id: 9001,
        body: [{ id: 101, note_type: 'common', params: { text: 'new' } }],
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, entityNotesByParentUpdateId, {
        entity_type: 'leads',
        entity_id: 9001,
        body: [{ id: 101, note_type: 'common', params: { text: 'new', made_up: true } }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, entityNotesByParentUpdateId, {
        entity_type: 'leads',
        entity_id: 9001,
        body: [{ id: 101, entity_id: 9001, note_type: 'common', params: { text: 'new' } }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, entityNotesByParentUpdateId, {
        entity_type: 'leads',
        entity_id: 9001,
        body: [{ id: 101, note_type: 'common', params: { text: 'new' }, updated_by: 5 }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, entityNotesByParentUpdateByParentIdId, {
        entity_type: 'leads',
        entity_id: 9001,
        note_id: 101,
        body: { note_type: 'common', params: { text: 'new' } },
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, entityNotesByParentUpdateByParentIdId, {
        entity_type: 'leads',
        entity_id: 9001,
        note_id: 101,
        body: {},
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, entityNotesByParentUpdateByParentIdId, {
        entity_type: 'leads',
        entity_id: 9001,
        note_id: 101,
        body: { note_type: 'common' },
      }).success,
    ).toBe(false);
  });

  it('compiles root arrays, correlation IDs, deep queries, and read-only retry', () => {
    const list = compileNoteByParentRequest(
      entityNotesByParentListId,
      {
        entity_type: 'leads',
        entity_id: 9001,
        limit: 50,
        order: { id: 'asc', updated_at: 'desc' },
        page: 2,
        with: 'is_pinned',
      },
      '12345',
      new AbortController().signal,
    );
    expect(list).toMatchObject({
      method: 'GET',
      path: '/api/v4/leads/9001/notes',
      effect: 'read',
      headers: { accept: 'application/json' },
    });
    expect((list.query as URLSearchParams).toString()).toBe(
      'limit=50&order%5Bid%5D=asc&order%5Bupdated_at%5D=desc&page=2&with=is_pinned',
    );
    expect(list.retryPolicy).toMatchObject({
      mode: 'safe-only',
      maxAttempts: 3,
      retryableMethods: ['GET'],
      retryableEffects: ['read'],
    });

    const create = compileNoteByParentRequest(
      entityNotesByParentCreateId,
      {
        entity_type: 'leads',
        entity_id: 9001,
        body: [commonNote],
      },
      '12345',
      new AbortController().signal,
    );
    expect(create).toMatchObject({
      method: 'POST',
      path: '/api/v4/leads/9001/notes',
      effect: 'create-or-action',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: '[{"note_type":"common","params":{"text":"hello"}}]',
    });
    expect(create.retryPolicy).toBeUndefined();

    const explicitCreate = compileNoteByParentRequest(
      entityNotesByParentCreateId,
      {
        entity_type: 'leads',
        entity_id: 9001,
        body: [{ ...commonNote, request_id: 'explicit-1' }],
      },
      '12345',
      new AbortController().signal,
    );
    expect(explicitCreate.body).toBe(
      '[{"note_type":"common","params":{"text":"hello"},"request_id":"explicit-1"}]',
    );

    const mixedBody = [
      { ...commonNote, request_id: 'explicit-1' },
      commonNote,
      { ...commonNote, request_id: 'explicit-3' },
    ];
    const mixedCreate = compileNoteByParentRequest(
      entityNotesByParentCreateId,
      { entity_type: 'leads', entity_id: 9001, body: mixedBody },
      '12345',
      new AbortController().signal,
    );
    expect(mixedCreate.body).toBe(JSON.stringify(mixedBody));

    const update = compileNoteByParentRequest(
      entityNotesByParentUpdateId,
      {
        entity_type: 'leads',
        entity_id: 9001,
        body: [{ id: 101, note_type: 'common', params: { text: 'new' } }],
      },
      '12345',
      new AbortController().signal,
    );
    expect(update.body).toBe('[{"id":101,"note_type":"common","params":{"text":"new"}}]');
    expect(update.retryPolicy).toBeUndefined();
    expect(() =>
      compileNoteByParentRequest(
        entityNotesByParentCreateId,
        {
          entity_type: 'leads',
          entity_id: 9001,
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

  it('extracts action and note body fields, parses sparse responses, 204, and errors', () => {
    const operation = composed.operations[entityNotesByParentCreateId];
    expect(operation).toBeDefined();
    expect(
      noteByParentMutationFieldExtractors[entityNotesByParentCreateId]?.(
        {
          body: [
            {
              id: 101,
              entity_id: 9001,
              note_type: 'common',
              params: { text: 'hello' },
              request_id: 'one',
              is_need_to_trigger_digital_pipeline: false,
            },
          ],
        },
        operation!,
      ),
    ).toEqual(['/body/params/text']);
    expect(
      noteByParentMutationFieldExtractors[entityNotesByParentCreateId]?.(
        {
          body: [
            {
              note_type: 'message_cashier',
              params: { status: 'created', text: 'hello' },
            },
          ],
        },
        operation!,
      ),
    ).toEqual(['/body/params/status', '/body/params/text']);
    expect(
      noteByParentMutationFieldExtractors[entityNotesByParentUpdateId]?.(
        { body: [{ id: 101, note_type: 'common', request_id: 'ignored' }] },
        operation!,
      ),
    ).toEqual([]);
    const listValidator = noteByParentResponseValidators[entityNotesByParentListId];
    const sparse = {
      _embedded: {
        notes: [{ id: 101, note_type: 'common', params: { text: 'hello' }, additive: true }],
      },
      additive_root: true,
    };
    expect(listValidator?.(sparse).success).toBe(true);
    expect(parseNoteByParentResponse(entityNotesByParentListId, response(sparse))).toMatchObject({
      outcome: 'success',
      value: sparse,
    });
    expect(
      parseNoteByParentResponse(entityNotesByParentListId, response(undefined, 204)),
    ).toMatchObject({ outcome: 'success' });
    expect(
      parseNoteByParentResponse(entityNotesByParentListId, response({ error: 'bad' }, 400)),
    ).toMatchObject({ outcome: 'error', error: { code: 'VALIDATION_ERROR', status: 400 } });
    expect(
      parseNoteByParentResponse(entityNotesByParentListId, response({ error: 'busy' }, 429)),
    ).toMatchObject({ outcome: 'error', error: { code: 'THROTTLED', retryability: 'safe' } });
    expect(
      parseNoteByParentResponse(entityNotesByParentListId, response({}, 200, 'text/plain')),
    ).toMatchObject({ outcome: 'error', error: { code: 'UPSTREAM_FAILURE' } });
    expect(
      parseNoteByParentResponse(
        entityNotesByParentCreateId,
        response({ _embedded: { notes: [{ id: 201, request_id: 'one' }] } }),
        ['one'],
      ),
    ).toMatchObject({ outcome: 'success' });
    expect(
      parseNoteByParentResponse(
        entityNotesByParentCreateId,
        response({ _embedded: { notes: [{ id: 201, request_id: 'other' }] } }),
        ['one'],
      ),
    ).toMatchObject({ outcome: 'error', error: { code: 'UPSTREAM_FAILURE' } });
    const omittedCorrelation = { count: 2, requestIds: [undefined, undefined] } as const;
    expect(
      parseNoteByParentResponse(
        entityNotesByParentCreateId,
        response({
          _embedded: {
            notes: [
              { id: 201, request_id: '0' },
              { id: 202, request_id: '1' },
            ],
          },
        }),
        omittedCorrelation,
      ),
    ).toMatchObject({ outcome: 'success' });
    for (const responseIds of [
      [{ id: 201 }, { id: 202 }],
      [
        { id: 201, request_id: null },
        { id: 202, request_id: null },
      ],
      [
        { id: 201, request_id: 0 },
        { id: 202, request_id: 1 },
      ],
    ]) {
      expect(
        parseNoteByParentResponse(
          entityNotesByParentCreateId,
          response({ _embedded: { notes: responseIds } }),
          omittedCorrelation,
        ),
      ).toMatchObject({ outcome: 'success' });
    }

    const mixedCorrelation = {
      count: 3,
      requestIds: ['explicit-1', undefined, 'explicit-3'],
    } as const;
    for (const omittedRequestId of [undefined, null, 1, '1']) {
      const omittedNote =
        omittedRequestId === undefined ? { id: 202 } : { id: 202, request_id: omittedRequestId };
      expect(
        parseNoteByParentResponse(
          entityNotesByParentCreateId,
          response({
            _embedded: {
              notes: [
                { id: 201, request_id: 'explicit-1' },
                omittedNote,
                { id: 203, request_id: 'explicit-3' },
              ],
            },
          }),
          mixedCorrelation,
        ),
      ).toMatchObject({ outcome: 'success' });
    }
    for (const notes of [
      [{ id: 201 }, { id: 202, request_id: 1 }, { id: 203, request_id: 'explicit-3' }],
      [
        { id: 201, request_id: '0' },
        { id: 202, request_id: 1 },
        { id: 203, request_id: 'explicit-3' },
      ],
      [
        { id: 201, request_id: 'explicit-1' },
        { id: 202, request_id: '0' },
        { id: 203, request_id: 'explicit-3' },
      ],
      [
        { id: 201, request_id: 'explicit-1' },
        { id: 202, request_id: 2 },
        { id: 203, request_id: 'explicit-3' },
      ],
      [
        { id: 201, request_id: 'explicit-3' },
        { id: 202, request_id: 1 },
        { id: 203, request_id: 'explicit-1' },
      ],
      [
        { id: 201, request_id: 'explicit-1' },
        { id: 202, request_id: 1 },
      ],
    ]) {
      expect(
        parseNoteByParentResponse(
          entityNotesByParentCreateId,
          response({ _embedded: { notes } }),
          mixedCorrelation,
        ),
      ).toMatchObject({
        outcome: 'error',
        error: { details: { reason: 'response-correlation-invalid' } },
      });
    }
  });

  it('maps exhausted read transport failures without creating unknown outcomes', async () => {
    const requests: Array<{ readonly retryPolicy: unknown }> = [];
    const upstreamTransport: ExecutorTransport = {
      request: (request, observer) => {
        requests.push({ retryPolicy: request.retryPolicy });
        observer?.onDispatch();
        return Promise.reject(new Error('socket closed'));
      },
    };
    const upstreamHandler =
      createNoteByParentWorkflowHandlers(upstreamTransport)[entityNotesByParentListId];
    if (upstreamHandler === undefined) throw new Error('list handler is missing');
    const upstream = await upstreamHandler({
      operation: composed.operations[entityNotesByParentListId]!,
      arguments: { entity_type: 'leads', entity_id: 9001 },
      accountId: '12345',
      signal: new AbortController().signal,
      observer: { onDispatch: () => undefined },
    });
    expect(upstream).toMatchObject({
      dispatched: true,
      result: { outcome: 'error', error: { code: 'UPSTREAM_FAILURE', retryability: 'never' } },
    });
    expect(requests[0]?.retryPolicy).toMatchObject({
      mode: 'safe-only',
      retryableMethods: ['GET'],
      retryableEffects: ['read'],
    });

    const timeoutTransport: ExecutorTransport = {
      request: (_request, observer) => {
        observer?.onDispatch();
        return Promise.reject(new DOMException('timed out', 'TimeoutError'));
      },
    };
    const timeoutHandler =
      createNoteByParentWorkflowHandlers(timeoutTransport)[entityNotesByParentGetByParentIdId];
    if (timeoutHandler === undefined) throw new Error('get handler is missing');
    const timeout = await timeoutHandler({
      operation: composed.operations[entityNotesByParentGetByParentIdId]!,
      arguments: { entity_type: 'leads', entity_id: 9001, note_id: 101 },
      accountId: '12345',
      signal: new AbortController().signal,
      observer: { onDispatch: () => undefined },
    });
    expect(timeout).toMatchObject({
      dispatched: true,
      result: { outcome: 'error', error: { code: 'TIMEOUT', retryability: 'safe' } },
    });
  });

  it('keeps policy confirmation ahead of mutation dispatch and preserves unknown outcomes', async () => {
    let dispatches = 0;
    const transport: ExecutorTransport = {
      request: (_request, observer) => {
        dispatches += 1;
        observer?.onDispatch();
        return Promise.reject(new Error('connection lost after dispatch'));
      },
    };
    const handlers = createNoteByParentWorkflowHandlers(transport);
    const executor = createOperationExecutor({
      account,
      registry: composed,
      transport,
      customWorkflowHandlers: handlers,
      mutationFieldExtractors: composition.mutationFieldExtractors,
      now: () => 0,
      createCorrelationId: () => 't13c-correlation',
    });
    const denied = await executor.execute({
      operationId: entityNotesByParentCreateId,
      arguments: { entity_type: 'leads', entity_id: 9001, body: [commonNote] },
    });
    expect(denied).toMatchObject({ outcome: 'error', error: { code: 'POLICY_DENIED' } });
    expect(dispatches).toBe(0);
    const unknown = await executor.execute({
      operationId: entityNotesByParentCreateId,
      confirmationProvided: true,
      arguments: { entity_type: 'leads', entity_id: 9001, body: [commonNote] },
    });
    expect(unknown).toMatchObject({ outcome: 'error', error: { code: 'UNKNOWN_OUTCOME' } });
    expect(dispatches).toBe(1);
  });

  it('exposes handlers for exactly the five canonical operations', () => {
    const handlers = createNoteByParentWorkflowHandlers({
      request: () => Promise.reject(new Error('unused')),
    });
    expect(Object.keys(handlers).sort()).toEqual(
      Object.keys(entityNotesByParentOperationDefinitions).sort(),
    );
  });
});
