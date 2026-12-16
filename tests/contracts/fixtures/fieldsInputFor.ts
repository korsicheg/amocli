export function fieldsInputFor(group: string, action: string): Record<string, unknown> {
  const input: Record<string, unknown> = {};
  if (['fields', 'field-groups', 'tags'].includes(group)) input['entity_type'] = 'leads';
  if (group === 'catalog-elements') input['catalog_id'] = 456;
  if (['get', 'update', 'delete'].includes(action)) input['id'] = 123;
  if (action === 'create') input['body'] = [{ name: 'Synthetic' }];
  if (action === 'update') input['body'] = { name: 'Synthetic' };
  if (action === 'update-batch') input['body'] = [{ id: 123, name: 'Synthetic' }];
  if (group === 'fields' && action === 'create')
    input['body'] = [{ name: 'Synthetic', type: 'multiselect', enums: [{ value: 'A', sort: 1 }] }];
  if (group === 'catalog-elements' && action === 'create')
    input['body'] = [
      {
        name: 'Synthetic',
        custom_fields_values: [{ field_id: 8, values: [{ value: false }] }],
      },
    ];
  return input;
}
