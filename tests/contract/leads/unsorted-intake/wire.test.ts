import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import type { ExecutorTransport } from '../../../../src/executor/types.js';
import {
  composeUnsortedIntake,
  compileUnsortedIntakeRequest,
  createUnsortedIntakeWorkflowHandlers,
  parseUnsortedIntakeResponse,
  unsortedAddId,
  unsortedCreateFormsId,
  unsortedGetId,
  unsortedSummaryId,
} from '../../../../src/operations/leads/unsorted-intake/index.js';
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
    url: 'https://example.amocrm.com/api/v4/leads/unsorted',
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
    url: 'https://example.amocrm.com/api/v4/leads/unsorted',
    body,
    attempts: 1,
    text: () => '',
    json: () => undefined,
  };
}

const formBody = [
  {
    source_uid: 'source-1',
    source_name: 'Website',
    metadata: {
      form_id: 'form-1',
      form_name: 'Signup',
      form_page: 'https://example.test/form',
      form_sent_at: 1700000000,
    },
  },
];

const sipBody = [
  {
    source_uid: 'source-2',
    source_name: 'Telephone',
    metadata: {
      phone: 15550100,
      called_at: 1700000000,
      duration: 30,
      link: null,
      service_code: 'pbx',
      uniq: 'call-1',
    },
  },
];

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

describe('unsorted intake wire workflows', () => {
  it('emits exact read filters, pagination, retry policy, and no write retry', () => {
    const list = compileUnsortedIntakeRequest(
      unsortedGetId,
      {
        filter: {
          uid: ['u-1', 'u-2'],
          category: ['forms', 'sip'],
          pipeline_id: 42,
        },
        limit: 50,
        order: { created_at: 'desc' },
        page: 2,
      },
      account.identity.accountId,
      signal,
    );
    expect(list).toMatchObject({
      accountId: '12345',
      method: 'GET',
      path: '/api/v4/leads/unsorted',
      effect: 'read',
      operationId: unsortedGetId,
      headers: { accept: 'application/json' },
    });
    expect(list.query).toBeInstanceOf(URLSearchParams);
    expect((list.query as URLSearchParams).toString()).toBe(
      'filter%5Bcategory%5D%5B%5D=forms&filter%5Bcategory%5D%5B%5D=sip&filter%5Bpipeline_id%5D=42&filter%5Buid%5D%5B%5D=u-1&filter%5Buid%5D%5B%5D=u-2&limit=50&order%5Bcreated_at%5D=desc&page=2',
    );
    expect(list.retryPolicy).toMatchObject({
      retryableMethods: ['GET'],
      retryableEffects: ['read'],
    });

    const summary = compileUnsortedIntakeRequest(
      unsortedSummaryId,
      { filter: { created_at: { from: 100, to: 200 }, pipeline_id: 42 } },
      account.identity.accountId,
      signal,
    );
    expect((summary.query as URLSearchParams).toString()).toBe(
      'filter%5Bcreated_at%5D%5Bfrom%5D=100&filter%5Bcreated_at%5D%5Bto%5D=200&filter%5Bpipeline_id%5D=42',
    );

    const add = compileUnsortedIntakeRequest(
      unsortedAddId,
      { category: 'sip', body: sipBody },
      account.identity.accountId,
      signal,
    );
    expect(add).toMatchObject({
      method: 'POST',
      path: '/api/v4/leads/unsorted/sip',
      effect: 'create-or-action',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify([{ ...sipBody[0], request_id: 'amocli-t11c-1' }]),
    });
    expect(add.retryPolicy).toBeUndefined();

    const forms = compileUnsortedIntakeRequest(
      unsortedCreateFormsId,
      { body: formBody },
      account.identity.accountId,
      signal,
    );
    expect(forms.path).toBe('/api/v4/leads/unsorted/forms');
    expect(forms.body).toBe(JSON.stringify([{ ...formBody[0], request_id: 'amocli-t11c-1' }]));
    expect(forms.retryPolicy).toBeUndefined();
  });

  it('preserves root-array bytes and correlates both write responses', async () => {
    const captures: TransportRequest[] = [];
    const addResponse = response({
      _embedded: { unsorted: [{ uid: 'u-1', request_id: 'amocli-t11c-1' }] },
    });
    const composition = composeUnsortedIntake(
      generatedRegistry,
      captureTransport(addResponse, captures),
    );
    const addOperation = composition.registry.operations[unsortedAddId];
    const addHandler = composition.customWorkflowHandlers[unsortedAddId];
    if (addOperation === undefined || addHandler === undefined)
      throw new Error('add handler missing');
    const addOutput = await addHandler({
      operation: addOperation,
      arguments: { category: 'sip', body: sipBody },
      accountId: account.identity.accountId,
      signal,
      observer: { onDispatch: () => undefined },
    });
    expect(addOutput).toMatchObject({ dispatched: true, result: { outcome: 'success' } });

    const formCaptures: TransportRequest[] = [];
    const formComposition = composeUnsortedIntake(
      generatedRegistry,
      captureTransport(
        response({
          _embedded: { unsorted: [{ uid: 'u-2', request_id: 'forms-1' }] },
        }),
        formCaptures,
      ),
    );
    const formOperation = formComposition.registry.operations[unsortedCreateFormsId];
    const formHandler = formComposition.customWorkflowHandlers[unsortedCreateFormsId];
    if (formOperation === undefined || formHandler === undefined) {
      throw new Error('forms handler missing');
    }
    const formOutput = await formHandler({
      operation: formOperation,
      arguments: { body: [{ ...formBody[0], request_id: 'forms-1' }] },
      accountId: account.identity.accountId,
      signal,
      observer: { onDispatch: () => undefined },
    });
    expect(formOutput).toMatchObject({ dispatched: true, result: { outcome: 'success' } });
    expect(captures[0]).toMatchObject({
      method: 'POST',
      path: '/api/v4/leads/unsorted/sip',
      body: JSON.stringify([{ ...sipBody[0], request_id: 'amocli-t11c-1' }]),
    });
    expect(formCaptures[0]).toMatchObject({
      method: 'POST',
      path: '/api/v4/leads/unsorted/forms',
      body: JSON.stringify([{ ...formBody[0], request_id: 'forms-1' }]),
    });
  });

  it('rejects response correlation failures and preserves known errors', () => {
    const mismatch = parseUnsortedIntakeResponse(
      unsortedCreateFormsId,
      response({ _embedded: { unsorted: [{ request_id: 'wrong' }] } }),
      ['expected'],
    );
    expect(mismatch).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE', details: { reason: 'response-request-id-unknown' } },
    });

    const duplicate = parseUnsortedIntakeResponse(
      unsortedCreateFormsId,
      response({
        _embedded: {
          unsorted: [{ request_id: 'expected' }, { request_id: 'expected' }],
        },
      }),
      ['expected', 'other'],
    );
    expect(duplicate).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE', details: { reason: 'response-request-id-duplicate' } },
    });

    expect(
      parseUnsortedIntakeResponse(unsortedGetId, response({ title: 'bad' }, 400)),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'VALIDATION_ERROR', retryability: 'never', status: 400 },
    });
    expect(
      parseUnsortedIntakeResponse(unsortedGetId, response({ title: 'busy' }, 429)),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'THROTTLED', retryability: 'safe', status: 429 },
    });
    expect(
      parseUnsortedIntakeResponse(unsortedCreateFormsId, response({ title: 'busy' }, 408)),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'TIMEOUT', retryability: 'after-reconciliation', status: 408 },
    });
    expect(
      parseUnsortedIntakeResponse(unsortedCreateFormsId, response({ title: 'busy' }, 429)),
    ).toMatchObject({
      outcome: 'error',
      error: { code: 'THROTTLED', retryability: 'never', status: 429 },
    });
    expect(parseUnsortedIntakeResponse(unsortedCreateFormsId, emptyResponse())).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME', retryability: 'after-reconciliation', status: 204 },
    });
  });

  it('returns unknown outcome after a dispatched mutation failure', async () => {
    const composition = composeUnsortedIntake(generatedRegistry, {
      request: (_request, observer) => {
        observer?.onDispatch();
        return Promise.reject(new Error('connection lost after dispatch'));
      },
    });
    const operation = composition.registry.operations[unsortedCreateFormsId];
    const handler = createUnsortedIntakeWorkflowHandlers(
      {
        request: (_request, observer) => {
          observer?.onDispatch();
          return Promise.reject(new Error('connection lost after dispatch'));
        },
      },
      undefined,
      composition.registry,
    )[unsortedCreateFormsId];
    if (operation === undefined || handler === undefined)
      throw new Error('forms operation missing');
    const output = await handler({
      operation,
      arguments: { body: formBody },
      accountId: account.identity.accountId,
      signal,
      observer: { onDispatch: () => undefined },
    });
    expect(output).toMatchObject({
      dispatched: true,
      result: { outcome: 'error', error: { code: 'UNKNOWN_OUTCOME' } },
    });
  });
});
