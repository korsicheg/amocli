import type { CommandAlias } from './catalog.js';
import type { Registry } from '../registry/types.js';
import { schemaOptions } from './arguments.js';

export const DIRECTORY_ALIASES: readonly CommandAlias[] = [
  ['account.get', '["amocrm","crm","GET","/api/v4/account"]'],
  ['users.list', '["amocrm","crm","GET","/api/v4/users"]'],
  ['users.get', '["amocrm","crm","GET","/api/v4/users/{id}"]'],
  ['pipelines.list', '["amocrm","crm","GET","/api/v4/leads/pipelines"]'],
  ['pipelines.get', '["amocrm","crm","GET","/api/v4/leads/pipelines/{id}"]'],
  ['statuses.list', '["amocrm","crm","GET","/api/v4/leads/pipelines/{pipeline_id}/statuses"]'],
  ['statuses.get', '["amocrm","crm","GET","/api/v4/leads/pipelines/{pipeline_id}/statuses/{id}"]'],
  ['fields.list', '["amocrm","crm","GET","/api/v4/{entity_type}/custom_fields"]'],
  ['fields.get', '["amocrm","crm","GET","/api/v4/{entity_type}/custom_fields/{id}"]'],
];

export const DIRECTORY_ROUTES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  account: { get: 'account.get' },
  users: { list: 'users.list', get: 'users.get' },
  pipelines: { list: 'pipelines.list', get: 'pipelines.get' },
  statuses: { list: 'statuses.list', get: 'statuses.get' },
  fields: { list: 'fields.list', get: 'fields.get' },
};

export const DIRECTORY_SELECTORS: Readonly<Record<string, readonly string[]>> = {
  'account.get': [],
  'users.list': [],
  'users.get': ['id'],
  'pipelines.list': [],
  'pipelines.get': ['id'],
  'statuses.list': ['pipeline_id'],
  'statuses.get': ['pipeline_id', 'id'],
  'fields.list': ['entity_type'],
  'fields.get': ['entity_type', 'id'],
};

export function directoryOptions(alias: string, registry: Registry): readonly string[] {
  return [
    ...(DIRECTORY_SELECTORS[alias] ?? []).map((s) => `--${s.replaceAll('_', '-')}`),
    ...schemaOptions(registry, alias, ['--with', '--limit', '--page']),
  ];
}
