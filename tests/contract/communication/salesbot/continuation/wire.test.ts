import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../../src/account/index.js';
import {
  WidgetBotContinue_continue,
  compileWidgetBotContinueRequest,
  composeWidgetBotContinue,
  parseWidgetBotContinueResponse,
} from '../../../../../src/operations/communication/salesbot/continuation/index.js';
import { generatedRegistry } from '../../../../../src/registry/generated/registry.js';
import type { BoundedHttpResponse, TransportRequest } from '../../../../../src/transport/client.js';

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
    statusText: status === 200 ? 'OK' : 'Unavailable',
    headers: new Headers(contentType === '' ? {} : { 'content-type': contentType }),
    url: 'https://example.amocrm.ru/api/v4/salesbot/7/continue/9',
    body,
    attempts: 1,
    text: () => new TextDecoder().decode(body),
    json: () => JSON.parse(new TextDecoder().decode(body)) as unknown,
  };
}

function argumentsValue() {
  return {
    bot_type: 'salesbot',
    bot_id: 7,
    continue_id: 9,
    body: { data: { answer: 'approved' } },
  };
}

describe('widget bot continuation wire workflows', () => {
  it('emits the exact continuation route and JSON body without a retry policy', () => {
    const request = compileWidgetBotContinueRequest(
      WidgetBotContinue_continue,
      argumentsValue(),
      account.identity.accountId,
      signal,
    );
    expect(request).toMatchObject({
      accountId: '12345',
      method: 'POST',
      path: '/api/v4/salesbot/7/continue/9',
      effect: 'create-or-action',
      operationId: WidgetBotContinue_continue,
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: '{"data":{"answer":"approved"}}',
      signal,
    });
    expect(request.retryPolicy).toBeUndefined();
    expect(() =>
      compileWidgetBotContinueRequest(
        WidgetBotContinue_continue,
        { ...argumentsValue(), body: { execute_handlers: [{ handler: 'unsafe' }] } },
        account.identity.accountId,
        signal,
      ),
    ).toThrow('execute_handlers');
  });

  it('requires an explicit allowlist for URL-bearing target or callback data', () => {
    const args = {
      ...argumentsValue(),
      body: { data: { callback_url: 'https://hooks.example.test/callback' } },
    };
    expect(() =>
      compileWidgetBotContinueRequest(
        WidgetBotContinue_continue,
        args,
        account.identity.accountId,
        signal,
      ),
    ).toThrow('allowlist');
    const allowed = compileWidgetBotContinueRequest(
      WidgetBotContinue_continue,
      args,
      account.identity.accountId,
      signal,
      undefined,
      { allowedCallbackOrigins: ['https://hooks.example.test'] },
    );
    expect(allowed.body).toBe(JSON.stringify(args.body));
  });

  it('detects trimmed URL candidates but preserves opaque non-URL data', () => {
    const whitespaceUrl = {
      ...argumentsValue(),
      body: { data: { callback_url: ' https://hooks.example.test/callback' } },
    };
    expect(() =>
      compileWidgetBotContinueRequest(
        WidgetBotContinue_continue,
        whitespaceUrl,
        account.identity.accountId,
        signal,
        { allowedCallbackOrigins: ['https://hooks.example.test'] },
      ),
    ).toThrow('whitespace');

    const opaque = {
      ...argumentsValue(),
      body: { data: { note: ' https://unlisted.example.test/callback ' } },
    };
    expect(
      compileWidgetBotContinueRequest(
        WidgetBotContinue_continue,
        opaque,
        account.identity.accountId,
        signal,
      ).body,
    ).toBe(JSON.stringify(opaque.body));
  });

  it('maps exact success, known denials, and all ambiguous mutation responses', () => {
    expect(parseWidgetBotContinueResponse(WidgetBotContinue_continue, response({}))).toMatchObject({
      outcome: 'success',
      value: {},
    });
    expect(
      parseWidgetBotContinueResponse(WidgetBotContinue_continue, response({}, 400)),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'VALIDATION_ERROR', retryability: 'never', status: 400 },
    });
    expect(
      parseWidgetBotContinueResponse(WidgetBotContinue_continue, response({}, 401)),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'AUTHENTICATION_ERROR', status: 401 },
    });
    expect(
      parseWidgetBotContinueResponse(WidgetBotContinue_continue, response({}, 402)),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'FEATURE_UNAVAILABLE', status: 402 },
    });
    expect(
      parseWidgetBotContinueResponse(WidgetBotContinue_continue, response({}, 429)),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'THROTTLED', retryability: 'never', status: 429 },
    });
    for (const status of [408, 500, 502, 503, 504]) {
      expect(
        parseWidgetBotContinueResponse(WidgetBotContinue_continue, response({}, status)),
      ).toMatchObject({
        outcome: 'error',
        error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation', status },
      });
    }
    for (const invalid of [
      response(undefined),
      response({}, 201),
      response({}, 204),
      response({}, 200, 'text/plain'),
      response({ _links: [] }),
    ]) {
      expect(parseWidgetBotContinueResponse(WidgetBotContinue_continue, invalid)).toMatchObject({
        outcome: 'error',
        error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
      });
    }
  });

  it('keeps continuation behind server-side classification and confirmation before dispatch', async () => {
    let dispatches = 0;
    const captures: TransportRequest[] = [];
    const transport = {
      request: (request: TransportRequest, observer?: { onDispatch(): void }) => {
        dispatches += 1;
        captures.push(request);
        observer?.onDispatch();
        return Promise.resolve(response({}));
      },
    };
    const composition = composeWidgetBotContinue(generatedRegistry, transport);
    const executor = (await import('../../../../../src/executor/index.js')).createOperationExecutor(
      {
        account,
        registry: composition.registry,
        transport,
        customWorkflowHandlers: composition.customWorkflowHandlers,
        mutationFieldExtractors: composition.mutationFieldExtractors,
      },
    );
    const denied = await executor.execute({
      operationId: WidgetBotContinue_continue,
      arguments: argumentsValue(),
    });
    expect(denied).toMatchObject({
      outcome: 'error',
      error: { code: 'POLICY_DENIED', details: { reason: 'confirmation-required' } },
    });
    expect(dispatches).toBe(0);
    const allowed = await executor.execute({
      operationId: WidgetBotContinue_continue,
      confirmationProvided: true,
      arguments: argumentsValue(),
    });
    expect(allowed).toMatchObject({ outcome: 'success', value: {} });
    expect(dispatches).toBe(1);
    expect(captures[0]).toMatchObject({ method: 'POST', path: '/api/v4/salesbot/7/continue/9' });
  });
});
