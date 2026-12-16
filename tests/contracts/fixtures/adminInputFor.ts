export function adminInputFor(group: string, action: string): Record<string, unknown> {
  const input: Record<string, unknown> = {};
  if (group === 'statuses') input['pipeline_id'] = 456;
  if (['get', 'update', 'delete'].includes(action)) input['id'] = 123;
  if (action === 'create') input['body'] = [{ name: 'Synthetic' }];
  if (group === 'pipelines' && action === 'create')
    input['body'] = [{ name: 'Synthetic', sort: 1, is_main: false, is_unsorted_on: false }];
  if (group === 'users' && action === 'create')
    input['body'] = [
      { name: 'Synthetic', email: 'synthetic@example.com', password: 'Synthetic123' },
    ];
  if (action === 'update') input['body'] = { name: 'Synthetic' };
  if (action === 'update-batch') input['body'] = [{ id: 123, name: 'Synthetic' }];
  return input;
}
