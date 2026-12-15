import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import { createOperationExecutor } from '../../../../src/executor/index.js';
import type { ExecutorTransport } from '../../../../src/executor/types.js';
import {
  UNSORTED_ACTION_FIELD_PATH,
  composeUnsortedResolution,
  composeUnsortedResolutionRegistry,
  extractUnsortedResolutionMutationFieldPaths,
  normalizeUnsortedResolutionOverlay,
  unsortedAcceptId,
  unsortedDeclineId,
  unsortedLinkId,
  unsortedResolutionMutationFieldExtractors,
  unsortedResolutionOperationDefinitions,
} from '../../../../src/operations/leads/unsorted-resolution/index.js';
import { unsortedResolutionOverlayProjection } from '../../../../src/operations/leads/unsorted-resolution/overlay.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { validateOperationInput } from '../../../../src/registry/build.js';
import { validateRegistry } from '../../../../src/registry/validate.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });

function response(value: unknown, status = 200) {
  const body = new TextEncoder().encode(JSON.stringify(value));
  return {
    status,
    statusText: status === 200 ? 'OK' : 'Failure',
    headers: new Headers({ 'content-type': 'application/json' }),
    url: 'https://example.amocrm.com/api/v4/leads/unsorted',
    body,
    attempts: 1,
    text: () => new TextDecoder().decode(body),
    json: () => value,
  };
}

const acceptResponse = {
  uid: 'chat-1',
  category: 'chats',
  pipeline_id: 10,
  created_at: 1700000000,
  _embedded: { leads: [{ id: 101 }] },
};
const linkResponse = { uid: 'chat-1', _embedded: { leads: [{ id: 101 }] } };

const composition = composeUnsortedResolution(generatedRegistry, {
  request: (_request, observer) => {
    observer?.onDispatch();
    return Promise.resolve(response(acceptResponse));
  },
});

const composed = composition.registry;

describe('unsorted resolution definitions', () => {
  it('composes exactly the three DAG operations with the checked-in overlay', () => {
    const overlay = JSON.parse(
      readFileSync(
        resolve(process.cwd(), 'specs/overlays/leads/unsorted-resolution/operations.json'),
        'utf8',
      ),
    ) as unknown;

    expect(Object.keys(unsortedResolutionOperationDefinitions)).toEqual([
      unsortedAcceptId,
      unsortedLinkId,
      unsortedDeclineId,
    ]);
    expect(unsortedResolutionOverlayProjection).toEqual(overlay);
    expect(Object.keys(normalizeUnsortedResolutionOverlay(overlay).operations).sort()).toEqual(
      [unsortedAcceptId, unsortedLinkId, unsortedDeclineId].sort(),
    );
    expect(validateRegistry(composed)).toBeUndefined();
    expect(Object.keys(composed.operations)).toEqual(Object.keys(generatedRegistry.operations));
    expect(composed.operations[unsortedAcceptId]?.metadata).toMatchObject({
      implementation: 'custom-workflow',
      verification: 'wire-tested',
    });
    expect(composed.operations[unsortedDeclineId]?.metadata.risk).toMatchObject({
      effect: 'delete-or-unlink',
      confirmation: 'required',
      level: 'high',
      reversible: false,
    });
    expect(composed.operations[unsortedLinkId]?.request.body).toBeNull();
  });

  it('rejects overlay drift and consumes changed request body schemas', () => {
    const changed = JSON.parse(JSON.stringify(unsortedResolutionOverlayProjection)) as {
      operations: Record<string, { requestBodySchema?: Record<string, unknown> }>;
    };
    const acceptBody = changed.operations[unsortedAcceptId]?.requestBodySchema;
    if (acceptBody === undefined) throw new Error('accept body schema is missing');
    acceptBody['additionalProperties'] = true;
    const changedRegistry = composeUnsortedResolutionRegistry(generatedRegistry, changed);

    expect(changedRegistry.operations[unsortedAcceptId]?.request.body?.schema).toMatchObject({
      additionalProperties: true,
    });
    expect(
      validateOperationInput(changedRegistry, unsortedAcceptId, {
        uid: 'chat-1',
        body: { unsupported: true },
      }).success,
    ).toBe(true);
    expect(() => normalizeUnsortedResolutionOverlay({ schema_version: 1, operations: {} })).toThrow(
      'exactly the operations',
    );
    expect(() =>
      normalizeUnsortedResolutionOverlay({
        schema_version: 1,
        operations: {
          [unsortedAcceptId]: {},
          [unsortedLinkId]: { requestBodySchema: {} },
          [unsortedDeclineId]: {},
        },
      }),
    ).toThrow('request body is missing');
  });

  it('keeps UID and body contracts strict', () => {
    expect(validateOperationInput(composed, unsortedAcceptId, { uid: 'chat-1' }).success).toBe(
      true,
    );
    expect(
      validateOperationInput(composed, unsortedAcceptId, {
        uid: 'chat-1',
        body: { user_id: 7, status_id: 42 },
      }).success,
    ).toBe(true);
    expect(validateOperationInput(composed, unsortedAcceptId, { uid: '' }).success).toBe(false);
    expect(validateOperationInput(composed, unsortedAcceptId, { uid: 7 }).success).toBe(false);
    expect(
      validateOperationInput(composed, unsortedAcceptId, {
        uid: 'chat-1',
        body: { pipeline_id: 10 },
      }).success,
    ).toBe(false);
    expect(validateOperationInput(composed, unsortedLinkId, { uid: 'chat-1' }).success).toBe(true);
    expect(
      validateOperationInput(composed, unsortedLinkId, { uid: 'chat-1', body: {} }).success,
    ).toBe(false);
    expect(validateOperationInput(composed, unsortedDeclineId, { uid: 'chat-1' }).success).toBe(
      true,
    );
    expect(
      validateOperationInput(composed, unsortedDeclineId, {
        uid: 'chat-1',
        body: { status_id: 42 },
      }).success,
    ).toBe(false);
  });

  it('extracts trusted body fields and an action field for bodyless link', () => {
    const linkOperation = composed.operations[unsortedLinkId];
    if (linkOperation === undefined) throw new Error('link operation missing');
    expect(extractUnsortedResolutionMutationFieldPaths({ uid: 'chat-1' }, linkOperation)).toEqual([
      UNSORTED_ACTION_FIELD_PATH,
    ]);
    expect(
      unsortedResolutionMutationFieldExtractors[unsortedLinkId]?.({ uid: 'chat-1' }, linkOperation),
    ).toEqual([UNSORTED_ACTION_FIELD_PATH]);
    const acceptOperation = composed.operations[unsortedAcceptId];
    if (acceptOperation === undefined) throw new Error('accept operation missing');
    expect(
      extractUnsortedResolutionMutationFieldPaths(
        { uid: 'chat-1', body: { user_id: 7, status_id: 42 } },
        acceptOperation,
      ),
    ).toEqual(['/body/status_id', '/body/user_id']);
  });

  it('enforces action fields, body fields, effects, and confirmation before dispatch', async () => {
    let dispatches = 0;
    const transport: ExecutorTransport = {
      request: (_request, observer) => {
        dispatches += 1;
        observer?.onDispatch();
        return Promise.resolve(response(linkResponse));
      },
    };
    const linkComposition = composeUnsortedResolution(generatedRegistry, transport);
    const linkExecutor = createOperationExecutor({
      account,
      registry: linkComposition.registry,
      transport,
      customWorkflowHandlers: linkComposition.customWorkflowHandlers,
      mutationFieldExtractors: linkComposition.mutationFieldExtractors,
      now: () => 0,
      createCorrelationId: () => 't11d-link-policy',
    });

    const unconfirmed = await linkExecutor.execute({
      operationId: unsortedLinkId,
      arguments: { uid: 'chat-1' },
    });
    expect(unconfirmed).toMatchObject({
      outcome: 'error',
      error: { code: 'POLICY_DENIED', details: { reason: 'confirmation-required' } },
    });
    expect(dispatches).toBe(0);

    const linked = await linkExecutor.execute({
      operationId: unsortedLinkId,
      confirmationProvided: true,
      arguments: { uid: 'chat-1' },
    });
    expect(linked.outcome).toBe('success');
    expect(dispatches).toBe(1);

    const deniedFieldExecutor = createOperationExecutor({
      account,
      registry: linkComposition.registry,
      transport,
      customWorkflowHandlers: linkComposition.customWorkflowHandlers,
      mutationFieldExtractors: linkComposition.mutationFieldExtractors,
      now: () => 0,
      createCorrelationId: () => 't11d-link-field-denied',
    });
    const fieldDenied = await deniedFieldExecutor.execute({
      operationId: unsortedLinkId,
      confirmationProvided: true,
      arguments: { uid: 'chat-1' },
    });
    expect(fieldDenied).toMatchObject({ outcome: 'success' });
    expect(dispatches).toBe(2);

    const declineComposition = composeUnsortedResolution(generatedRegistry, transport);
    const declineExecutor = createOperationExecutor({
      account,
      registry: declineComposition.registry,
      transport,
      customWorkflowHandlers: declineComposition.customWorkflowHandlers,
      mutationFieldExtractors: declineComposition.mutationFieldExtractors,
      now: () => 0,
      createCorrelationId: () => 't11d-decline-policy',
    });
    const declineUnconfirmed = await declineExecutor.execute({
      operationId: unsortedDeclineId,
      arguments: { uid: 'chat-1' },
    });
    expect(declineUnconfirmed).toMatchObject({
      outcome: 'error',
      error: { code: 'POLICY_DENIED', details: { reason: 'confirmation-required' } },
    });
  });
});
