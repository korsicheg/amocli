import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import {
  websiteButtonsConnectOnlineChatId,
  websiteButtonsCreateId,
  websiteButtonsGetBySourceIdId,
  websiteButtonsListId,
  websiteButtonsUpdateId,
  compileWebsiteButtonsRequest,
  composeWebsiteButtons,
  createWebsiteButtonsWorkflowHandlers,
  parseWebsiteButtonsResponse,
} from '../../../../src/operations/admin/website-buttons/index.js';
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
    statusText: status === 200 ? 'OK' : status === 204 ? 'No Content' : 'Unavailable',
    headers: new Headers(contentType === '' ? {} : { 'content-type': contentType }),
    url: 'https://example.amocrm.com/api/v4/website_buttons',
    body,
    attempts: 1,
    text: () => new TextDecoder().decode(body),
    json: () => JSON.parse(new TextDecoder().decode(body)) as unknown,
  };
}

function button(sourceId = 42, accountId = 12345) {
  return {
    account_id: accountId,
    source_id: sourceId,
    button_id: 7,
    name: 'CRM Plugin',
    creation_status: 'created',
    is_duplication_control_enabled: true,
    pipeline_id: 9,
    script: 'data only',
  };
}

function listResponse(items: readonly Record<string, unknown>[] = [button()]) {
  return { _embedded: { website_buttons: items }, _links: {}, _page: 1 };
}

describe('website-button wire workflows', () => {
  it('emits exact routes, query order, JSON bodies, and safe-read-only retry', () => {
    const list = compileWebsiteButtonsRequest(
      websiteButtonsListId,
      { with: 'services', page: 2, limit: 50 },
      account.identity.accountId,
      signal,
    );
    expect(list).toMatchObject({
      method: 'GET',
      path: '/api/v4/website_buttons',
      effect: 'read',
      operationId: websiteButtonsListId,
      headers: { accept: 'application/json' },
      signal,
    });
    expect((list.query as URLSearchParams).toString()).toBe('with=services&page=2&limit=50');
    expect(list.retryPolicy).toMatchObject({
      mode: 'safe-only',
      maxAttempts: 3,
      totalDeadlineMs: 30_000,
      retryableMethods: ['GET'],
      retryableEffects: ['read'],
      retryableStatusCodes: [408, 429, 500, 502, 503, 504],
      honorRetryAfter: true,
    });

    const get = compileWebsiteButtonsRequest(
      websiteButtonsGetBySourceIdId,
      { source_id: Number.MAX_SAFE_INTEGER, with: 'script' },
      account.identity.accountId,
      signal,
    );
    expect(get).toMatchObject({
      method: 'GET',
      path: '/api/v4/website_buttons/9007199254740991',
      headers: { accept: 'application/json' },
    });
    expect((get.query as URLSearchParams).toString()).toBe('with=script');

    const create = compileWebsiteButtonsRequest(
      websiteButtonsCreateId,
      {
        body: {
          pipeline_id: 9,
          trusted_websites: ['amocrm.ru'],
          is_used_in_app: true,
        },
      },
      account.identity.accountId,
      signal,
    );
    expect(create).toMatchObject({
      method: 'POST',
      path: '/api/v4/website_buttons',
      effect: 'create-or-action',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: '{"pipeline_id":9,"trusted_websites":["amocrm.ru"],"is_used_in_app":true}',
      signal,
    });
    expect(create.retryPolicy).toBeUndefined();

    const update = compileWebsiteButtonsRequest(
      websiteButtonsUpdateId,
      { source_id: 42, body: { trusted_websites: { add: ['kommo.com'] } } },
      account.identity.accountId,
      signal,
    );
    expect(update).toMatchObject({
      method: 'PATCH',
      path: '/api/v4/website_buttons/42',
      effect: 'update',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: '{"trusted_websites":{"add":["kommo.com"]}}',
      signal,
    });
    expect(update.retryPolicy).toBeUndefined();

    const connect = compileWebsiteButtonsRequest(
      websiteButtonsConnectOnlineChatId,
      { source_id: 42 },
      account.identity.accountId,
      signal,
    );
    expect(connect).toMatchObject({
      method: 'POST',
      path: '/api/v4/website_buttons/42/online_chat',
      effect: 'create-or-action',
      headers: { accept: 'application/json' },
      signal,
    });
    expect(connect.body).toBeUndefined();
    expect(connect.retryPolicy).toBeUndefined();

    expect(() =>
      compileWebsiteButtonsRequest(
        websiteButtonsUpdateId,
        { source_id: 42, body: { trusted_websites: { add: ['https://example.test'] } } },
        account.identity.accountId,
        signal,
      ),
    ).toThrow();
    expect(() =>
      compileWebsiteButtonsRequest(
        websiteButtonsCreateId,
        { body: { pipeline_id: 9, trusted_websites: ['https://user:pass@example.test'] } },
        account.identity.accountId,
        signal,
      ),
    ).toThrow();
  });

  it('requires documented 200 JSON responses and preserves account/source correlation', () => {
    expect(
      parseWebsiteButtonsResponse(websiteButtonsListId, response(listResponse()), {
        expectedAccountId: account.identity.accountId,
      }),
    ).toMatchObject({ outcome: 'success' });
    expect(
      parseWebsiteButtonsResponse(websiteButtonsGetBySourceIdId, response(button()), {
        expectedAccountId: account.identity.accountId,
        expectedSourceId: 42,
      }),
    ).toMatchObject({ outcome: 'success' });
    expect(
      parseWebsiteButtonsResponse(websiteButtonsGetBySourceIdId, response(button(43)), {
        expectedAccountId: account.identity.accountId,
        expectedSourceId: 42,
      }),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE', details: { reason: 'response-correlation-invalid' } },
    });
    expect(
      parseWebsiteButtonsResponse(
        websiteButtonsListId,
        response(listResponse([button(42, 99999)])),
        {
          expectedAccountId: account.identity.accountId,
        },
      ),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE', details: { reason: 'response-correlation-invalid' } },
    });
    expect(
      parseWebsiteButtonsResponse(websiteButtonsCreateId, response({ source_id: 42 })),
    ).toMatchObject({ outcome: 'success' });
    expect(
      parseWebsiteButtonsResponse(websiteButtonsConnectOnlineChatId, response({})),
    ).toMatchObject({
      outcome: 'success',
    });

    for (const operationId of [
      websiteButtonsListId,
      websiteButtonsGetBySourceIdId,
      websiteButtonsCreateId,
      websiteButtonsUpdateId,
      websiteButtonsConnectOnlineChatId,
    ]) {
      for (const status of [408, 500, 503]) {
        expect(
          parseWebsiteButtonsResponse(operationId, response({ error: 'ambiguous' }, status)),
        ).toMatchObject({
          outcome: 'error',
          error: {
            code:
              operationId === websiteButtonsListId || operationId === websiteButtonsGetBySourceIdId
                ? status === 408
                  ? 'TIMEOUT'
                  : 'UPSTREAM_FAILURE'
                : 'UNKNOWN_OUTCOME',
            status,
          },
        });
      }
      expect(parseWebsiteButtonsResponse(operationId, response({}, 201))).toMatchObject({
        outcome: 'error',
        error: {
          code:
            operationId === websiteButtonsListId || operationId === websiteButtonsGetBySourceIdId
              ? 'UPSTREAM_FAILURE'
              : 'UNKNOWN_OUTCOME',
          status: 201,
        },
      });
      expect(
        parseWebsiteButtonsResponse(operationId, response({}, 200, 'text/plain')),
      ).toMatchObject({
        outcome: 'error',
        error: { details: { reason: 'response-media-type-invalid' } },
      });
      expect(parseWebsiteButtonsResponse(operationId, response(undefined))).toMatchObject({
        outcome: 'error',
        error: {
          details: {
            reason:
              operationId === websiteButtonsListId || operationId === websiteButtonsGetBySourceIdId
                ? 'empty-read-response'
                : 'empty-mutation-response',
          },
        },
      });
    }
    expect(parseWebsiteButtonsResponse(websiteButtonsCreateId, response({}, 400))).toMatchObject({
      outcome: 'error',
      error: { code: 'VALIDATION_ERROR', retryability: 'never', status: 400 },
    });
    expect(parseWebsiteButtonsResponse(websiteButtonsCreateId, response({}, 403))).toMatchObject({
      outcome: 'error',
      error: { code: 'AUTHENTICATION_ERROR', details: { reason: 'upstream-rights' } },
    });
    expect(parseWebsiteButtonsResponse(websiteButtonsCreateId, response({}, 429))).toMatchObject({
      outcome: 'error',
      error: { code: 'THROTTLED', retryability: 'never' },
    });
  });

  it('returns one unknown outcome after a dispatched mutation failure without retry', async () => {
    const captures: TransportRequest[] = [];
    const composition = composeWebsiteButtons(generatedRegistry, {
      request: (request, observer) => {
        captures.push(request);
        observer?.onDispatch();
        return Promise.reject(new Error('connection lost after dispatch'));
      },
    });
    const operation = composition.registry.operations[websiteButtonsConnectOnlineChatId];
    if (operation === undefined) throw new Error('website-button operation missing');
    const handlers = createWebsiteButtonsWorkflowHandlers(
      {
        request: (request, observer) => {
          captures.push(request);
          observer?.onDispatch();
          return Promise.reject(new Error('connection lost after dispatch'));
        },
      },
      undefined,
      composition.registry,
    );
    const output = await handlers[websiteButtonsConnectOnlineChatId]?.({
      operation,
      arguments: { source_id: 42 },
      accountId: account.identity.accountId,
      signal,
      observer: { onDispatch: () => undefined },
    });
    expect(output).toMatchObject({
      dispatched: true,
      result: {
        outcome: 'error',
        error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
      },
    });
    expect(captures).toHaveLength(1);
    expect(captures[0]).toMatchObject({
      method: 'POST',
      path: '/api/v4/website_buttons/42/online_chat',
    });
    expect(captures[0]?.retryPolicy).toBeUndefined();
    expect(captures[0]?.retryPolicy).toBeUndefined();
  });
});
