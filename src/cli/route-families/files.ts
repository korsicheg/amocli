export const FILE_ROUTES = [
  ['files', 'list', '["amocrm","files","GET","/v1.0/files"]'],
  ['files', 'get', '["amocrm","files","GET","/v1.0/files/{uuid}"]'],
  ['files', 'create-session', '["amocrm","files","POST","/v1.0/sessions"]'],
  ['files', 'update', '["amocrm","files","PATCH","/v1.0/files/{uuid}"]'],
  ['files', 'delete', '["amocrm","files","DELETE","/v1.0/files"]'],
  ['entity-files', 'list', '["amocrm","crm","GET","/api/v4/{entity_type}/{entity_id}/files"]'],
  ['entity-files', 'link', '["amocrm","crm","PUT","/api/v4/{entity_type}/{entity_id}/files"]'],
  ['entity-files', 'unlink', '["amocrm","crm","DELETE","/api/v4/{entity_type}/{entity_id}/files"]'],
] as const;
