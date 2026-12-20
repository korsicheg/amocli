import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import {
  shortLinksCreateId,
  compileShortLinksRequest,
  composeShortLinks,
  correlateShortLinksArguments,
  isShortLinksDestinationAllowed,
  normalizeShortLinksDestinationPolicy,
  parseShortLinksResponse,
} from '../../../../src/operations/communication/short-links/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import type { BoundedHttpResponse, TransportRequest } from '../../../../src/transport/client.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
const signal = new AbortController().signal;

function response(
  value: unknown,
  status = 200,
  contentType = 'application/hal+json',
): BoundedHttpResponse {
  const body =
    value === undefined ? new Uint8Array() : new TextEncoder().encode(JSON.stringify(value));
  return {
    status,
    statusText: status === 200 ? 'OK' : 'Unavailable',
    headers: new Headers(contentType === '' ? {} : { 'content-type': contentType }),
    url: 'https://example.amocrm.ru/api/v4/short_links',
    body,
    attempts: 1,
    text: () => new TextDecoder().decode(body),
    json: () => JSON.parse(new TextDecoder().decode(body)) as unknown,
  };
}

function item(entityId = 321, accountId = 12345, url = 'https://amo.sh/ABC123') {
  return {
    url,
    account_id: accountId,
    metadata: { entity_type: 'contacts', entity_id: entityId },
  };
}

function responseValue(items = [item()]) {
  return {
    _links: { self: { href: '/api/v4/short_links' } },
    _embedded: { short_links: items },
  };
}

function argumentsValue(url = 'https://trusted.example/docs/start', entityId = 321) {
  return {
    body: [{ url, metadata: { entity_type: 'contacts', entity_id: entityId } }],
  };
}

describe('short-link wire workflows', () => {
  it('emits the exact route, root-array body, HAL response media type and no retry policy', () => {
    const request = compileShortLinksRequest(
      shortLinksCreateId,
      argumentsValue(),
      account.identity.accountId,
      signal,
      { allowedDestinationOrigins: ['https://trusted.example'] },
    );
    expect(request).toMatchObject({
      accountId: '12345',
      method: 'POST',
      path: '/api/v4/short_links',
      effect: 'create-or-action',
      operationId: shortLinksCreateId,
      headers: { accept: 'application/hal+json', 'content-type': 'application/json' },
      body: JSON.stringify(argumentsValue().body),
      signal,
    });
    expect(request.retryPolicy).toBeUndefined();
    expect(correlateShortLinksArguments(argumentsValue())).toEqual({
      count: 1,
      entityKeys: ['contacts:321'],
    });
  });

  it('enforces the trusted allowlist for every batch item and public HTTPS boundaries', () => {
    expect(
      isShortLinksDestinationAllowed('https://trusted.example/path', {
        allowedDestinationOrigins: ['https://trusted.example'],
      }),
    ).toBe(true);
    expect(
      isShortLinksDestinationAllowed('https://trusted.example/other', {
        allowedDestinationUrls: ['https://trusted.example/path'],
      }),
    ).toBe(false);
    expect(
      isShortLinksDestinationAllowed('https://unlisted.example/path', {
        allowedDestinationOrigins: ['https://trusted.example'],
      }),
    ).toBe(false);
    expect(() =>
      compileShortLinksRequest(
        shortLinksCreateId,
        argumentsValue(),
        account.identity.accountId,
        signal,
      ),
    ).toThrow('allowlist');
    for (const value of [
      'http://trusted.example/path',
      'https://localhost/path',
      'https://127.0.0.1/path',
      'https://trusted.example:8443/path',
      'https://trusted.example/path#fragment',
    ]) {
      expect(() =>
        compileShortLinksRequest(
          shortLinksCreateId,
          argumentsValue(value),
          account.identity.accountId,
          signal,
          { allowedDestinationOrigins: ['https://trusted.example'] },
        ),
      ).toThrow();
    }
    expect(
      normalizeShortLinksDestinationPolicy({
        allowedDestinationOrigins: ['https://trusted.example'],
      }),
    ).toEqual({ allowedOrigins: ['https://trusted.example'], allowedUrls: [] });
  });

  it('requires a nonempty returned collection and correlates real URLs and metadata', () => {
    expect(
      parseShortLinksResponse(shortLinksCreateId, response(responseValue()), {
        count: 1,
        entityKeys: ['contacts:321'],
        expectedAccountId: '12345',
      }),
    ).toMatchObject({
      outcome: 'success',
      value: { _embedded: { short_links: [{ url: 'https://amo.sh/ABC123' }] } },
    });
    expect(
      parseShortLinksResponse(shortLinksCreateId, response(responseValue([item(999)])), {
        count: 1,
        entityKeys: ['contacts:321'],
        expectedAccountId: '12345',
      }),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-correlation-invalid' } },
    });
    expect(parseShortLinksResponse(shortLinksCreateId, response({}))).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
    });
    expect(
      parseShortLinksResponse(shortLinksCreateId, response({ _embedded: { short_links: [] } })),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
    });
  });

  it('requires the documented 200 HAL response and leaves ambiguous mutations unretried', () => {
    expect(
      parseShortLinksResponse(shortLinksCreateId, response(responseValue(), 400)),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'VALIDATION_ERROR', retryability: 'never', status: 400 },
    });
    expect(
      parseShortLinksResponse(shortLinksCreateId, response(responseValue(), 401)),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'AUTHENTICATION_ERROR', status: 401 },
    });
    expect(
      parseShortLinksResponse(shortLinksCreateId, response(responseValue(), 429)),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'THROTTLED', retryability: 'never', status: 429 },
    });
    for (const status of [408, 500, 502, 503, 504]) {
      expect(
        parseShortLinksResponse(shortLinksCreateId, response(responseValue(), status)),
      ).toMatchObject({
        outcome: 'error',
        error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation', status },
      });
    }
    for (const invalid of [
      response(undefined),
      response(responseValue(), 201),
      response(responseValue(), 200, 'application/json'),
      response(responseValue([item(321, 12345, 'not-a-url')])),
    ]) {
      expect(parseShortLinksResponse(shortLinksCreateId, invalid)).toMatchObject({
        outcome: 'error',
        error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
      });
    }
  });

  it('reports one dispatch and preserves unknown outcome after a dispatched failure', async () => {
    const captures: TransportRequest[] = [];
    const composition = composeShortLinks(
      generatedRegistry,
      {
        request: (request, observer) => {
          captures.push(request);
          observer?.onDispatch();
          return Promise.resolve(response(responseValue()));
        },
      },
      { allowedDestinationOrigins: ['https://trusted.example'] },
    );
    const output = await composition.customWorkflowHandlers[shortLinksCreateId]?.({
      operation: composition.registry.operations[shortLinksCreateId]!,
      arguments: argumentsValue(),
      accountId: account.identity.accountId,
      signal,
      observer: { onDispatch: () => undefined },
    });
    expect(output).toMatchObject({ dispatched: true, result: { outcome: 'success' } });
    expect(captures).toHaveLength(1);

    const failureComposition = composeShortLinks(
      generatedRegistry,
      {
        request: (_request, observer) => {
          observer?.onDispatch();
          return Promise.reject(new Error('connection lost after dispatch'));
        },
      },
      { allowedDestinationOrigins: ['https://trusted.example'] },
    );
    const failure = await failureComposition.customWorkflowHandlers[shortLinksCreateId]?.({
      operation: failureComposition.registry.operations[shortLinksCreateId]!,
      arguments: argumentsValue(),
      accountId: account.identity.accountId,
      signal,
      observer: { onDispatch: () => undefined },
    });
    expect(failure).toMatchObject({
      dispatched: true,
      result: { outcome: 'error', error: { code: 'UNKNOWN_OUTCOME' } },
    });
  });
});
