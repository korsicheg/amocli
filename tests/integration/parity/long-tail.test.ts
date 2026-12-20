import { createServer, type IncomingMessage } from 'node:http';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { afterEach, describe, expect, it } from 'vitest';
import { runCli } from '../../../src/cli/index.js';
import { cliPath } from './cli-path.js';
import { ACCOUNT_ID_ENV, ACCOUNT_SUBDOMAIN_ENV, ACCOUNT_TOKEN_ENV } from '../../../src/index.js';
import { currenciesGetId } from '../../../src/operations/metadata/currencies/index.js';
import { pipelinesUpdateId } from '../../../src/operations/metadata/pipelines/index.js';
import { pipelineStatusesUpdateId } from '../../../src/operations/metadata/pipeline-statuses/index.js';
import { tagsListId } from '../../../src/operations/metadata/tags/index.js';
import { customFieldsListId } from '../../../src/operations/metadata/custom-fields/index.js';
import { customFieldGroupsListId } from '../../../src/operations/metadata/custom-field-groups/index.js';
import { lossReasonsGetId } from '../../../src/operations/metadata/loss-reasons/index.js';
import { catalogOverlayOperationIds } from '../../../src/operations/catalogs/catalogs/overlay.js';
import { catalogElementsListId } from '../../../src/operations/catalogs/elements/overlay.js';
import { customersCreateId } from '../../../src/operations/customers/crud/overlay.js';
import { customersListId } from '../../../src/operations/customers/discovery/index.js';
import { customerTransactionsListId } from '../../../src/operations/customers/transactions-read/overlay.js';
import { customerTransactionsCreateId } from '../../../src/operations/customers/transactions-write/overlay.js';
import { customerBonusPointsChangeId } from '../../../src/operations/customers/bonus-points/overlay.js';
import {
  customerSegmentsListId,
  customersModeSetModeId,
} from '../../../src/operations/customer-config/mode-segments-read/overlay.js';
import { customerSegmentsCreateId } from '../../../src/operations/customer-config/segments-write/overlay.js';
import { customerStatusesCreateId } from '../../../src/operations/customer-config/statuses-write/index.js';
import {
  customerStatusesListId,
  customerStatusesGetByIdId,
} from '../../../src/operations/customer-config/statuses-read/index.js';
import { usersListId, usersGetByIdId } from '../../../src/operations/admin/users-read/index.js';
import { usersCreateId } from '../../../src/operations/admin/users-write/index.js';
import { rolesListId, rolesGetByIdId } from '../../../src/operations/admin/roles-read/index.js';
import { rolesCreateId } from '../../../src/operations/admin/roles-write/index.js';
import {
  sourcesListId,
  sourcesGetByIdId,
} from '../../../src/operations/admin/sources-read/index.js';
import {
  sourcesCreateId,
  sourcesUpdateId,
  sourcesUpdateByIdId,
  sourcesDeleteId,
  sourcesDeleteByIdId,
} from '../../../src/operations/admin/sources-write/index.js';
import { websiteButtonsListId } from '../../../src/operations/admin/website-buttons/overlay.js';
import { webhooksListId } from '../../../src/operations/integrations/webhooks/index.js';
import { widgetsListId } from '../../../src/operations/integrations/widgets/index.js';
import { talksGetByIdId } from '../../../src/operations/communication/talks/index.js';
import { widgetBotContinueId } from '../../../src/operations/communication/salesbot/continuation/index.js';
import { callsCreateId } from '../../../src/operations/communication/calls/index.js';
import { shortLinksCreateId } from '../../../src/operations/communication/short-links/index.js';
import { filesGetId } from '../../../src/operations/files/metadata/index.js';
import { filesDeleteId } from '../../../src/operations/files/lifecycle/overlay.js';
import { entityFilesGetId } from '../../../src/operations/files/entity-attachments/read/overlay.js';
import { entityFilesAddId } from '../../../src/operations/files/entity-attachments/write/overlay.js';
import { ammaAgentsListId } from '../../../src/operations/amma/reads/index.js';
import { ammaAgentsCreateId } from '../../../src/operations/amma/mutations/index.js';
import { composeOperationRegistry } from '../../../src/operations/index.js';
import { createDefaultMcpDependencies, createMcpServer } from '../../../src/mcp/index.js';
import { createRuntimeFactory, type Runtime } from '../../../src/runtime/index.js';
import { generatedRegistry } from '../../../src/registry/index.js';
import type { FetchImplementation } from '../../../src/transport/index.js';

const accountId = '12345';
const token = 't23i-long-tail-parity-token';
const environment = {
  [ACCOUNT_ID_ENV]: accountId,
  [ACCOUNT_SUBDOMAIN_ENV]: 'example',
  [ACCOUNT_TOKEN_ENV]: token,
};
const temporaryDirectories: string[] = [];

type WireRequest = {
  readonly side: 'cli' | 'mcp';
  readonly origin: 'crm' | 'drive';
  readonly method: string;
  readonly path: string;
  readonly authorization: string | undefined;
  readonly accept: string | undefined;
  readonly contentType: string | undefined;
  readonly body: string;
  readonly bodyBytes: number;
};

type ExpectedWire = Omit<WireRequest, 'side'>;

type SuccessFixture = {
  readonly status: number;
  readonly contentType: string;
  readonly body: unknown;
};

type LoopbackPorts = {
  readonly crm: number;
  readonly drive: number;
};

type Representative = {
  readonly name: string;
  readonly operationId: string;
  readonly arguments: Record<string, unknown>;
  readonly expected: readonly ExpectedWire[];
  readonly response: SuccessFixture;
};

function wire(
  origin: 'crm' | 'drive',
  method: string,
  path: string,
  accept: string,
  contentType: string | undefined,
  body = '',
): ExpectedWire {
  return {
    origin,
    method,
    path,
    authorization: `Bearer ${token}`,
    accept,
    contentType,
    body,
    bodyBytes: Buffer.byteLength(body, 'utf8'),
  };
}

function fixture(body: unknown, contentType = 'application/json', status = 200): SuccessFixture {
  return { status, contentType, body };
}

const customerStatus = {
  id: 301,
  name: 'Qualified',
  sort: 10,
  is_default: false,
  color: '#00ff00',
  type: 0,
  conditions: [],
  account_id: 12345,
};
const segment = {
  id: 301,
  name: 'VIP customers',
  color: '#00ff00',
  created_at: 1714694400,
  updated_at: 1714694500,
  account_id: 12345,
  available_products_price_types: [],
  customers_count: 12,
  custom_fields_values: [],
  _links: {},
};
const customField = {
  id: 101,
  name: 'Budget',
  type: 'numeric',
  code: 'BUDGET',
  enums: null,
  settings: null,
  entity_type: 'contacts',
  group_id: null,
  is_deletable: true,
  is_visible: true,
  is_required: false,
  is_multiple: false,
};
const role = {
  id: 8,
  name: 'Manager',
  rights: { leads: { view: 'A' }, is_active: true },
  _embedded: { users: [{ id: 101 }] },
  _links: {},
};
const source = {
  id: 42,
  name: 'Website source',
  pipeline_id: 7,
  external_id: 'website-42',
  default: false,
  origin_code: 'website',
  services: [{ type: 'whatsapp', pages: [{ id: 'page-1', link: 'https://example.test/inbox' }] }],
  _links: {},
};
const websiteButton = {
  account_id: 12345,
  source_id: 42,
  button_id: 7,
  name: 'CRM Plugin',
  creation_status: 'created',
  is_duplication_control_enabled: true,
  pipeline_id: 9,
  script: 'data only',
};
const talk = {
  talk_id: 1,
  account_id: 12345,
  chat_id: 'chat-1',
  contact_id: 101,
  created_at: 1_700_000_000,
  updated_at: 1_700_000_001,
  entity_id: null,
  entity_type: null,
  is_in_work: true,
  is_read: true,
  missed_at: null,
  origin: 'widget',
  rate: 0,
  _embedded: { contacts: [], leads: [], customers: [] },
  _links: {},
};
const ammaAgent = {
  id: 'b1f2c3d4-0000-4a5b-8c9d-000000000001',
  name: 'Agent',
  description: 'Description',
  avatar: 'https://example.com/avatar.png',
  model_size: 'M',
  mcp: { url: 'https://example.com/mcp', transport: 'sse', has_headers: false },
  is_active: true,
  client_uuid: 'a0c11111-2222-4333-8444-555566667777',
  created_at: 1_753_305_600,
  updated_at: 1_753_305_600,
  _links: {},
};

const representatives: readonly Representative[] = [
  {
    name: 'metadata-currencies',
    operationId: currenciesGetId,
    arguments: {},
    expected: [wire('crm', 'GET', '/api/v4/currencies', 'application/hal+json', undefined)],
    response: fixture(
      { _embedded: { currencies: [{ code: 'RUB' }] }, _links: {}, _page: 1 },
      'application/hal+json',
    ),
  },
  {
    name: 'metadata-pipelines',
    operationId: pipelinesUpdateId,
    arguments: { body: [{ id: 101, name: 'Sales', request_id: 'pipeline-update-1' }] },
    expected: [
      wire(
        'crm',
        'PATCH',
        '/api/v4/leads/pipelines',
        'application/json',
        'application/json',
        '[{"id":101,"name":"Sales","request_id":"pipeline-update-1"}]',
      ),
    ],
    response: fixture({
      _embedded: {
        pipelines: [{ id: 101, request_id: 'pipeline-update-1', updated_at: 1714694400 }],
      },
      _links: {},
    }),
  },
  {
    name: 'metadata-pipeline-statuses',
    operationId: pipelineStatusesUpdateId,
    arguments: {
      pipeline_id: 10,
      body: [{ id: 501, name: 'Qualified', request_id: 'status-update-1' }],
    },
    expected: [
      wire(
        'crm',
        'PATCH',
        '/api/v4/leads/pipelines/10/statuses',
        'application/json',
        'application/json',
        '[{"id":501,"name":"Qualified","request_id":"status-update-1"}]',
      ),
    ],
    response: fixture({
      _embedded: { statuses: [{ id: 501, request_id: 'status-update-1', updated_at: 1714694400 }] },
      _links: {},
    }),
  },
  {
    name: 'metadata-tags',
    operationId: tagsListId,
    arguments: { entity_type: 'contacts' },
    expected: [wire('crm', 'GET', '/api/v4/contacts/tags', 'application/json', undefined)],
    response: fixture({ _embedded: { tags: [{ id: 1, name: 'VIP' }] } }, 'application/hal+json'),
  },
  {
    name: 'metadata-custom-field-groups',
    operationId: customFieldGroupsListId,
    arguments: { entity_type: 'companies' },
    expected: [
      wire('crm', 'GET', '/api/v4/companies/custom_fields/groups', 'application/json', undefined),
    ],
    response: fixture({
      _embedded: { groups: [{ id: 42, name: 'Finance', sort: 10, is_predefined: false }] },
    }),
  },
  {
    name: 'metadata-loss-reasons',
    operationId: lossReasonsGetId,
    arguments: {},
    expected: [wire('crm', 'GET', '/api/v4/leads/loss_reasons', 'application/hal+json', undefined)],
    response: fixture(
      { _embedded: { loss_reasons: [{ id: 3, name: 'No budget', sort: 1 }] } },
      'application/hal+json',
    ),
  },
  {
    name: 'metadata-custom-fields',
    operationId: customFieldsListId,
    arguments: { entity_type: 'contacts' },
    expected: [
      wire('crm', 'GET', '/api/v4/contacts/custom_fields', 'application/hal+json', undefined),
    ],
    response: fixture({ _embedded: { custom_fields: [customField] } }, 'application/hal+json'),
  },
  {
    name: 'catalogs',
    operationId: catalogOverlayOperationIds.Catalogs_list,
    arguments: {},
    expected: [wire('crm', 'GET', '/api/v4/catalogs', 'application/hal+json', undefined)],
    response: fixture(
      { _embedded: { catalogs: [{ id: 10, name: 'Products', is_deleted: null }] }, _links: {} },
      'application/hal+json',
    ),
  },
  {
    name: 'catalog-elements',
    operationId: catalogElementsListId,
    arguments: { catalog_id: 9 },
    expected: [
      wire('crm', 'GET', '/api/v4/catalogs/9/elements', 'application/hal+json', undefined),
    ],
    response: fixture(
      {
        _embedded: {
          elements: [
            { id: 701, catalog_id: 9, name: 'Phone', is_deleted: null, custom_fields_values: null },
          ],
        },
        _links: {},
      },
      'application/hal+json',
    ),
  },
  {
    name: 'customers-crud',
    operationId: customersCreateId,
    arguments: { body: [{ name: 'Customer', request_id: 'customer-create-1' }] },
    expected: [
      wire(
        'crm',
        'POST',
        '/api/v4/customers',
        'application/json',
        'application/json',
        '[{"name":"Customer","request_id":"customer-create-1"}]',
      ),
    ],
    response: fixture({
      _embedded: { customers: [{ id: 101, name: 'Customer', request_id: 'customer-create-1' }] },
      _links: {},
    }),
  },
  {
    name: 'customers',
    operationId: customersListId,
    arguments: {},
    expected: [wire('crm', 'GET', '/api/v4/customers', 'application/json', undefined)],
    response: fixture({ _embedded: { customers: [] }, _links: {} }),
  },
  {
    name: 'customer-transactions-read',
    operationId: customerTransactionsListId,
    arguments: {},
    expected: [wire('crm', 'GET', '/api/v4/customers/transactions', 'application/json', undefined)],
    response: fixture({
      _embedded: {
        transactions: [{ id: 301, customer_id: 101, price: 125, created_at: 1714694400 }],
      },
      _links: {},
      _page: 1,
    }),
  },
  {
    name: 'customer-transactions-write',
    operationId: customerTransactionsCreateId,
    arguments: { customer_id: 101, body: [{ price: 125, request_id: 'transaction-create-1' }] },
    expected: [
      wire(
        'crm',
        'POST',
        '/api/v4/customers/101/transactions',
        'application/json',
        'application/json',
        '[{"price":125,"request_id":"transaction-create-1"}]',
      ),
    ],
    response: fixture({
      _embedded: { transactions: [{ id: 301, request_id: 'transaction-create-1', _links: {} }] },
      _links: {},
    }),
  },
  {
    name: 'customer-bonus-points',
    operationId: customerBonusPointsChangeId,
    arguments: { customer_id: 101, body: { earn: 500 } },
    expected: [
      wire(
        'crm',
        'POST',
        '/api/v4/customers/101/bonus_points',
        'application/hal+json',
        'application/json',
        '{"earn":500}',
      ),
    ],
    response: fixture({ bonus_points: 534 }, 'application/hal+json'),
  },
  {
    name: 'customer-config',
    operationId: customerSegmentsListId,
    arguments: {},
    expected: [wire('crm', 'GET', '/api/v4/customers/segments', 'application/hal+json', undefined)],
    response: fixture({ _embedded: { segments: [segment] }, _links: {} }, 'application/hal+json'),
  },
  {
    name: 'customer-mode',
    operationId: customersModeSetModeId,
    arguments: { body: { is_enabled: true, mode: 'segments' } },
    expected: [
      wire(
        'crm',
        'PATCH',
        '/api/v4/customers/mode',
        'application/hal+json',
        'application/json',
        '{"is_enabled":true,"mode":"segments"}',
      ),
    ],
    response: fixture({ is_enabled: true, mode: 'segments' }, 'application/hal+json'),
  },
  {
    name: 'customer-segments-write',
    operationId: customerSegmentsCreateId,
    arguments: { body: { name: 'VIP', color: 'ae003f', available_products_price_types: [] } },
    expected: [
      wire(
        'crm',
        'POST',
        '/api/v4/customers/segments',
        'application/hal+json',
        'application/json',
        '{"name":"VIP","color":"ae003f","available_products_price_types":[]}',
      ),
    ],
    response: fixture(segment, 'application/hal+json'),
  },
  {
    name: 'customer-statuses-write',
    operationId: customerStatusesCreateId,
    arguments: { body: [{ name: 'Qualified', sort: 10, request_id: 'status-create-1' }] },
    expected: [
      wire(
        'crm',
        'POST',
        '/api/v4/customers/statuses',
        'application/hal+json',
        'application/json',
        '[{"name":"Qualified","sort":10,"request_id":"status-create-1"}]',
      ),
    ],
    response: fixture(
      {
        _embedded: {
          statuses: [{ id: 301, name: 'Qualified', request_id: 'status-create-1', _links: {} }],
        },
        _links: {},
      },
      'application/hal+json',
    ),
  },
  {
    name: 'customer-statuses-read-list',
    operationId: customerStatusesListId,
    arguments: {},
    expected: [wire('crm', 'GET', '/api/v4/customers/statuses', 'application/hal+json', undefined)],
    response: fixture(
      { _embedded: { statuses: [customerStatus] }, _links: {} },
      'application/hal+json',
    ),
  },
  {
    name: 'customer-statuses-read-by-id',
    operationId: customerStatusesGetByIdId,
    arguments: { id: 301 },
    expected: [
      wire('crm', 'GET', '/api/v4/customers/statuses/301', 'application/hal+json', undefined),
    ],
    response: fixture(customerStatus, 'application/hal+json'),
  },
  {
    name: 'users-read-list',
    operationId: usersListId,
    arguments: {},
    expected: [wire('crm', 'GET', '/api/v4/users', 'application/json', undefined)],
    response: fixture({ _embedded: { users: [] }, _links: {} }),
  },
  {
    name: 'users-read-by-id-with-role',
    operationId: usersGetByIdId,
    arguments: { id: 101, with: 'groups,roles' },
    expected: [
      wire('crm', 'GET', '/api/v4/users/101?with=groups%2Croles', 'application/json', undefined),
    ],
    response: fixture({ id: 101, name: 'Alice Example', rights: { role_id: 8, group_id: 7 } }),
  },
  {
    name: 'users-create-with-role',
    operationId: usersCreateId,
    arguments: {
      body: [
        {
          name: 'Alice Example',
          email: 'alice@example.test',
          password: 'SyntheticPassword1',
          rights: { role_id: 8, group_id: 7 },
          request_id: 'user-create-1',
        },
      ],
    },
    expected: [
      wire(
        'crm',
        'POST',
        '/api/v4/users',
        'application/hal+json',
        'application/json',
        '[{"name":"Alice Example","email":"alice@example.test","password":"SyntheticPassword1","rights":{"role_id":8,"group_id":7},"request_id":"user-create-1"}]',
      ),
    ],
    response: fixture(
      { _embedded: { users: [{ id: 101, name: 'Alice Example', request_id: 'user-create-1' }] } },
      'application/hal+json',
    ),
  },
  {
    name: 'roles-read-list',
    operationId: rolesListId,
    arguments: {},
    expected: [wire('crm', 'GET', '/api/v4/roles', 'application/json', undefined)],
    response: fixture({ _embedded: { roles: [] }, _links: {} }),
  },
  {
    name: 'roles-read-by-id',
    operationId: rolesGetByIdId,
    arguments: { id: 8, with: 'users' },
    expected: [wire('crm', 'GET', '/api/v4/roles/8?with=users', 'application/json', undefined)],
    response: fixture(role),
  },
  {
    name: 'roles-create',
    operationId: rolesCreateId,
    arguments: {
      body: [
        {
          name: 'Manager',
          rights: { future_privilege: { enabled: true } },
          request_id: 'role-create-1',
        },
      ],
    },
    expected: [
      wire(
        'crm',
        'POST',
        '/api/v4/roles',
        'application/json',
        'application/json',
        '[{"name":"Manager","rights":{"future_privilege":{"enabled":true}},"request_id":"role-create-1"}]',
      ),
    ],
    response: fixture({
      _embedded: { roles: [{ id: 8, name: 'Manager', request_id: 'role-create-1' }] },
      _links: {},
    }),
  },
  {
    name: 'sources-read-list',
    operationId: sourcesListId,
    arguments: {},
    expected: [wire('crm', 'GET', '/api/v4/sources', 'application/json', undefined)],
    response: fixture({ _embedded: { sources: [] }, _links: {} }),
  },
  {
    name: 'sources-read-by-id',
    operationId: sourcesGetByIdId,
    arguments: { id: 42 },
    expected: [wire('crm', 'GET', '/api/v4/sources/42', 'application/json', undefined)],
    response: fixture(source),
  },
  {
    name: 'sources-create',
    operationId: sourcesCreateId,
    arguments: {
      body: [{ name: 'Website source', external_id: 'website-42', request_id: 'source-create-1' }],
    },
    expected: [
      wire(
        'crm',
        'POST',
        '/api/v4/sources',
        'application/json',
        'application/json',
        '[{"name":"Website source","external_id":"website-42","request_id":"source-create-1"}]',
      ),
    ],
    response: fixture({
      _embedded: { sources: [{ id: 42, name: 'Website source', request_id: 'source-create-1' }] },
      _links: {},
    }),
  },
  {
    name: 'sources-update',
    operationId: sourcesUpdateId,
    arguments: { body: [{ id: 42, name: 'Updated source', request_id: 'source-update-1' }] },
    expected: [
      wire(
        'crm',
        'PATCH',
        '/api/v4/sources',
        'application/json',
        'application/json',
        '[{"id":42,"name":"Updated source","request_id":"source-update-1"}]',
      ),
    ],
    response: fixture({
      _embedded: { sources: [{ id: 42, name: 'Updated source', request_id: 'source-update-1' }] },
      _links: {},
    }),
  },
  {
    name: 'sources-update-by-id',
    operationId: sourcesUpdateByIdId,
    arguments: { id: 42, body: { name: 'Updated direct', request_id: 'source-update-one' } },
    expected: [
      wire(
        'crm',
        'PATCH',
        '/api/v4/sources/42',
        'application/json',
        'application/json',
        '{"name":"Updated direct","request_id":"source-update-one"}',
      ),
    ],
    response: fixture({
      _embedded: { sources: [{ id: 42, name: 'Updated direct', request_id: 'source-update-one' }] },
      _links: {},
    }),
  },
  {
    name: 'sources-delete',
    operationId: sourcesDeleteId,
    arguments: { body: [{ id: 42 }] },
    expected: [
      wire(
        'crm',
        'DELETE',
        '/api/v4/sources',
        'application/json',
        'application/json',
        '[{"id":42}]',
      ),
    ],
    response: fixture({ _embedded: {}, _links: {} }),
  },
  {
    name: 'sources-delete-by-id',
    operationId: sourcesDeleteByIdId,
    arguments: { id: 42 },
    expected: [wire('crm', 'DELETE', '/api/v4/sources/42', 'application/json', undefined)],
    response: fixture({ _embedded: {}, _links: {} }),
  },
  {
    name: 'website-buttons',
    operationId: websiteButtonsListId,
    arguments: {},
    expected: [wire('crm', 'GET', '/api/v4/website_buttons', 'application/json', undefined)],
    response: fixture({ _embedded: { website_buttons: [websiteButton] }, _links: {}, _page: 1 }),
  },
  {
    name: 'webhooks',
    operationId: webhooksListId,
    arguments: {},
    expected: [wire('crm', 'GET', '/api/v4/webhooks', 'application/json', undefined)],
    response: fixture({ _embedded: { webhooks: [] }, _links: {} }),
  },
  {
    name: 'widgets',
    operationId: widgetsListId,
    arguments: {},
    expected: [wire('crm', 'GET', '/api/v4/widgets', 'application/json', undefined)],
    response: fixture({ _embedded: { widgets: [{ code: 'demo_widget', id: 7 }] }, _links: {} }),
  },
  {
    name: 'talks',
    operationId: talksGetByIdId,
    arguments: { id: 1 },
    expected: [wire('crm', 'GET', '/api/v4/talks/1', 'application/json', undefined)],
    response: fixture(talk),
  },
  {
    name: 'talk-continuation',
    operationId: widgetBotContinueId,
    arguments: { bot_type: 'salesbot', bot_id: 1, continue_id: 1, body: {} },
    expected: [
      wire(
        'crm',
        'POST',
        '/api/v4/salesbot/1/continue/1',
        'application/json',
        'application/json',
        '{}',
      ),
    ],
    response: fixture({}),
  },
  {
    name: 'calls',
    operationId: callsCreateId,
    arguments: {
      body: [
        {
          direction: 'inbound',
          duration: 148,
          source: 'integration name',
          phone: '+7912312321',
          request_id: 'call-1',
          link: 'https://example.test/test.mp3',
        },
      ],
    },
    expected: [
      wire(
        'crm',
        'POST',
        '/api/v4/calls',
        'application/json',
        'application/json',
        '[{"direction":"inbound","duration":148,"source":"integration name","phone":"+7912312321","request_id":"call-1","link":"https://example.test/test.mp3"}]',
      ),
    ],
    response: fixture({
      _total_items: 1,
      errors: [],
      _embedded: {
        calls: [
          {
            id: 201,
            entity_id: 101,
            entity_type: 'contacts',
            account_id: 12345,
            request_id: 'call-1',
            _embedded: { entity: { id: 101, _links: {} } },
          },
        ],
      },
    }),
  },
  {
    name: 'short-links',
    operationId: shortLinksCreateId,
    arguments: {
      body: [
        { url: 'https://example.com/target', metadata: { entity_type: 'contacts', entity_id: 1 } },
      ],
    },
    expected: [
      wire(
        'crm',
        'POST',
        '/api/v4/short_links',
        'application/hal+json',
        'application/json',
        '[{"url":"https://example.com/target","metadata":{"entity_type":"contacts","entity_id":1}}]',
      ),
    ],
    response: fixture(
      {
        _links: {},
        _embedded: {
          short_links: [
            {
              url: 'https://amo.sh/ABC123',
              account_id: 12345,
              metadata: { entity_type: 'contacts', entity_id: 1 },
            },
          ],
        },
      },
      'application/hal+json',
    ),
  },
  {
    name: 'files',
    operationId: filesGetId,
    arguments: {},
    expected: [
      wire('crm', 'GET', '/api/v4/account?with=drive_url', 'application/json', undefined),
      wire('drive', 'GET', '/v1.0/files', 'application/json', undefined),
    ],
    response: fixture({ _embedded: { files: [] } }),
  },
  {
    name: 'files-lifecycle',
    operationId: filesDeleteId,
    arguments: { body: [{ uuid: 'file-uuid' }] },
    expected: [
      wire(
        'drive',
        'DELETE',
        '/v1.0/files',
        'application/json',
        'application/json',
        '[{"uuid":"file-uuid"}]',
      ),
    ],
    response: fixture(undefined, 'application/json', 204),
  },
  {
    name: 'entity-files-read',
    operationId: entityFilesGetId,
    arguments: { entity_type: 'contacts', entity_id: 1 },
    expected: [wire('crm', 'GET', '/api/v4/contacts/1/files', 'application/hal+json', undefined)],
    response: fixture(
      {
        _embedded: {
          files: [{ file_uuid: 'file-uuid', id: 987654, version_uuid: 'version-uuid' }],
        },
        _links: {},
      },
      'application/hal+json',
    ),
  },
  {
    name: 'entity-files-write',
    operationId: entityFilesAddId,
    arguments: { entity_type: 'contacts', entity_id: 1, body: [{ file_uuid: 'file-uuid' }] },
    expected: [
      wire(
        'crm',
        'PUT',
        '/api/v4/contacts/1/files',
        'application/hal+json',
        'application/json',
        '[{"file_uuid":"file-uuid"}]',
      ),
    ],
    response: fixture(undefined, 'application/hal+json', 202),
  },
  {
    name: 'amma',
    operationId: ammaAgentsListId,
    arguments: {},
    expected: [
      wire('crm', 'GET', '/api/v4/amma/agents?page=1&limit=50', 'application/json', undefined),
    ],
    response: fixture({
      _total_items: 1,
      _page: 1,
      _page_count: 1,
      _links: {},
      _embedded: { agents: [ammaAgent] },
    }),
  },
  {
    name: 'amma-write',
    operationId: ammaAgentsCreateId,
    arguments: {
      body: [
        {
          name: 'Agent',
          description: 'Description',
          system_prompt: 'Prompt',
          mcp: { url: 'https://example.com/mcp' },
        },
      ],
    },
    expected: [
      wire(
        'crm',
        'POST',
        '/api/v4/amma/agents',
        'application/json',
        'application/json',
        '[{"name":"Agent","description":"Description","system_prompt":"Prompt","mcp":{"url":"https://example.com/mcp"}}]',
      ),
    ],
    response: fixture(
      { _total_items: 1, _links: {}, _embedded: { agents: [ammaAgent] } },
      'application/json',
      201,
    ),
  },
];

async function temporaryDirectory(prefix: string): Promise<string> {
  await mkdir(join(process.cwd(), 'test-output'), { recursive: true });
  const directory = await mkdtemp(join(process.cwd(), `t23i-parity-${prefix}-`));
  temporaryDirectories.push(directory);
  return directory;
}

function configuredEnvironment(): Readonly<Record<string, string | undefined>> {
  return { ...environment };
}

function captureRequest(
  request: IncomingMessage,
): Promise<{ method: string; path: string; body: string }> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () =>
      resolve({
        method: request.method ?? '',
        path: request.url ?? '',
        body: Buffer.concat(chunks).toString('utf8'),
      }),
    );
    request.on('error', reject);
  });
}

function listenServer(server: ReturnType<typeof createServer>): Promise<number> {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address === null || typeof address === 'string') throw new Error('loopback bind failed');
      resolve(address.port);
    });
  });
}

function successFixtureFor(
  audience: 'crm' | 'drive',
  method: string,
  path: string,
): SuccessFixture | undefined {
  const matches = representatives.filter((representative) => {
    const operationWire = representative.expected[representative.expected.length - 1];
    return (
      operationWire?.origin === audience &&
      operationWire.method === method &&
      operationWire.path === path
    );
  });
  if (matches.length !== 1) return undefined;
  return matches[0]?.response;
}

function startAudienceServer(
  side: 'cli' | 'mcp',
  audience: 'crm' | 'drive',
  captures: WireRequest[],
): Promise<{ readonly server: ReturnType<typeof createServer>; readonly port: number }> {
  const server = createServer((request, response) => {
    void captureRequest(request).then((captured) => {
      const bodyBytes = Buffer.byteLength(captured.body, 'utf8');
      captures.push({
        side,
        origin: audience,
        method: captured.method,
        path: captured.path,
        authorization: request.headers.authorization,
        accept: request.headers.accept,
        contentType: request.headers['content-type'],
        body: captured.body,
        bodyBytes,
      });
      if (audience === 'crm' && captured.path === '/api/v4/account?with=drive_url') {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(
          JSON.stringify({ id: Number(accountId), drive_url: 'https://drive.example.amocrm.ru' }),
        );
        return;
      }
      const success = successFixtureFor(audience, captured.method, captured.path);
      if (success !== undefined) {
        response.writeHead(success.status, { 'content-type': success.contentType });
        response.end(success.body === undefined ? '' : JSON.stringify(success.body));
        return;
      }
      response.writeHead(503, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ error: 'unexpected-loopback-request' }));
    });
  });
  return listenServer(server).then((port) => ({ server, port }));
}

function startLoopback(
  side: 'cli' | 'mcp',
  captures: WireRequest[],
): Promise<{
  readonly servers: readonly ReturnType<typeof createServer>[];
  readonly ports: LoopbackPorts;
}> {
  return Promise.all([
    startAudienceServer(side, 'crm', captures),
    startAudienceServer(side, 'drive', captures),
  ]).then(([crm, drive]) => ({
    servers: [crm.server, drive.server],
    ports: { crm: crm.port, drive: drive.port },
  }));
}

function fetchThroughLoopback(ports: LoopbackPorts): FetchImplementation {
  return async (input, requestInit) => {
    const target = new URL(input);
    const port = target.origin === 'https://drive.example.amocrm.ru' ? ports.drive : ports.crm;
    return fetch(`http://127.0.0.1:${port}${target.pathname}${target.search}`, requestInit);
  };
}

function wireWithoutSide({ side, ...request }: WireRequest): Omit<WireRequest, 'side'> {
  void side;
  return request;
}

function textContent(result: { content: readonly { type: string; text?: string }[] }): string {
  const item = result.content.find((candidate) => candidate.type === 'text');
  if (item?.text === undefined) throw new Error('MCP result did not contain text');
  return item.text;
}

async function connectMcp(dependencies: ReturnType<typeof createDefaultMcpDependencies>) {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createMcpServer(dependencies);
  const client = new Client({ name: 'amocli-long-tail-parity-client', version: '0.1.0' });
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  return { client, server };
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) =>
        rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }),
      ),
  );
});

describe('production CLI/MCP long-tail parity', () => {
  it('executes every long-tail representative successfully through both transports with exact wires', async () => {
    const registry = composeOperationRegistry(generatedRegistry);
    expect(representatives).toHaveLength(46);
    const captures: WireRequest[] = [];
    const cliLoopback = await startLoopback('cli', captures);
    const mcpLoopback = await startLoopback('mcp', captures);
    const cliDirectory = await temporaryDirectory('cli');
    const mcpDirectory = await temporaryDirectory('mcp');
    const cliEnvironment = configuredEnvironment();
    const mcpEnvironment = configuredEnvironment();
    const cliRequests: unknown[] = [];
    const mcpRequests: unknown[] = [];
    const cliFetch = fetchThroughLoopback(cliLoopback.ports);
    const mcpFetch = fetchThroughLoopback(mcpLoopback.ports);
    const baseCliRuntimeFactory = createRuntimeFactory({
      environment: cliEnvironment,
      fetch: cliFetch,
      stateDirectory: cliDirectory,
      operationOptions: {
        files: { allowedLocalRoot: cliDirectory },
        shortLinks: { allowedDestinationOrigins: ['https://example.com'] },
        amma: {
          allowedMcpOrigins: ['https://example.com'],
          allowedAvatarOrigins: ['https://example.com'],
        },
      },
      onExecuteRequest: (request) => cliRequests.push(request),
    });
    let cliRuntimePromise: Promise<Runtime> | undefined;
    const cliRuntimeFactory = async (context: Parameters<typeof baseCliRuntimeFactory>[0]) => {
      if (cliRuntimePromise === undefined) {
        cliRuntimePromise = Promise.resolve(baseCliRuntimeFactory(context));
      }
      return cliRuntimePromise;
    };
    const dependencies = createDefaultMcpDependencies({
      runtimeOptions: {
        environment: mcpEnvironment,
        fetch: mcpFetch,
        stateDirectory: mcpDirectory,
        operationOptions: {
          files: { allowedLocalRoot: mcpDirectory },
          shortLinks: { allowedDestinationOrigins: ['https://example.com'] },
          amma: {
            allowedMcpOrigins: ['https://example.com'],
            allowedAvatarOrigins: ['https://example.com'],
          },
        },
        onExecuteRequest: (request) => mcpRequests.push(request),
      },
    });
    const { client, server } = await connectMcp(dependencies);
    try {
      let captureOffset = 0;
      for (const representative of representatives) {
        const operation = registry.operations[representative.operationId];
        if (operation === undefined) throw new Error(`missing ${representative.name}`);
        const confirmationRequired = operation.metadata.risk.confirmation !== 'never';
        const cliResult = await runCli(
          [
            ...cliPath(representative.operationId),
            '--stdin',
            ...(confirmationRequired ? ['--confirm'] : []),
          ],
          {
            runtimeFactory: cliRuntimeFactory,
            stdin: {
              async *[Symbol.asyncIterator]() {
                await Promise.resolve();
                yield JSON.stringify(representative.arguments);
              },
            },
          },
        );
        const mcpResult = await client.callTool({
          name: 'operation_call',
          arguments: {
            operationId: representative.operationId,
            arguments: representative.arguments,
            ...(confirmationRequired ? { confirmationProvided: true } : {}),
          },
        });
        const cliEnvelope = JSON.parse(cliResult.stdout ?? '') as { readonly outcome?: string };
        const mcpEnvelope = JSON.parse(textContent(mcpResult)) as { readonly outcome?: string };
        expect(
          cliResult.exitCode,
          `${representative.name} ${cliResult.stdout ?? ''} ${cliResult.stderr ?? ''}`,
        ).toBe(0);
        expect(cliEnvelope.outcome, representative.name).toBe('success');
        expect(mcpEnvelope.outcome, representative.name).toBe('success');
        const newCaptures = captures.slice(captureOffset);
        captureOffset = captures.length;
        expect(newCaptures.length, representative.name).toBe(representative.expected.length * 2);
        const cliWire = newCaptures
          .filter((request) => request.side === 'cli')
          .map(wireWithoutSide);
        const mcpWire = newCaptures
          .filter((request) => request.side === 'mcp')
          .map(wireWithoutSide);
        expect(cliWire, `${representative.name} CLI wire`).toEqual(representative.expected);
        expect(mcpWire, `${representative.name} MCP wire`).toEqual(representative.expected);
      }
      expect(new Set(representatives.map((representative) => representative.name)).size).toBe(
        representatives.length,
      );
      expect(cliRequests).toHaveLength(representatives.length);
      expect(mcpRequests).toHaveLength(representatives.length);
      expect(captures.every((request) => request.authorization === `Bearer ${token}`)).toBe(true);
      expect(captures.some((request) => request.origin === 'crm')).toBe(true);
      expect(captures.some((request) => request.origin === 'drive')).toBe(true);
    } finally {
      await client.close();
      await server.close();
      for (const loopbackServer of [...cliLoopback.servers, ...mcpLoopback.servers]) {
        const closed = once(loopbackServer, 'close');
        loopbackServer.close();
        await closed;
      }
    }
  }, 30_000);

  it('propagates CLI, executor, and MCP protocol cancellation to the delayed upstream request', async () => {
    const cliDirectory = await temporaryDirectory('cancel-cli');
    const executorDirectory = await temporaryDirectory('cancel-executor');
    const protocolDirectory = await temporaryDirectory('cancel-protocol');
    const cliEnvironment = configuredEnvironment();
    const executorEnvironment = configuredEnvironment();
    const protocolEnvironment = configuredEnvironment();

    const delayedFetch = (): {
      readonly fetch: FetchImplementation;
      readonly started: Promise<void>;
      readonly aborted: Promise<void>;
      readonly wasAborted: () => boolean;
    } => {
      let startedResolve: (() => void) | undefined;
      let abortedResolve: (() => void) | undefined;
      let wasAborted = false;
      const started = new Promise<void>((resolve) => {
        startedResolve = resolve;
      });
      const aborted = new Promise<void>((resolve) => {
        abortedResolve = resolve;
      });
      const fetch: FetchImplementation = (_input, init) =>
        new Promise<Response>((resolve) => {
          startedResolve?.();
          const signal = init?.signal;
          if (signal === undefined || signal === null) throw new Error('missing upstream signal');
          const abort = () => {
            if (wasAborted) return;
            wasAborted = true;
            abortedResolve?.();
            resolve(new Response('', { status: 408 }));
          };
          if (signal.aborted) abort();
          else signal.addEventListener('abort', abort, { once: true });
        });
      return { fetch, started, aborted, wasAborted: () => wasAborted };
    };

    const cliDelayed = delayedFetch();
    const cliController = new AbortController();
    const cliPromise = runCli(cliPath(usersListId), {
      runtimeFactory: createRuntimeFactory({
        environment: cliEnvironment,
        stateDirectory: cliDirectory,
        fetch: cliDelayed.fetch,
      }),
      signal: cliController.signal,
    });
    await cliDelayed.started;
    cliController.abort(new DOMException('deadline exceeded', 'TimeoutError'));
    await cliDelayed.aborted;
    const cliResult = await cliPromise;
    expect([1, 124]).toContain(cliResult.exitCode);
    expect(cliDelayed.wasAborted()).toBe(true);
    const cliOutput = JSON.parse(cliResult.stdout ?? '{}') as { error?: { code?: string } };
    expect(cliOutput.error?.code).toBe('TIMEOUT');

    const executorDelayed = delayedFetch();
    const executorDependencies = createDefaultMcpDependencies({
      runtimeOptions: {
        environment: executorEnvironment,
        stateDirectory: executorDirectory,
        fetch: executorDelayed.fetch,
      },
    });
    const executorController = new AbortController();
    const executorPromise = executorDependencies.executor.execute({
      operationId: usersListId,
      arguments: {},
      signal: executorController.signal,
    });
    await executorDelayed.started;
    executorController.abort();
    await executorDelayed.aborted;
    const executorOutput = (await executorPromise) as { error?: { code?: string } };
    expect(executorOutput.error?.code).toBe('TIMEOUT');
    expect(executorDelayed.wasAborted()).toBe(true);

    const protocolDelayed = delayedFetch();
    const protocolDependencies = createDefaultMcpDependencies({
      runtimeOptions: {
        environment: protocolEnvironment,
        stateDirectory: protocolDirectory,
        fetch: protocolDelayed.fetch,
      },
    });
    const { client, server } = await connectMcp(protocolDependencies);
    try {
      const protocolController = new AbortController();
      const protocolCall = client.callTool(
        { name: 'operation_call', arguments: { operationId: usersListId, arguments: {} } },
        { signal: protocolController.signal },
      );
      await protocolDelayed.started;
      protocolController.abort();
      await expect(protocolCall).rejects.toThrow(/AbortError/u);
      await protocolDelayed.aborted;
      expect(protocolDelayed.wasAborted()).toBe(true);
    } finally {
      await client.close();
      await server.close();
    }
  }, 30_000);

  it('keeps CLI and MCP confirmation denials transport-free for an added mutation family', async () => {
    const registry = composeOperationRegistry(generatedRegistry);
    const directory = await temporaryDirectory('denied');
    let calls = 0;
    const deniedFetch: FetchImplementation = () => {
      calls += 1;
      return Promise.reject(new Error('denied operation dispatched'));
    };
    const deniedArguments = {
      body: [
        {
          url: 'https://example.com/target',
          metadata: { entity_type: 'contacts', entity_id: 1 },
        },
      ],
    };
    const runtimeFactory = createRuntimeFactory({
      environment,
      stateDirectory: directory,
      fetch: deniedFetch,
      operationOptions: { shortLinks: { allowedDestinationOrigins: ['https://example.com'] } },
    });
    const cliResult = await runCli([...cliPath(shortLinksCreateId), '--stdin'], {
      runtimeFactory,
      stdin: {
        async *[Symbol.asyncIterator]() {
          await Promise.resolve();
          yield JSON.stringify(deniedArguments);
        },
      },
    });
    expect(registry.operations[shortLinksCreateId]?.metadata.risk.externalEffect).toBe(
      'creates-public-link',
    );
    expect(cliResult.exitCode).toBe(1);
    const cliOutput = JSON.parse(cliResult.stdout ?? '{}') as { error?: { code?: string } };
    expect(cliOutput.error?.code).toBe('POLICY_DENIED');

    const dependencies = createDefaultMcpDependencies({
      runtimeOptions: {
        environment,
        stateDirectory: directory,
        fetch: deniedFetch,
        operationOptions: { shortLinks: { allowedDestinationOrigins: ['https://example.com'] } },
      },
    });
    const { client, server } = await connectMcp(dependencies);
    try {
      const mcpResult = await client.callTool({
        name: 'operation_call',
        arguments: {
          operationId: shortLinksCreateId,
          arguments: deniedArguments,
        },
      });
      const mcpOutput = JSON.parse(textContent(mcpResult)) as { error?: { code?: string } };
      expect(mcpOutput.error?.code).toBe('POLICY_DENIED');
    } finally {
      await client.close();
      await server.close();
    }
    expect(calls).toBe(0);
  });
});
