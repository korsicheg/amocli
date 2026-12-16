import { DIRECTORY_ROUTES } from './directories.js';
import { TASK_ROUTES } from './tasks.js';
import { PEOPLE_ROUTES } from './people.js';

export const RESOURCE_ROUTES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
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
  tasks: TASK_ROUTES,
  ...PEOPLE_ROUTES,
};
