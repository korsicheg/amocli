import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { operationIdentityFromId } from '../../../../src/contracts/operation.js';
import {
  WIDGETS_MAX_OBJECT_PROPERTIES,
  widgetsGetByCodeId,
  widgetsInstallId,
  widgetsListId,
  widgetsUninstallId,
  composeWidgetsRegistry,
  compileWidgetsRequest,
  normalizeWidgetsOverlay,
  widgetArgumentSchemas,
  widgetsMutationFieldExtractors,
  widgetOperationDefinitions,
  widgetOperationIds,
  widgetResponseValidators,
  widgetsInstallBodySchema,
} from '../../../../src/operations/integrations/widgets/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { validateOperationInput } from '../../../../src/registry/build.js';
import { normalizeOverlay } from '../../../../src/registry/overlay.js';

const composed = composeWidgetsRegistry(generatedRegistry);
const overlay = JSON.parse(
  readFileSync(
    new URL('../../../../specs/overlays/integrations/widgets/operations.json', import.meta.url),
    'utf8',
  ),
) as unknown;
const signal = new AbortController().signal;

function definition(operationId: string) {
  const item = widgetOperationDefinitions[operationId];
  if (item === undefined) throw new Error(`missing widget operation ${operationId}`);
  return item;
}

describe('widget definitions', () => {
  it('owns exactly the four widget operations and consumes the overlay', () => {
    expect(Object.values(widgetOperationDefinitions)).toHaveLength(4);
    expect(Object.keys(widgetOperationIds)).toEqual([
      'Widgets_list',
      'Widgets_getByCode',
      'Widgets_install',
      'Widgets_uninstall',
    ]);
    expect(normalizeWidgetsOverlay(overlay)).toEqual(normalizeOverlay(overlay, 't19b-widgets'));
    expect(
      Object.values(widgetOperationDefinitions).map((item) => operationIdentityFromId(item.id)),
    ).toEqual([
      { product: 'amocrm', service: 'crm', method: 'GET', path: '/api/v4/widgets' },
      { product: 'amocrm', service: 'crm', method: 'GET', path: '/api/v4/widgets/{widget_code}' },
      { product: 'amocrm', service: 'crm', method: 'POST', path: '/api/v4/widgets/{widget_code}' },
      {
        product: 'amocrm',
        service: 'crm',
        method: 'DELETE',
        path: '/api/v4/widgets/{widget_code}',
      },
    ]);
    for (const operationId of [
      widgetsListId,
      widgetsGetByCodeId,
      widgetsInstallId,
      widgetsUninstallId,
    ]) {
      expect(composed.operations[operationId]?.metadata).toMatchObject({
        family: 'widgets',
        implementation: 'custom-workflow',
        verification: 'wire-tested',
      });
      expect(composed.operations[operationId]?.response?.schema).toBe(
        definition(operationId).response.schema,
      );
    }
    expect(composed.operations[widgetsInstallId]?.metadata.risk).toMatchObject({
      effect: 'create-or-action',
      level: 'high',
      blastRadius: 'account',
      externalEffect: 'account-configuration-change',
      confirmation: 'required',
      reversible: true,
    });
    expect(composed.operations[widgetsUninstallId]?.metadata.risk).toMatchObject({
      effect: 'delete-or-unlink',
      level: 'high',
      blastRadius: 'account',
      externalEffect: 'account-configuration-change',
      confirmation: 'required',
      reversible: false,
    });
  });

  it('bounds pagination, widget codes, opaque install bodies, and HAL-shaped responses', () => {
    expect(validateOperationInput(composed, widgetsListId, { page: 2, limit: 50 }).success).toBe(
      true,
    );
    expect(validateOperationInput(composed, widgetsListId, { page: 0, limit: 50 }).success).toBe(
      false,
    );
    expect(validateOperationInput(composed, widgetsListId, { page: 2, limit: 251 }).success).toBe(
      false,
    );
    expect(
      validateOperationInput(composed, widgetsGetByCodeId, { widget_code: 'demo_widget' }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, widgetsGetByCodeId, {
        widget_code: 'x'.repeat(129),
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, widgetsInstallId, {
        widget_code: 'demo_widget',
        body: { settings: { enabled: true }, mode: 'safe' },
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, widgetsInstallId, {
        widget_code: 'demo_widget',
        body: Object.fromEntries(
          Array.from({ length: WIDGETS_MAX_OBJECT_PROPERTIES + 1 }, (_, index) => [
            `field_${index}`,
            index,
          ]),
        ),
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, widgetsUninstallId, { widget_code: 'demo_widget' }).success,
    ).toBe(true);
    expect(
      widgetResponseValidators[widgetsGetByCodeId]?.({ code: 'demo_widget', settings: null })
        .success,
    ).toBe(true);
    expect(
      widgetResponseValidators[widgetsListId]?.({ _embedded: { widgets: [] }, _links: {} }).success,
    ).toBe(true);
    expect(
      widgetResponseValidators[widgetsUninstallId]?.({ _embedded: {}, _links: {} }).success,
    ).toBe(true);
    expect(widgetsInstallBodySchema).toMatchObject({ type: 'object', maxProperties: 128 });
    expect(Object.keys(widgetArgumentSchemas)).toHaveLength(4);
  });

  it('compiles exact widget routes and only gives safe reads a retry policy', () => {
    const list = compileWidgetsRequest(widgetsListId, { page: 2, limit: 25 }, '12345', signal);
    expect(list).toMatchObject({
      method: 'GET',
      path: '/api/v4/widgets',
      effect: 'read',
      headers: { accept: 'application/json' },
    });
    expect((list.query as URLSearchParams).toString()).toBe('page=2&limit=25');
    expect(list.retryPolicy).toMatchObject({ mode: 'safe-only', maxAttempts: 3 });

    const get = compileWidgetsRequest(
      widgetsGetByCodeId,
      { widget_code: 'demo_widget' },
      '12345',
      signal,
    );
    expect(get).toMatchObject({ method: 'GET', path: '/api/v4/widgets/demo_widget' });
    expect(get.retryPolicy).toMatchObject({
      retryableMethods: ['GET'],
      retryableEffects: ['read'],
    });

    const install = compileWidgetsRequest(
      widgetsInstallId,
      {
        widget_code: 'demo_widget',
        body: { settings: { enabled: true }, mode: 'safe' },
      },
      '12345',
      signal,
    );
    expect(install).toMatchObject({
      method: 'POST',
      path: '/api/v4/widgets/demo_widget',
      effect: 'create-or-action',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: '{"settings":{"enabled":true},"mode":"safe"}',
    });
    expect(install.retryPolicy).toBeUndefined();

    const uninstall = compileWidgetsRequest(
      widgetsUninstallId,
      { widget_code: 'demo_widget' },
      '12345',
      signal,
    );
    expect(uninstall).toMatchObject({
      method: 'DELETE',
      path: '/api/v4/widgets/demo_widget',
      effect: 'delete-or-unlink',
      headers: { accept: 'application/json' },
    });
    expect(uninstall.retryPolicy).toBeUndefined();
  });

  it('publishes trusted mutation fields for install and uninstall', () => {
    expect(Object.keys(widgetsMutationFieldExtractors).sort()).toEqual(
      [widgetsInstallId, widgetsUninstallId].sort(),
    );
    const installOperation = composed.operations[widgetsInstallId];
    const uninstallOperation = composed.operations[widgetsUninstallId];
    if (installOperation === undefined || uninstallOperation === undefined) {
      throw new Error('widget mutation operation is missing');
    }
    expect(
      widgetsMutationFieldExtractors[widgetsInstallId]?.(
        { body: { settings: { enabled: true } } },
        installOperation,
      ),
    ).toContain('/body/settings/enabled');
    expect(widgetsMutationFieldExtractors[widgetsUninstallId]?.({}, uninstallOperation)).toEqual([
      '/action',
    ]);
  });
});
