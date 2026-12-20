import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import {
  widgetsGetByCodeId,
  widgetsInstallId,
  widgetsListId,
  widgetsUninstallId,
  composeWidgets,
  compileWidgetsRequest,
  createWidgetsWorkflowHandlers,
  parseWidgetsResponse,
} from '../../../../src/operations/integrations/widgets/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import type { BoundedHttpResponse, TransportRequest } from '../../../../src/transport/client.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
const signal = new AbortController().signal;

function response(
  value: unknown,
  status = 200,
  contentType = 'application/json',
): BoundedHttpResponse {
  const body =
    value === undefined ? new Uint8Array() : new TextEncoder().encode(JSON.stringify(value));
  return {
    status,
    statusText: status === 204 ? 'No Content' : status === 200 ? 'OK' : 'Unavailable',
    headers: new Headers(contentType === '' ? {} : { 'content-type': contentType }),
    url: 'https://example.amocrm.ru/api/v4/widgets/demo_widget',
    body,
    attempts: 1,
    text: () => new TextDecoder().decode(body),
    json: () => JSON.parse(new TextDecoder().decode(body)) as unknown,
  };
}

describe('widget wire workflows', () => {
  it('emits exact list, get, install, and uninstall requests without mutation retries', () => {
    const list = compileWidgetsRequest(
      widgetsListId,
      { page: 2, limit: 25 },
      account.identity.accountId,
      signal,
    );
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
      account.identity.accountId,
      signal,
    );
    expect(get).toMatchObject({
      method: 'GET',
      path: '/api/v4/widgets/demo_widget',
      effect: 'read',
      headers: { accept: 'application/json' },
    });
    expect(get.retryPolicy).toMatchObject({
      retryableMethods: ['GET'],
      retryableEffects: ['read'],
    });

    const install = compileWidgetsRequest(
      widgetsInstallId,
      { widget_code: 'demo_widget', body: { settings: { enabled: true }, version: '1' } },
      account.identity.accountId,
      signal,
    );
    expect(install).toMatchObject({
      method: 'POST',
      path: '/api/v4/widgets/demo_widget',
      effect: 'create-or-action',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: '{"settings":{"enabled":true},"version":"1"}',
    });
    expect(install.retryPolicy).toBeUndefined();

    const uninstall = compileWidgetsRequest(
      widgetsUninstallId,
      { widget_code: 'demo_widget' },
      account.identity.accountId,
      signal,
    );
    expect(uninstall).toMatchObject({
      method: 'DELETE',
      path: '/api/v4/widgets/demo_widget',
      effect: 'delete-or-unlink',
      headers: { accept: 'application/json' },
    });
    expect(uninstall.retryPolicy).toBeUndefined();
    expect(uninstall.body).toBeUndefined();
  });

  it('preserves HAL-shaped JSON and maps statuses and mutation response failures', () => {
    const listValue = { _embedded: { widgets: [{ code: 'demo_widget', id: 7 }] }, _links: {} };
    expect(parseWidgetsResponse(widgetsListId, response(listValue))).toMatchObject({
      outcome: 'success',
      value: listValue,
    });
    expect(
      parseWidgetsResponse(widgetsGetByCodeId, response({ code: 'demo_widget' }), 'demo_widget'),
    ).toMatchObject({ outcome: 'success' });
    expect(
      parseWidgetsResponse(
        widgetsInstallId,
        response({ code: 'demo_widget', settings: { enabled: true } }),
        { expectedWidgetCode: 'demo_widget' },
      ),
    ).toMatchObject({ outcome: 'success' });
    expect(
      parseWidgetsResponse(widgetsUninstallId, response({ _embedded: {}, _links: {} })),
    ).toMatchObject({
      outcome: 'success',
    });
    expect(parseWidgetsResponse(widgetsUninstallId, response(undefined, 204))).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
    });
    expect(parseWidgetsResponse(widgetsListId, response(undefined))).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE', retryability: 'never' },
    });
    expect(parseWidgetsResponse(widgetsListId, response({}, 204))).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE', retryability: 'never' },
    });
    expect(parseWidgetsResponse(widgetsGetByCodeId, response(undefined))).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE', retryability: 'never' },
    });
    expect(parseWidgetsResponse(widgetsGetByCodeId, response({}, 201))).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE', retryability: 'never' },
    });
    expect(parseWidgetsResponse(widgetsInstallId, response(undefined))).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
    });
    expect(parseWidgetsResponse(widgetsInstallId, response({}, 201))).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
    });
    expect(parseWidgetsResponse(widgetsInstallId, response({}, 204))).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
    });
    expect(parseWidgetsResponse(widgetsUninstallId, response(undefined))).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME' },
    });
    expect(parseWidgetsResponse(widgetsUninstallId, response({}, 201))).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
    });
    expect(parseWidgetsResponse(widgetsUninstallId, response({}, 500))).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', status: 500, retryability: 'after-reconciliation' },
    });
    expect(parseWidgetsResponse(widgetsListId, response({ error: 'invalid' }, 422))).toMatchObject({
      outcome: 'error',
      error: { code: 'VALIDATION_ERROR', status: 422, retryability: 'never' },
    });
    expect(parseWidgetsResponse(widgetsListId, response({ error: 'busy' }, 429))).toMatchObject({
      outcome: 'error',
      error: { code: 'THROTTLED', status: 429, retryability: 'safe' },
    });
    expect(parseWidgetsResponse(widgetsListId, response({ error: 'busy' }, 408))).toMatchObject({
      outcome: 'error',
      error: { code: 'TIMEOUT', status: 408, retryability: 'safe' },
    });
    expect(parseWidgetsResponse(widgetsInstallId, response({ error: 'busy' }, 408))).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', status: 408, retryability: 'after-reconciliation' },
    });
    expect(
      parseWidgetsResponse(widgetsUninstallId, response({ error: 'busy' }, 408)),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', status: 408, retryability: 'after-reconciliation' },
    });
    expect(
      parseWidgetsResponse(widgetsInstallId, response({ code: 'other_widget' }), {
        expectedWidgetCode: 'demo_widget',
      }),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
    });
    expect(parseWidgetsResponse(widgetsListId, response({}, 200, 'text/plain'))).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE' },
    });
  });

  it('dispatches only through the supplied account transport and reports one dispatch', async () => {
    const captures: TransportRequest[] = [];
    const composition = composeWidgets(generatedRegistry, {
      request: (request, observer) => {
        captures.push(request);
        observer?.onDispatch();
        return Promise.resolve(response({ code: 'demo_widget' }));
      },
    });
    const handlers = createWidgetsWorkflowHandlers(
      {
        request: (request, observer) => {
          captures.push(request);
          observer?.onDispatch();
          return Promise.resolve(response({ code: 'demo_widget' }));
        },
      },
      undefined,
      composition.registry,
    );
    const operation = composition.registry.operations[widgetsInstallId];
    if (operation === undefined) throw new Error('widget install operation missing');
    let observations = 0;
    const output = await handlers[widgetsInstallId]?.({
      operation,
      arguments: { widget_code: 'demo_widget', body: { enabled: true } },
      accountId: account.identity.accountId,
      signal,
      observer: { onDispatch: () => (observations += 1) },
    });
    expect(output).toMatchObject({ dispatched: true, result: { outcome: 'success' } });
    expect(observations).toBe(1);
    expect(captures).toHaveLength(1);
  });
});
