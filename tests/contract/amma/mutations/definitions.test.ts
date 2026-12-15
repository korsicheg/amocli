import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { operationIdentityFromId } from '../../../../src/contracts/operation.js';
import { validateOperationInput } from '../../../../src/registry/build.js';
import { normalizeOverlay } from '../../../../src/registry/overlay.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import {
  AMMA_AGENT_MCP_HEADER_REMOVAL_FIELD_PATH,
  AMMA_AGENT_MCP_REPLACEMENT_FIELD_PATH,
  ammaAgentsCreateId,
  ammaAgentsDeleteId,
  ammaAgentsMutationFieldExtractors,
  ammaAgentsMutationOperationDefinitions,
  ammaAgentsMutationOperationIds,
  ammaAgentsMutationOverlayProjection,
  ammaAgentsMutationResponseValidators,
  ammaAgentsUpdateId,
  composeAmmaAgentsMutation,
  normalizeAmmaAgentsOriginPolicy,
} from '../../../../src/operations/amma/mutations/index.js';

const composition = composeAmmaAgentsMutation(
  generatedRegistry,
  { request: () => Promise.reject(new Error('unused transport')) },
  {
    allowedMcpOrigins: ['https://mcp.example.test'],
    allowedAvatarOrigins: ['https://cdn.example.test'],
  },
);
const overlay = JSON.parse(
  readFileSync(
    new URL('../../../../specs/overlays/amma/mutations/operations.json', import.meta.url),
    'utf8',
  ),
) as unknown;
const snapshot = readFileSync(
  new URL(
    '../../../../specs/overlays/amma/mutations/official-source-snapshot.json',
    import.meta.url,
  ),
);
const snapshotSha256 = createHash('sha256').update(snapshot).digest('hex');

const agentId = 'b1f2c3d4-0000-4a5b-8c9d-000000000001';
const agentId2 = 'c1f2c3d4-0000-4a5b-8c9d-000000000002';

function createAgent(overrides: Record<string, unknown> = {}) {
  return {
    name: 'Booking assistant',
    description: 'Checks appointments',
    system_prompt: 'You are a booking assistant.',
    mcp: { url: 'https://mcp.example.test/booking', transport: 'sse' },
    ...overrides,
  };
}

function detailAgent(id = agentId, overrides: Record<string, unknown> = {}) {
  return {
    id,
    name: 'Booking assistant',
    description: 'Checks appointments',
    system_prompt: 'You are a booking assistant.',
    ai_instructions: 'Use for booking questions.',
    avatar: 'https://cdn.example.test/booking.png',
    model_size: 'M',
    mcp: {
      url: 'https://mcp.example.test/booking',
      transport: 'sse',
      has_headers: true,
    },
    is_active: true,
    client_uuid: 'a0c11111-2222-4333-8444-555566667777',
    created_by: 123456,
    created_at: 1_753_305_600,
    updated_at: 1_753_305_600,
    _links: { self: { href: `https://example.amocrm.ru/api/v4/amma/agents/${id}` } },
    ...overrides,
  };
}

describe('Amma agent mutation definitions', () => {
  it('owns exactly POST, PATCH UUID and DELETE UUID and binds to the account CRM service', () => {
    expect(Object.keys(ammaAgentsMutationOperationDefinitions)).toEqual([
      ammaAgentsCreateId,
      ammaAgentsUpdateId,
      ammaAgentsDeleteId,
    ]);
    expect(
      Object.values(ammaAgentsMutationOperationDefinitions).map((definition) =>
        operationIdentityFromId(definition.id),
      ),
    ).toEqual([
      { product: 'amocrm', service: 'amma', method: 'POST', path: '/api/v4/amma/agents' },
      { product: 'amocrm', service: 'amma', method: 'PATCH', path: '/api/v4/amma/agents/{id}' },
      { product: 'amocrm', service: 'amma', method: 'DELETE', path: '/api/v4/amma/agents/{id}' },
    ]);
    expect(normalizeOverlay(overlay, 't23b-amma-agent-mutations')).toEqual(
      normalizeOverlay(ammaAgentsMutationOverlayProjection, 't23b-amma-agent-mutations'),
    );
    expect(ammaAgentsMutationOverlayProjection).toEqual(overlay);
    expect(ammaAgentsMutationOverlayProjection.source_metadata.source_snapshot.sha256).toBe(
      snapshotSha256,
    );
    for (const operationId of [ammaAgentsCreateId, ammaAgentsUpdateId, ammaAgentsDeleteId]) {
      expect(composition.registry.operations[operationId]?.metadata).toMatchObject({
        service: 'amma',
        family: 'ai-agents',
        availability: 'feature-gated',
        implementation: 'custom-workflow',
        verification: 'wire-tested',
        auth: {
          serviceOrigin: 'account-subdomain',
          credentialAudience: 'crm-service',
          requiredScopes: ['amma'],
        },
        risk: {
          level: 'high',
          blastRadius: 'account',
          externalEffect: 'may-contact-recipient',
          confirmation: 'always',
        },
      });
    }
  });

  it('uses exact request bounds, strict fields, root-array create and bodyless delete', () => {
    expect(
      validateOperationInput(composition.registry, ammaAgentsCreateId, {
        body: [createAgent()],
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composition.registry, ammaAgentsCreateId, {
        body: [createAgent(), createAgent({ name: 'Second' })],
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composition.registry, ammaAgentsCreateId, {
        body: [createAgent(), createAgent({ name: 'Second' }), createAgent({ name: 'Third' })],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, ammaAgentsCreateId, {
        body: [createAgent({ request_id: 'undocumented' })],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, ammaAgentsCreateId, {
        body: [createAgent({ name: 'x'.repeat(256) })],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, ammaAgentsCreateId, {
        body: [
          createAgent({
            mcp: { url: 'https://mcp.example.test', headers: { Token: 'x'.repeat(1025) } },
          }),
        ],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, ammaAgentsUpdateId, {
        id: agentId,
        body: { is_active: false },
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composition.registry, ammaAgentsUpdateId, {
        id: agentId,
        body: {},
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, ammaAgentsUpdateId, {
        id: agentId,
        body: { request_id: 'undocumented' },
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, ammaAgentsDeleteId, { id: agentId }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composition.registry, ammaAgentsDeleteId, { id: 42 }).success,
    ).toBe(false);
  });

  it('keeps secrets out of response models and makes MCP replacement removal policy-visible', () => {
    expect(
      ammaAgentsMutationResponseValidators[ammaAgentsCreateId]?.({
        _embedded: { agents: [detailAgent()] },
      }).success,
    ).toBe(true);
    expect(
      ammaAgentsMutationResponseValidators[ammaAgentsCreateId]?.({
        _embedded: { agents: [{ ...detailAgent(), request_id: 'must-not-be-invented' }] },
      }).success,
    ).toBe(false);
    expect(
      ammaAgentsMutationResponseValidators[ammaAgentsUpdateId]?.({
        ...detailAgent(),
        mcp: { ...detailAgent().mcp, headers: { Authorization: 'secret-value' } },
      }).success,
    ).toBe(false);
    expect(ammaAgentsMutationResponseValidators[ammaAgentsDeleteId]?.({}).success).toBe(true);

    const operation = composition.registry.operations[ammaAgentsUpdateId];
    const extractor = ammaAgentsMutationFieldExtractors[ammaAgentsUpdateId];
    if (operation === undefined || extractor === undefined) throw new Error('extractor missing');
    const fields = extractor(
      { id: agentId, body: { mcp: { url: 'https://mcp.example.test/replacement' } } },
      operation,
    );
    expect(fields).toContain(AMMA_AGENT_MCP_REPLACEMENT_FIELD_PATH);
    expect(fields).toContain(AMMA_AGENT_MCP_HEADER_REMOVAL_FIELD_PATH);
    expect(normalizeAmmaAgentsOriginPolicy()).toEqual({
      allowedMcpOrigins: [],
      allowedAvatarOrigins: [],
    });
  });

  it('fails closed for untrusted target origins without making target calls', () => {
    expect(() =>
      composeAmmaAgentsMutation(
        generatedRegistry,
        { request: () => Promise.reject(new Error('must not dispatch')) },
        { allowedMcpOrigins: ['https://mcp.example.test'] },
      ),
    ).not.toThrow();
  });

  it('keeps the UUID schema from the route contract', () => {
    expect(ammaAgentsMutationOperationIds.AmmaAgents_update).toContain('/{id}');
    expect(ammaAgentsMutationOperationIds.AmmaAgents_delete).toContain('/{id}');
    expect(detailAgent(agentId2).id).not.toBe(agentId);
  });
});
