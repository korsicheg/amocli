import { describe, expect, it } from 'vitest';
import {
  MCP_HTTP_MAX_BODY_BYTES,
  MCP_HTTP_PROTOCOL_VERSION,
  createBearerVerifier,
  createMcpHttpRuntime,
  loadTokenDigest,
} from '../../../src/mcp/http.js';
import { createDefaultMcpDependencies } from '../../../src/mcp/server.js';

const TOKEN = 'unit-protocol-token';
const ENDPOINT = 'http://127.0.0.1:8768/mcp';
const PROTOCOL_META = 'io.modelcontextprotocol/protocolVersion';
const CLIENT_INFO_META = 'io.modelcontextprotocol/clientInfo';
const CLIENT_CAPABILITIES_META = 'io.modelcontextprotocol/clientCapabilities';

function envelope(): Record<string, unknown> {
  return {
    [PROTOCOL_META]: MCP_HTTP_PROTOCOL_VERSION,
    [CLIENT_INFO_META]: { name: 'unit-client', version: '0.1.0' },
    [CLIENT_CAPABILITIES_META]: {},
  };
}

async function runtime() {
  return createMcpHttpRuntime({
    dependencies: createDefaultMcpDependencies(),
    environment: { AMOCRM_MCP_HTTP_TOKEN: TOKEN },
  });
}

/** Drive one request the way the server does: authorize, then forward. */
async function serve(rt: Awaited<ReturnType<typeof runtime>>, request: Request) {
  const decision = await rt.authorize(request);
  if (decision.kind === 'rejected') return decision.response;
  return rt.forward(request, decision.authInfo);
}

type RequestOptions = {
  method?: string;
  authorization?: string;
  headers?: Record<string, string>;
};

function request(body: unknown, options: RequestOptions = {}): Request {
  const headers = new Headers({ host: '127.0.0.1:8768' });
  headers.set('content-type', 'application/json');
  if (options.authorization !== undefined) headers.set('authorization', options.authorization);
  for (const [key, value] of Object.entries(options.headers ?? {})) headers.set(key, value);
  const init: RequestInit = { method: options.method ?? 'POST', headers };
  if (init.method === 'POST') init.body = typeof body === 'string' ? body : JSON.stringify(body);
  return new Request(ENDPOINT, init);
}

function toolsList(): unknown {
  return { jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: envelope() } };
}

describe('MCP HTTP protocol negotiation', () => {
  it('rejects legacy initialize and names the 2026-07-28 revision', async () => {
    const response = await serve(
      await runtime(),
      request(
        {
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: {
            protocolVersion: '2025-11-25',
            capabilities: {},
            clientInfo: { name: 'legacy', version: '1' },
          },
        },
        { authorization: `Bearer ${TOKEN}` },
      ),
    );
    expect(response.status).toBe(400);
    const payload = (await response.json()) as {
      error: { code: number; data?: { supported?: string[] } };
    };
    expect(payload.error.code).toBe(-32022);
    expect(payload.error.data?.supported).toEqual([MCP_HTTP_PROTOCOL_VERSION]);
  });

  it('serves tools/list for a modern envelope request', async () => {
    const response = await serve(
      await runtime(),
      request(toolsList(), {
        authorization: `Bearer ${TOKEN}`,
        headers: { 'mcp-protocol-version': MCP_HTTP_PROTOCOL_VERSION, 'mcp-method': 'tools/list' },
      }),
    );
    expect(response.status).toBe(200);
    const payload = (await response.json()) as { result?: { tools?: { name: string }[] } };
    expect(payload.result?.tools?.map((tool) => tool.name)).toEqual(
      expect.arrayContaining([
        'status',
        'operations_search',
        'operations_describe',
        'operation_call',
      ]),
    );
  });

  it('rejects a modern request whose header and body disagree', async () => {
    const response = await serve(
      await runtime(),
      request(toolsList(), {
        authorization: `Bearer ${TOKEN}`,
        headers: { 'mcp-protocol-version': MCP_HTTP_PROTOCOL_VERSION, 'mcp-method': 'tools/call' },
      }),
    );
    expect(response.status).toBe(400);
    const payload = (await response.json()) as { error: { code: number } };
    expect(payload.error.code).toBe(-32020);
  });

  it('requires a valid bearer token and rejects before the handler runs', async () => {
    const rt = await runtime();
    const denied = await rt.authorize(request(toolsList()));
    expect(denied.kind).toBe('rejected');
    if (denied.kind === 'rejected') {
      expect(denied.response.status).toBe(401);
      expect(denied.response.headers.get('www-authenticate')).toContain('Bearer');
    }
    const wrong = await rt.authorize(request(toolsList(), { authorization: 'Bearer wrong' }));
    expect(wrong.kind === 'rejected' && wrong.response.status).toBe(401);
  });

  it('answers 405 for authenticated GET and DELETE in the stateless revision', async () => {
    const rt = await runtime();
    for (const method of ['GET', 'DELETE']) {
      const decision = await rt.authorize(
        request(null, { method, authorization: `Bearer ${TOKEN}` }),
      );
      expect(decision.kind).toBe('ok');
      if (decision.kind !== 'ok') continue;
      const response = await rt.forward(
        request(null, { method, authorization: `Bearer ${TOKEN}` }),
        decision.authInfo,
      );
      expect(response.status).toBe(405);
      const payload = (await response.json()) as { error?: { code?: number } };
      expect(payload.error?.code).toBe(-32000);
    }
  });

  it('rejects unauthenticated GET with 401 (no discovery document)', async () => {
    const response = await serve(await runtime(), request(null, { method: 'GET' }));
    expect(response.status).toBe(401);
  });

  it('returns 404 for paths other than /mcp', async () => {
    const decision = await (
      await runtime()
    ).authorize(
      new Request('http://127.0.0.1:8768/other', {
        method: 'GET',
        headers: { host: '127.0.0.1:8768', authorization: `Bearer ${TOKEN}` },
      }),
    );
    expect(decision.kind === 'rejected' && decision.response.status).toBe(404);
  });

  it('refuses a foreign Host header', async () => {
    const decision = await (
      await runtime()
    ).authorize(
      request(toolsList(), {
        authorization: `Bearer ${TOKEN}`,
        headers: { host: 'evil.example' },
      }),
    );
    expect(decision.kind === 'rejected' && decision.response.status).toBe(403);
  });

  it('refuses to build a runtime without a token', async () => {
    await expect(
      createMcpHttpRuntime({
        dependencies: createDefaultMcpDependencies(),
        environment: {},
      }),
    ).rejects.toMatchObject({ code: 'missing-token' });
  });

  it('supports an injected clock in the bearer verifier', async () => {
    const expectedDigest = await loadTokenDigest({ kind: 'environment', token: TOKEN });
    const verify = createBearerVerifier({ expectedDigest, now: () => 0 });
    const info = await verify(`Bearer ${TOKEN}`);
    expect(info?.expiresAt).toBe(3600);
  });

  it('documents an integer body bound with headroom over the 64 KiB argument cap', () => {
    expect(Number.isInteger(MCP_HTTP_MAX_BODY_BYTES)).toBe(true);
    // The shared executor caps a single tool's arguments at 64 KiB; the HTTP
    // body bound must exceed that plus JSON-RPC/envelope overhead.
    expect(MCP_HTTP_MAX_BODY_BYTES).toBeGreaterThan(64 * 1024);
  });
});
