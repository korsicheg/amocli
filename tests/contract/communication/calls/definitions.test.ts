import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import { createOperationExecutor } from '../../../../src/executor/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { validateOperationInput } from '../../../../src/registry/build.js';
import { normalizeOverlay } from '../../../../src/registry/overlay.js';
import {
  callsCreateId,
  CALLS_MAX_BATCH_SIZE,
  callsCreateBodySchema,
  callsCreateItemSchema,
  callsOperationDefinitions,
  callsOverlayProjection,
  callsResponseValidators,
  composeCalls,
  normalizeCallsOverlay,
} from '../../../../src/operations/communication/calls/index.js';

const overlay = JSON.parse(
  readFileSync(
    new URL('../../../../specs/overlays/communication/calls/operations.json', import.meta.url),
    'utf8',
  ),
) as unknown;
const composition = composeCalls(generatedRegistry, {
  request: () => Promise.reject(new Error('unused transport')),
});
const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });

const call = {
  direction: 'inbound',
  duration: 148,
  source: 'integration name',
  phone: '+7912312321',
  uniq: 'call-uniq',
  link: 'https://example.test/test.mp3',
  call_responsible: '+79161234567',
  call_result: 'Spoke with the customer',
  call_status: 4,
  responsible_user_id: 101,
  created_by: 102,
  updated_by: 103,
  created_at: 1_700_000_000,
  updated_at: 1_700_000_001,
  request_id: 'call-1',
};

const responseValue = {
  _total_items: 1,
  errors: [],
  _embedded: {
    calls: [
      {
        id: 201,
        entity_id: 101,
        entity_type: 'contacts',
        account_id: 12345,
        request_id: 'call-1',
        _embedded: { entity: { id: 101, _links: {} } },
      },
    ],
  },
};

describe('calls definitions', () => {
  it('owns only Calls_create and consumes the pinned local overlay', () => {
    expect(Object.keys(callsOperationDefinitions)).toEqual([callsCreateId]);
    expect(normalizeCallsOverlay()).toEqual(normalizeOverlay(overlay, 't20d-calls'));
    expect(callsOverlayProjection).toEqual(overlay);
    expect(composition.registry.operations[callsCreateId]?.metadata).toMatchObject({
      family: 'calls',
      availability: 'documented',
      implementation: 'custom-workflow',
      verification: 'wire-tested',
      risk: {
        effect: 'create-or-action',
        level: 'medium',
        reversible: true,
        blastRadius: 'batch-or-account',
        externalEffect: 'internal-crm-change',
        confirmation: 'conditional',
      },
    });
  });

  it('accepts exactly the evidenced fields with bounded batches and values', () => {
    expect(
      validateOperationInput(composition.registry, callsCreateId, { body: [call] }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composition.registry, callsCreateId, {
        body: [{ direction: 'outbound', duration: 0, source: 'dialer', phone: '+1' }],
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composition.registry, callsCreateId, {
        body: [{ ...call, unexpected: true }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, callsCreateId, {
        body: [{ ...call, duration: CALLS_MAX_BATCH_SIZE }],
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composition.registry, callsCreateId, {
        body: Array.from({ length: CALLS_MAX_BATCH_SIZE + 1 }, () => call),
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, callsCreateId, {
        body: [{ ...call, created_at: -1 }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, callsCreateId, {
        body: [{ ...call, call_status: 2_147_483_648 }],
      }).success,
    ).toBe(false);
    expect(callsCreateBodySchema).toMatchObject({ type: 'array', minItems: 1, maxItems: 50 });
    expect(callsCreateItemSchema).toMatchObject({ type: 'object', maxProperties: 15 });
    expect(callsResponseValidators[callsCreateId]?.(responseValue).success).toBe(true);
    expect(
      callsResponseValidators[callsCreateId]?.({ _embedded: { calls: [{ account_id: 0 }] } })
        .success,
    ).toBe(false);
  });

  it('keeps call logging internal and requires server-side confirmation for the mutation', async () => {
    let dispatches = 0;
    const runtimeTransport = {
      request: () => {
        dispatches += 1;
        return Promise.resolve({
          status: 200,
          statusText: 'OK',
          headers: new Headers({ 'content-type': 'application/json' }),
          url: 'https://example.amocrm.ru/api/v4/calls',
          body: new TextEncoder().encode(JSON.stringify(responseValue)),
          attempts: 1,
          text: () => JSON.stringify(responseValue),
          json: () => responseValue,
        });
      },
    };
    const runtimeComposition = composeCalls(generatedRegistry, runtimeTransport);
    const executor = createOperationExecutor({
      account,
      registry: runtimeComposition.registry,
      transport: runtimeTransport,
      customWorkflowHandlers: runtimeComposition.customWorkflowHandlers,
      mutationFieldExtractors: runtimeComposition.mutationFieldExtractors,
    });
    const result = await executor.execute({
      operationId: callsCreateId,
      confirmationProvided: true,
      arguments: { body: [call] },
    });
    expect(result).toMatchObject({ outcome: 'success' });
    expect(dispatches).toBe(1);
  });
});
