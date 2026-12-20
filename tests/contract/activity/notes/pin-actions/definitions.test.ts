import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../../src/account/index.js';
import {
  createOperationExecutor,
  type ExecutorTransport,
} from '../../../../../src/executor/index.js';
import { generatedRegistry } from '../../../../../src/registry/generated/registry.js';
import { validateOperationInput } from '../../../../../src/registry/build.js';
import { normalizeOverlay } from '../../../../../src/registry/overlay.js';
import { validateRegistry } from '../../../../../src/registry/validate.js';
import type { BoundedHttpResponse } from '../../../../../src/transport/client.js';
import {
  entityNotesPinId,
  entityNotesUnpinId,
  NOTE_PIN_ACTION_FIELD_PATH,
  composeNotePinActions,
  compileNotePinActionRequest,
  createNotePinActionWorkflowHandlers,
  notePinActionMutationFieldExtractors,
  entityNotesPinActionOperationIds,
  extractNotePinActionMutationFieldPaths,
  notePinActionOperationDefinitions,
  notePinActionResponseValidators,
  notePinEntityTypes,
  normalizeNotePinActionsOverlay,
  parseNotePinActionResponse,
} from '../../../../../src/operations/activity/notes/pin-actions/index.js';
const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
const transportResponse = (body: unknown, status = 200, contentType = 'application/json') => {
  const bytes =
    body === undefined ? new Uint8Array() : new TextEncoder().encode(JSON.stringify(body));
  return {
    status,
    statusText: status === 200 ? 'OK' : 'Failure',
    headers: new Headers(contentType === '' ? {} : { 'content-type': contentType }),
    url: 'https://example.amocrm.ru/api/v4/leads/notes/101/pin',
    body: bytes,
    attempts: 1,
    text: () => new TextDecoder().decode(bytes),
    json: () => JSON.parse(new TextDecoder().decode(bytes)) as unknown,
  } satisfies BoundedHttpResponse;
};

const composition = composeNotePinActions(generatedRegistry, {
  request: () => Promise.reject(new Error('unused')),
});
const composed = composition.registry;

describe('note pin action definitions', () => {
  it('owns exactly the two POST routes and consumes the checked-in overlay', () => {
    const overlay = JSON.parse(
      readFileSync(
        new URL(
          '../../../../../specs/overlays/activity/notes/pin-actions/operations.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ) as unknown;

    expect(Object.keys(notePinActionOperationDefinitions)).toEqual([
      entityNotesPinId,
      entityNotesUnpinId,
    ]);
    expect(entityNotesPinActionOperationIds).toEqual({
      EntityNotes_pin: entityNotesPinId,
      EntityNotes_unpin: entityNotesUnpinId,
    });
    expect(normalizeNotePinActionsOverlay()).toEqual(
      normalizeOverlay(overlay, 't13e-notes-pin-actions'),
    );
    expect(validateRegistry(composed)).toBeUndefined();
    for (const operationId of Object.values(entityNotesPinActionOperationIds)) {
      const operation = composed.operations[operationId];
      expect(operation?.metadata).toMatchObject({
        implementation: 'custom-workflow',
        verification: 'wire-tested',
        method: 'POST',
      });
      expect(operation?.metadata.path).toContain('/notes/{id}/');
      expect(operation?.metadata.risk).toMatchObject({
        effect: 'create-or-action',
        level: 'medium',
        reversible: true,
        blastRadius: 'single',
        externalEffect: 'internal-crm-change',
        confirmation: 'conditional',
      });
      expect(operation?.request.body).toBeNull();
      expect(operation?.request.parameters.map((parameter) => parameter.name)).toEqual([
        'entity_type',
        'id',
      ]);
    }
  });

  it('keeps entity types and note IDs strict', () => {
    expect(notePinEntityTypes).toEqual(['leads', 'contacts', 'companies']);
    for (const operationId of Object.values(entityNotesPinActionOperationIds)) {
      expect(
        validateOperationInput(composed, operationId, {
          entity_type: 'leads',
          id: Number.MAX_SAFE_INTEGER,
        }).success,
      ).toBe(true);
      for (const value of [
        { entity_type: 'person', id: 101 },
        { entity_type: 'customers', id: 101 },
        { entity_type: 'leads', id: 0 },
        { entity_type: 'leads', id: -1 },
        { entity_type: 'leads', id: Number.MAX_SAFE_INTEGER + 1 },
        { entity_type: 'leads', id: '101' },
        { entity_type: 'leads', id: 1.5 },
        { entity_type: 'leads' },
        { entity_type: 'leads', id: 101, body: {} },
      ]) {
        expect(validateOperationInput(composed, operationId, value).success).toBe(false);
      }
    }
    expect(() =>
      compileNotePinActionRequest(
        entityNotesPinId,
        { entity_type: 'leads', id: '101' },
        '12345',
        new AbortController().signal,
      ),
    ).toThrow(/arguments are invalid/iu);
  });

  it('compiles bodyless pin and unpin requests without retry', () => {
    const pin = compileNotePinActionRequest(
      entityNotesPinId,
      { entity_type: 'leads', id: 101 },
      '12345',
      new AbortController().signal,
    );
    const unpin = compileNotePinActionRequest(
      entityNotesUnpinId,
      { entity_type: 'contacts', id: 202 },
      '12345',
      new AbortController().signal,
    );

    expect(pin).toMatchObject({
      method: 'POST',
      path: '/api/v4/leads/notes/101/pin',
      effect: 'create-or-action',
      headers: { accept: 'application/json' },
    });
    expect(unpin).toMatchObject({
      method: 'POST',
      path: '/api/v4/contacts/notes/202/unpin',
      effect: 'create-or-action',
      headers: { accept: 'application/json' },
    });
    expect(pin.body).toBeUndefined();
    expect(unpin.body).toBeUndefined();
    expect(pin.retryPolicy).toBeUndefined();
    expect(unpin.retryPolicy).toBeUndefined();
  });

  it('extracts one action field and accepts only an empty 204 response', () => {
    const operation = composed.operations[entityNotesPinId];
    if (operation === undefined) throw new Error('pin operation is missing');
    expect(
      extractNotePinActionMutationFieldPaths({ entity_type: 'leads', id: 101 }, operation),
    ).toEqual([NOTE_PIN_ACTION_FIELD_PATH]);
    expect(
      notePinActionMutationFieldExtractors[entityNotesUnpinId]?.(
        { entity_type: 'leads', id: 101 },
        composed.operations[entityNotesUnpinId]!,
      ),
    ).toEqual([NOTE_PIN_ACTION_FIELD_PATH]);
    expect(notePinActionResponseValidators[entityNotesPinId]?.({}).success).toBe(false);

    expect(
      parseNotePinActionResponse(entityNotesUnpinId, transportResponse(undefined, 204)),
    ).toMatchObject({ outcome: 'success' });
    expect(
      parseNotePinActionResponse(entityNotesPinId, transportResponse(undefined, 200)),
    ).toMatchObject({
      outcome: 'error',
      error: {
        code: 'UPSTREAM_FAILURE',
        status: 200,
        details: { reason: 'response-status-invalid' },
      },
    });
    expect(parseNotePinActionResponse(entityNotesPinId, transportResponse({}, 200))).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE', status: 200 },
    });
    expect(parseNotePinActionResponse(entityNotesPinId, transportResponse({}, 204))).toMatchObject({
      outcome: 'error',
      error: {
        code: 'UPSTREAM_FAILURE',
        status: 204,
        details: { reason: 'response-schema-invalid' },
      },
    });
    expect(
      parseNotePinActionResponse(entityNotesPinId, transportResponse({ error: 'bad' }, 400)),
    ).toMatchObject({ outcome: 'error', error: { code: 'VALIDATION_ERROR', status: 400 } });
    expect(
      parseNotePinActionResponse(entityNotesPinId, transportResponse({ error: 'auth' }, 403)),
    ).toMatchObject({ outcome: 'error', error: { code: 'AUTHENTICATION_ERROR', status: 403 } });
    expect(
      parseNotePinActionResponse(entityNotesPinId, transportResponse({ error: 'feature' }, 402)),
    ).toMatchObject({ outcome: 'error', error: { code: 'FEATURE_UNAVAILABLE', status: 402 } });
    expect(
      parseNotePinActionResponse(entityNotesPinId, transportResponse({ error: 'busy' }, 429)),
    ).toMatchObject({ outcome: 'error', error: { code: 'THROTTLED', retryability: 'never' } });
  });

  it('reports a returned invalid response as a dispatched known failure', async () => {
    const handler = createNotePinActionWorkflowHandlers({
      request: () => Promise.resolve(transportResponse(undefined, 200)),
    })[entityNotesPinId];
    if (handler === undefined) throw new Error('pin handler is missing');
    const output = await handler({
      operation: composed.operations[entityNotesPinId]!,
      arguments: { entity_type: 'leads', id: 101 },
      accountId: '12345',
      signal: new AbortController().signal,
      observer: { onDispatch: () => undefined },
    });
    expect(output).toMatchObject({
      dispatched: true,
      result: {
        outcome: 'error',
        error: { code: 'UPSTREAM_FAILURE', status: 200 },
      },
    });
  });

  it('enforces conditional confirmation, action fields, and unknown outcomes before and after dispatch', async () => {
    let dispatches = 0;
    const transport: ExecutorTransport = {
      request: (_request, observer) => {
        dispatches += 1;
        observer?.onDispatch();
        return Promise.reject(new Error('connection lost after dispatch'));
      },
    };
    const actionComposition = composeNotePinActions(generatedRegistry, transport);
    const executor = createOperationExecutor({
      account,
      registry: actionComposition.registry,
      transport,
      customWorkflowHandlers: actionComposition.customWorkflowHandlers,
      mutationFieldExtractors: actionComposition.mutationFieldExtractors,
      now: () => 0,
      createCorrelationId: () => 't13e-policy-correlation',
    });

    const unconfirmed = await executor.execute({
      operationId: entityNotesPinId,
      arguments: { entity_type: 'leads', id: 101 },
    });
    expect(unconfirmed).toMatchObject({
      outcome: 'error',
      error: { code: 'POLICY_DENIED', details: { reason: 'confirmation-required' } },
    });
    expect(dispatches).toBe(0);

    const wrongFieldPolicy = createOperationExecutor({
      account,
      registry: actionComposition.registry,
      transport,
      customWorkflowHandlers: actionComposition.customWorkflowHandlers,
      mutationFieldExtractors: actionComposition.mutationFieldExtractors,
      now: () => 0,
      createCorrelationId: () => 't13e-field-correlation',
    });
    const fieldDenied = await wrongFieldPolicy.execute({
      operationId: entityNotesPinId,
      confirmationProvided: true,
      arguments: { entity_type: 'leads', id: 101 },
    });
    expect(fieldDenied).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
    });
    expect(dispatches).toBe(1);

    const unknown = await executor.execute({
      operationId: entityNotesPinId,
      confirmationProvided: true,
      arguments: { entity_type: 'leads', id: 101 },
    });
    expect(unknown).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
    });
    expect(dispatches).toBe(2);
  });

  it('exposes handlers and field extractors only for the two canonical actions', () => {
    const handlers = createNotePinActionWorkflowHandlers({
      request: () => Promise.reject(new Error('unused')),
    });
    expect(Object.keys(handlers).sort()).toEqual(
      Object.keys(notePinActionOperationDefinitions).sort(),
    );
    expect(Object.keys(notePinActionMutationFieldExtractors).sort()).toEqual(
      Object.keys(notePinActionOperationDefinitions).sort(),
    );
  });
});
