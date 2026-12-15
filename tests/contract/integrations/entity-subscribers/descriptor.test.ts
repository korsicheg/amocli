import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import { runCli } from '../../../../src/cli/index.js';
import { canonicalOperationId } from '../../../../src/contracts/index.js';
import { createOperationExecutor } from '../../../../src/executor/index.js';
import type { ExecutorTransport } from '../../../../src/executor/types.js';
import {
  composeEntitySubscribersRegistry,
  entityFollowersAddId,
  entityFollowersListId,
  entityFollowersRemoveId,
  entitySubscriberDescriptors,
  entitySubscriberDeferredEvidence,
  entitySubscribersDescriptorIds,
  entitySubscribersOperationDefinitions,
  entitySubscribersOverlayProjection,
  entitySubscriptionsId,
  normalizeEntitySubscribersOverlay,
} from '../../../../src/operations/integrations/entity-subscribers/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { normalizeOverlay } from '../../../../src/registry/overlay.js';
import { validateRegistry } from '../../../../src/registry/validate.js';

const overlay = JSON.parse(
  readFileSync(
    new URL(
      '../../../../specs/overlays/integrations/entity-subscribers/operations.json',
      import.meta.url,
    ),
    'utf8',
  ),
) as unknown;
const composed = composeEntitySubscribersRegistry(generatedRegistry);

function jsonObject(value: string | undefined): Record<string, unknown> {
  const parsed = JSON.parse(value ?? '') as unknown;
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('expected a JSON object');
  }
  return parsed as Record<string, unknown>;
}

describe('entity subscriber evidence descriptor', () => {
  it('keeps operations empty, preserves deferred follower evidence, and consumes the evidence overlay', () => {
    expect(entitySubscribersOperationDefinitions).toEqual({});
    expect(entitySubscribersDescriptorIds).toEqual([
      canonicalOperationId({
        product: 'amocrm',
        service: 'crm',
        method: 'ANY',
        path: '@family/entity-subscribers',
      }),
      canonicalOperationId({
        product: 'amocrm',
        service: 'crm',
        method: 'ANY',
        path: '/api/v4/{entity_type}/{entity_id}/subscriptions',
      }),
    ]);
    expect(entitySubscriberDeferredEvidence).toEqual([
      { id: entityFollowersListId, sourceOperationId: 'EntityFollowers_list', status: 'deferred' },
      { id: entityFollowersAddId, sourceOperationId: 'EntityFollowers_add', status: 'deferred' },
      {
        id: entityFollowersRemoveId,
        sourceOperationId: 'EntityFollowers_remove',
        status: 'deferred',
      },
    ]);
    expect(entitySubscribersOverlayProjection).toEqual(overlay);
    expect(normalizeEntitySubscribersOverlay()).toEqual(
      normalizeOverlay(overlay, 't19c-entity-subscribers'),
    );
    expect(composed.operations[entitySubscriptionsId]).toMatchObject({
      dispatchable: false,
      metadata: {
        family: 'entity-subscribers',
        implementation: 'descriptor',
        method: 'ANY',
        operationKind: 'unresolved-operation',
        scope: 'deferred',
        verification: 'schema-tested',
      },
    });
    expect(composed.families.find((item) => item.family === 'entity-subscribers')).toMatchObject({
      implementation: 'descriptor',
      method: 'ANY',
      path: '@family/entity-subscribers',
      verification: 'schema-tested',
    });
    expect(() => validateRegistry(composed)).not.toThrow();
  });

  it('discovers and describes the descriptor without introducing a callable handler or schema', async () => {
    const searched = await runCli(['operations', 'search', 'entity-subscribers'], {
      registry: composed,
    });
    expect(searched.exitCode).toBe(0);
    const searchDocument = jsonObject(searched.stdout);
    expect(searchDocument).toMatchObject({ command: 'operations.search', count: 4 });
    const searchOperations = searchDocument['operations'];
    expect(Array.isArray(searchOperations)).toBe(true);
    expect(
      (searchOperations as Array<Record<string, unknown>>).map((operation) => operation['id']),
    ).toEqual([
      entitySubscriptionsId,
      entityFollowersRemoveId,
      entityFollowersListId,
      entityFollowersAddId,
    ]);

    const described = await runCli(['operations', 'describe', entitySubscriptionsId], {
      registry: composed,
    });
    expect(described.exitCode).toBe(0);
    const describeDocument = jsonObject(described.stdout);
    expect(describeDocument).toMatchObject({
      command: 'operations.describe',
      operation: {
        dispatchable: false,
        id: entitySubscriptionsId,
        metadata: {
          implementation: 'descriptor',
          method: 'ANY',
          operationKind: 'unresolved-operation',
        },
        request: { body: null },
        response: null,
      },
    });
    expect(Object.keys(entitySubscriberDescriptors)).toHaveLength(2);
  });

  it('returns FEATURE_UNAVAILABLE before transport for an authorized deferred follower read', async () => {
    let transportCalls = 0;
    const transport: ExecutorTransport = {
      request: () => {
        transportCalls += 1;
        return Promise.reject(new Error('deferred evidence must not dispatch'));
      },
    };
    const executor = createOperationExecutor({
      account: createSingleAccountConfig({ accountId: '12345', subdomain: 'example' }),
      registry: composed,
      transport,
    });

    const result = await executor.execute({
      operationId: entityFollowersListId,
      arguments: { entity_type: 'leads', entity_id: 1 },
    });

    expect(result).toMatchObject({
      outcome: 'error',
      error: {
        code: 'FEATURE_UNAVAILABLE',
        retryability: 'never',
        details: { reason: 'operation-out-of-scope' },
      },
    });
    expect(transportCalls).toBe(0);
  });
});
