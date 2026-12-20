import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import { createOperationExecutor } from '../../../../src/executor/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { validateOperationInput } from '../../../../src/registry/build.js';
import { normalizeOverlay } from '../../../../src/registry/overlay.js';
import {
  SHORT_LINKS_MAX_BATCH_SIZE,
  shortLinksCreateId,
  composeShortLinks,
  normalizeShortLinksOverlay,
  shortLinksCreateBodySchema,
  shortLinksCreateItemSchema,
  shortLinksOperationDefinitions,
  shortLinksOverlayProjection,
  shortLinksResponseValidators,
} from '../../../../src/operations/communication/short-links/index.js';

const overlay = JSON.parse(
  readFileSync(
    new URL(
      '../../../../specs/overlays/communication/short-links/operations.json',
      import.meta.url,
    ),
    'utf8',
  ),
) as unknown;
const requestItem = {
  url: 'https://trusted.example/docs/start?source=crm',
  metadata: { entity_type: 'contacts', entity_id: 321 },
};
const responseValue = {
  _links: { self: { href: '/api/v4/short_links' } },
  _embedded: {
    short_links: [
      {
        url: 'https://amo.sh/ABC123',
        account_id: 12345,
        metadata: { entity_type: 'contacts', entity_id: 321 },
      },
    ],
  },
};
const composition = composeShortLinks(
  generatedRegistry,
  { request: () => Promise.reject(new Error('unused transport')) },
  { allowedDestinationOrigins: ['https://trusted.example'] },
);

describe('short-link definitions', () => {
  it('owns only ShortLinks_create and consumes the authoritative conflict overlay', () => {
    expect(Object.keys(shortLinksOperationDefinitions)).toEqual([shortLinksCreateId]);
    expect(normalizeShortLinksOverlay()).toEqual(normalizeOverlay(overlay, 't20e-short-links'));
    expect(shortLinksOverlayProjection).toEqual(overlay);
    expect(composition.registry.operations[shortLinksCreateId]?.metadata).toMatchObject({
      family: 'short-links',
      availability: 'documented',
      implementation: 'custom-workflow',
      verification: 'schema-tested',
      risk: {
        effect: 'create-or-action',
        level: 'medium',
        reversible: true,
        blastRadius: 'batch-or-account',
        externalEffect: 'creates-public-link',
        confirmation: 'always',
      },
    });
  });

  it('requires the official nonempty batch metadata and bounds actual batch size', () => {
    expect(
      validateOperationInput(composition.registry, shortLinksCreateId, { body: [requestItem] })
        .success,
    ).toBe(true);
    expect(
      validateOperationInput(composition.registry, shortLinksCreateId, {
        body: [{ url: requestItem.url }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, shortLinksCreateId, {
        body: [{ ...requestItem, metadata: { entity_type: 'leads', entity_id: 321 } }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, shortLinksCreateId, {
        body: Array.from({ length: SHORT_LINKS_MAX_BATCH_SIZE + 1 }, () => requestItem),
      }).success,
    ).toBe(false);
    expect(shortLinksCreateBodySchema).toMatchObject({
      type: 'array',
      minItems: 1,
      maxItems: SHORT_LINKS_MAX_BATCH_SIZE,
    });
    expect(shortLinksCreateItemSchema).toMatchObject({
      type: 'object',
      required: ['url', 'metadata'],
      additionalProperties: false,
    });
    expect(shortLinksResponseValidators[shortLinksCreateId]?.(responseValue).success).toBe(true);
    expect(shortLinksResponseValidators[shortLinksCreateId]?.({}).success).toBe(false);
    expect(
      shortLinksResponseValidators[shortLinksCreateId]?.({ _embedded: { short_links: [] } })
        .success,
    ).toBe(false);
  });

  it('requires server-side confirmation before public-link dispatch', async () => {
    let dispatches = 0;
    const transport = {
      request: () => {
        dispatches += 1;
        return Promise.resolve({
          status: 200,
          statusText: 'OK',
          headers: new Headers({ 'content-type': 'application/hal+json' }),
          url: 'https://example.amocrm.ru/api/v4/short_links',
          body: new TextEncoder().encode(JSON.stringify(responseValue)),
          attempts: 1,
          text: () => JSON.stringify(responseValue),
          json: () => responseValue,
        });
      },
    };
    const runtimeComposition = composeShortLinks(generatedRegistry, transport, {
      allowedDestinationOrigins: ['https://trusted.example'],
    });
    const executor = createOperationExecutor({
      account: createSingleAccountConfig({ accountId: '12345', subdomain: 'example' }),
      registry: runtimeComposition.registry,
      transport,
      customWorkflowHandlers: runtimeComposition.customWorkflowHandlers,
      mutationFieldExtractors: runtimeComposition.mutationFieldExtractors,
    });
    const args = { body: [requestItem] };
    expect(
      await executor.execute({ operationId: shortLinksCreateId, arguments: args }),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'POLICY_DENIED', details: { reason: 'confirmation-required' } },
    });
    expect(dispatches).toBe(0);
    expect(
      await executor.execute({
        operationId: shortLinksCreateId,
        confirmationProvided: true,
        arguments: args,
      }),
    ).toMatchObject({
      outcome: 'success',
      value: { _embedded: { short_links: [{ url: 'https://amo.sh/ABC123' }] } },
    });
    expect(dispatches).toBe(1);
  });

  it('snapshots and freezes the destination policy at composition', async () => {
    const origins = ['https://trusted.example'];
    let dispatches = 0;
    const transport = {
      request: () => {
        dispatches += 1;
        return Promise.resolve({
          status: 200,
          statusText: 'OK',
          headers: new Headers({ 'content-type': 'application/hal+json' }),
          url: 'https://example.amocrm.ru/api/v4/short_links',
          body: new TextEncoder().encode(JSON.stringify(responseValue)),
          attempts: 1,
          text: () => JSON.stringify(responseValue),
          json: () => responseValue,
        });
      },
    };
    const runtimeComposition = composeShortLinks(generatedRegistry, transport, {
      allowedDestinationOrigins: origins,
    });
    origins[0] = 'https://attacker.example';
    origins.push('https://another-attacker.example');
    const executor = createOperationExecutor({
      account: createSingleAccountConfig({ accountId: '12345', subdomain: 'example' }),
      registry: runtimeComposition.registry,
      transport,
      customWorkflowHandlers: runtimeComposition.customWorkflowHandlers,
      mutationFieldExtractors: runtimeComposition.mutationFieldExtractors,
    });
    expect(
      await executor.execute({
        operationId: shortLinksCreateId,
        confirmationProvided: true,
        arguments: { body: [requestItem] },
      }),
    ).toMatchObject({ outcome: 'success' });
    expect(dispatches).toBe(1);
  });
});
