import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import { createMemoryAuditSink } from '../../../../src/audit/index.js';
import { createOperationExecutor } from '../../../../src/executor/index.js';
import type { ExecutorTransport } from '../../../../src/executor/types.js';
import {
  compileUnsortedIntakeRequest,
  composeUnsortedIntake,
  composeUnsortedIntakeRegistry,
  normalizeUnsortedIntakeOverlay,
  unsortedAddId,
  unsortedCreateFormsId,
  unsortedGetId,
  unsortedIntakeOperationDefinitions,
  unsortedIntakeResponseValidators,
  unsortedMutationFieldExtractors,
  unsortedOperationIds,
  unsortedSummaryId,
} from '../../../../src/operations/leads/unsorted-intake/index.js';
import { unsortedIntakeOverlayProjection } from '../../../../src/operations/leads/unsorted-intake/overlay.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { validateOperationInput } from '../../../../src/registry/build.js';
import { validateRegistry } from '../../../../src/registry/validate.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });

function response(status: number) {
  const body = new TextEncoder().encode(JSON.stringify({ title: 'failure' }));
  return {
    status,
    statusText: 'failure',
    headers: new Headers({ 'content-type': 'application/problem+json' }),
    url: 'https://example.amocrm.com/api/v4/leads/unsorted',
    body,
    attempts: 1,
    text: () => new TextDecoder().decode(body),
    json: () => ({ title: 'failure' }),
  };
}

function emptyResponse(status = 204) {
  const body = new Uint8Array();
  return {
    status,
    statusText: 'No Content',
    headers: new Headers(),
    url: 'https://example.amocrm.com/api/v4/leads/unsorted/forms',
    body,
    attempts: 1,
    text: () => '',
    json: () => undefined,
  };
}

const formMetadata = {
  form_id: 'form-1',
  form_name: 'Signup',
  form_page: 'https://example.test/form',
  form_sent_at: 1700000000,
};
const sipMetadata = {
  phone: '+15550100',
  called_at: 1700000000,
  duration: 30,
  link: null,
  service_code: null,
  uniq: 'call-1',
};

const formItem = {
  source_uid: 'source-1',
  source_name: 'Website',
  metadata: formMetadata,
};

const sipItem = {
  source_uid: 'source-1',
  source_name: 'Telephone',
  metadata: sipMetadata,
};

const composition = composeUnsortedIntake(generatedRegistry, {
  request: () => Promise.reject(new Error('unused transport')),
});
const composed = composition.registry;

describe('unsorted intake definitions', () => {
  it('composes exactly the four owned operation paths', () => {
    expect(Object.keys(unsortedIntakeOperationDefinitions)).toEqual([
      unsortedGetId,
      unsortedSummaryId,
      unsortedAddId,
      unsortedCreateFormsId,
    ]);
    expect(unsortedOperationIds).toMatchObject({
      Unsorted_get: unsortedGetId,
      Unsorted_summary: unsortedSummaryId,
      Unsorted_add: unsortedAddId,
      UnsortedLeads_createForms: unsortedCreateFormsId,
    });
    expect(validateRegistry(composed)).toBeUndefined();
    for (const operationId of Object.keys(unsortedIntakeOperationDefinitions)) {
      expect(composed.operations[operationId]?.metadata).toMatchObject({
        implementation: 'custom-workflow',
        verification: 'wire-tested',
      });
    }
    expect(Object.keys(composed.operations)).toContain(unsortedGetId);
    expect(Object.keys(composed.operations)).toContain(unsortedSummaryId);
  });

  it('consumes the checked-in overlay and rejects missing or extra corrections', () => {
    const overlay = JSON.parse(
      readFileSync(
        resolve(process.cwd(), 'specs/overlays/leads/unsorted-intake/operations.json'),
        'utf8',
      ),
    ) as unknown;
    expect(unsortedIntakeOverlayProjection).toEqual(overlay);
    expect(Object.keys(normalizeUnsortedIntakeOverlay(overlay).operations).sort()).toEqual(
      Object.keys(unsortedIntakeOperationDefinitions).sort(),
    );
    const changed = JSON.parse(JSON.stringify(unsortedIntakeOverlayProjection)) as {
      operations: Record<string, { requestBodySchema?: Record<string, unknown> }>;
    };
    const bodySchema = changed.operations[unsortedCreateFormsId]?.requestBodySchema;
    if (bodySchema === undefined) throw new Error('forms overlay body is missing');
    bodySchema['maxItems'] = 1;
    const changedRegistry = composeUnsortedIntakeRegistry(generatedRegistry, changed);
    expect(
      validateOperationInput(changedRegistry, unsortedCreateFormsId, {
        body: [formItem, formItem],
      }).success,
    ).toBe(false);
    expect(() => normalizeUnsortedIntakeOverlay({ schema_version: 1, operations: {} })).toThrow(
      'exactly the operations',
    );
  });

  it('enforces exact filters, pagination, categories, and rooted write arrays', () => {
    expect(
      validateOperationInput(composed, unsortedGetId, {
        filter: {
          uid: ['uid-1', 'uid-2'],
          category: ['forms', 'sip', 'chats', 'mail'],
          pipeline_id: 42,
        },
        limit: 250,
        order: { created_at: 'desc' },
        page: 2,
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, unsortedSummaryId, {
        filter: { created_at: { from: 100, to: 200 }, pipeline_id: 42 },
      }).success,
    ).toBe(true);
    expect(validateOperationInput(composed, unsortedGetId, { limit: 251 }).success).toBe(false);
    expect(validateOperationInput(composed, unsortedGetId, { page: 0 }).success).toBe(false);
    expect(
      validateOperationInput(composed, unsortedGetId, { filter: { category: ['other'] } }).success,
    ).toBe(false);
    expect(() =>
      compileUnsortedIntakeRequest(
        unsortedSummaryId,
        { filter: { created_at: { from: 200, to: 100 } } },
        account.identity.accountId,
        new AbortController().signal,
      ),
    ).toThrow('range is reversed');
    expect(
      validateOperationInput(composed, unsortedAddId, { category: 'chats', body: [sipItem] })
        .success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, unsortedAddId, { category: 'sip', body: [sipItem] }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, unsortedCreateFormsId, { body: [formItem] }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, unsortedCreateFormsId, {
        body: [
          {
            ...formItem,
            metadata: { ...formMetadata, category: 'forms' },
          },
        ],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, unsortedCreateFormsId, {
        body: Array.from({ length: 51 }, () => formItem),
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, unsortedAddId, {
        category: 'forms',
        body: [
          {
            ...formItem,
            metadata: { ...formMetadata, unsafe: true },
          },
        ],
      }).success,
    ).toBe(false);
  });

  it('uses discriminated response categories and bounded summary/write projections', () => {
    const listValidator = unsortedIntakeResponseValidators[unsortedGetId];
    expect(listValidator).toBeDefined();
    const list = {
      _page: 2,
      _total_items: 4,
      _embedded: {
        unsorted: [
          { uid: 'sip-1', category: 'sip', metadata: { phone: '+1' } },
          { uid: 'forms-1', category: 'forms', metadata: { form_id: 'f' } },
          { uid: 'chat-1', category: 'chats', metadata: { service: 'chat' } },
          { uid: 'mail-1', category: 'mail', metadata: { subject: 'Hello' } },
        ],
      },
    };
    expect(listValidator?.(list).success).toBe(true);
    expect(
      listValidator?.({ _embedded: { unsorted: [{ uid: 'bad', category: 'unknown' }] } }).success,
    ).toBe(false);
    expect(
      unsortedIntakeResponseValidators[unsortedSummaryId]?.({
        total: 4,
        accepted: 1,
        declined: 2,
        average_sort_time: 3,
        categories: { sip: 1, forms: 3 },
      }).success,
    ).toBe(true);
    expect(
      unsortedIntakeResponseValidators[unsortedCreateFormsId]?.({
        _embedded: { unsorted: [{ request_id: 'r-1', uid: 'u-1' }] },
      }).success,
    ).toBe(true);
    expect(
      unsortedIntakeResponseValidators[unsortedCreateFormsId]?.({
        _embedded: { unsorted: [{ uid: 'u-1' }] },
      }).success,
    ).toBe(false);
  });

  it('requires mutation extractors and blocks policy failures before transport', async () => {
    expect(unsortedMutationFieldExtractors[unsortedAddId]).toBeDefined();
    expect(unsortedMutationFieldExtractors[unsortedCreateFormsId]).toBeDefined();
    let dispatches = 0;
    const transport: ExecutorTransport = {
      request: (_request, observer) => {
        dispatches += 1;
        observer?.onDispatch();
        return Promise.resolve(response(400));
      },
    };
    const executor = createOperationExecutor({
      account,
      registry: composition.registry,
      transport,
      customWorkflowHandlers: composition.customWorkflowHandlers,
      mutationFieldExtractors: composition.mutationFieldExtractors,
      now: () => 0,
      createCorrelationId: () => 't11c-policy-denied',
    });
    const denied = await executor.execute({
      operationId: unsortedAddId,
      arguments: { category: 'sip', body: [sipItem] },
    });
    expect(denied).toMatchObject({ outcome: 'error', error: { code: 'POLICY_DENIED' } });
    expect(dispatches).toBe(0);

    const allowedExecutor = createOperationExecutor({
      account,
      registry: composition.registry,
      transport,
      customWorkflowHandlers: composition.customWorkflowHandlers,
      mutationFieldExtractors: composition.mutationFieldExtractors,
      now: () => 0,
      createCorrelationId: () => 't11c-confirmation',
    });
    const unconfirmed = await allowedExecutor.execute({
      operationId: unsortedAddId,
      arguments: { category: 'sip', body: [sipItem] },
    });
    expect(unconfirmed).toMatchObject({ outcome: 'error', error: { code: 'POLICY_DENIED' } });
    expect(dispatches).toBe(0);
  });

  it('does not turn empty mutation responses into success and audits ambiguity', async () => {
    const emptyAudit = createMemoryAuditSink();
    let emptyDispatches = 0;
    const emptyTransport: ExecutorTransport = {
      request: (_request, observer) => {
        emptyDispatches += 1;
        observer?.onDispatch();
        return Promise.resolve(emptyResponse());
      },
    };
    const emptyComposition = composeUnsortedIntake(generatedRegistry, emptyTransport);
    const emptyExecutor = createOperationExecutor({
      account,
      registry: emptyComposition.registry,
      transport: emptyTransport,
      customWorkflowHandlers: emptyComposition.customWorkflowHandlers,
      mutationFieldExtractors: emptyComposition.mutationFieldExtractors,
      audit: emptyAudit,
      now: () => 0,
      createCorrelationId: () => 't11c-empty-response',
    });
    const emptyResult = await emptyExecutor.execute({
      operationId: unsortedCreateFormsId,
      confirmationProvided: true,
      arguments: { body: [formItem] },
    });
    expect(emptyResult).toMatchObject({
      outcome: 'error',
      error: {
        code: 'UNKNOWN_OUTCOME',
        retryability: 'after-reconciliation',
        status: 204,
        details: { reason: 'empty-mutation-response' },
      },
    });
    expect(emptyDispatches).toBe(1);
    expect(emptyAudit.events()).toHaveLength(1);
    expect(emptyAudit.events()[0]).toMatchObject({
      outcome: 'dispatched',
      errorCode: 'UNKNOWN_OUTCOME',
      itemCount: 1,
    });

    const timeoutAudit = createMemoryAuditSink();
    let timeoutDispatches = 0;
    const timeoutTransport: ExecutorTransport = {
      request: (_request, observer) => {
        timeoutDispatches += 1;
        observer?.onDispatch();
        return Promise.resolve(response(408));
      },
    };
    const timeoutComposition = composeUnsortedIntake(generatedRegistry, timeoutTransport);
    const timeoutExecutor = createOperationExecutor({
      account,
      registry: timeoutComposition.registry,
      transport: timeoutTransport,
      customWorkflowHandlers: timeoutComposition.customWorkflowHandlers,
      mutationFieldExtractors: timeoutComposition.mutationFieldExtractors,
      audit: timeoutAudit,
      now: () => 0,
      createCorrelationId: () => 't11c-upstream-timeout',
    });
    const timeoutResult = await timeoutExecutor.execute({
      operationId: unsortedAddId,
      confirmationProvided: true,
      arguments: { category: 'sip', body: [sipItem] },
    });
    expect(timeoutResult).toMatchObject({
      outcome: 'error',
      error: { code: 'TIMEOUT', retryability: 'after-reconciliation', status: 408 },
    });
    expect(timeoutDispatches).toBe(1);
    expect(timeoutAudit.events()).toHaveLength(1);
    expect(timeoutAudit.events()[0]).toMatchObject({
      outcome: 'failed',
      errorCode: 'TIMEOUT',
      itemCount: 1,
    });

    const unknownAudit = createMemoryAuditSink();
    const unknownTransport: ExecutorTransport = {
      request: (_request, observer) => {
        observer?.onDispatch();
        return Promise.reject(new Error('connection lost after dispatch'));
      },
    };
    const unknownComposition = composeUnsortedIntake(generatedRegistry, unknownTransport);
    const unknownExecutor = createOperationExecutor({
      account,
      registry: unknownComposition.registry,
      transport: unknownTransport,
      customWorkflowHandlers: unknownComposition.customWorkflowHandlers,
      mutationFieldExtractors: unknownComposition.mutationFieldExtractors,
      audit: unknownAudit,
      now: () => 0,
      createCorrelationId: () => 't11c-dispatch-unknown',
    });
    const unknownResult = await unknownExecutor.execute({
      operationId: unsortedCreateFormsId,
      confirmationProvided: true,
      arguments: { body: [formItem] },
    });
    expect(unknownResult).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
    });
    expect(unknownAudit.events()[0]).toMatchObject({
      outcome: 'dispatched',
      errorCode: 'UNKNOWN_OUTCOME',
      itemCount: 1,
    });
  });
});
