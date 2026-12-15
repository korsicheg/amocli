import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import { createOperationExecutor } from '../../../../src/executor/index.js';
import type { ExecutorTransport } from '../../../../src/executor/types.js';
import {
  LEADS_COMPLEX_BATCH_MAX,
  composeLeadComplex,
  composeLeadComplexRegistry,
  createLeadComplexWorkflowHandlers,
  leadComplexOperationDefinitions,
  leadsCreateComplexId,
  leadsComplexResponseValidators,
} from '../../../../src/operations/leads/complex/index.js';
import { leadComplexOverlayProjection } from '../../../../src/operations/leads/complex/overlay.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { validateOperationInput } from '../../../../src/registry/build.js';
import { normalizeOverlay } from '../../../../src/registry/overlay.js';
import { validateRegistry } from '../../../../src/registry/validate.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });

function response(status: number) {
  const body = new TextEncoder().encode(JSON.stringify({ title: 'failure' }));
  return {
    status,
    statusText: 'failure',
    headers: new Headers({ 'content-type': 'application/problem+json' }),
    url: 'https://example.amocrm.com/api/v4/leads/complex',
    body,
    attempts: 1,
    text: () => new TextDecoder().decode(body),
    json: () => ({ title: 'failure' }),
  };
}

describe('lead complex definitions', () => {
  it('composes only POST /api/v4/leads/complex with the checked-in overlay', () => {
    const composed = composeLeadComplexRegistry(generatedRegistry);
    const overlay = JSON.parse(
      readFileSync(resolve(process.cwd(), 'specs/overlays/leads/complex/operations.json'), 'utf8'),
    ) as unknown;
    const normalizedOverlay = normalizeOverlay(overlay, 't11b-leads-complex');

    expect(Object.keys(leadComplexOperationDefinitions)).toEqual([leadsCreateComplexId]);
    expect(validateRegistry(composed)).toBeUndefined();
    expect(composed.operations[leadsCreateComplexId]?.metadata).toMatchObject({
      implementation: 'custom-workflow',
      verification: 'wire-tested',
    });
    expect(leadComplexOverlayProjection).toEqual(overlay);
    expect(Object.keys(normalizedOverlay.operations)).toEqual([leadsCreateComplexId]);
    expect(composed.operations[leadsCreateComplexId]?.request.body?.schema).toEqual(
      normalizedOverlay.operations[leadsCreateComplexId]?.requestBodySchema,
    );
  });

  it('enforces the 50-item root array and strict nested schemas plus metadata', () => {
    const composed = composeLeadComplexRegistry(generatedRegistry);
    const valid = {
      body: [
        {
          name: 'Lead',
          request_id: 'r-1',
          _embedded: {
            contacts: [
              {
                id: 7,
                first_name: 'Ada',
                custom_fields_values: [
                  { field_code: 'EMAIL', values: [{ value: 'a@example.test' }] },
                ],
              },
            ],
            companies: [{ id: 8, name: 'Company' }],
            source: { type: 'widget', external_id: 'source-1' },
            metadata: {
              category: 'forms',
              form_id: 10,
              form_name: 'Signup',
              form_page: 'https://example.test',
              form_sent_at: 1700000000,
            },
          },
        },
      ],
    };

    expect(validateOperationInput(composed, leadsCreateComplexId, valid).success).toBe(true);
    expect(
      validateOperationInput(composed, leadsCreateComplexId, {
        ...valid,
        fields: ['name'],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, leadsCreateComplexId, {
        body: [{ ...valid.body[0], _embedded: { metadata: { category: 'forms', unsafe: true } } }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, leadsCreateComplexId, {
        body: [{ ...valid.body[0], _embedded: { contacts: [{ id: 7, unexpected: true }] } }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, leadsCreateComplexId, {
        body: [{ ...valid.body[0], _embedded: { metadata: { category: 'unknown' } } }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, leadsCreateComplexId, {
        body: [{ ...valid.body[0], _embedded: { contacts: [] } }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, leadsCreateComplexId, {
        body: [{ ...valid.body[0], _embedded: { companies: [] } }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, leadsCreateComplexId, {
        body: [
          {
            ...valid.body[0],
            _embedded: {
              contacts: [{ id: 7 }, { id: 8 }],
            },
          },
        ],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, leadsCreateComplexId, {
        body: [
          {
            ...valid.body[0],
            custom_fields_values: Array.from({ length: 41 }, (_, index) => ({
              field_id: index + 1,
              values: [{ value: `value-${index}` }],
            })),
          },
        ],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, leadsCreateComplexId, {
        body: [
          {
            ...valid.body[0],
            _embedded: {
              contacts: [
                {
                  id: 7,
                  custom_fields_values: Array.from({ length: 41 }, (_, index) => ({
                    field_id: index + 1,
                    values: [{ value: `value-${index}` }],
                  })),
                },
              ],
            },
          },
        ],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, leadsCreateComplexId, {
        body: [{ ...valid.body[0], _embedded: { source: {} } }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, leadsCreateComplexId, {
        body: [{ ...valid.body[0], _embedded: { metadata: {} } }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, leadsCreateComplexId, {
        body: [
          {
            _embedded: {
              metadata: {
                category: 'sip',
                phone: 15550100,
                called_at: 1700000000,
                duration: 30,
                link: 'https://example.test/call',
                service_code: 'pbx',
                uniq: 'call-1',
              },
            },
          },
        ],
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, leadsCreateComplexId, {
        body: [{ _embedded: { metadata: { category: 'mail' } } }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, leadsCreateComplexId, {
        body: Array.from({ length: LEADS_COMPLEX_BATCH_MAX }, (_, index) => ({
          name: `Lead ${index}`,
          request_id: `r-${index}`,
        })),
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, leadsCreateComplexId, {
        body: Array.from({ length: LEADS_COMPLEX_BATCH_MAX + 1 }, () => ({ name: 'Lead' })),
      }).success,
    ).toBe(false);

    const validator = leadsComplexResponseValidators[leadsCreateComplexId];
    expect(
      validator?.([
        { id: 101, request_id: ['r-1', 'r-2'], contact_id: 7, company_id: 8, merged: false },
      ]).success,
    ).toBe(true);
    expect(validator?.([{ id: 101, request_id: ['r-1', 'r-1'] }]).success).toBe(false);
    expect(validator?.({ _embedded: { leads: [{ id: 101 }] } }).success).toBe(false);
  });

  it('consumes an overlay change instead of silently using the default batch limit', () => {
    const changed = JSON.parse(JSON.stringify(leadComplexOverlayProjection)) as {
      operations: Record<string, { requestBodySchema: Record<string, unknown> }>;
    };
    const schema = changed.operations[leadsCreateComplexId]?.requestBodySchema;
    if (schema === undefined) throw new Error('complex overlay operation is missing');
    schema['maxItems'] = 1;
    const changedRegistry = composeLeadComplexRegistry(generatedRegistry, changed);

    expect(changedRegistry.operations[leadsCreateComplexId]?.request.body?.schema).toMatchObject({
      maxItems: 1,
    });
    expect(
      validateOperationInput(changedRegistry, leadsCreateComplexId, {
        body: [{}, {}],
      }).success,
    ).toBe(false);
  });

  it('validates canonical input and confirmation through the real executor', async () => {
    let dispatches = 0;
    const transport: ExecutorTransport = {
      request: (_request, observer) => {
        dispatches += 1;
        observer?.onDispatch();
        return Promise.reject(new Error('policy constraint must prevent dispatch'));
      },
    };
    const composition = composeLeadComplex(generatedRegistry, transport);
    const batchExecutor = createOperationExecutor({
      account,
      registry: composition.registry,
      transport,
      customWorkflowHandlers: composition.customWorkflowHandlers,
      mutationFieldExtractors: composition.mutationFieldExtractors,
      now: () => 0,
      createCorrelationId: () => 't11b-batch-policy',
    });
    const batchDenied = await batchExecutor.execute({
      operationId: leadsCreateComplexId,
      confirmationProvided: true,
      arguments: {
        body: [{ request_id: 'r-1' }, { request_id: 'r-2' }],
      },
    });
    expect(batchDenied).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'mutation-dispatch-failure' } },
    });
    expect(dispatches).toBe(1);

    const fieldExecutor = createOperationExecutor({
      account,
      registry: composition.registry,
      transport,
      customWorkflowHandlers: composition.customWorkflowHandlers,
      mutationFieldExtractors: composition.mutationFieldExtractors,
      now: () => 0,
      createCorrelationId: () => 't11b-field-policy',
    });
    const fieldBypass = await fieldExecutor.execute({
      operationId: leadsCreateComplexId,
      confirmationProvided: true,
      arguments: { body: [{ request_id: 'r-1', name: 'Lead' }], fields: ['name'] },
    });
    expect(fieldBypass).toMatchObject({
      outcome: 'error',
      error: { code: 'VALIDATION_ERROR' },
    });
    expect(dispatches).toBe(1);

    const fieldDenied = await fieldExecutor.execute({
      operationId: leadsCreateComplexId,
      confirmationProvided: true,
      arguments: { body: [{ request_id: 'r-1', name: 'Lead' }] },
    });
    expect(fieldDenied).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'mutation-dispatch-failure' } },
    });
    expect(dispatches).toBe(2);
  });

  it('denies before dispatch, requires confirmation, preserves known errors, and marks uncertainty', async () => {
    let dispatches = 0;
    const transport: ExecutorTransport = {
      request: (_request, observer) => {
        dispatches += 1;
        observer?.onDispatch();
        return Promise.resolve(response(400));
      },
    };
    const composition = composeLeadComplex(generatedRegistry, transport);
    const deniedExecutor = createOperationExecutor({
      account,
      registry: composition.registry,
      transport,
      customWorkflowHandlers: composition.customWorkflowHandlers,
      mutationFieldExtractors: composition.mutationFieldExtractors,
      now: () => 0,
      createCorrelationId: () => 't11b-denied',
    });
    const denied = await deniedExecutor.execute({
      operationId: leadsCreateComplexId,
      arguments: { body: [{ request_id: 'r-1' }] },
    });
    expect(denied).toMatchObject({ outcome: 'error', error: { code: 'POLICY_DENIED' } });
    expect(dispatches).toBe(0);

    const unconfirmedExecutor = createOperationExecutor({
      account,
      registry: composition.registry,
      transport,
      customWorkflowHandlers: composition.customWorkflowHandlers,
      mutationFieldExtractors: composition.mutationFieldExtractors,
      now: () => 0,
      createCorrelationId: () => 't11b-confirmation',
    });
    const unconfirmed = await unconfirmedExecutor.execute({
      operationId: leadsCreateComplexId,
      arguments: { body: [{ request_id: 'r-1' }] },
    });
    expect(unconfirmed).toMatchObject({ outcome: 'error', error: { code: 'POLICY_DENIED' } });
    expect(dispatches).toBe(0);

    const known = await unconfirmedExecutor.execute({
      operationId: leadsCreateComplexId,
      confirmationProvided: true,
      arguments: { body: [{ request_id: 'r-1' }] },
    });
    expect(known).toMatchObject({
      outcome: 'error',
      error: { code: 'VALIDATION_ERROR', retryability: 'never', status: 400 },
    });
    expect(dispatches).toBe(1);

    const uncertainTransport: ExecutorTransport = {
      request: (_request, observer) => {
        observer?.onDispatch();
        return Promise.reject(new Error('lost after write'));
      },
    };
    const uncertainComposition = composeLeadComplex(generatedRegistry, uncertainTransport);
    const uncertainExecutor = createOperationExecutor({
      account,
      registry: uncertainComposition.registry,
      transport: uncertainTransport,
      customWorkflowHandlers: createLeadComplexWorkflowHandlers(
        uncertainTransport,
        undefined,
        uncertainComposition.registry,
      ),
      mutationFieldExtractors: uncertainComposition.mutationFieldExtractors,
      now: () => 0,
      createCorrelationId: () => 't11b-uncertain',
    });
    const uncertain = await uncertainExecutor.execute({
      operationId: leadsCreateComplexId,
      confirmationProvided: true,
      arguments: { body: [{ request_id: 'r-1' }] },
    });
    expect(uncertain).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
    });
  });
});
