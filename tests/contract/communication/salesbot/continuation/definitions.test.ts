import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { generatedRegistry } from '../../../../../src/registry/generated/registry.js';
import { normalizeOverlay } from '../../../../../src/registry/overlay.js';
import { validateOperationInput } from '../../../../../src/registry/build.js';
import {
  widgetBotContinueId,
  composeWidgetBotContinue,
  normalizeWidgetBotContinueOverlay,
  widgetBotContinueBodySchema,
  widgetBotContinueOperationDefinitions,
  widgetBotContinueOverlayProjection,
  widgetBotContinueResponseValidators,
} from '../../../../../src/operations/communication/salesbot/continuation/index.js';

const overlay = JSON.parse(
  readFileSync(
    new URL(
      '../../../../../specs/overlays/communication/salesbot/continuation/operations.json',
      import.meta.url,
    ),
    'utf8',
  ),
) as unknown;
const composition = composeWidgetBotContinue(generatedRegistry, {
  request: () => Promise.reject(new Error('unused transport')),
});

function input(body: unknown = { data: { answer: 'ok' } }) {
  return { bot_type: 'salesbot', bot_id: 7, continue_id: 9, body };
}

describe('widget bot continuation definitions', () => {
  it('owns only the newer continuation route', () => {
    expect(Object.keys(widgetBotContinueOperationDefinitions)).toEqual([widgetBotContinueId]);
    expect(normalizeWidgetBotContinueOverlay()).toEqual(
      normalizeOverlay(overlay, 't20b-widget-bot-continuation'),
    );
    expect(widgetBotContinueOverlayProjection).toEqual(overlay);
    expect(composition.registry.operations[widgetBotContinueId]?.metadata).toMatchObject({
      family: 'salesbot',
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

  it('bounds continuation IDs and data, rejects server-side handlers, and validates EmptyResponse', () => {
    expect(validateOperationInput(composition.registry, widgetBotContinueId, input()).success).toBe(
      true,
    );
    expect(
      validateOperationInput(
        composition.registry,
        widgetBotContinueId,
        input({ execute_handlers: [{ handler: 'unsafe', params: {} }] }),
      ).success,
    ).toBe(false);
    expect(
      validateOperationInput(
        composition.registry,
        widgetBotContinueId,
        input({ data: { values: Array.from({ length: 251 }, () => 'x') } }),
      ).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, widgetBotContinueId, {
        ...input(),
        bot_type: 'unknown',
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, widgetBotContinueId, {
        ...input(),
        bot_id: 0,
      }).success,
    ).toBe(false);
    expect(widgetBotContinueResponseValidators[widgetBotContinueId]?.({}).success).toBe(true);
    expect(widgetBotContinueResponseValidators[widgetBotContinueId]?.({ _links: [] }).success).toBe(
      false,
    );
    expect(widgetBotContinueBodySchema).toMatchObject({ type: 'object', maxProperties: 1 });
  });
});
