import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSingleAccountConfig } from '../../../../src/account/index.js';
import { createMemoryAuditSink } from '../../../../src/audit/index.js';
import { createOperationExecutor } from '../../../../src/executor/index.js';
import type { ExecutorTransport } from '../../../../src/executor/types.js';
import {
  composeContacts,
  contactsCreateId,
  contactsOperationDefinitions,
  contactsResponseValidators,
  contactsUpdateByIdId,
  contactsUpdateId,
  CONTACTS_BATCH_MAX,
  normalizeContactOverlay,
} from '../../../../src/operations/contacts-companies/contacts/index.js';
import { contactOverlayProjection } from '../../../../src/operations/contacts-companies/contacts/overlay.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { validateOperationInput } from '../../../../src/registry/build.js';
import { normalizeOverlay } from '../../../../src/registry/overlay.js';
import { validateRegistry } from '../../../../src/registry/validate.js';
import type { BoundedHttpResponse } from '../../../../src/transport/client.js';

const composed = composeContacts(generatedRegistry, {
  request: () => Promise.reject(new Error('unused transport')),
});
const account = createSingleAccountConfig({ accountId: '12345', subdomain: 'example' });
const overlay = JSON.parse(
  readFileSync(
    resolve(process.cwd(), 'specs/overlays/contacts-companies/contacts/operations.json'),
    'utf8',
  ),
) as unknown;

function response(value: unknown, status = 200): BoundedHttpResponse {
  const body = new TextEncoder().encode(JSON.stringify(value));
  return {
    status,
    statusText: status === 200 ? 'OK' : 'Bad Request',
    headers: new Headers({ 'content-type': 'application/hal+json' }),
    url: 'https://example.amocrm.com/api/v4/contacts',
    body,
    attempts: 1,
    text: () => new TextDecoder().decode(body),
    json: () => value,
  };
}

describe('contact mutation definitions', () => {
  it('composes exactly the three contact mutations and consumes the checked-in overlay', () => {
    expect(Object.keys(contactsOperationDefinitions)).toEqual([
      contactsCreateId,
      contactsUpdateId,
      contactsUpdateByIdId,
    ]);
    expect(validateRegistry(composed.registry)).toBeUndefined();
    expect(normalizeContactOverlay()).toEqual(normalizeOverlay(overlay, 't12a-contacts'));
    expect(contactOverlayProjection).toEqual(overlay);
    for (const operationId of Object.keys(contactsOperationDefinitions)) {
      expect(composed.registry.operations[operationId]?.metadata.implementation).toBe(
        'custom-workflow',
      );
      expect(composed.registry.operations[operationId]?.metadata.verification).toBe('wire-tested');
    }
    const changed = JSON.parse(JSON.stringify(contactOverlayProjection)) as {
      operations: Record<string, { requestBodySchema: Record<string, unknown> }>;
    };
    const createSchema = changed.operations[contactsCreateId]?.requestBodySchema;
    if (createSchema === undefined) throw new Error('create overlay operation is missing');
    createSchema['maxItems'] = 1;
    const changedRegistry = composeContacts(
      generatedRegistry,
      { request: () => Promise.reject(new Error('unused transport')) },

      undefined,
      changed,
    ).registry;
    expect(
      validateOperationInput(changedRegistry, contactsCreateId, {
        body: [{}, {}],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed.registry, contactsCreateId, {
        body: [{}, {}],
      }).success,
    ).toBe(true);
  });

  it('enforces strict contact fields, positive entity IDs, zero-valued audit IDs, and 50-item roots', () => {
    const create = {
      body: [
        {
          name: 'Ada Lovelace',
          first_name: 'Ada',
          last_name: 'Lovelace',
          created_by: 0,
          updated_by: 0,
          responsible_user_id: 0,
          custom_fields_values: [
            { field_code: 'PHONE', values: [{ value: '+1 555 0100', enum_code: 'WORK' }] },
            { field_id: 7, values: [{ enum_id: 8, value: 12.5 }] },
            {
              field_id: 9,
              values: [
                {
                  value: {
                    address: 'Main street',
                    discount: { type: 'percentage', value: 10 },
                    metadata: [{ source: 'import' }],
                  },
                },
              ],
            },
          ],

          _embedded: {
            tags: [{ name: 'vip' }],
          },
        },
      ],
    };
    expect(validateOperationInput(composed.registry, contactsCreateId, create).success).toBe(true);
    expect(
      validateOperationInput(composed.registry, contactsCreateId, {
        body: [{ name: 'Ada', custom_fields_values: null }],
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed.registry, contactsUpdateId, {
        body: [{ id: 42, _embedded: { tags: null }, responsible_user_id: 0 }],
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed.registry, contactsUpdateByIdId, {
        id: 42,
        body: { name: 'Updated', tags_to_add: [{ id: 9 }] },
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed.registry, contactsCreateId, {
        body: [{ created_by: -1 }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed.registry, contactsCreateId, {
        body: [{ _embedded: { leads: [{ id: 1 }] } }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed.registry, contactsCreateId, {
        body: [{ _embedded: { companies: [{ id: 3 }] } }],
      }).success,
    ).toBe(false);

    expect(
      validateOperationInput(composed.registry, contactsCreateId, {
        body: [{ custom_fields_values: [{ field_name: 'unsupported', values: [] }] }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed.registry, contactsCreateId, {
        body: [{ custom_fields_values: [{ field_id: 7, field_code: 'PHONE', values: [] }] }],
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed.registry, contactsUpdateId, {
        body: [{ id: 42, _embedded: { leads: [{ id: 1 }] } }],
      }).success,
    ).toBe(false);
    expect(validateOperationInput(composed.registry, contactsUpdateId, { body: {} }).success).toBe(
      false,
    );
    expect(
      validateOperationInput(composed.registry, contactsUpdateByIdId, { id: 0, body: {} }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed.registry, contactsCreateId, {
        body: Array.from({ length: CONTACTS_BATCH_MAX }, () => ({ name: 'Contact' })),
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composed.registry, contactsCreateId, {
        body: Array.from({ length: CONTACTS_BATCH_MAX + 1 }, () => ({ name: 'Contact' })),
      }).success,
    ).toBe(false);
    for (const operationId of [contactsCreateId, contactsUpdateId, contactsUpdateByIdId]) {
      const body =
        operationId === contactsCreateId
          ? [{ _embedded: { tags: [{ name: 'vip' }] } }]
          : operationId === contactsUpdateId
            ? [{ id: 42, _embedded: { tags: [{ id: 9 }] } }]
            : { _embedded: { tags: [{ name: 'vip' }] } };
      const input = operationId === contactsUpdateByIdId ? { id: 42, body } : { body };
      expect(validateOperationInput(composed.registry, operationId, input).success).toBe(true);
      for (const tag of [{}, { id: 9, name: 'vip' }]) {
        const invalidBody =
          operationId === contactsCreateId
            ? [{ _embedded: { tags: [tag] } }]
            : operationId === contactsUpdateId
              ? [{ id: 42, _embedded: { tags: [tag] } }]
              : { _embedded: { tags: [tag] } };
        const invalidInput =
          operationId === contactsUpdateByIdId
            ? { id: 42, body: invalidBody }
            : { body: invalidBody };
        expect(validateOperationInput(composed.registry, operationId, invalidInput).success).toBe(
          false,
        );
      }
    }
  });

  it('requires HAL contacts and operation-specific correlation fields', () => {
    const createValidator = contactsResponseValidators[contactsCreateId];
    const updateValidator = contactsResponseValidators[contactsUpdateId];
    expect(
      createValidator?.({
        _embedded: {
          contacts: [
            {
              id: 101,
              custom_fields_values: [
                {
                  field_id: 7,
                  field_name: 'Segment',
                  field_type: 'select',
                  values: [
                    {
                      enum_code: 'VIP',
                      enum_id: 8,
                      value: { enum_code: 'VIP', metadata: { source: 'import' } },
                    },
                  ],
                },
              ],
            },
          ],
        },
        _links: { self: { href: '/api/v4/contacts' } },
      }).success,
    ).toBe(true);

    expect(
      updateValidator?.({
        _embedded: { contacts: [{ id: 101, updated_at: 1714694400 }] },
      }).success,
    ).toBe(true);
    expect(createValidator?.({ contacts: [] }).success).toBe(false);
    expect(createValidator?.({ _embedded: { contacts: [{}] } }).success).toBe(false);
    expect(updateValidator?.({ _embedded: { contacts: [{ id: 101 }] } }).success).toBe(false);
  });

  it('applies confirmation and records known versus uncertain mutation outcomes', async () => {
    let dispatches = 0;
    const transport: ExecutorTransport = {
      request: (_request, observer) => {
        dispatches += 1;
        observer?.onDispatch();
        return Promise.resolve(
          dispatches === 1
            ? response({ title: 'invalid contact' }, 400)
            : Promise.reject(new Error('connection lost after dispatch')),
        );
      },
    };
    const audit = createMemoryAuditSink();
    const runtimeComposition = composeContacts(generatedRegistry, transport);
    const executor = createOperationExecutor({
      account,
      registry: runtimeComposition.registry,
      mutationFieldExtractors: runtimeComposition.mutationFieldExtractors,
      transport,
      customWorkflowHandlers: runtimeComposition.customWorkflowHandlers,
      audit,
      now: () => 0,
      createCorrelationId: () => 't12a-correlation',
    });

    const denied = await executor.execute({
      operationId: contactsCreateId,
      arguments: { body: [{ name: 'Ada' }] },
    });
    expect(denied).toMatchObject({ outcome: 'error', error: { code: 'POLICY_DENIED' } });
    expect(dispatches).toBe(0);

    const known = await executor.execute({
      operationId: contactsCreateId,
      confirmationProvided: true,
      arguments: { body: [{ name: 'Ada' }] },
    });
    expect(known).toMatchObject({
      outcome: 'error',
      error: { code: 'VALIDATION_ERROR', status: 400 },
    });

    const uncertain = await executor.execute({
      operationId: contactsCreateId,
      confirmationProvided: true,
      arguments: { body: [{ name: 'Ada' }] },
    });
    expect(uncertain).toMatchObject({ outcome: 'error', error: { code: 'UNKNOWN_OUTCOME' } });
    expect(dispatches).toBe(2);
    expect(audit.events()).toHaveLength(3);
    expect(audit.events()[0]).toMatchObject({ outcome: 'denied', itemCount: 0 });
    expect(audit.events()[1]).toMatchObject({ outcome: 'failed', itemCount: 1 });
    expect(audit.events()[2]).toMatchObject({ outcome: 'dispatched', itemCount: 1 });
  });
});
