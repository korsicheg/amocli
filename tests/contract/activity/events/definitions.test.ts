import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { operationIdentityFromId } from '../../../../src/contracts/operation.js';
import {
  compileEventRequest,
  composeEventRegistry,
  createEventWorkflowHandlers,
  eventArgumentSchemas,
  eventOperationDefinitions,
  eventOperationIds,
  eventResponseValidators,
  parseEventResponse,
} from '../../../../src/operations/activity/events/index.js';
import { eventOverlayOperationIds } from '../../../../src/operations/activity/events/overlay.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { validateOperationInput } from '../../../../src/registry/build.js';
import type { BoundedHttpResponse } from '../../../../src/transport/client.js';

const composed = composeEventRegistry(generatedRegistry);
const definitions = Object.values(eventOperationDefinitions);
const maxSafeInteger = Number.MAX_SAFE_INTEGER;
const eventOverlay = JSON.parse(
  readFileSync(
    new URL('../../../../specs/overlays/activity/events/events.json', import.meta.url),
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
    statusText: status === 200 ? 'OK' : 'No Content',
    headers: new Headers(contentType === '' ? {} : { 'content-type': contentType }),
    url: 'https://example.amocrm.ru/api/v4/events',
    body: bytes,
    attempts: 1,
    text: () => new TextDecoder().decode(bytes),
    json: () => JSON.parse(new TextDecoder().decode(bytes)) as unknown,
  };
}

function definition(name: keyof typeof eventOperationIds) {
  const item = eventOperationDefinitions[eventOperationIds[name]];
  if (item === undefined) throw new Error(`missing event definition ${name}`);
  return item;
}

describe('event read operation definitions', () => {
  it('owns exactly the three inventory event identities and consumes the overlay shape', () => {
    expect(definitions).toHaveLength(3);
    expect(Object.keys(eventArgumentSchemas)).toHaveLength(3);
    expect(Object.keys(eventResponseValidators)).toHaveLength(3);
    expect(definitions.map((item) => operationIdentityFromId(item.id))).toEqual([
      { product: 'amocrm', service: 'crm', method: 'GET', path: '/api/v4/events' },
      { product: 'amocrm', service: 'crm', method: 'GET', path: '/api/v4/events/{id}' },
      { product: 'amocrm', service: 'crm', method: 'GET', path: '/api/v4/events/types' },
    ]);
    expect(Object.keys(eventOverlay.operations).sort()).toEqual(
      Object.keys(eventOperationDefinitions).sort(),
    );
    expect(eventOverlayOperationIds).toEqual(eventOperationIds);
    for (const item of definitions) {
      expect(composed.operations[item.id]?.metadata.implementation).toBe('custom-workflow');
      expect(composed.operations[item.id]?.metadata.verification).toBe('wire-tested');
      expect(composed.operations[item.id]?.response?.schema).toBe(item.response.schema);
    }
  });

  it('validates evidenced entity, user, type, value, and date filters', () => {
    const list = definition('Events_list');
    const valid = {
      filter: {
        id: ['evt-a', 'evt-b'],
        entity: 'lead',
        entity_id: [101, 102],
        created_by: [0, 7],
        type: 'lead_status_changed',
        created_at: { from: 100, to: maxSafeInteger },
        value_after: {
          leads_statuses: [{ pipeline_id: 1, status_id: 2 }],
        },
      },
      limit: 100,
      page: 2,
      with: 'lead_name,contact_name',
    };
    expect(validateOperationInput(composed, list.id, valid).success).toBe(true);
    const request = compileEventRequest(list.id, valid, '12345', new AbortController().signal);
    expect(request).toMatchObject({
      method: 'GET',
      path: '/api/v4/events',
      effect: 'read',
      headers: { accept: 'application/hal+json' },
    });
    expect(request.retryPolicy).toMatchObject({
      mode: 'safe-only',
      maxAttempts: 3,
      retryableMethods: ['GET'],
      retryableEffects: ['read'],
    });
    expect(request.query).toBeInstanceOf(URLSearchParams);
    expect((request.query as URLSearchParams).toString()).toBe(
      'filter%5Bcreated_at%5D%5Bfrom%5D=100&filter%5Bcreated_at%5D%5Bto%5D=9007199254740991&filter%5Bcreated_by%5D%5B%5D=0&filter%5Bcreated_by%5D%5B%5D=7&filter%5Bentity%5D=lead&filter%5Bentity_id%5D%5B%5D=101&filter%5Bentity_id%5D%5B%5D=102&filter%5Bid%5D%5B%5D=evt-a&filter%5Bid%5D%5B%5D=evt-b&filter%5Btype%5D=lead_status_changed&filter%5Bvalue_after%5D%5Bleads_statuses%5D%5B0%5D%5Bpipeline_id%5D=1&filter%5Bvalue_after%5D%5Bleads_statuses%5D%5B0%5D%5Bstatus_id%5D=2&limit=100&page=2&with=lead_name%2Ccontact_name',
    );
    expect(validateOperationInput(composed, list.id, { filter: { created_at: 100 } }).success).toBe(
      true,
    );
    expect(
      validateOperationInput(composed, list.id, { filter: { created_at: [100, 200] } }).success,
    ).toBe(false);

    expect(validateOperationInput(composed, list.id, { filter: { entity_id: 1 } }).success).toBe(
      false,
    );
    expect(
      validateOperationInput(composed, list.id, {
        filter: { entity: ['lead', 'contact'], entity_id: [1] },
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, list.id, {
        filter: { created_by: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
      }).success,
    ).toBe(false);
    expect(validateOperationInput(composed, list.id, { filter: { unknown: 'nope' } }).success).toBe(
      false,
    );
    expect(
      validateOperationInput(composed, list.id, { filter: { entity: 'person' } }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, list.id, { filter: { type: 'made_up_event' } }).success,
    ).toBe(false);
    expect(validateOperationInput(composed, list.id, { filter: { id: [1] } }).success).toBe(false);
    expect(
      validateOperationInput(composed, list.id, { filter: { created_at: { from: -1 } } }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, list.id, { filter: { value_after: { unknown: 'x' } } })
        .success,
    ).toBe(false);
    expect(validateOperationInput(composed, list.id, { limit: 101 }).success).toBe(false);
    expect(validateOperationInput(composed, list.id, { page: 0 }).success).toBe(false);
    expect(
      validateOperationInput(composed, list.id, { order: { created_at: 'desc' } }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composed, list.id, {
        filter: { value_after: { leads_statuses: [{ pipeline_id: 1, status_id: 2 }] } },
      }).success,
    ).toBe(false);
    expect(() =>
      compileEventRequest(
        list.id,
        {
          filter: { value_after: { leads_statuses: [{ pipeline_id: 1, status_id: 2 }] } },
        },
        '12345',
        new AbortController().signal,
      ),
    ).toThrow(/event arguments are invalid/iu);
    expect(
      validateOperationInput(composed, list.id, {
        filter: {
          value_after: { value: '155' },
          type: 'sale_field_changed',
          entity: 'lead',
        },
      }).success,
    ).toBe(true);

    const responsibleRequest = compileEventRequest(
      list.id,
      {
        filter: {
          type: 'entity_responsible_changed',
          value_after: { responsible_user_id: ['3231', '412314'] },
        },
      },
      '12345',
      new AbortController().signal,
    );
    expect((responsibleRequest.query as URLSearchParams).toString()).toBe(
      'filter%5Btype%5D=entity_responsible_changed&filter%5Bvalue_after%5D%5Bresponsible_user_id%5D=3231%2C412314',
    );

    const customFieldRequest = compileEventRequest(
      list.id,
      {
        filter: {
          type: 'custom_field_57832_value_changed',
          value_after: { custom_field_values: ['145', '157', '202'] },
        },
      },
      '12345',
      new AbortController().signal,
    );
    expect((customFieldRequest.query as URLSearchParams).toString()).toBe(
      'filter%5Btype%5D=custom_field_57832_value_changed&filter%5Bvalue_after%5D%5Bcustom_field_values%5D=145%2C157%2C202',
    );
  });

  it('uses string event IDs safely and exposes scalar type-language arguments', () => {
    const get = definition('Events_getById');
    const types = definition('Events_listTypes');
    expect(
      validateOperationInput(composed, get.id, { id: '01pz58t6p04ymgsgfbmfyfy1mf' }).success,
    ).toBe(true);
    expect(validateOperationInput(composed, get.id, { id: '' }).success).toBe(false);
    expect(validateOperationInput(composed, get.id, { id: 101 }).success).toBe(false);
    expect(validateOperationInput(composed, get.id, { id: 'a'.repeat(129) }).success).toBe(false);
    expect(validateOperationInput(composed, types.id, { language_code: 'ru' }).success).toBe(true);
    expect(validateOperationInput(composed, types.id, { language_code: 'de' }).success).toBe(false);

    const getRequest = compileEventRequest(
      get.id,
      { id: 'event/one?raw=yes', with: 'contacts' },
      '12345',
      new AbortController().signal,
    );
    expect(getRequest.path).toBe('/api/v4/events/event%2Fone%3Fraw%3Dyes');
    expect((getRequest.query as URLSearchParams).toString()).toBe('with=contacts');
    const typesRequest = compileEventRequest(
      types.id,
      { language_code: 'en' },
      '12345',
      new AbortController().signal,
    );
    expect(typesRequest.path).toBe('/api/v4/events/types');
    expect((typesRequest.query as URLSearchParams).toString()).toBe('language_code=en');
  });

  it('accepts additive sparse event values and both documented event-type root names', () => {
    const list = definition('Events_list');
    const get = definition('Events_getById');
    const types = definition('Events_listTypes');
    const listValidator = eventResponseValidators[list.id];
    const getValidator = eventResponseValidators[get.id];
    const typeValidator = eventResponseValidators[types.id];
    const event = {
      id: '01pz58t6p04ymgsgfbmfyfy1mf',
      type: 'lead_added',
      entity_id: 26060763,
      entity_type: 'lead',
      created_by: 0,
      created_at: 1888888888,
      account_id: 17079858,
      value_after: [
        { note: { id: 42743871 }, additive_value: true },
        { custom_field_value: { field_id: 53728, field_type: 8, enum_id: null, text: 'x' } },
      ],
      value_before: [],
      _links: { self: { href: '/api/v4/events/01pz58t6p04ymgsgfbmfyfy1mf' } },
      _embedded: { entity: { id: 26060763 }, additive_embedded: true },
      additive_event: true,
    };
    const collection = {
      _page: 1,
      _links: { self: { href: '/api/v4/events?page=1' } },
      _embedded: { events: [event] },
      additive_root: true,
    };
    expect(listValidator?.(collection).success).toBe(true);
    expect(getValidator?.(event).success).toBe(true);
    expect(
      typeValidator?.({
        _total_items: 1,
        _links: { self: { href: '/api/v4/events/types' } },
        _embedded: {
          events_types: [{ key: 'lead_added', type: 1, lang: 'Новая сделка', additive: true }],
        },
        additive_root: true,
      }).success,
    ).toBe(true);
    expect(
      typeValidator?.({ _embedded: { types: [{ key: 'lead_added', type: 1, lang: 'New lead' }] } })
        .success,
    ).toBe(false);
    expect(typeValidator?.({}).success).toBe(false);
    expect(listValidator?.({ _embedded: { events: [{ id: 101 }] } }).success).toBe(false);
    expect(
      listValidator?.({ _embedded: { events: [{ created_at: maxSafeInteger + 1 }] } }).success,
    ).toBe(false);
    expect(parseEventResponse(list.id, response(collection))).toMatchObject({
      outcome: 'success',
      value: collection,
    });
  });

  it('returns successful empty responses and stable read errors', () => {
    const list = eventOperationIds.Events_list;
    expect(parseEventResponse(list, response(undefined, 204))).toMatchObject({
      outcome: 'success',
    });
    expect(parseEventResponse(list, response(undefined))).toMatchObject({ outcome: 'success' });
    expect(parseEventResponse(list, response({ error: 'unauthorized' }, 401))).toMatchObject({
      outcome: 'error',
      error: { code: 'AUTHENTICATION_ERROR', status: 401, retryability: 'never' },
    });
    expect(parseEventResponse(list, response({ error: 'unavailable' }, 402))).toMatchObject({
      outcome: 'error',
      error: { code: 'FEATURE_UNAVAILABLE', status: 402 },
    });
    expect(parseEventResponse(list, response({ error: 'busy' }, 429))).toMatchObject({
      outcome: 'error',
      error: { code: 'THROTTLED', status: 429, retryability: 'safe' },
    });
    expect(parseEventResponse(list, response({}, 200, 'text/plain'))).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE' },
    });
    expect(parseEventResponse(list, response('{not-json}'))).toMatchObject({
      outcome: 'error',
      error: { code: 'UPSTREAM_FAILURE' },
    });
  });

  it('creates handlers keyed by exactly the canonical event definitions', () => {
    const handlers = createEventWorkflowHandlers({
      request: () => Promise.reject(new Error('unused')),
    });
    expect(Object.keys(handlers).sort()).toEqual(Object.keys(eventOperationDefinitions).sort());
  });
});
