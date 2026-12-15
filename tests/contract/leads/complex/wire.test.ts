import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import type { ExecutorTransport } from '../../../../src/executor/types.js';
import {
  composeLeadComplex,
  compileLeadComplexRequest,
  leadsCreateComplexId,
  parseLeadComplexResponse,
} from '../../../../src/operations/leads/complex/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import type {
  BoundedHttpResponse,
  TransportDispatchObserver,
  TransportRequest,
} from '../../../../src/transport/client.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
const signal = new AbortController().signal;

function response(value: unknown, status = 200): BoundedHttpResponse {
  const body = new TextEncoder().encode(JSON.stringify(value));
  return {
    status,
    statusText: status === 200 ? 'OK' : 'Bad Request',
    headers: new Headers({ 'content-type': 'application/hal+json' }),
    url: 'https://example.amocrm.com/api/v4/leads/complex',
    body,
    attempts: 1,
    text: () => new TextDecoder().decode(body),
    json: () => JSON.parse(new TextDecoder().decode(body)) as unknown,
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

const body = [
  {
    name: 'Inbound lead',
    request_id: 'req-1',
    pipeline_id: 10,
    _embedded: {
      contacts: [
        {
          id: 7,
          first_name: 'Ada',
          last_name: 'Lovelace',
          custom_fields_values: [
            {
              field_code: 'PHONE',
              values: [{ value: '+1 555 0100' }],
            },
          ],
        },
      ],
      companies: [{ id: 8, name: 'Analytical Engines' }],
      source: { type: 'web-form', external_id: 'form-7' },
      metadata: {
        category: 'forms',
        form_id: 'signup',
        form_name: 'Signup',
        form_page: 'https://example.test',
        form_sent_at: 1700000000,
      },
    },
  },
];

describe('lead complex wire workflow', () => {
  it('emits the golden POST, exact root-array bytes, and no retry policy', () => {
    const request = compileLeadComplexRequest(
      leadsCreateComplexId,
      { body },
      account.identity.accountId,
      signal,
    );

    expect(request).toEqual({
      accountId: '12345',
      method: 'POST',
      path: '/api/v4/leads/complex',
      effect: 'create-or-action',
      operationId: leadsCreateComplexId,
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });
    expect(request.retryPolicy).toBeUndefined();
  });

  it('consumes the custom workflow and preserves the HAL request correlation', async () => {
    const captures: TransportRequest[] = [];
    const composition = composeLeadComplex(
      generatedRegistry,
      captureTransport(
        response([
          {
            id: 101,
            request_id: ['req-1'],
            contact_id: 7,
            company_id: 8,
            merged: false,
          },
        ]),
        captures,
      ),
    );
    const operation = composition.registry.operations[leadsCreateComplexId];
    if (operation === undefined) throw new Error('complex operation missing');

    const output = await composition.customWorkflowHandlers[leadsCreateComplexId]?.({
      operation,
      arguments: { body },
      accountId: account.identity.accountId,
      signal,
      observer: { onDispatch: () => undefined },
    });

    expect(output).toMatchObject({ dispatched: true, result: { outcome: 'success' } });
    expect(captures).toHaveLength(1);
    expect(captures[0]).toMatchObject({
      method: 'POST',
      path: '/api/v4/leads/complex',
      body: JSON.stringify(body),
    });
    expect(output?.result).toMatchObject({
      value: [{ id: 101, request_id: ['req-1'], contact_id: 7, company_id: 8 }],
    });
  });

  it('generates deterministic IDs for optional input correlation and rejects correlation failures', () => {
    const mixedBody = [{ name: 'Generated' }, { name: 'Provided', request_id: 'provided-2' }];
    const first = compileLeadComplexRequest(
      leadsCreateComplexId,
      { body: mixedBody },
      account.identity.accountId,
      signal,
    );
    const second = compileLeadComplexRequest(
      leadsCreateComplexId,
      { body: mixedBody },
      account.identity.accountId,
      signal,
    );
    const expectedBody = [
      { name: 'Generated', request_id: 'amocli-t11b-1' },
      { name: 'Provided', request_id: 'provided-2' },
    ];
    expect(first.body).toBe(JSON.stringify(expectedBody));
    expect(second.body).toBe(first.body);

    expect(() =>
      compileLeadComplexRequest(
        leadsCreateComplexId,
        { body: [{ request_id: 'duplicate' }, { request_id: 'duplicate' }] },
        account.identity.accountId,
        signal,
      ),
    ).toThrow('request_id values must be unique');

    const deduplicated = parseLeadComplexResponse(
      leadsCreateComplexId,
      response([{ id: 101, request_id: ['amocli-t11b-1', 'provided-2'] }]),
      ['amocli-t11b-1', 'provided-2'],
    );
    expect(deduplicated).toMatchObject({ outcome: 'success' });

    const mismatched = parseLeadComplexResponse(
      leadsCreateComplexId,
      response([{ id: 101, request_id: ['wrong'] }]),
      ['expected'],
    );
    expect(mismatched).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE' },
    });

    const duplicate = parseLeadComplexResponse(
      leadsCreateComplexId,
      response([
        { id: 101, request_id: ['expected'] },
        { id: 102, request_id: ['expected'] },
      ]),
      ['expected', 'other'],
    );
    expect(duplicate).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE' },
    });
  });

  it('preserves numeric SIP phone values in the wire JSON', () => {
    const request = compileLeadComplexRequest(
      leadsCreateComplexId,
      {
        body: [
          {
            _embedded: {
              metadata: {
                category: 'sip',
                phone: 15550100,
                called_at: 1700000000,
                duration: 30,
                link: 'https://example.test/call',
                service_code: 'pbx',
                uniq: 'call-1',
              },
            },
          },
        ],
      },
      account.identity.accountId,
      signal,
    );
    if (typeof request.body !== 'string') throw new Error('complex request body is not JSON');
    const encoded = JSON.parse(request.body) as Array<{
      _embedded: { metadata: { phone: unknown } };
    }>;
    expect(encoded[0]?._embedded.metadata.phone).toBe(15550100);
  });

  it('maps known upstream failures and an uncertain dispatched failure', async () => {
    const known = parseLeadComplexResponse(
      leadsCreateComplexId,
      response({ title: 'invalid complex lead' }, 400),
    );
    expect(known).toMatchObject({
      outcome: 'error',
      error: { code: 'VALIDATION_ERROR', retryability: 'never', status: 400 },
    });

    const composition = composeLeadComplex(generatedRegistry, {
      request: (_request, observer) => {
        observer?.onDispatch();
        return Promise.reject(new Error('connection lost after dispatch'));
      },
    });
    const operation = composition.registry.operations[leadsCreateComplexId];
    if (operation === undefined) throw new Error('complex operation missing');
    const output = await composition.customWorkflowHandlers[leadsCreateComplexId]?.({
      operation,
      arguments: { body },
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
  });
});
