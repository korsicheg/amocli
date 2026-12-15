import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import { createMemoryAuditSink } from '../../../../src/audit/index.js';
import { createOperationExecutor } from '../../../../src/executor/index.js';
import type { ExecutorTransport } from '../../../../src/executor/types.js';
import {
  companiesCreateId,
  companiesOperationDefinitions,
  companiesResponseValidators,
  companiesUpdateByIdId,
  companiesUpdateId,
  composeCompanies,
  COMPANIES_BATCH_MAX,
  normalizeCompanyOverlay,
} from '../../../../src/operations/contacts-companies/companies/index.js';
import { companyOverlayProjection } from '../../../../src/operations/contacts-companies/companies/overlay.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { validateOperationInput } from '../../../../src/registry/build.js';
import { normalizeOverlay } from '../../../../src/registry/overlay.js';
import { validateRegistry } from '../../../../src/registry/validate.js';
import type { BoundedHttpResponse } from '../../../../src/transport/client.js';

const composed = composeCompanies(generatedRegistry, {
  request: () => Promise.reject(new Error('unused transport')),
});
const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
const overlay = JSON.parse(
  readFileSync(
    resolve(process.cwd(), 'specs/overlays/contacts-companies/companies/operations.json'),
    'utf8',
  ),
) as unknown;

function response(value: unknown, status = 200): BoundedHttpResponse {
  const body = new TextEncoder().encode(JSON.stringify(value));
  return {
    status,
    statusText: status === 200 ? 'OK' : 'Bad Request',
    headers: new Headers({ 'content-type': 'application/hal+json' }),
    url: 'https://example.amocrm.com/api/v4/companies',
    body,
    attempts: 1,
    text: () => new TextDecoder().decode(body),
    json: () => value,
  };
}

describe('company mutation definitions', () => {
  it('composes exactly the three company mutations and consumes the checked-in overlay', () => {
    expect(Object.keys(companiesOperationDefinitions)).toEqual([
      companiesCreateId,
      companiesUpdateId,
      companiesUpdateByIdId,
    ]);
    expect(validateRegistry(composed.registry)).toBeUndefined();
    expect(normalizeCompanyOverlay()).toEqual(normalizeOverlay(overlay, 't12b-companies'));
    expect(companyOverlayProjection).toEqual(overlay);
    for (const operationId of Object.keys(companiesOperationDefinitions)) {
      expect(composed.registry.operations[operationId]?.metadata.implementation).toBe(
        'custom-workflow',
      );
      expect(composed.registry.operations[operationId]?.metadata.verification).toBe('wire-tested');
    }
    const changed = JSON.parse(JSON.stringify(companyOverlayProjection)) as {
      operations: Record<string, { requestBodySchema: Record<string, unknown> }>;
    };
    const createSchema = changed.operations[companiesCreateId]?.requestBodySchema;
    if (createSchema === undefined) throw new Error('create overlay operation is missing');
    createSchema['maxItems'] = 1;
    const changedRegistry = composeCompanies(
      generatedRegistry,
      { request: () => Promise.reject(new Error('unused transport')) },
      undefined,
      changed,
    ).registry;
    expect(
      validateOperationInput(changedRegistry, companiesCreateId, {
        body: [{}, {}],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed.registry, companiesCreateId, {
        body: [{}, {}],
      }).success,
    ).toBe(true);
  });

  it('enforces official company fields, safe IDs, audit IDs, tags, custom fields, and root arrays', () => {
    const create = {
      body: [
        {
          name: 'Acme Corporation',
          created_by: 0,
          updated_by: 0,
          responsible_user_id: 0,
          custom_fields_values: [
            { field_code: 'PHONE', values: [{ value: '+1 555 0100', enum_code: 'WORK' }] },
            { field_id: 7, values: [{ enum_id: 8, value: 12.5 }] },
          ],
          _embedded: { tags: [{ name: 'vip' }] },
        },
      ],
    };
    expect(validateOperationInput(composed.registry, companiesCreateId, create).success).toBe(true);
    expect(
      validateOperationInput(composed.registry, companiesCreateId, {
        body: [{ name: 'Acme', custom_fields_values: null }],
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed.registry, companiesCreateId, {
        body: [{ name: 'Acme', request_id: 'provided-1' }],
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed.registry, companiesCreateId, {
        body: [{ name: 'Acme', request_id: '' }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed.registry, companiesUpdateId, {
        body: [{ id: 42, _embedded: { tags: null }, responsible_user_id: 0 }],
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed.registry, companiesUpdateByIdId, {
        id: 42,
        body: { name: 'Updated', tags_to_add: [{ id: 9 }] },
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed.registry, companiesCreateId, {
        body: [{ first_name: 'Not a company' }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed.registry, companiesCreateId, {
        body: [{ _embedded: { contacts: [{ id: 3 }] } }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed.registry, companiesCreateId, {
        body: [{ created_by: -1 }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed.registry, companiesCreateId, {
        body: [{ custom_fields_values: [{ field_name: 'unsupported', values: [] }] }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed.registry, companiesCreateId, {
        body: [{ custom_fields_values: [{ field_id: 7, field_code: 'PHONE', values: [] }] }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed.registry, companiesUpdateId, {
        body: [{ id: 42, _embedded: { contacts: [{ id: 3 }] } }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed.registry, companiesUpdateByIdId, { id: 0, body: {} }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed.registry, companiesCreateId, {
        body: Array.from({ length: COMPANIES_BATCH_MAX }, () => ({ name: 'Company' })),
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed.registry, companiesCreateId, {
        body: Array.from({ length: COMPANIES_BATCH_MAX + 1 }, () => ({ name: 'Company' })),
      }).success,
    ).toBe(false);
    for (const operationId of [companiesCreateId, companiesUpdateId, companiesUpdateByIdId]) {
      const body =
        operationId === companiesCreateId
          ? [{ _embedded: { tags: [{ name: 'vip' }] } }]
          : operationId === companiesUpdateId
            ? [{ id: 42, _embedded: { tags: [{ id: 9 }] } }]
            : { _embedded: { tags: [{ name: 'vip' }] } };
      const input = operationId === companiesUpdateByIdId ? { id: 42, body } : { body };
      expect(validateOperationInput(composed.registry, operationId, input).success).toBe(true);
      for (const tag of [{}, { id: 9, name: 'vip' }]) {
        const invalidBody =
          operationId === companiesCreateId
            ? [{ _embedded: { tags: [tag] } }]
            : operationId === companiesUpdateId
              ? [{ id: 42, _embedded: { tags: [tag] } }]
              : { _embedded: { tags: [tag] } };
        const invalidInput =
          operationId === companiesUpdateByIdId
            ? { id: 42, body: invalidBody }
            : { body: invalidBody };
        expect(validateOperationInput(composed.registry, operationId, invalidInput).success).toBe(
          false,
        );
      }
    }
  });

  it('requires HAL companies and operation-specific response fields', () => {
    const createValidator = companiesResponseValidators[companiesCreateId];
    const updateValidator = companiesResponseValidators[companiesUpdateId];
    expect(
      createValidator?.({
        _embedded: {
          companies: [
            {
              id: 101,
              name: 'Acme',
              custom_fields_values: [
                {
                  field_id: 7,
                  field_name: 'Segment',
                  field_type: 'select',
                  values: [{ enum_code: 'VIP', enum_id: 8, value: 'VIP' }],
                },
              ],
            },
          ],
        },
        _links: { self: { href: '/api/v4/companies' } },
      }).success,
    ).toBe(true);
    expect(
      updateValidator?.({
        _embedded: { companies: [{ id: 101, updated_at: 1714694400 }] },
      }).success,
    ).toBe(true);
    expect(createValidator?.({ companies: [] }).success).toBe(false);
    expect(createValidator?.({ _embedded: { companies: [{}] } }).success).toBe(false);
    expect(updateValidator?.({ _embedded: { companies: [{ id: 101 }] } }).success).toBe(false);
  });

  it('applies confirmation and records known versus uncertain outcomes', async () => {
    let dispatches = 0;
    const transport: ExecutorTransport = {
      request: (_request, observer) => {
        dispatches += 1;
        observer?.onDispatch();
        return Promise.resolve(
          dispatches === 1
            ? response({ title: 'invalid company' }, 400)
            : Promise.reject(new Error('connection lost after dispatch')),
        );
      },
    };
    const audit = createMemoryAuditSink();
    const runtimeComposition = composeCompanies(generatedRegistry, transport);
    const executor = createOperationExecutor({
      account,
      registry: runtimeComposition.registry,
      mutationFieldExtractors: runtimeComposition.mutationFieldExtractors,
      transport,
      customWorkflowHandlers: runtimeComposition.customWorkflowHandlers,
      audit,
      now: () => 0,
      createCorrelationId: () => 't12b-correlation',
    });

    const deniedByField = await executor.execute({
      operationId: companiesCreateId,
      arguments: { body: [{ name: 'Acme', responsible_user_id: 7 }] },
      confirmationProvided: true,
    });
    expect(deniedByField).toMatchObject({ outcome: 'error', error: { code: 'VALIDATION_ERROR' } });
    expect(dispatches).toBe(1);

    const deniedByConfirmation = await executor.execute({
      operationId: companiesCreateId,
      arguments: { body: [{ name: 'Acme' }] },
    });
    expect(deniedByConfirmation).toMatchObject({
      outcome: 'error',
      error: { code: 'POLICY_DENIED' },
    });
    expect(dispatches).toBe(1);

    const known = await executor.execute({
      operationId: companiesCreateId,
      confirmationProvided: true,
      arguments: { body: [{ name: 'Acme' }] },
    });
    expect(known).toMatchObject({
      outcome: 'error',
      error: { code: 'UNKNOWN_OUTCOME' },
    });

    const uncertain = await executor.execute({
      operationId: companiesCreateId,
      confirmationProvided: true,
      arguments: { body: [{ name: 'Acme' }] },
    });
    expect(uncertain).toMatchObject({ outcome: 'error', error: { code: 'UNKNOWN_OUTCOME' } });
    expect(dispatches).toBe(3);
    expect(audit.events()).toHaveLength(4);
    expect(audit.events()[0]).toMatchObject({ outcome: 'failed', itemCount: 1 });
    expect(audit.events()[1]).toMatchObject({ outcome: 'denied', itemCount: 0 });
    expect(audit.events()[2]).toMatchObject({ outcome: 'dispatched', itemCount: 1 });
    expect(audit.events()[3]).toMatchObject({ outcome: 'dispatched', itemCount: 1 });
  });
});
