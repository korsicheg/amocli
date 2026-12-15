import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { operationIdentityFromId } from '../../../../src/contracts/operation.js';
import {
  compileWebhookRequest,
  composeWebhooksRegistry,
  isWebhookDestinationAllowed,
  normalizeWebhookCallbackPolicy,
  normalizeWebhookOverlay,
  webhookArgumentSchemas,
  webhookMutationFieldExtractors,
  webhookOperationDefinitions,
  webhookOperationIds,
  webhookResponseValidators,
  WEBHOOK_EVENT_KEYS,
  WEBHOOK_MAX_EVENTS,
} from '../../../../src/operations/integrations/webhooks/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { validateOperationInput } from '../../../../src/registry/build.js';
import { normalizeOverlay } from '../../../../src/registry/overlay.js';

const composed = composeWebhooksRegistry(generatedRegistry);
const overlay = JSON.parse(
  readFileSync(
    new URL('../../../../specs/overlays/integrations/webhooks/operations.json', import.meta.url),
    'utf8',
  ),
) as unknown;
const list = webhookOperationIds.Webhooks_list;
const subscribe = webhookOperationIds.Webhooks_subscribe;
const unsubscribe = webhookOperationIds.Webhooks_unsubscribe;
const callbackOptions = { allowedCallbackOrigins: ['https://hooks.example.com'] };

function definition(operationId: string) {
  const item = webhookOperationDefinitions[operationId];
  if (item === undefined) throw new Error(`missing webhook operation ${operationId}`);
  return item;
}

describe('webhook definitions', () => {
  it('owns exactly the three webhook operations and consumes the overlay', () => {
    expect(Object.values(webhookOperationDefinitions)).toHaveLength(3);
    expect(
      Object.values(webhookOperationDefinitions).map((item) => operationIdentityFromId(item.id)),
    ).toEqual([
      { product: 'amocrm', service: 'crm', method: 'GET', path: '/api/v4/webhooks' },
      { product: 'amocrm', service: 'crm', method: 'POST', path: '/api/v4/webhooks' },
      { product: 'amocrm', service: 'crm', method: 'DELETE', path: '/api/v4/webhooks' },
    ]);
    expect(normalizeWebhookOverlay()).toEqual(normalizeOverlay(overlay, 't19a-webhooks'));
    for (const operationId of [list, subscribe, unsubscribe]) {
      expect(composed.operations[operationId]?.metadata).toMatchObject({
        family: 'webhooks',
        implementation: 'custom-workflow',
        verification: 'wire-tested',
      });
    }
    expect(composed.operations[subscribe]?.metadata.risk).toMatchObject({
      level: 'high',
      confirmation: 'required',
      externalEffect: 'account-configuration-change',
    });
    expect(composed.operations[unsubscribe]?.metadata.risk).toMatchObject({
      level: 'high',
      confirmation: 'required',
      externalEffect: 'account-configuration-change',
    });
  });

  it('uses a closed event enum and strict request projections', () => {
    expect(WEBHOOK_EVENT_KEYS).toHaveLength(WEBHOOK_MAX_EVENTS);
    expect(validateOperationInput(composed, list, {}).success).toBe(true);
    expect(
      validateOperationInput(composed, list, {
        filter: { destination: 'https://hooks.example.com/amo?account=1' },
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, subscribe, {
        body: {
          destination: 'https://hooks.example.com/amo',
          settings: ['add_lead', 'status_lead'],
        },
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, subscribe, {
        body: { destination: 'http://hooks.example.com/amo', settings: ['add_lead'] },
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, subscribe, {
        body: { destination: 'https://hooks.example.com/amo', settings: ['unknown_event'] },
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, subscribe, {
        body: { destination: 'https://hooks.example.com/amo', settings: ['add_lead', 'add_lead'] },
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, subscribe, {
        body: {
          destination: 'https://hooks.example.com/amo',
          settings: Array.from({ length: 32 }, () => 'add_lead'),
        },
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, unsubscribe, {
        body: { destination: 'https://hooks.example.com/amo' },
      }).success,
    ).toBe(true);
    expect(
      webhookResponseValidators[subscribe]?.({
        destination: 'https://hooks.example.com/amo',
        settings: ['add_lead'],
      }).success,
    ).toBe(true);
    expect(
      webhookResponseValidators[subscribe]?.({
        destination: 'https://hooks.example.com/amo',
        settings: ['made_up_event'],
      }).success,
    ).toBe(false);
    expect(Object.keys(webhookArgumentSchemas)).toHaveLength(3);
  });

  it('normalizes callback policy and rejects hostile or unconfigured destinations', () => {
    const policy = normalizeWebhookCallbackPolicy({
      allowedCallbackOrigins: ['https://hooks.example.com/'],
      allowedCallbackUrls: ['https://hooks.example.com/specific'],
    });
    expect(policy).toEqual({
      allowedCallbackOrigins: ['https://hooks.example.com'],
      allowedCallbackUrls: ['https://hooks.example.com/specific'],
    });
    expect(isWebhookDestinationAllowed('https://hooks.example.com/any', callbackOptions)).toBe(
      true,
    );
    expect(isWebhookDestinationAllowed('https://other.example.com/any', callbackOptions)).toBe(
      false,
    );
    for (const destination of [
      'http://hooks.example.com/amo',
      'https://user:pass@hooks.example.com/amo',
      'https://hooks.example.com:8443/amo',
      'https://127.0.0.1/amo',
      'https://10.0.0.1/amo',
      'https://[::1]/amo',
      'https://[fd00::1]/amo',
      'https://169.254.1.1/amo',
      'https://localhost/amo',
      'https://hooks.example.com/amo#fragment',
    ]) {
      expect(isWebhookDestinationAllowed(destination, callbackOptions)).toBe(false);
    }
    expect(() => normalizeWebhookCallbackPolicy()).not.toThrow();
    expect(() => definition(subscribe)).not.toThrow();
  });

  it('requires allowlisted destinations at compilation while keeping list-all available', () => {
    expect(() =>
      compileWebhookRequest(list, {}, '12345', new AbortController().signal),
    ).not.toThrow();
    expect(() =>
      compileWebhookRequest(
        list,
        { filter: { destination: 'https://hooks.example.com/amo' } },
        '12345',
        new AbortController().signal,
      ),
    ).toThrow(/allowlist/iu);
    expect(() =>
      compileWebhookRequest(
        subscribe,
        { body: { destination: 'https://hooks.example.com/amo', settings: ['add_lead'] } },
        '12345',
        new AbortController().signal,
      ),
    ).toThrow(/allowlist/iu);
    expect(() =>
      compileWebhookRequest(
        subscribe,
        { body: { destination: 'https://hooks.example.com/amo', settings: ['add_lead'] } },
        '12345',
        new AbortController().signal,
        callbackOptions,
      ),
    ).not.toThrow();
  });

  it('exposes extractors for only the two mutations', () => {
    expect(Object.keys(webhookMutationFieldExtractors).sort()).toEqual(
      [subscribe, unsubscribe].sort(),
    );
    const operation = composed.operations[subscribe];
    const extractor = webhookMutationFieldExtractors[subscribe];
    if (operation === undefined || extractor === undefined)
      throw new Error('webhook extractor missing');
    expect(
      extractor(
        { body: { destination: 'https://hooks.example.com/amo', settings: ['add_lead'] } },
        operation,
      ),
    ).toContain('/body/destination');
  });
});
