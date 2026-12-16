const form = {
  source_uid: '001',
  source_name: 'Synthetic',
  metadata: {
    form_id: '001',
    form_name: 'Form',
    form_page: 'https://example.test',
    form_sent_at: 1,
  },
  _embedded: { leads: [{ name: '001' }] },
};
export const unsortedSamples: Record<string, unknown> = {
  'unsorted.list': { filter: { uid: '001', category: 'forms' } },
  'unsorted.summary': { filter: { created_at: { from: 1, to: 2 } } },
  'unsorted.submit': { category: 'forms', body: [form] },
  'unsorted.submit-form': { body: [form] },
  'unsorted.accept': { uid: '001', body: { user_id: 1 } },
  'unsorted.decline': { uid: '001', body: { user_id: 1 } },
  'unsorted.link': { uid: '001' },
  'sources.list': { filter: { external_id: '001' } },
  'sources.get': { id: 123 },
  'sources.create': {
    body: [{ name: 'Synthetic', external_id: '001', services: [{ nested: { value: '001' } }] }],
  },
  'sources.update': { id: 123, body: { external_id: '001' } },
  'sources.update-batch': { body: [{ id: 123, external_id: '001' }] },
  'sources.delete': { id: 123 },
  'sources.delete-batch': { body: [{ id: 123 }] },
  'sources.buttons-list': { with: '001', page: 1 },
  'sources.buttons-get': { source_id: 123, with: '001' },
  'sources.buttons-create': { body: { pipeline_id: 123, trusted_websites: ['example.test'] } },
  'sources.buttons-update': {
    source_id: 123,
    body: { trusted_websites: { add: ['example.test'] } },
  },
  'sources.online-chat-update': { source_id: 123 },
};
