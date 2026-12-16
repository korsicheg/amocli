export const TASK_ALIASES = [
  ['tasks.list', '["amocrm","crm","GET","/api/v4/tasks"]'],
  ['tasks.get', '["amocrm","crm","GET","/api/v4/tasks/{id}"]'],
  ['tasks.create', '["amocrm","crm","POST","/api/v4/tasks"]'],
  ['tasks.update', '["amocrm","crm","PATCH","/api/v4/tasks/{id}"]'],
  ['tasks.update-batch', '["amocrm","crm","PATCH","/api/v4/tasks"]'],
] as const;

export const TASK_ROUTES = {
  list: 'tasks.list',
  get: 'tasks.get',
  create: 'tasks.create',
  update: 'tasks.update',
  complete: 'tasks.update',
  'update-batch': 'tasks.update-batch',
} as const;
