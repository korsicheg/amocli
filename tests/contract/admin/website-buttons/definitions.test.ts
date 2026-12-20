import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { operationIdentityFromId } from '../../../../src/contracts/operation.js';
import {
  websiteButtonsConnectOnlineChatId,
  websiteButtonsCreateId,
  websiteButtonsGetBySourceIdId,
  websiteButtonsListId,
  websiteButtonsUpdateId,
  composeWebsiteButtons,
  extractWebsiteButtonsMutationFieldPaths,
  normalizeWebsiteButtonsOverlay,
  websiteButtonsMutationFieldExtractors,
  websiteButtonsOperationDefinitions,
  websiteButtonsOverlayProjection,
  websiteButtonsResponseValidators,
} from '../../../../src/operations/admin/website-buttons/index.js';
import { generatedRegistry } from '../../../../src/registry/generated/registry.js';
import { validateOperationInput } from '../../../../src/registry/build.js';
import { normalizeOverlay } from '../../../../src/registry/overlay.js';

const composition = composeWebsiteButtons(generatedRegistry, {
  request: () => Promise.reject(new Error('unused transport')),
});
const overlay = JSON.parse(
  readFileSync(
    new URL('../../../../specs/overlays/admin/website-buttons/operations.json', import.meta.url),
    'utf8',
  ),
) as unknown;

const accountId = '12345';

function button(overrides: Record<string, unknown> = {}) {
  return {
    account_id: 12345,
    source_id: 42,
    button_id: 7,
    name: 'CRM Plugin',
    creation_status: 'created',
    is_duplication_control_enabled: true,
    pipeline_id: 9,
    script: null,
    ...overrides,
  };
}

function listResponse(items: readonly Record<string, unknown>[] = [button()]) {
  return { _embedded: { website_buttons: items }, _links: {}, _page: 1 };
}

describe('website-button definitions', () => {
  it('owns the exact five pinned operations and high-effect classifications', () => {
    expect(Object.keys(websiteButtonsOperationDefinitions)).toEqual([
      websiteButtonsListId,
      websiteButtonsGetBySourceIdId,
      websiteButtonsCreateId,
      websiteButtonsUpdateId,
      websiteButtonsConnectOnlineChatId,
    ]);
    expect(
      Object.values(websiteButtonsOperationDefinitions).map((definition) =>
        operationIdentityFromId(definition.id),
      ),
    ).toEqual([
      { product: 'amocrm', service: 'crm', method: 'GET', path: '/api/v4/website_buttons' },
      {
        product: 'amocrm',
        service: 'crm',
        method: 'GET',
        path: '/api/v4/website_buttons/{source_id}',
      },
      { product: 'amocrm', service: 'crm', method: 'POST', path: '/api/v4/website_buttons' },
      {
        product: 'amocrm',
        service: 'crm',
        method: 'PATCH',
        path: '/api/v4/website_buttons/{source_id}',
      },
      {
        product: 'amocrm',
        service: 'crm',
        method: 'POST',
        path: '/api/v4/website_buttons/{source_id}/online_chat',
      },
    ]);
    expect(normalizeWebsiteButtonsOverlay()).toEqual(
      normalizeOverlay(overlay, 't18g-website-buttons'),
    );
    expect(websiteButtonsOverlayProjection).toEqual(overlay);
    expect(composition.registry.operations[websiteButtonsListId]?.metadata).toMatchObject({
      family: 'sources',
      implementation: 'custom-workflow',
      verification: 'wire-tested',
      risk: { effect: 'read', level: 'low', confirmation: 'never' },
    });
    for (const operationId of [
      websiteButtonsCreateId,
      websiteButtonsUpdateId,
      websiteButtonsConnectOnlineChatId,
    ]) {
      expect(composition.registry.operations[operationId]?.metadata).toMatchObject({
        family: 'sources',
        implementation: 'custom-workflow',
        verification: 'wire-tested',
        risk: {
          level: 'high',
          confirmation: 'required',
          blastRadius: 'account',
          externalEffect: 'account-configuration-change',
        },
      });
    }
    expect(accountId).toBe('12345');
  });

  it('keeps query, source targeting, body fields, and bare domains bounded', () => {
    expect(
      validateOperationInput(composition.registry, websiteButtonsListId, {
        with: 'services',
        page: 2,
        limit: 50,
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composition.registry, websiteButtonsListId, { page: 0 }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, websiteButtonsListId, { offset: 1 }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, websiteButtonsGetBySourceIdId, { source_id: 42 })
        .success,
    ).toBe(true);
    expect(
      validateOperationInput(composition.registry, websiteButtonsGetBySourceIdId, { source_id: 0 })
        .success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, websiteButtonsCreateId, {
        body: {
          pipeline_id: 9,
          trusted_websites: ['amocrm.ru'],
          is_used_in_app: true,
        },
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composition.registry, websiteButtonsCreateId, {
        body: { pipeline_id: 9, trusted_websites: ['https://example.test'] },
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, websiteButtonsCreateId, {
        body: { pipeline_id: 9, script: 'not an accepted request field' },
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, websiteButtonsUpdateId, {
        source_id: Number.MAX_SAFE_INTEGER,
        body: { trusted_websites: { add: ['kommo.com'] } },
      }).success,
    ).toBe(true);
    expect(
      validateOperationInput(composition.registry, websiteButtonsUpdateId, {
        source_id: 42,
        body: { trusted_websites: { replace: ['https://example.test'] } },
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, websiteButtonsCreateId, {
        body: { pipeline_id: 9, trusted_websites: ['example..com'] },
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, websiteButtonsUpdateId, {
        source_id: 42,
        body: { trusted_websites: { add: ['-example.com'] } },
      }).success,
    ).toBe(false);
    expect(
      validateOperationInput(composition.registry, websiteButtonsConnectOnlineChatId, {
        source_id: 42,
        body: {},
      }).success,
    ).toBe(false);
  });

  it('requires bounded response identity and trusted mutation field extraction', () => {
    expect(websiteButtonsResponseValidators[websiteButtonsListId]?.(listResponse()).success).toBe(
      true,
    );
    expect(
      websiteButtonsResponseValidators[websiteButtonsGetBySourceIdId]?.(button()).success,
    ).toBe(true);
    expect(
      websiteButtonsResponseValidators[websiteButtonsCreateId]?.({
        source_id: 42,
        trusted_websites: ['amocrm.ru'],
      }).success,
    ).toBe(true);
    expect(websiteButtonsResponseValidators[websiteButtonsConnectOnlineChatId]?.({}).success).toBe(
      true,
    );
    expect(
      websiteButtonsResponseValidators[websiteButtonsGetBySourceIdId]?.({ source_id: 42 }).success,
    ).toBe(false);
    expect(
      websiteButtonsResponseValidators[websiteButtonsListId]?.({
        _embedded: { website_buttons: [] },
      }).success,
    ).toBe(true);

    const operations = [
      composition.registry.operations[websiteButtonsCreateId],
      composition.registry.operations[websiteButtonsUpdateId],
      composition.registry.operations[websiteButtonsConnectOnlineChatId],
    ];
    if (operations.some((operation) => operation === undefined)) {
      throw new Error('website-button mutation operation missing');
    }
    expect(
      extractWebsiteButtonsMutationFieldPaths(
        { body: { pipeline_id: 9, trusted_websites: ['amocrm.ru'] } },
        operations[0]!,
      ),
    ).toEqual(['/body/pipeline_id', '/body/trusted_websites']);
    expect(
      extractWebsiteButtonsMutationFieldPaths(
        { source_id: 42, body: { trusted_websites: { add: ['kommo.com'] } } },
        operations[1]!,
      ),
    ).toEqual(['/body/trusted_websites/add']);
    expect(extractWebsiteButtonsMutationFieldPaths({ source_id: 42 }, operations[2]!)).toEqual([
      '/action',
    ]);
    expect(Object.keys(websiteButtonsMutationFieldExtractors).sort()).toEqual(
      [websiteButtonsCreateId, websiteButtonsUpdateId, websiteButtonsConnectOnlineChatId].sort(),
    );
  });
});
