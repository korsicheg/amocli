import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const repositoryRoot = resolve(import.meta.dirname, '../../..');
const serverPath = resolve(repositoryRoot, 'dist/mcp/main.js');
const readOperationId = '["amocrm","crm","GET","/api/v4/account"]';

function textContent(result: { content: readonly { type: string; text?: string }[] }): string {
  const item = result.content.find((candidate) => candidate.type === 'text');
  if (item?.text === undefined) throw new Error('MCP result did not contain text');
  return item.text;
}

async function waitForClose(transport: StdioClientTransport): Promise<void> {
  await new Promise<void>((resolveClose, rejectClose) => {
    const timer = setTimeout(() => rejectClose(new Error('stdio transport did not close')), 5000);
    transport.onclose = () => {
      clearTimeout(timer);
      resolveClose();
    };
  });
}

beforeAll(() => {
  if (!existsSync(serverPath)) {
    execFileSync(
      process.execPath,
      [resolve(repositoryRoot, 'node_modules/typescript/bin/tsc'), '-p', 'tsconfig.build.json'],
      { cwd: repositoryRoot, stdio: 'ignore' },
    );
  }
});

describe('MCP stdio integration', () => {
  it('completes the official client handshake and keeps stdout protocol-only', async () => {
    expect(existsSync(serverPath)).toBe(true);
    const client = new Client({ name: 'amocli-mcp-stdio-client', version: '0.1.0' });
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [serverPath],
      cwd: repositoryRoot,
      stderr: 'pipe',
    });
    let stderr = '';
    transport.stderr?.on('data', (chunk) => {
      stderr = `${stderr}${String(chunk)}`;
    });

    try {
      await client.connect(transport);
      const tools = await client.listTools();
      expect(tools.tools.map((tool) => tool.name)).toEqual(
        expect.arrayContaining(['operations_search', 'operations_describe', 'operation_call']),
      );

      const search = await client.callTool({
        name: 'operations_search',
        arguments: { query: 'account', limit: 1 },
      });
      expect(JSON.parse(textContent(search))).toMatchObject({ outcome: 'success' });

      const describe = await client.callTool({
        name: 'operations_describe',
        arguments: { operationId: readOperationId },
      });
      expect(JSON.parse(textContent(describe))).toMatchObject({
        outcome: 'success',
        operationId: readOperationId,
      });

      const call = await client.callTool({
        name: 'operation_call',
        arguments: { operationId: readOperationId, arguments: {} },
      });
      expect(call.isError).toBe(true);
      expect(JSON.parse(textContent(call))).toMatchObject({
        outcome: 'error',
        error: { code: 'FEATURE_UNAVAILABLE' },
      });
      expect(stderr).not.toContain('undefined');
    } finally {
      await client.close();
    }
  });

  it('closes the stdio session orderly after client EOF', async () => {
    expect(existsSync(serverPath)).toBe(true);
    const client = new Client({ name: 'amocli-mcp-eof-client', version: '0.1.0' });
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [serverPath],
      cwd: repositoryRoot,
      stderr: 'pipe',
    });

    try {
      await client.connect(transport);
      await client.listTools();
      const closed = waitForClose(transport);
      await client.close();
      await closed;
      expect(transport.pid).toBeNull();
    } finally {
      await client.close().catch(() => undefined);
    }
  });
});
