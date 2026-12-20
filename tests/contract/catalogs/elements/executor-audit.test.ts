import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import { createMemoryAuditSink } from '../../../../src/audit/index.js';
import { createOperationExecutor } from '../../../../src/executor/index.js';
import {
  catalogElementsUpdateId,
  catalogElementsListId,
  composeCatalogElements,
} from '../../../../src/operations/catalogs/elements/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { TransportError, type BoundedHttpResponse } from '../../../../src/transport/index.js';
import type { ExecutorTransport } from '../../../../src/executor/types.js';

const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });

function response(
  body: unknown,
  status = 200,
  contentType = 'application/hal+json',
): BoundedHttpResponse {
  const bytes =
    body === undefined ? new Uint8Array() : new TextEncoder().encode(JSON.stringify(body));
  return {
    status,
    statusText: status === 200 ? 'OK' : 'Error',
    headers: new Headers({ 'content-type': contentType }),
    url: 'https://example.amocrm.ru/api/v4/catalogs/9/elements',
    body: bytes,
    attempts: 1,
    text: () => new TextDecoder().decode(bytes),
    json: () => JSON.parse(new TextDecoder().decode(bytes)) as unknown,
  };
}

describe('catalog element executor and audit outcomes', () => {
  it('records dispatched unknown outcomes for every invalid 2xx mutation response', async () => {
    const cases = [
      {
        response: response(
          { _embedded: { elements: [{ id: 701, request_id: 'u1' }] } },
          200,
          'application/json',
        ),
        reason: 'response-media-type-invalid',
      },
      {
        response: {
          ...response({ _embedded: { elements: [] } }),
          body: new TextEncoder().encode('not-json'),
          json: () => {
            throw new SyntaxError('malformed JSON');
          },
        },
        reason: 'response-json-invalid',
      },
      {
        response: response({ _embedded: { elements: [{ id: 'bad' }] } }),
        reason: 'response-schema-invalid',
      },
      {
        response: response({ _embedded: { elements: [{ id: 702, request_id: 'u1' }] } }),
        reason: 'response-correlation-invalid',
      },
    ] as const;

    for (const testCase of cases) {
      const transport: ExecutorTransport = {
        request: (_request, observer) => {
          observer?.onDispatch();
          return Promise.resolve(testCase.response);
        },
      };
      const composition = composeCatalogElements(generatedRegistry, transport);
      const audit = createMemoryAuditSink();
      const executor = createOperationExecutor({
        account,
        registry: composition.registry,
        mutationFieldExtractors: composition.mutationFieldExtractors,
        transport,
        customWorkflowHandlers: composition.customWorkflowHandlers,
        audit,
        now: () => 0,
        createCorrelationId: () => `catalog-element-${testCase.reason}`,
      });
      const result = await executor.execute({
        operationId: catalogElementsUpdateId,
        confirmationProvided: true,
        arguments: { catalog_id: 9, body: [{ id: 701, name: 'Updated', request_id: 'u1' }] },
      });

      expect(result).toMatchObject({
        outcome: 'error',
        error: {
          code: 'UNKNOWN_OUTCOME',
          retryability: 'after-reconciliation',
          details: { reason: testCase.reason },
        },
      });
      expect(audit.events()).toHaveLength(1);
      expect(audit.events()[0]).toMatchObject({
        outcome: 'dispatched',
        errorCode: 'UNKNOWN_OUTCOME',
      });
    }
  });

  it('maps exhausted GET transport failures to read-safe outcomes and failed audit events', async () => {
    const cases = [
      {
        failure: new TransportError('TIMEOUT', 'read timed out', 'safe'),
        code: 'TIMEOUT',
        retryability: 'safe',
      },
      {
        failure: new TransportError('UPSTREAM_FAILURE', 'read failed', 'never'),
        code: 'UPSTREAM_FAILURE',
        retryability: 'never',
      },
      { failure: new Error('network failure'), code: 'UPSTREAM_FAILURE', retryability: 'never' },
    ] as const;

    for (const testCase of cases) {
      const transport: ExecutorTransport = {
        request: (_request, observer) => {
          observer?.onDispatch();
          return Promise.reject(testCase.failure);
        },
      };
      const composition = composeCatalogElements(generatedRegistry, transport);
      const audit = createMemoryAuditSink();
      const executor = createOperationExecutor({
        account,
        registry: composition.registry,
        mutationFieldExtractors: composition.mutationFieldExtractors,
        transport,
        customWorkflowHandlers: composition.customWorkflowHandlers,
        audit,
        now: () => 0,
        createCorrelationId: () => 'catalog-element-read-transport-failure',
      });
      const result = await executor.execute({
        operationId: catalogElementsListId,
        arguments: { catalog_id: 9 },
      });

      expect(result).toMatchObject({
        outcome: 'error',
        error: { code: testCase.code, retryability: testCase.retryability },
      });
      expect(result).not.toMatchObject({ error: { code: 'UNKNOWN_OUTCOME' } });
      expect(audit.events()).toHaveLength(1);
      expect(audit.events()[0]).toMatchObject({
        outcome: 'failed',
        errorCode: testCase.code,
      });
    }
  });
});
