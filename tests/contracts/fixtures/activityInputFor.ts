export function activityInputFor(group: string, action: string): Record<string, unknown> {
  if (group === 'events') return action === 'get' ? { id: 'event-123' } : {};
  if (group === 'contact-chats')
    return action === 'link'
      ? { body: [{ contact_id: 123, chat_id: '12345678-1234-1234-1234-123456789abc' }] }
      : {};
  const input: Record<string, unknown> = { entity_type: 'leads' };
  if (action.endsWith('-for-entity')) input['entity_id'] = 123;
  if (group === 'notes') {
    if (['get', 'update', 'pin', 'unpin'].includes(action)) input['id'] = 456;
    if (['get-for-entity', 'update-for-entity'].includes(action)) input['note_id'] = 456;
    if (action.startsWith('create'))
      input['body'] = [
        {
          ...(action === 'create' ? { entity_id: 123 } : {}),
          note_type: 'common',
          params: { text: 'Synthetic note' },
        },
      ];
    if (action.startsWith('update-batch')) input['body'] = [{ id: 456 }];
    if (action === 'update' || action === 'update-for-entity')
      input['body'] = { note_type: 'common', params: { text: 'Synthetic note' } };
  } else {
    if (action === 'list') input['filter'] = { entity_id: [123] };
    if (action.startsWith('link') || action.startsWith('unlink'))
      input['body'] = [
        {
          ...(action.endsWith('-for-entity') ? {} : { entity_id: 123 }),
          to_entity_id: 456,
          to_entity_type: 'contacts',
        },
      ];
  }
  return input;
}
