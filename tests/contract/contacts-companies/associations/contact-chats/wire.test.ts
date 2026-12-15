import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../../src/account/index.js';
import type { ExecutorTransport } from '../../../../../src/executor/types.js';
import {
  compileContactChatsRequest,
  contactChatsLinkId,
  contactChatsListId,
  composeContactChats,
  createContactChatsWorkflowHandlers,
  parseContactChatsResponse,
} from '../../../../../src/operations/contacts-companies/associations/contact-chats/index.js';
import { generatedRegistry } from '../../../../../src/registry/generated/registry.js';
import type {
  BoundedHttpResponse,
  TransportDispatchObserver,
  TransportRequest,
} from '../../../../../src/transport/client.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
const signal = new AbortController().signal;
const chatId = 'd7a2842c-d926-43bc-a090-21ab410b8acb';
const secondChatId = '61aca544-27dd-4601-9f9e-67e3cbbba2e0';

function response(
  value: unknown,
  status = 200,
  contentType = 'application/json',
): BoundedHttpResponse {
  const body =
    value === undefined ? new Uint8Array() : new TextEncoder().encode(JSON.stringify(value));
  return {
    status,
    statusText: status === 200 ? 'OK' : 'Bad Request',
    headers: new Headers({ 'content-type': contentType }),
    url: 'https://example.amocrm.com/api/v4/contacts/chats',
    body,
    attempts: 1,
    text: () => new TextDecoder().decode(body),
    json: () => {
      if (value === undefined) throw new Error('empty response');
      return value;
    },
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

const linkedResponse = {
  _embedded: {
    chats: [
      { contact_id: 18738957, chat_id: chatId, request_id: 'link-1' },
      { contact_id: 18742731, chat_id: secondChatId },
    ],
  },
  _links: { self: { href: '/api/v4/contacts/chats' } },
};

describe('contact-chat association wire workflows', () => {
  it('emits exact CRM paths, direct SDK query bytes, root-array body bytes, and no mutation retry', () => {
    const list = compileContactChatsRequest(
      contactChatsListId,
      { contact_id: 18738957, chat_id: chatId },
      account.identity.accountId,
      signal,
    );
    expect(list).toMatchObject({
      accountId: '12345',
      method: 'GET',
      path: '/api/v4/contacts/chats',
      effect: 'read',
      operationId: contactChatsListId,
      headers: { accept: 'application/json' },
      signal,
    });
    expect(list.query).toBeInstanceOf(URLSearchParams);
    expect((list.query as URLSearchParams).toString()).toBe(
      `contact_id=18738957&chat_id=${encodeURIComponent(chatId)}`,
    );
    expect(list.body).toBeUndefined();
    expect(list.retryPolicy).toMatchObject({
      mode: 'safe-only',
      retryableMethods: ['GET'],
      retryableEffects: ['read'],
    });

    const body = [
      { chat_id: chatId, contact_id: 18738957, request_id: 'link-1' },
      { chat_id: secondChatId, contact_id: 18742731 },
    ];
    const link = compileContactChatsRequest(
      contactChatsLinkId,
      { body },
      account.identity.accountId,
      signal,
    );
    expect(link).toEqual({
      accountId: '12345',
      method: 'POST',
      path: '/api/v4/contacts/chats',
      effect: 'create-or-action',
      operationId: contactChatsLinkId,
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });
    expect(link.retryPolicy).toBeUndefined();
  });

  it('uses custom workflows for both routes and returns the exact response projection', async () => {
    const captures: TransportRequest[] = [];
    const composition = composeContactChats(
      generatedRegistry,
      captureTransport(response(linkedResponse), captures),
    );
    const handlers = createContactChatsWorkflowHandlers(
      {
        request: (request, observer) => {
          captures.push(request);
          observer?.onDispatch();
          return Promise.resolve(
            request.method === 'GET'
              ? response(linkedResponse)
              : response({
                  _embedded: {
                    chats: [{ contact_id: 18738957, chat_id: chatId, request_id: 'link-1' }],
                  },
                }),
          );
        },
      },
      undefined,
      composition.registry,
    );
    const list = await handlers[contactChatsListId]?.({
      operation: composition.registry.operations[contactChatsListId]!,
      arguments: { contact_id: 18738957 },
      accountId: account.identity.accountId,
      signal,
      observer: { onDispatch: () => undefined },
    });
    const link = await handlers[contactChatsLinkId]?.({
      operation: composition.registry.operations[contactChatsLinkId]!,
      arguments: { body: [{ contact_id: 18738957, chat_id: chatId, request_id: 'link-1' }] },
      accountId: account.identity.accountId,
      signal,
      observer: { onDispatch: () => undefined },
    });
    expect(list?.result.outcome).toBe('success');
    expect(link?.result.outcome).toBe('success');
    expect(captures.map((request) => [request.method, request.path, request.body])).toEqual([
      ['GET', '/api/v4/contacts/chats', undefined],
      [
        'POST',
        '/api/v4/contacts/chats',
        JSON.stringify([{ contact_id: 18738957, chat_id: chatId, request_id: 'link-1' }]),
      ],
    ]);
  });

  it('maps known upstream statuses and rejects malformed or uncorrelated mutation responses', () => {
    const correlation = {
      count: 1,
      pairs: [{ contactId: 18738957, chatId }],
      requestIds: ['link-1'],
    } as const;
    expect(parseContactChatsResponse(contactChatsListId, response(linkedResponse)).outcome).toBe(
      'success',
    );
    expect(
      parseContactChatsResponse(contactChatsListId, response({ error: 'unavailable' }, 402)),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'FEATURE_UNAVAILABLE', status: 402 },
    });
    expect(
      parseContactChatsResponse(contactChatsLinkId, response({ error: 'invalid' }, 422)),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'VALIDATION_ERROR', status: 422 },
    });
    expect(
      parseContactChatsResponse(contactChatsLinkId, response(undefined, 204), correlation),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation', status: 204 },
    });
    expect(
      parseContactChatsResponse(
        contactChatsLinkId,
        response({ _embedded: { chats: [{ contact_id: 18738957, chat_id: secondChatId }] } }),
        correlation,
      ),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-correlation-invalid' } },
    });
    expect(
      parseContactChatsResponse(
        contactChatsListId,
        response({ _embedded: { chats: [] } }, 200, 'text/plain'),
      ),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE', details: { reason: 'response-media-type-invalid' } },
    });
  });
});
