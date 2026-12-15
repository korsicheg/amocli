import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import {
  compileWebhookRequest,
  composeWebhooks,
  createWebhookWorkflowHandlers,
  parseWebhookResponse,
  webhookOperationIds,
} from '../../../../src/operations/integrations/webhooks/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import type { BoundedHttpResponse, TransportRequest } from '../../../../src/transport/client.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
const signal = new AbortController().signal;
const list = webhookOperationIds.Webhooks_list;
const subscribe = webhookOperationIds.Webhooks_subscribe;
const unsubscribe = webhookOperationIds.Webhooks_unsubscribe;
const callbackOptions = { allowedCallbackOrigins: ['https://hooks.example.com'] };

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
    url: 'https://example.amocrm.ru/api/v4/webhooks',
    body,
    attempts: 1,
    text: () => new TextDecoder().decode(body),
    json: () => JSON.parse(new TextDecoder().decode(body)) as unknown,
  };
}

describe('webhook wire workflows', () => {
  it('emits the exact list query and body-bearing webhook mutations without retries', () => {
    const listRequest = compileWebhookRequest(
      list,
      { filter: { destination: 'https://hooks.example.com/amo?account=1' } },
      account.identity.accountId,
      signal,
      callbackOptions,
    );
    expect(listRequest).toMatchObject({
      method: 'GET',
      path: '/api/v4/webhooks',
      effect: 'read',
      headers: { accept: 'application/json' },
    });
    expect((listRequest.query as URLSearchParams).toString()).toBe(
      'filter%5Bdestination%5D=https%3A%2F%2Fhooks.example.com%2Famo%3Faccount%3D1',
    );
    expect(listRequest.retryPolicy).toMatchObject({ mode: 'safe-only', maxAttempts: 3 });

    const subscribeRequest = compileWebhookRequest(
      subscribe,
      {
        body: {
          destination: 'https://hooks.example.com/amo',
          settings: ['add_lead', 'status_lead'],
          sort: 1,
        },
      },
      account.identity.accountId,
      signal,
      callbackOptions,
    );
    expect(subscribeRequest).toMatchObject({
      method: 'POST',
      path: '/api/v4/webhooks',
      effect: 'create-or-action',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: '{"destination":"https://hooks.example.com/amo","settings":["add_lead","status_lead"],"sort":1}',
    });
    expect(subscribeRequest.retryPolicy).toBeUndefined();

    const unsubscribeRequest = compileWebhookRequest(
      unsubscribe,
      { body: { destination: 'https://hooks.example.com/amo' } },
      account.identity.accountId,
      signal,
      callbackOptions,
    );
    expect(unsubscribeRequest).toMatchObject({
      method: 'DELETE',
      path: '/api/v4/webhooks',
      effect: 'delete-or-unlink',
      body: '{"destination":"https://hooks.example.com/amo"}',
    });
    expect(unsubscribeRequest.retryPolicy).toBeUndefined();
  });

  it('keeps known status errors separate from mutation unknown outcomes and accepts 204', () => {
    expect(parseWebhookResponse(list, response(undefined, 204))).toMatchObject({
      outcome: 'success',
    });
    expect(parseWebhookResponse(unsubscribe, response(undefined, 204))).toMatchObject({
      outcome: 'success',
    });
    expect(parseWebhookResponse(unsubscribe, response(undefined, 200))).toMatchObject({
      outcome: 'success',
    });
    expect(parseWebhookResponse(list, response({ error: 'invalid' }, 422))).toMatchObject({
      outcome: 'error',
      error: { code: 'VALIDATION_ERROR', status: 422, retryability: 'never' },
    });
    expect(parseWebhookResponse(subscribe, response({ error: 'busy' }, 429))).toMatchObject({
      outcome: 'error',
      error: { code: 'THROTTLED', status: 429, retryability: 'never' },
    });
    expect(
      parseWebhookResponse(
        subscribe,
        response({ destination: 'https://hooks.example.com/other', settings: ['add_lead'] }),
        {
          accountId: account.identity.accountId,
          expectedDestination: 'https://hooks.example.com/amo',
          callbackPolicy: {
            allowedCallbackOrigins: ['https://hooks.example.com'],
            allowedCallbackUrls: [],
          },
        },
      ),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
    });
    expect(parseWebhookResponse(subscribe, response({}, 200))).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
    });
    expect(parseWebhookResponse(subscribe, response({}, 200, 'text/plain'))).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME' },
    });
  });

  it('uses account-specific response checks and protects dispatch boundaries', async () => {
    const captures: TransportRequest[] = [];
    const composition = composeWebhooks(
      generatedRegistry,
      {
        request: (request, observer) => {
          captures.push(request);
          observer?.onDispatch();
          return Promise.resolve(
            response({
              id: 7,
              account_id: 12345,
              destination: 'https://hooks.example.com/amo',
              settings: ['add_lead'],
            }),
          );
        },
      },
      callbackOptions,
    );
    const handlers = createWebhookWorkflowHandlers(
      {
        request: (request, observer) => {
          captures.push(request);
          observer?.onDispatch();
          return Promise.resolve(
            response({
              id: 7,
              account_id: 12345,
              destination: 'https://hooks.example.com/amo',
              settings: ['add_lead'],
            }),
          );
        },
      },
      callbackOptions,
    );
    const operation = composition.registry.operations[subscribe];
    if (operation === undefined) throw new Error('webhook subscribe operation missing');
    const output = await handlers[subscribe]?.({
      operation,
      arguments: { body: { destination: 'https://hooks.example.com/amo', settings: ['add_lead'] } },
      accountId: account.identity.accountId,
      signal,
      observer: { onDispatch: () => undefined },
    });
    expect(output).toMatchObject({ dispatched: true, result: { outcome: 'success' } });
    expect(captures).toHaveLength(1);

    const defaultHandlers = createWebhookWorkflowHandlers({
      request: () => Promise.reject(new Error('must not dispatch')),
    });
    await expect(
      defaultHandlers[subscribe]?.({
        operation,
        arguments: {
          body: { destination: 'https://hooks.example.com/amo', settings: ['add_lead'] },
        },
        accountId: account.identity.accountId,
        signal,
        observer: { onDispatch: () => undefined },
      }),
    ).rejects.toThrow(/allowlist/iu);

    expect(
      parseWebhookResponse(
        list,
        response({
          _embedded: {
            webhooks: [{ account_id: 99999, destination: 'https://hooks.example.com/amo' }],
          },
        }),
        { accountId: account.identity.accountId },
      ),
    ).toMatchObject({ outcome: 'error', error: { code: 'UPSTREAM_FAILURE' } });
  });
});
