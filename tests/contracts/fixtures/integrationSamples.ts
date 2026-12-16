const uuid = '12345678-1234-1234-1234-123456789abc';
export const integrationSamples: Record<string, unknown> = {
  'webhooks.list': {},
  'webhooks.subscribe': {
    body: { destination: 'https://example.test/hook', settings: ['add_lead'] },
  },
  'webhooks.unsubscribe': { body: { destination: 'https://example.test/hook' } },
  'widgets.list': {},
  'widgets.get': { widget_code: 'example' },
  'widgets.install': { widget_code: 'example', body: {} },
  'widgets.uninstall': { widget_code: 'example' },
  'ai-agents.list': {},
  'ai-agents.get': { id: uuid },
  'ai-agents.create': {
    body: [
      {
        name: 'Example',
        description: 'Example',
        system_prompt: 'Example',
        mcp: { url: 'https://example.test/mcp' },
      },
    ],
  },
  'ai-agents.update': { id: uuid, body: { name: 'Example' } },
  'ai-agents.delete': { id: uuid },
  'talks.get': { id: 123 },
  'talks.close': { id: 123, body: {} },
  'calls.create': {
    body: [{ direction: 'inbound', duration: 10, source: 'example', phone: '123' }],
  },
  'short-links.create': {
    body: [{ url: 'https://example.test/', metadata: { entity_type: 'contacts', entity_id: 123 } }],
  },
  'salesbot.continue': { bot_type: 'salesbot', bot_id: 123, continue_id: 456, body: {} },
};
