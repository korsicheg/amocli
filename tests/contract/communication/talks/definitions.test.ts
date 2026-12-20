import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import { createOperationExecutor } from '../../../../src/executor/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { normalizeOverlay } from '../../../../src/registry/overlay.js';
import { validateOperationInput } from '../../../../src/registry/build.js';
import {
  talksCloseId,
  talksGetByIdId,
  composeTalks,
  normalizeTalksOverlay,
  talksResponseValidators,
  talksOperationDefinitions,
  talksOverlayProjection,
  talksResponseSchema,
} from '../../../../src/operations/communication/talks/index.js';

const overlay = JSON.parse(
  readFileSync(
    new URL('../../../../specs/overlays/communication/talks/operations.json', import.meta.url),
    'utf8',
  ),
) as unknown;
const composition = composeTalks(generatedRegistry, {
  request: () => Promise.reject(new Error('unused transport')),
});
const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });

const talk = {
  talk_id: 114,
  account_id: 12345,
  chat_id: 'chat-114',
  contact_id: 101,
  created_at: 1_700_000_000,
  updated_at: 1_700_000_001,
  entity_id: 202,
  entity_type: 'leads',
  is_in_work: true,
  is_read: false,
  missed_at: null,
  origin: 'widget',
  rate: 0,
  _embedded: { contacts: [{ id: 101 }], leads: [{ id: 202 }], customers: [] },
  _links: {},
};

describe('talks definitions', () => {
  it('owns exactly the evidenced talk routes and consumes the pinned overlay', () => {
    expect(Object.keys(talksOperationDefinitions)).toEqual([talksGetByIdId, talksCloseId]);
    expect(normalizeTalksOverlay()).toEqual(normalizeOverlay(overlay, 't20b-talks'));
    expect(talksOverlayProjection).toEqual(overlay);
    expect(composition.registry.operations[talksGetByIdId]?.metadata).toMatchObject({
      family: 'talks',
      availability: 'documented',
      implementation: 'custom-workflow',
      verification: 'wire-tested',
      risk: { effect: 'read', externalEffect: 'none', confirmation: 'never' },
    });
    expect(composition.registry.operations[talksCloseId]?.metadata).toMatchObject({
      family: 'talks',
      availability: 'documented',
      implementation: 'custom-workflow',
      verification: 'wire-tested',
      risk: {
        effect: 'create-or-action',
        level: 'high',
        reversible: false,
        blastRadius: 'external',
        externalEffect: 'may-contact-recipient',
        confirmation: 'always',
      },
    });
  });

  it('bounds IDs, close input, talk identity, embedded references, and additive data', () => {
    expect(validateOperationInput(composition.registry, talksGetByIdId, { id: 114 }).success).toBe(
      true,
    );
    expect(validateOperationInput(composition.registry, talksGetByIdId, { id: 0 }).success).toBe(
      false,
    );
    expect(
      validateOperationInput(composition.registry, talksGetByIdId, {
        id: Number.MAX_SAFE_INTEGER + 1,
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, talksCloseId, {
        id: 114,
        body: { force_close: true },
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composition.registry, talksCloseId, {
        id: 114,
        body: {},
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composition.registry, talksCloseId, {
        id: 114,
        body: { unexpected: true },
      }).success,
    ).toBe(false);
    expect(talksResponseValidators[talksGetByIdId]?.(talk).success).toBe(true);
    expect(talksResponseValidators[talksGetByIdId]?.({ ...talk, talk_id: '114' }).success).toBe(
      false,
    );
    expect(
      talksResponseValidators[talksGetByIdId]?.({ ...talk, _embedded: { contacts: [{ id: 0 }] } })
        .success,
    ).toBe(false);
    expect(talksResponseValidators[talksCloseId]?.({ _embedded: {}, _links: {} }).success).toBe(
      true,
    );
    expect(talksResponseSchema).toMatchObject({ type: 'object', maxProperties: 64 });
  });

  it('dispatches close under server-side confirmation classification', async () => {
    let dispatches = 0;
    const executor = createOperationExecutor({
      account,
      registry: composition.registry,
      transport: {
        request: () => {
          dispatches += 1;
          return Promise.reject(new Error('must not dispatch'));
        },
      },
      customWorkflowHandlers: composition.customWorkflowHandlers,
      mutationFieldExtractors: composition.mutationFieldExtractors,
    });
    const result = await executor.execute({
      operationId: talksCloseId,
      confirmationProvided: true,
      arguments: { id: 114, body: {} },
    });
    expect(result).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE', details: { reason: 'transport-failure' } },
    });
    expect(dispatches).toBe(0);
  });
});
