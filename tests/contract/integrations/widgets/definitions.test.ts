import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { operationIdentityFromId } from '../../../../src/contracts/operation.js';
import {
  WIDGETS_MAX_OBJECT_PROPERTIES,
  Widgets_getByCode,
  Widgets_install,
  Widgets_list,
  Widgets_uninstall,
  composeWidgetsRegistry,
  compileWidgetsRequest,
  normalizeWidgetsOverlay,
  widgetArgumentSchemas,
  widgetMutationFieldExtractors,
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
      Widgets_list,
      Widgets_getByCode,
      Widgets_install,
      Widgets_uninstall,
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
    expect(composed.operations[Widgets_install]?.metadata.risk).toMatchObject({
      effect: 'create-or-action',
      level: 'high',
      blastRadius: 'account',
      externalEffect: 'account-configuration-change',
      confirmation: 'required',
      reversible: true,
    });
    expect(composed.operations[Widgets_uninstall]?.metadata.risk).toMatchObject({
      effect: 'delete-or-unlink',
      level: 'high',
      blastRadius: 'account',
      externalEffect: 'account-configuration-change',
      confirmation: 'required',
      reversible: false,
    });
  });

  it('bounds pagination, widget codes, opaque install bodies, and HAL-shaped responses', () => {
    expect(validateOperationInput(composed, Widgets_list, { page: 2, limit: 50 }).success).toBe(
      true,
    );
    expect(validateOperationInput(composed, Widgets_list, { page: 0, limit: 50 }).success).toBe(
      false,
    );
    expect(validateOperationInput(composed, Widgets_list, { page: 2, limit: 251 }).success).toBe(
      false,
    );
    expect(
      validateOperationInput(composed, Widgets_getByCode, { widget_code: 'demo_widget' }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, Widgets_getByCode, {
        widget_code: 'x'.repeat(129),
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, Widgets_install, {
        widget_code: 'demo_widget',
        body: { settings: { enabled: true }, mode: 'safe' },
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed, Widgets_install, {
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
      validateOperationInput(composed, Widgets_uninstall, { widget_code: 'demo_widget' }).success,
    ).toBe(true);
    expect(
      widgetResponseValidators[Widgets_getByCode]?.({ code: 'demo_widget', settings: null })
        .success,
    ).toBe(true);
    expect(
      widgetResponseValidators[Widgets_list]?.({ _embedded: { widgets: [] }, _links: {} }).success,
    ).toBe(true);
    expect(
      widgetResponseValidators[Widgets_uninstall]?.({ _embedded: {}, _links: {} }).success,
    ).toBe(true);
    expect(widgetsInstallBodySchema).toMatchObject({ type: 'object', maxProperties: 128 });
    expect(Object.keys(widgetArgumentSchemas)).toHaveLength(4);
  });

  it('compiles exact widget routes and only gives safe reads a retry policy', () => {
    const list = compileWidgetsRequest(Widgets_list, { page: 2, limit: 25 }, '12345', signal);
    expect(list).toMatchObject({
      method: 'GET',
      path: '/api/v4/widgets',
      effect: 'read',
      headers: { accept: 'application/json' },
    });
    expect((list.query as URLSearchParams).toString()).toBe('page=2&limit=25');
    expect(list.retryPolicy).toMatchObject({ mode: 'safe-only', maxAttempts: 3 });

    const get = compileWidgetsRequest(
      Widgets_getByCode,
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
      Widgets_install,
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
      Widgets_uninstall,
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
    expect(Object.keys(widgetMutationFieldExtractors).sort()).toEqual(
      [Widgets_install, Widgets_uninstall].sort(),
    );
    const installOperation = composed.operations[Widgets_install];
    const uninstallOperation = composed.operations[Widgets_uninstall];
    if (installOperation === undefined || uninstallOperation === undefined) {
      throw new Error('widget mutation operation is missing');
    }
    expect(
      widgetMutationFieldExtractors[Widgets_install]?.(
        { body: { settings: { enabled: true } } },
        installOperation,
      ),
    ).toContain('/body/settings/enabled');
    expect(widgetMutationFieldExtractors[Widgets_uninstall]?.({}, uninstallOperation)).toEqual([
      '/action',
    ]);
  });
});
