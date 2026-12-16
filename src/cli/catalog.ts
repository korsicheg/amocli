import type { Registry } from '../registry/types.js';
import { DIRECTORY_ALIASES } from './directories.js';
import { TASK_ALIASES } from './tasks.js';
import { PEOPLE_ALIASES } from './people.js';
import { GENERIC_ALIASES } from './generic-routes.js';

export type CommandAlias = readonly [name: string, operationId: string];

// Public mappings are deliberately explicit: changing one requires review.
export const LEAD_ALIASES: readonly CommandAlias[] = [
  ['leads.list', '["amocrm","crm","GET","/api/v4/leads"]'],
  ['leads.get', '["amocrm","crm","GET","/api/v4/leads/{id}"]'],
  ['leads.create', '["amocrm","crm","POST","/api/v4/leads"]'],
  ['leads.update', '["amocrm","crm","PATCH","/api/v4/leads/{id}"]'],
  ['leads.update-batch', '["amocrm","crm","PATCH","/api/v4/leads"]'],
  ['leads.create-complex', '["amocrm","crm","POST","/api/v4/leads/complex"]'],
];

export const COMMAND_ALIASES = [
  ...GENERIC_ALIASES,
  ...LEAD_ALIASES,
  ...PEOPLE_ALIASES,
  ...DIRECTORY_ALIASES,
  ...TASK_ALIASES,
];

export function verifyCommandCatalog(registry: Registry, aliases: readonly CommandAlias[]): void {
  const names = new Set<string>();
  const targets = new Set<string>();
  for (const [name, id] of aliases) {
    if (names.has(name) || Object.hasOwn(registry.operations, name) || targets.has(id)) {
      throw new Error(`Command catalog collision: ${name}`);
    }
    if (!Object.hasOwn(registry.operations, id)) throw new Error(`Missing command target: ${name}`);
    names.add(name);
    targets.add(id);
  }
}

export function resolveCommandName(
  name: string,
  aliases: readonly CommandAlias[] = COMMAND_ALIASES,
): string {
  return aliases.find(([alias]) => alias === name)?.[1] ?? name;
}
