export const PEOPLE_RESOURCES = ['contacts', 'companies'] as const;
export const PEOPLE_ALIASES = PEOPLE_RESOURCES.flatMap(
  (resource) =>
    [
      [`${resource}.list`, `["amocrm","crm","GET","/api/v4/${resource}"]`],
      [`${resource}.get`, `["amocrm","crm","GET","/api/v4/${resource}/{id}"]`],
      [`${resource}.create`, `["amocrm","crm","POST","/api/v4/${resource}"]`],
      [`${resource}.update`, `["amocrm","crm","PATCH","/api/v4/${resource}/{id}"]`],
      [`${resource}.update-batch`, `["amocrm","crm","PATCH","/api/v4/${resource}"]`],
    ] as const,
);
export const PEOPLE_ROUTES = Object.fromEntries(
  PEOPLE_RESOURCES.map((resource) => [
    resource,
    {
      list: `${resource}.list`,
      get: `${resource}.get`,
      search: `${resource}.list`,
      create: `${resource}.create`,
      update: `${resource}.update`,
      'update-batch': `${resource}.update-batch`,
    },
  ]),
);
