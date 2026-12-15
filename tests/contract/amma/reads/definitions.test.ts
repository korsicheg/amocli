import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { operationIdentityFromId } from '../../../../src/contracts/operation.js';
import { validateOperationInput } from '../../../../src/registry/build.js';
import { normalizeOverlay } from '../../../../src/registry/overlay.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import {
  ammaAgentDetailResponseSchema,
  ammaAgentMcpResponseSchema,
  ammaAgentUuidSchema,
  ammaAgentsLimitSchema,
  ammaAgentsListResponseSchema,
  ammaAgentsPageSchema,
  ammaAgentsReadOperationDefinitions,
  ammaAgentsReadOperationIds,
  ammaAgentsReadOverlayProjection,
  ammaAgentsReadResponseValidators,
  composeAmmaAgentsRead,
  normalizeAmmaAgentsReadOverlay,
} from '../../../../src/operations/amma/reads/index.js';

const list = ammaAgentsReadOperationIds.AmmaAgents_list;
const get = ammaAgentsReadOperationIds.AmmaAgents_getById;
const composition = composeAmmaAgentsRead(generatedRegistry, {
  request: () => Promise.reject(new Error('unused transport')),
});
const overlay = JSON.parse(
  readFileSync(
    new URL('../../../../specs/overlays/amma/reads/operations.json', import.meta.url),
    'utf8',
  ),
) as unknown;
const snapshot = readFileSync(
  new URL('../../../../specs/overlays/amma/reads/official-source-snapshot.json', import.meta.url),
);
const snapshotSha256 = createHash('sha256').update(snapshot).digest('hex');

const agentId = 'b1f2c3d4-0000-4a5b-8c9d-000000000001';
const clientUuid = 'a0c11111-2222-4333-8444-555566667777';

function listAgent(overrides: Record<string, unknown> = {}) {
  return {
    id: agentId,
    name: 'Booking assistant',
    description: 'Checks appointments',
    avatar: 'https://drive-b.amocrm.ru/avatar.png',
    model_size: 'M',
    mcp: {
      url: 'https://mcp.example.test/booking',
      transport: 'streamable-http',
      has_headers: true,
    },
    is_active: true,
    client_uuid: clientUuid,
    created_at: 1_753_305_600,
    updated_at: 1_753_305_600,
    _links: { self: { href: 'https://example.amocrm.ru/api/v4/amma/agents/' + agentId } },
    ...overrides,
  };
}

function detailAgent(overrides: Record<string, unknown> = {}) {
  return {
    ...listAgent(),
    system_prompt: 'You are a booking assistant.',
    ai_instructions: 'Use for booking questions.',
    created_by: 123456,
    ...overrides,
  };
}

describe('Amma agent read definitions', () => {
  it('owns exactly the two official GET routes and preserves the account CRM binding', () => {
    expect(Object.keys(ammaAgentsReadOperationDefinitions)).toEqual([list, get]);
    expect(
      Object.values(ammaAgentsReadOperationDefinitions).map((definition) =>
        operationIdentityFromId(definition.id),
      ),
    ).toEqual([
      { product: 'amocrm', service: 'amma', method: 'GET', path: '/api/v4/amma/agents' },
      {
        product: 'amocrm',
        service: 'amma',
        method: 'GET',
        path: '/api/v4/amma/agents/{id}',
      },
    ]);
    expect(normalizeAmmaAgentsReadOverlay()).toEqual(
      normalizeOverlay(overlay, 't23a-amma-agent-reads'),
    );
    expect(ammaAgentsReadOverlayProjection).toEqual(overlay);
    expect(ammaAgentsReadOverlayProjection.source_metadata.source_snapshot.sha256).toBe(
      snapshotSha256,
    );
    for (const operationId of [list, get]) {
      expect(composition.registry.operations[operationId]?.metadata).toMatchObject({
        service: 'amma',
        family: 'ai-agents',
        method: 'GET',
        path: operationId === list ? '/api/v4/amma/agents' : '/api/v4/amma/agents/{id}',
        availability: 'feature-gated',
        implementation: 'custom-workflow',
        verification: 'wire-tested',
        auth: {
          serviceOrigin: 'account-subdomain',
          credentialAudience: 'crm-service',
          requiredScopes: ['amma'],
        },
      });
    }
  });

  it('validates the official bounded query and response models without inventing list fields', () => {
    expect(validateOperationInput(composition.registry, list, {}).success).toBe(true);
    expect(validateOperationInput(composition.registry, list, { page: 1, limit: 50 }).success).toBe(
      true,
    );
    expect(validateOperationInput(composition.registry, list, { page: 0 }).success).toBe(false);
    expect(validateOperationInput(composition.registry, list, { limit: 0 }).success).toBe(false);
    expect(validateOperationInput(composition.registry, list, { limit: 51 }).success).toBe(false);
    expect(
      validateOperationInput(composition.registry, list, { filter: { id: agentId } }).success,
    ).toBe(false);
    expect(validateOperationInput(composition.registry, get, { id: agentId }).success).toBe(true);
    expect(validateOperationInput(composition.registry, get, { id: 'not-a-uuid' }).success).toBe(
      false,
    );
    expect(validateOperationInput(composition.registry, get, { id: 901 }).success).toBe(false);
    expect(ammaAgentUuidSchema).toMatchObject({ type: 'string', minLength: 36, maxLength: 36 });
    expect(ammaAgentsPageSchema).toMatchObject({ type: 'integer', minimum: 1, default: 1 });
    expect(ammaAgentsLimitSchema).toMatchObject({ type: 'integer', maximum: 50, default: 50 });
    expect(ammaAgentsListResponseSchema).toMatchObject({ type: 'object', required: ['_embedded'] });
    expect(ammaAgentDetailResponseSchema).toMatchObject({ type: 'object', required: ['id'] });
    expect(ammaAgentMcpResponseSchema).toMatchObject({
      type: 'object',
      additionalProperties: false,
    });

    expect(ammaAgentsReadResponseValidators[get]?.(detailAgent({ id: agentId })).success).toBe(
      true,
    );
    expect(ammaAgentsReadResponseValidators[get]?.({ id: agentId }).success).toBe(true);
    expect(
      ammaAgentsReadResponseValidators[list]?.({
        _total_items: 1,
        _page: 1,
        _page_count: 1,
        _links: { self: { href: 'https://example.amocrm.ru/api/v4/amma/agents?page=1&limit=50' } },
        _embedded: { agents: [listAgent()] },
      }).success,
    ).toBe(true);
    expect(
      ammaAgentsReadResponseValidators[list]?.({ _embedded: { agents: [{ id: agentId }] } })
        .success,
    ).toBe(true);
    expect(
      ammaAgentsReadResponseValidators[list]?.({
        _embedded: { agents: [{ id: agentId, system_prompt: 'must not be listed' }] },
      }).success,
    ).toBe(false);
    expect(
      ammaAgentsReadResponseValidators[get]?.({
        ...detailAgent(),
        mcp: {
          url: 'https://mcp.example.test',
          transport: 'sse',
          headers: { Authorization: 'secret' },
        },
      }).success,
    ).toBe(false);
    expect(
      ammaAgentsReadResponseValidators[list]?.({
        _embedded: { agents: Array.from({ length: 51 }, () => ({ id: agentId })) },
      }).success,
    ).toBe(false);
  });
});
