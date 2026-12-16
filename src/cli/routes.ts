import { DIRECTORY_ROUTES } from './directories.js';
import { TASK_ROUTES } from './tasks.js';
import { PEOPLE_ROUTES } from './people.js';
import { GENERIC_RESOURCE_ROUTES } from './generic-routes.js';

const existingRoutes: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  leads: {
    get: 'leads.get',
    list: 'leads.list',
    search: 'leads.list',
    create: 'leads.create',
    'create-complex': 'leads.create-complex',
    update: 'leads.update',
    'update-batch': 'leads.update-batch',
    move: 'leads.update',
    assign: 'leads.update',
    show: 'leads.get',
    contacts: 'leads.get',
    tasks: 'leads.get',
    notes: 'leads.get',
    timeline: 'leads.get',
  },
  ...DIRECTORY_ROUTES,
  notes: { add: 'shortcut.notes-add' },
  tasks: TASK_ROUTES,
  ...PEOPLE_ROUTES,
};

export const RESOURCE_ROUTES: Readonly<Record<string, Readonly<Record<string, string>>>> =
  Object.entries(GENERIC_RESOURCE_ROUTES).reduce<Record<string, Readonly<Record<string, string>>>>(
    (routes, [group, actions]) => {
      const current = routes[group] ?? {};
      for (const action of Object.keys(actions)) {
        if (Object.hasOwn(current, action))
          throw new Error(`Route already assigned: ${group} ${action}`);
      }
      routes[group] = { ...current, ...actions };
      return routes;
    },
    { ...existingRoutes },
  );

/** Public command tree; operation targets remain internal routing keys. */
export interface PublicCommandDescriptor {
  readonly name: string;
  readonly summary: string;
  readonly kind: 'group' | 'action' | 'utility';
  readonly children?: readonly PublicCommandDescriptor[];
  /** Internal dispatch target, never serialized into public help. */
  readonly target?: string;
}

const actionSummary = (name: string, group: string): string => {
  if (group === 'customers') {
    const descriptions: Record<string, string> = {
      'list-transactions': 'List transactions across the account',
      'list-customer-transactions': 'List transactions for one customer',
      'create-transactions': 'Create transactions for one customer',
      'delete-transaction': 'Delete one customer transaction',
      'adjust-bonus-points': 'Earn or redeem customer bonus points',
      'set-mode': 'Enable or switch customer mode',
    };
    if (descriptions[name]) return descriptions[name];
  }
  if (group === 'notes' && name === 'add') return 'Add a note to a lead';
  if (group === 'events' && name === 'types') return 'List available event types';
  if (['notes', 'links'].includes(group)) {
    const scoped = name.endsWith('-for-entity');
    const base = name.replace(/-for-entity$/, '');
    const verbs: Record<string, string> = {
      list: 'List',
      get: 'Fetch one',
      create: 'Create',
      update: 'Update one',
      'update-batch': 'Update multiple',
      pin: 'Pin',
      unpin: 'Unpin',
      link: 'Link',
      unlink: 'Unlink',
    };
    return `${verbs[base] ?? base} ${group} ${scoped ? 'for one entity' : 'by entity type'}`;
  }
  if (group === 'contact-chats')
    return name === 'link' ? 'Link chats to contacts' : 'List contact chat links';
  if (group === 'files' || group === 'entity-files') {
    const subject =
      group === 'files' ? 'file metadata or upload sessions' : 'entity file attachments';
    return `${name} ${subject}; --input supplies JSON arguments, not file content`;
  }
  const verbs: Record<string, string> = {
    get: 'Fetch one',
    list: 'List',
    search: 'Search',
    create: 'Create',
    'create-complex': 'Create with related records',
    update: 'Update one',
    'update-batch': 'Update multiple',
    complete: 'Complete',
    add: 'Add',
    delete: 'Delete',
    show: 'Show related details for',
    contacts: 'Read contacts for',
    tasks: 'Read tasks for',
    notes: 'Read notes for',
    timeline: 'Read timeline for',
    move: 'Move',
    assign: 'Assign',
    subscribe: 'Subscribe',
    unsubscribe: 'Unsubscribe',
    install: 'Install',
    uninstall: 'Uninstall',
    close: 'Close',
    continue: 'Continue',
  };
  const singular =
    (
      { leads: 'lead', contacts: 'contact', companies: 'company', tasks: 'task' } as Record<
        string,
        string
      >
    )[group] ?? group;
  const subject = ['get', 'update'].includes(name) ? singular : group;
  if (name === 'create-complex') return `Create ${group} with related records`;
  return `${verbs[name] ?? name} ${subject}${group === 'ai-agents' ? ' (requires the AI agents account feature and access)' : ''}`;
};

const groupSummary = (name: string): string => {
  if (name === 'ai-agents')
    return 'Manage AI agents (requires the AI agents account feature and access)';
  if (['talks', 'calls', 'salesbot'].includes(name)) return `Manage ${name} communications`;
  if (['webhooks', 'widgets', 'short-links'].includes(name))
    return `Manage ${name} integration settings`;
  return `Manage ${name}`;
};

export const PUBLIC_COMMANDS: readonly PublicCommandDescriptor[] = [
  ...Object.entries(RESOURCE_ROUTES).map(([name, actions]) => ({
    name,
    summary: groupSummary(name),
    kind: 'group' as const,
    children: Object.entries(actions).map(([action, target]) => ({
      name: action,
      summary: actionSummary(action, name),
      kind: 'action' as const,
      target,
    })),
  })),
  ...(['ops', 'operations'] as const).map((name) => ({
    name,
    summary: `Discover ${name}`,
    kind: 'group' as const,
    children: (name === 'ops' ? ['list', 'search'] : ['list', 'search', 'describe', 'schema']).map(
      (action) => ({ name: action, summary: `${action} operations`, kind: 'action' as const }),
    ),
  })),
  ...['schema', 'call', 'completion', 'status', 'version'].map((name) => ({
    name,
    summary: `${name} utility`,
    kind: 'utility' as const,
  })),
];

const LEGACY_DISCOVERY = new Set(['ops', 'operations', 'schema', 'call']);

export function discoveryCommands(complete: boolean): readonly PublicCommandDescriptor[] {
  return complete
    ? PUBLIC_COMMANDS.filter(({ name }) => !LEGACY_DISCOVERY.has(name))
    : PUBLIC_COMMANDS;
}

export function findPublicDescriptor(
  group: string,
  action: string,
): PublicCommandDescriptor | undefined {
  return PUBLIC_COMMANDS.find((item) => item.name === group)?.children?.find(
    (item) => item.name === action,
  );
}
