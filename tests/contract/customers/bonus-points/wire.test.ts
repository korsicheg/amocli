import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import {
  compileCustomerBonusPointsRequest,
  composeCustomerBonusPoints,
  createCustomerBonusPointsWorkflowHandlers,
  customerBonusPointsOperationIds,
  parseCustomerBonusPointsResponse,
} from '../../../../src/operations/customers/bonus-points/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import type { BoundedHttpResponse, TransportRequest } from '../../../../src/transport/client.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
const signal = new AbortController().signal;
const change = customerBonusPointsOperationIds.CustomerBonusPoints_change;

function response(
  value: unknown,
  status = 200,
  contentType = 'application/hal+json',
): BoundedHttpResponse {
  const body =
    value === undefined ? new Uint8Array() : new TextEncoder().encode(JSON.stringify(value));
  return {
    status,
    statusText: status === 200 ? 'OK' : status === 204 ? 'No Content' : 'Unavailable',
    headers: new Headers(contentType === '' ? {} : { 'content-type': contentType }),
    url: 'https://example.amocrm.com/api/v4/customers/101/bonus_points',
    body,
    attempts: 1,
    text: () => new TextDecoder().decode(body),
    json: () => JSON.parse(new TextDecoder().decode(body)) as unknown,
  };
}

describe('customer bonus points wire workflows', () => {
  it('emits the exact customer path, JSON operation body, media types, and no retry policy', () => {
    const earn = compileCustomerBonusPointsRequest(
      change,
      { customer_id: 101, body: { earn: 500 } },
      account.identity.accountId,
      signal,
    );
    expect(earn).toMatchObject({
      accountId: '12345',
      method: 'POST',
      path: '/api/v4/customers/101/bonus_points',
      effect: 'create-or-action',
      operationId: change,
      headers: { accept: 'application/hal+json', 'content-type': 'application/json' },
      body: '{"earn":500}',
      signal,
    });
    expect(earn.retryPolicy).toBeUndefined();

    const redeem = compileCustomerBonusPointsRequest(
      change,
      { customer_id: Number.MAX_SAFE_INTEGER, body: { redeem: 250 } },
      account.identity.accountId,
      signal,
    );
    expect(redeem).toMatchObject({
      method: 'POST',
      path: '/api/v4/customers/9007199254740991/bonus_points',
      body: '{"redeem":250}',
    });
    expect(redeem.retryPolicy).toBeUndefined();
  });

  it('maps feature gates, validates the documented response, and makes malformed success unknown', () => {
    expect(parseCustomerBonusPointsResponse(change, response({ bonus_points: 534 }))).toMatchObject(
      {
        outcome: 'success',
        value: { bonus_points: 534 },
      },
    );
    for (const status of [402, 403]) {
      expect(
        parseCustomerBonusPointsResponse(change, response({ error: 'unavailable' }, status)),
      ).toMatchObject({
        outcome: 'error',
        error: { code: 'FEATURE_UNAVAILABLE', status, retryability: 'never' },
      });
    }
    expect(
      parseCustomerBonusPointsResponse(change, response({ error: 'invalid' }, 400)),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'VALIDATION_ERROR', status: 400, retryability: 'never' },
    });
    expect(
      parseCustomerBonusPointsResponse(change, response({ bonus_points: '534' })),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation' },
    });
    expect(parseCustomerBonusPointsResponse(change, response({}, 200, 'text/plain'))).toMatchObject(
      {
        outcome: 'error',
        error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-media-type-invalid' } },
      },
    );
    expect(parseCustomerBonusPointsResponse(change, response(undefined))).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', details: { reason: 'response-schema-invalid' } },
    });
  });

  it('accepts the plain JSON media type amoCRM answers with', () => {
    expect(
      parseCustomerBonusPointsResponse(
        change,
        response({ bonus_points: 534 }, 200, 'application/json'),
      ),
    ).toMatchObject({ outcome: 'success' });
  });

  it('returns unknown outcome after dispatch and does not retry', async () => {
    const captures: TransportRequest[] = [];
    const composition = composeCustomerBonusPoints(generatedRegistry, {
      request: (request, observer) => {
        captures.push(request);
        observer?.onDispatch();
        return Promise.reject(new Error('connection lost after dispatch'));
      },
    });
    const handlers = createCustomerBonusPointsWorkflowHandlers(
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
    const operation = composition.registry.operations[change];
    if (operation === undefined) throw new Error('bonus points operation missing');
    const output = await handlers[change]?.({
      operation,
      arguments: { customer_id: 101, body: { earn: 500 } },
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
    expect(captures[0]?.retryPolicy).toBeUndefined();

    const preDispatch = createCustomerBonusPointsWorkflowHandlers(
      { request: () => Promise.reject(new Error('not dispatched')) },
      undefined,
      composition.registry,
    );
    await expect(
      preDispatch[change]?.({
        operation,
        arguments: { customer_id: 101, body: { redeem: 250 } },
        accountId: account.identity.accountId,
        signal,
        observer: { onDispatch: () => undefined },
      }),
    ).rejects.toThrow('not dispatched');
  });
});
