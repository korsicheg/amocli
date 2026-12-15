import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { describe, expect, it } from 'vitest';
import { createMcpServer } from '../../src/mcp/server.js';

async function connectPair() {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createMcpServer();
  const client = new Client({ name: 'amocli-test-client', version: '0.1.0' });

  await server.connect(serverTransport);
  await client.connect(clientTransport);

  return { client, clientTransport, server, serverTransport };
}

describe('MCP bootstrap protocol', () => {
  it('completes initialize, tools/list, and tools/call with the SDK client', async () => {
    const { client, server } = await connectPair();

    try {
      const tools = await client.listTools();
      const statusTool = tools.tools.find((tool) => tool.name === 'status');
      const result = await client.callTool({
        name: 'status',
        arguments: { detail: 'runtime' },
      });

      expect(statusTool).toBeDefined();
      expect(result.isError).not.toBe(true);
      expect(result.content).toEqual(
        expect.arrayContaining([expect.objectContaining({ type: 'text' })]),
      );
    } finally {
      await client.close();
      await server.close();
    }
  });

  it('returns an MCP tool error for invalid input', async () => {
    const { client, server } = await connectPair();

    try {
      const result = await client.callTool({
        name: 'status',
        arguments: { detail: 'invalid' },
      });

      expect(result.isError).toBe(true);
    } finally {
      await client.close();
      await server.close();
    }
  });

  it('closes both sides in order after EOF-style client shutdown', async () => {
    const { client, clientTransport, server, serverTransport } = await connectPair();
    const closed = { client: false, server: false };

    clientTransport.onclose = () => {
      closed.client = true;
    };
    serverTransport.onclose = () => {
      closed.server = true;
    };

    await client.close();
    await server.close();

    expect(closed).toEqual({ client: true, server: true });
  });
});
