import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createMemoryAuditSink } from '../../../../src/audit/index.js';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import { createOperationExecutor } from '../../../../src/executor/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { validateOperationInput } from '../../../../src/registry/build.js';
import { normalizeOverlay } from '../../../../src/registry/overlay.js';
import { validateRegistry } from '../../../../src/registry/validate.js';
import {
  DEFAULT_LEADS_BATCH_MAX,
  LEADS_BASIC_BATCH_MAX,
  composeLeadBasic,
  composeLeadBasicRegistry,
  createLeadBasicWorkflowHandlers,
  leadBasicOperationDefinitions,
  leadsBasicResponseValidators,
  leadsCreateId,
  leadsUpdateByIdId,
  leadsUpdateId,
} from '../../../../src/operations/leads/basic/index.js';
import { leadBasicOverlayProjection } from '../../../../src/operations/leads/basic/overlay.js';
import type { ExecutorTransport } from '../../../../src/executor/types.js';
import type { BoundedHttpResponse } from '../../../../src/transport/client.js';

type OverlaySchema = {
  readonly type?: string;
  readonly minItems?: number;
  readonly maxItems?: number;
  readonly required?: readonly string[];
  readonly properties?: Readonly<Record<string, unknown>>;
  readonly additionalProperties?: boolean;
  readonly items?: OverlaySchema;
  readonly $defs?: Readonly<Record<string, OverlaySchema>>;
};

type OverlayDocument = {
  readonly operations: Readonly<Record<string, { readonly requestBodySchema: OverlaySchema }>>;
};

const composition = composeLeadBasic(generatedRegistry, {
  request: () => Promise.reject(new Error('unused transport')),
});
const composed = composition.registry;
const mutationFieldExtractors = composition.mutationFieldExtractors;
const overlay = JSON.parse(
  readFileSync(resolve(process.cwd(), 'specs/overlays/leads/basic/operations.json'), 'utf8'),
) as unknown as OverlayDocument;
const normalizedOverlay = normalizeOverlay(overlay, 't11a-leads-basic');

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });

describe('lead basic definitions', () => {
  it('composes exactly the three reviewed mutations', () => {
    expect(Object.keys(leadBasicOperationDefinitions)).toEqual([
      leadsCreateId,
      leadsUpdateId,
      leadsUpdateByIdId,
    ]);
    expect(Object.keys(leadBasicOperationDefinitions)).not.toContain(
      '["amocrm","crm","DELETE","/api/v4/leads"]',
    );
    expect(validateRegistry(composed)).toBeUndefined();
    for (const operationId of Object.keys(leadBasicOperationDefinitions)) {
      expect(composed.operations[operationId]?.metadata.implementation).toBe('custom-workflow');
      expect(composed.operations[operationId]?.metadata.verification).toBe('wire-tested');
    }
  });

  it('keeps the checked-in overlay aligned with runtime request schemas', () => {
    expect(leadBasicOverlayProjection).toEqual(overlay);
    expect(Object.keys(normalizedOverlay.operations).sort()).toEqual(
      Object.keys(leadBasicOperationDefinitions).sort(),
    );
    for (const operationId of Object.keys(leadBasicOperationDefinitions)) {
      expect(normalizedOverlay.operations[operationId]?.requestBodySchema).toBeDefined();
      const operation = composed.operations[operationId];
      const correction = overlay.operations[operationId];
      if (operation === undefined || correction === undefined || operation.request.body === null) {
        throw new Error(`missing schema for ${operationId}`);
      }
      const runtimeSchema = operation.request.body.schema;
      if (typeof runtimeSchema !== 'object' || runtimeSchema === null) {
        throw new Error(`runtime schema is not an object for ${operationId}`);
      }
      const runtimeSchemaObject = runtimeSchema as unknown as OverlaySchema;
      const runtimeItems = runtimeSchemaObject.items ?? runtimeSchemaObject;
      if (
        typeof runtimeItems !== 'object' ||
        runtimeItems === null ||
        typeof runtimeItems.properties !== 'object' ||
        runtimeItems.properties === null
      ) {
        throw new Error(`runtime item schema is incomplete for ${operationId}`);
      }
      const overlaySchema = correction.requestBodySchema;
      const overlayItems = overlaySchema.items ?? overlaySchema;
      expect(overlaySchema.type).toBe(runtimeSchemaObject.type);
      expect(overlaySchema.minItems).toBe(runtimeSchemaObject.minItems);
      expect(overlaySchema.maxItems).toBe(runtimeSchemaObject.maxItems);
      expect(Object.keys(overlayItems.properties ?? {}).sort()).toEqual(
        Object.keys(runtimeItems.properties).sort(),
      );
      expect(overlayItems.required ?? []).toEqual(runtimeItems.required ?? []);
      expect(overlaySchema.additionalProperties).toBe(runtimeSchemaObject.additionalProperties);
      expect(correction.requestBodySchema).toEqual(runtimeSchema);
    }
  });

  it('uses a changed overlay constraint in production composition', () => {
    const changed = JSON.parse(JSON.stringify(leadBasicOverlayProjection)) as {
      operations: Record<string, { requestBodySchema: Record<string, unknown> }>;
    };
    const createSchema = changed.operations[leadsCreateId]?.requestBodySchema;
    if (createSchema === undefined) throw new Error('create overlay operation is missing');
    createSchema['maxItems'] = 1;
    const changedRegistry = composeLeadBasicRegistry(generatedRegistry, changed);
    expect(changedRegistry.operations[leadsCreateId]?.request.body).toMatchObject({
      schema: { maxItems: 1 },
    });
    expect(
      validateOperationInput(changedRegistry, leadsCreateId, {
        body: [{}, {}],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, leadsCreateId, {
        body: [{}, {}],
      }).success,
    ).toBe(true);
  });

  it('keeps root arrays, strict fields, nulls, absence, and the 50-item boundary', () => {
    const createValid = { body: [{ name: 'Acme', custom_fields_values: null }] };
    const createAbsent = { body: [{ name: 'Acme' }] };
    const createWithoutName = { body: [{ custom_fields_values: null }] };
    const createWithZeroActors = {
      body: [{ created_by: 0, updated_by: 0, responsible_user_id: 0 }],
    };
    const updateValid = { body: [{ id: 42, custom_fields_values: null }] };
    expect(validateOperationInput(composed, leadsCreateId, createValid).success).toBe(true);
    expect(validateOperationInput(composed, leadsCreateId, createAbsent).success).toBe(true);
    expect(validateOperationInput(composed, leadsCreateId, createWithoutName).success).toBe(true);
    expect(validateOperationInput(composed, leadsCreateId, createWithZeroActors).success).toBe(
      true,
    );
    expect(
      validateOperationInput(composed, leadsCreateId, {
        body: [{ created_by: -1 }],
      }).success,
    ).toBe(false);
    expect(validateOperationInput(composed, leadsUpdateId, updateValid).success).toBe(true);
    expect(
      validateOperationInput(composed, leadsCreateId, { body: [{ _embedded: { tags: null } }] })
        .success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, leadsCreateId, {
        body: [
          {
            custom_fields_values: [
              {
                field_id: 7,
                values: [
                  { value: 'scalar' },
                  { value: { address: 'structured', metadata: [{ source: 'sdk' }] } },
                  { value: ['array', { value: true }] },
                ],
              },
            ],
          },
        ],
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, leadsCreateId, {
        body: [{ custom_fields_values: [{ field_id: 7, values: [{ value: { unsafe: true } }] }] }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, leadsCreateId, {
        body: [{ custom_fields_values: [{ field_name: 'not-a-request-field', values: [] }] }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, leadsCreateId, {
        body: [
          {
            _embedded: {
              tags: null,
              contacts: [{ id: 7, first_name: 'Ada' }],
              companies: [{ id: 8, name: 'Company' }],
              source: { type: 'widget', external_id: 'source' },
            },
          },
        ],
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, leadsCreateId, {
        body: [{ _embedded: { metadata: { category: 'forms' } } }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, leadsUpdateId, {
        body: [{ id: 7, _embedded: { tags: null } }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, leadsCreateId, { body: { name: 'Acme' } }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, leadsCreateId, { body: [{ name: 'Acme', unknown: true }] })
        .success,
    ).toBe(false);
    expect(validateOperationInput(composed, leadsUpdateId, { body: [{}] }).success).toBe(false);
    expect(validateOperationInput(composed, leadsUpdateId, { body: [{ id: 0 }] }).success).toBe(
      false,
    );
    expect(validateOperationInput(composed, leadsUpdateId, { body: [{ id: '42' }] }).success).toBe(
      false,
    );
    expect(
      validateOperationInput(composed, leadsUpdateByIdId, { id: Number.MAX_SAFE_INTEGER, body: {} })
        .success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, leadsUpdateByIdId, {
        id: Number.MAX_SAFE_INTEGER + 1,
        body: {},
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, leadsCreateId, {
        body: Array.from({ length: LEADS_BASIC_BATCH_MAX }, (_, index) => ({
          name: `Lead ${index}`,
        })),
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, leadsCreateId, {
        body: Array.from({ length: LEADS_BASIC_BATCH_MAX + 1 }, () => ({ name: 'Lead' })),
      }).success,
    ).toBe(false);
    expect(DEFAULT_LEADS_BATCH_MAX).toBe(50);

    const responseValidator = leadsBasicResponseValidators[leadsCreateId];
    expect(responseValidator).toBeDefined();
    expect(
      responseValidator?.({
        _embedded: {
          leads: [
            {
              id: 101,
              request_id: 'r-1',
              name: null,
              custom_fields_values: null,
              created_by: 0,
              updated_by: 0,
              responsible_user_id: 0,
            },
            { id: 102, request_id: 'r-2' },
          ],
        },
        additive_root: true,
      }).success,
    ).toBe(true);
    expect(
      responseValidator?.({ _embedded: { leads: [{ id: '101', request_id: 'r-1' }] } }).success,
    ).toBe(false);
    expect(
      responseValidator?.({
        _embedded: { leads: [{ id: 101, request_id: 'r-1', group_id: 0 }] },
      }).success,
    ).toBe(false);
    expect(
      responseValidator?.({ _embedded: { items: [{ id: 101, request_id: 'r-1' }] } }).success,
    ).toBe(false);
  });

  it('preserves known upstream HTTP errors through the executor after dispatch', async () => {
    const body = new TextEncoder().encode(JSON.stringify({ title: 'invalid', detail: 'bad lead' }));
    const upstreamResponse: BoundedHttpResponse = {
      status: 400,
      statusText: 'Bad Request',
      headers: new Headers({ 'content-type': 'application/problem+json' }),
      url: 'https://example.amocrm.com/api/v4/leads',
      body,
      attempts: 1,
      text: () => new TextDecoder().decode(body),
      json: () => ({ title: 'invalid', detail: 'bad lead' }),
    };
    const upstreamResponses = [400, 401, 409].map((status) => ({
      ...upstreamResponse,
      status,
      statusText: status === 400 ? 'Bad Request' : status === 401 ? 'Unauthorized' : 'Conflict',
    }));
    let responseIndex = 0;
    const transport: ExecutorTransport = {
      request: (_request, observer) => {
        observer?.onDispatch();
        const result = upstreamResponses[responseIndex];
        responseIndex += 1;
        if (result === undefined) throw new Error('upstream response fixture exhausted');
        return Promise.resolve(result);
      },
    };
    const audit = createMemoryAuditSink();
    const executor = createOperationExecutor({
      account,
      registry: composed,
      mutationFieldExtractors,
      transport,
      customWorkflowHandlers: createLeadBasicWorkflowHandlers(transport, undefined, composed),
      audit,
      now: () => 0,
      createCorrelationId: () => 't11a-known-http',
    });
    for (const [status, code] of [
      [400, 'VALIDATION_ERROR'],
      [401, 'AUTHENTICATION_ERROR'],
      [409, 'UPSTREAM_FAILURE'],
    ] as const) {
      const result = await executor.execute({
        operationId: leadsCreateId,
        confirmationProvided: true,
        arguments: { body: [{ custom_fields_values: null }] },
      });
      expect(result).toMatchObject({ outcome: 'error', error: { code } });
      expect(audit.events()[responseIndex - 1]).toMatchObject({
        outcome: 'failed',
        itemCount: 1,
      });
      expect(upstreamResponses[responseIndex - 1]?.status).toBe(status);
    }
    expect(audit.events()).toHaveLength(3);
  });

  it('denies before transport, requires confirmation, and preserves dispatched failure', async () => {
    let dispatches = 0;
    const transport: ExecutorTransport = {
      request: (_request, observer) => {
        dispatches += 1;
        observer?.onDispatch();
        return Promise.reject(new Error('synthetic mutation failure'));
      },
    };
    const customWorkflowHandlers = createLeadBasicWorkflowHandlers(transport);
    const deniedExecutor = createOperationExecutor({
      account,
      registry: composed,
      mutationFieldExtractors,
      transport,
      customWorkflowHandlers,
      now: () => 0,
      createCorrelationId: () => 't11a-policy-deny',
    });
    const denied = await deniedExecutor.execute({
      operationId: leadsCreateId,
      arguments: { body: [{ name: 'Acme' }] },
    });
    expect(denied).toMatchObject({ outcome: 'error', error: { code: 'POLICY_DENIED' } });
    expect(dispatches).toBe(0);

    const executor = createOperationExecutor({
      account,
      registry: composed,
      mutationFieldExtractors,
      transport,
      customWorkflowHandlers,
      now: () => 0,
      createCorrelationId: () => 't11a-policy-confirm',
    });
    const unconfirmed = await executor.execute({
      operationId: leadsCreateId,
      arguments: { body: [{ name: 'Acme' }] },
    });
    expect(unconfirmed).toMatchObject({ outcome: 'error', error: { code: 'POLICY_DENIED' } });
    expect(dispatches).toBe(0);

    const confirmed = await executor.execute({
      operationId: leadsCreateId,
      confirmationProvided: true,
      arguments: { body: [{ name: 'Acme' }] },
    });
    expect(confirmed).toMatchObject({ outcome: 'error', error: { code: 'UNKNOWN_OUTCOME' } });
    expect(dispatches).toBe(1);
  });

  it('records every post-dispatch item and aggregate audit state in the executor', async () => {
    const successBody = new TextEncoder().encode(
      JSON.stringify({ _embedded: { leads: [{ id: 101, request_id: 'r-1' }] } }),
    );
    const successResponse: BoundedHttpResponse = {
      status: 200,
      statusText: 'OK',
      headers: new Headers({ 'content-type': 'application/hal+json' }),
      url: 'https://example.amocrm.com/api/v4/leads',
      body: successBody,
      attempts: 1,
      text: () => new TextDecoder().decode(successBody),
      json: () => ({ _embedded: { leads: [{ id: 101, request_id: 'r-1' }] } }),
    };
    let calls = 0;
    const transport: ExecutorTransport = {
      request: (_request, observer) => {
        calls += 1;
        observer?.onDispatch();
        return calls === 1
          ? Promise.resolve(successResponse)
          : Promise.reject(new Error('connection lost after dispatch'));
      },
    };
    const audit = createMemoryAuditSink();
    const executor = createOperationExecutor({
      account,
      registry: composed,
      mutationFieldExtractors,
      transport,
      customWorkflowHandlers: createLeadBasicWorkflowHandlers(transport, undefined, composed),
      audit,
      now: () => 0,
      createCorrelationId: () => 't11a-dispatch-state',
    });
    const result = await executor.executeBatch({
      operationId: leadsCreateId,
      confirmationProvided: true,
      arguments: [{ body: [{ request_id: 'r-1' }] }, { body: [{ request_id: 'r-2' }] }],
    });
    expect(result.outcome).toBe('partial');
    if (result.outcome === 'partial') {
      expect(result.items[0]).toMatchObject({ index: 0, outcome: 'success' });
      expect(result.items[1]).toMatchObject({
        index: 1,
        outcome: 'unknown-outcome',
        error: { code: 'UNKNOWN_OUTCOME' },
      });
    }
    expect(audit.events()).toHaveLength(1);
    expect(audit.events()[0]).toMatchObject({ outcome: 'dispatched', itemCount: 2 });
  });

  it('preflights every root-array item before dispatch', async () => {
    let dispatches = 0;
    const transport: ExecutorTransport = {
      request: () => {
        dispatches += 1;
        return Promise.reject(new Error('transport must not be called'));
      },
    };
    const audit = createMemoryAuditSink();
    const executor = createOperationExecutor({
      account,
      registry: composed,
      mutationFieldExtractors,
      transport,
      audit,
      now: () => 0,
      createCorrelationId: () => 't11a-preflight',
    });
    const result = await executor.execute({
      operationId: leadsUpdateId,
      confirmationProvided: true,
      arguments: {
        body: [
          { id: 101, name: 'valid' },
          { id: 0, name: 'invalid' },
        ],
      },
    });
    expect(result).toMatchObject({ outcome: 'error', error: { code: 'VALIDATION_ERROR' } });
    expect(dispatches).toBe(0);
    expect(audit.events()).toHaveLength(1);
    expect(audit.events()[0]).toMatchObject({ outcome: 'denied', itemCount: 0 });
  });
});
