import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import type { ExecutorTransport } from '../../../../src/executor/types.js';
import {
  compileUnsortedResolutionRequest,
  composeUnsortedResolution,
  createUnsortedResolutionWorkflowHandlers,
  parseUnsortedResolutionResponse,
  unsortedAcceptId,
  unsortedDeclineId,
  unsortedLinkId,
} from '../../../../src/operations/leads/unsorted-resolution/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import type {
  BoundedHttpResponse,
  TransportDispatchObserver,
  TransportRequest,
} from '../../../../src/transport/client.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
const signal = new AbortController().signal;

function response(
  value: unknown,
  status = 200,
  mediaType = 'application/json',
): BoundedHttpResponse {
  const body = new TextEncoder().encode(JSON.stringify(value));
  return {
    status,
    statusText: status === 200 ? 'OK' : 'Failure',
    headers: new Headers({ 'content-type': mediaType }),
    url: 'https://example.amocrm.com/api/v4/leads/unsorted/chat-1',
    body,
    attempts: 1,
    text: () => new TextDecoder().decode(body),
    json: () => JSON.parse(new TextDecoder().decode(body)) as unknown,
  };
}

function emptyResponse(status = 204): BoundedHttpResponse {
  const body = new Uint8Array();
  return {
    status,
    statusText: 'No Content',
    headers: new Headers(),
    url: 'https://example.amocrm.com/api/v4/leads/unsorted/chat-1',
    body,
    attempts: 1,
    text: () => '',
    json: () => undefined,
  };
}

function captureTransport(
  result: BoundedHttpResponse,
  captures: TransportRequest[],
): ExecutorTransport {
  return {
    request: (request, observer?: TransportDispatchObserver) => {
      captures.push(request);
      observer?.onDispatch();
      return Promise.resolve(result);
    },
  };
}

const resolutionResponse = {
  uid: 'chat-1',
  category: 'chats',
  pipeline_id: 10,
  created_at: 1700000000,
  _embedded: { leads: [{ id: 101 }] },
};
const linkResponse = { uid: 'chat-1', _embedded: { leads: [{ id: 101 }] } };

describe('unsorted resolution wire workflows', () => {
  it('emits exact action paths, body bytes, headers, and no retry policy', () => {
    const accept = compileUnsortedResolutionRequest(
      unsortedAcceptId,
      { uid: 'chat/1', body: { user_id: 7, status_id: 42 } },
      account.identity.accountId,
      signal,
    );
    expect(accept).toMatchObject({
      method: 'POST',
      path: '/api/v4/leads/unsorted/chat%2F1/accept',
      effect: 'create-or-action',
      operationId: unsortedAcceptId,
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: '{"user_id":7,"status_id":42}',
    });
    expect(accept.retryPolicy).toBeUndefined();

    const link = compileUnsortedResolutionRequest(
      unsortedLinkId,
      { uid: 'chat-1' },
      account.identity.accountId,
      signal,
    );
    expect(link).toEqual({
      accountId: '12345',
      method: 'POST',
      path: '/api/v4/leads/unsorted/chat-1/link',
      effect: 'create-or-action',
      operationId: unsortedLinkId,
      headers: { accept: 'application/json' },
      signal,
    });
    expect(link.body).toBeUndefined();
    expect(link.retryPolicy).toBeUndefined();

    const decline = compileUnsortedResolutionRequest(
      unsortedDeclineId,
      { uid: 'chat-1', body: { user_id: 7 } },
      account.identity.accountId,
      signal,
    );
    expect(decline).toMatchObject({
      method: 'DELETE',
      path: '/api/v4/leads/unsorted/chat-1/decline',
      effect: 'delete-or-unlink',
      operationId: unsortedDeclineId,
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: '{"user_id":7}',
    });
    expect(decline.retryPolicy).toBeUndefined();
  });

  it('preserves the bodyless link and parses the evidenced responses', async () => {
    const captures: TransportRequest[] = [];
    const composition = composeUnsortedResolution(
      generatedRegistry,
      captureTransport(response(linkResponse), captures),
    );
    const linkOperation = composition.registry.operations[unsortedLinkId];
    const linkHandler = composition.customWorkflowHandlers[unsortedLinkId];
    if (linkOperation === undefined || linkHandler === undefined) {
      throw new Error('link operation or handler missing');
    }
    const linkOutput = await linkHandler({
      operation: linkOperation,
      arguments: { uid: 'chat-1' },
      accountId: account.identity.accountId,
      signal,
      observer: { onDispatch: () => undefined },
    });
    expect(linkOutput).toMatchObject({ dispatched: true, result: { outcome: 'success' } });
    expect(captures[0]).toMatchObject({
      method: 'POST',
      path: '/api/v4/leads/unsorted/chat-1/link',
      headers: { accept: 'application/json' },
    });
    expect(captures[0]?.body).toBeUndefined();

    const handlers = createUnsortedResolutionWorkflowHandlers({
      request: (request, observer) => {
        observer?.onDispatch();
        return Promise.resolve(
          request.method === 'DELETE' ? response(resolutionResponse) : response(resolutionResponse),
        );
      },
    });
    const acceptOperation = generatedRegistry.operations[unsortedAcceptId];
    const acceptHandler = handlers[unsortedAcceptId];
    if (acceptOperation === undefined || acceptHandler === undefined) {
      throw new Error('accept operation or handler missing');
    }
    const acceptOutput = await acceptHandler({
      operation: acceptOperation,
      arguments: { uid: 'chat-1', body: { status_id: 42 } },
      accountId: account.identity.accountId,
      signal,
      observer: { onDispatch: () => undefined },
    });
    expect(acceptOutput.result.outcome).toBe('success');
  });

  it('normalizes known failures, unknown statuses, and official DELETE 204 behavior', () => {
    expect(
      parseUnsortedResolutionResponse(unsortedAcceptId, response({ title: 'bad' }, 400)),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'VALIDATION_ERROR', retryability: 'never', status: 400 },
    });
    expect(
      parseUnsortedResolutionResponse(unsortedLinkId, response({ title: 'auth' }, 401)),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'AUTHENTICATION_ERROR', retryability: 'never', status: 401 },
    });
    expect(
      parseUnsortedResolutionResponse(unsortedAcceptId, response({ title: 'busy' }, 408)),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'TIMEOUT', retryability: 'after-reconciliation', status: 408 },
    });
    expect(
      parseUnsortedResolutionResponse(unsortedDeclineId, response({ title: 'busy' }, 429)),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'THROTTLED', retryability: 'never', status: 429 },
    });
    expect(
      parseUnsortedResolutionResponse(unsortedLinkId, response({ title: 'unknown' }, 418)),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE', retryability: 'never', status: 418 },
    });
    expect(parseUnsortedResolutionResponse(unsortedDeclineId, emptyResponse())).toMatchObject({
      outcome: 'success',
    });
    expect(parseUnsortedResolutionResponse(unsortedAcceptId, emptyResponse())).toMatchObject({
      outcome: 'error',
      error: {
        code: 'UNKNOWN_OUTCOME',
        retryability: 'after-reconciliation',
        status: 204,
        details: { reason: 'empty-mutation-response' },
      },
    });
    expect(
      parseUnsortedResolutionResponse(
        unsortedAcceptId,
        response({ ...resolutionResponse, uid: 'other' }),
        'chat-1',
      ),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE', details: { reason: 'response-uid-mismatch' } },
    });
    expect(
      parseUnsortedResolutionResponse(unsortedAcceptId, response({ uid: 'chat-1' })),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE', details: { reason: 'response-schema-invalid' } },
    });
  });

  it('returns unknown outcome after a dispatched transport failure without retrying', async () => {
    let dispatches = 0;
    const transport: ExecutorTransport = {
      request: (_request, observer) => {
        dispatches += 1;
        observer?.onDispatch();
        return Promise.reject(new Error('connection lost after dispatch'));
      },
    };
    const composition = composeUnsortedResolution(generatedRegistry, transport);
    const operation = composition.registry.operations[unsortedLinkId];
    const handler = composition.customWorkflowHandlers[unsortedLinkId];
    if (operation === undefined || handler === undefined) throw new Error('link handler missing');
    const output = await handler({
      operation,
      arguments: { uid: 'chat-1' },
      accountId: account.identity.accountId,
      signal,
      observer: { onDispatch: () => undefined },
    });
    expect(output).toMatchObject({
      dispatched: true,
      result: { outcome: 'error', error: { code: 'UNKNOWN_OUTCOME' } },
    });
    expect(dispatches).toBe(1);
  });
});
