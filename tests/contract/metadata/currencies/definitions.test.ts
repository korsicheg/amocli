import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { operationIdentityFromId } from '../../../../src/contracts/operation.js';
import {
  CURRENCIES_COLLECTION_MAX,
  CURRENCIES_MAX_PAGE,
  currenciesGetId,
  compileCurrenciesRequest,
  composeCurrenciesRegistry,
  createCurrenciesWorkflowHandlers,
  currencyOperationDefinitions,
  currencyResponseValidators,
  normalizeCurrenciesOverlay,
  parseCurrenciesResponse,
  currenciesOperationIds,
} from '../../../../src/operations/metadata/currencies/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { validateOperationInput } from '../../../../src/registry/build.js';
import type { BoundedHttpResponse } from '../../../../src/transport/client.js';

const composed = composeCurrenciesRegistry(generatedRegistry);
const overlay = JSON.parse(
  readFileSync(
    new URL('../../../../specs/overlays/metadata/currencies/operations.json', import.meta.url),
    'utf8',
  ),
) as { readonly operations: Readonly<Record<string, unknown>> };

function response(
  body: unknown,
  status = 200,
  contentType = 'application/hal+json',
): BoundedHttpResponse {
  const bytes =
    body === undefined ? new Uint8Array() : new TextEncoder().encode(JSON.stringify(body));
  return {
    status,
    statusText: status === 204 ? 'No Content' : 'OK',
    headers: new Headers(contentType === '' ? {} : { 'content-type': contentType }),
    url: 'https://example.amocrm.ru/api/v4/currencies',
    body: bytes,
    attempts: 1,
    text: () => new TextDecoder().decode(bytes),
    json: () => JSON.parse(new TextDecoder().decode(bytes)) as unknown,
  };
}

describe('currencies read operation', () => {
  it('owns exactly the read-only currency operation and consumes the overlay', () => {
    expect(Object.values(currencyOperationDefinitions)).toHaveLength(1);
    expect(Object.keys(currenciesOperationIds)).toEqual(['Currencies_get']);
    expect(Object.keys(overlay.operations)).toEqual(Object.keys(currencyOperationDefinitions));
    expect(normalizeCurrenciesOverlay(overlay).operations).toEqual(
      normalizeCurrenciesOverlay().operations,
    );
    expect(operationIdentityFromId(currenciesGetId)).toEqual({
      product: 'amocrm',
      service: 'crm',
      method: 'GET',
      path: '/api/v4/currencies',
    });
    expect(composed.operations[currenciesGetId]?.metadata.implementation).toBe('custom-workflow');
    expect(composed.operations[currenciesGetId]?.metadata.verification).toBe('wire-tested');
    expect(composed.operations[currenciesGetId]?.metadata.risk).toMatchObject({
      effect: 'read',
      confirmation: 'never',
      externalEffect: 'none',
    });
  });

  it('validates exact pagination bounds and compiles a retryable HAL read with query parameters', () => {
    expect(validateOperationInput(composed, currenciesGetId, {}).success).toBe(true);
    expect(
      validateOperationInput(composed, currenciesGetId, {
        page: CURRENCIES_MAX_PAGE,
        limit: CURRENCIES_COLLECTION_MAX,
      }).success,
    ).toBe(true);
    expect(validateOperationInput(composed, currenciesGetId, { page: 0 }).success).toBe(false);
    expect(
      validateOperationInput(composed, currenciesGetId, { page: CURRENCIES_MAX_PAGE + 1 }).success,
    ).toBe(false);
    expect(validateOperationInput(composed, currenciesGetId, { limit: 0 }).success).toBe(false);
    expect(
      validateOperationInput(composed, currenciesGetId, { limit: CURRENCIES_COLLECTION_MAX + 1 })
        .success,
    ).toBe(false);
    expect(validateOperationInput(composed, currenciesGetId, { query: 'RUB' }).success).toBe(false);
    const request = compileCurrenciesRequest(
      currenciesGetId,
      { page: 2, limit: 50 },
      '12345',
      new AbortController().signal,
      composed.operations[currenciesGetId],
    );
    expect(request).toMatchObject({
      method: 'GET',
      path: '/api/v4/currencies',
      effect: 'read',
      headers: { accept: 'application/hal+json' },
    });
    expect(request.query).toBeInstanceOf(URLSearchParams);
    if (!(request.query instanceof URLSearchParams)) throw new Error('currency query is missing');
    expect(request.query.toString()).toBe('limit=50&page=2');
    expect(request.retryPolicy).toMatchObject({
      maxAttempts: 3,
      retryableMethods: ['GET'],
      retryableEffects: ['read'],
    });
  });

  it('validates HAL pagination and read-only currency collection output', () => {
    const value = {
      _embedded: { currencies: [{ code: 'RUB' }, { code: 'EUR', label: 'Euro' }] },
      _links: {
        self: { href: '/api/v4/currencies?page=1&limit=50' },
        next: { href: '/api/v4/currencies?page=2&limit=50' },
      },
      _page: 1,
    };
    expect(parseCurrenciesResponse(currenciesGetId, response(value))).toMatchObject({
      outcome: 'success',
    });
    expect(currencyResponseValidators[currenciesGetId]?.(value).success).toBe(true);
    expect(
      currencyResponseValidators[currenciesGetId]?.({ _embedded: { currencies: [{ code: '' }] } })
        .success,
    ).toBe(false);
    expect(parseCurrenciesResponse(currenciesGetId, response(undefined, 204))).toMatchObject({
      outcome: 'success',
    });
    expect(
      parseCurrenciesResponse(currenciesGetId, response(value, 200, 'application/json')),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE' },
    });
    expect(
      parseCurrenciesResponse(currenciesGetId, response(value, 200, 'text/plain')),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE' },
    });
  });

  it('exports only a read workflow handler', () => {
    const handlers = createCurrenciesWorkflowHandlers({
      request: () => Promise.reject(new Error('unused')),
    });
    expect(Object.keys(handlers)).toEqual([currenciesGetId]);
  });
});
