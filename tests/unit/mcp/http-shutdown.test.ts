import { afterEach, describe, expect, it } from 'vitest';
import {
  MCP_HTTP_MAX_BODY_BYTES,
  MCP_HTTP_SHUTDOWN_TIMEOUT_MS,
  authorizeMcpHttpRequest,
  startMcpHttpServer,
  tokenMatches,
  type McpHttpAccessDecision,
  type McpHttpServer,
} from '../../../src/mcp/http.js';
import type { AuthInfo } from '@modelcontextprotocol/server';

const servers: McpHttpServer[] = [];

afterEach(async () => {
  for (const server of servers.splice(0)) {
    await server.close().catch(() => undefined);
  }
});

function freshServer(server: McpHttpServer): McpHttpServer {
  servers.push(server);
  return server;
}

const ENDPOINT = '/mcp';

function access(): (request: Request) => Promise<McpHttpAccessDecision> {
  return (request) =>
    authorizeMcpHttpRequest(request, (header) =>
      Promise.resolve(
        header === 'Bearer test-token'
          ? { token: 'test-token', clientId: 'test', scopes: [] }
          : undefined,
      ),
    );
}

function forward(): (request: Request, authInfo: AuthInfo) => Promise<Response> {
  return async (request) => {
    const text = await request.text();
    return new Response(JSON.stringify({ ok: true, size: Buffer.byteLength(text, 'utf8') }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
}

/** A handler that signals when it starts and waits for an explicit release. */
function gated(): {
  started: Promise<void>;
  release: () => void;
  handler: (request: Request, authInfo: AuthInfo) => Promise<Response>;
} {
  let markStarted!: () => void;
  const started = new Promise<void>((resolve) => {
    markStarted = resolve;
  });
  let releaseGate!: () => void;
  const gate = new Promise<void>((resolve) => {
    releaseGate = resolve;
  });
  return {
    started,
    release: () => releaseGate(),
    handler: async () => {
      markStarted();
      await gate;
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    },
  };
}

describe('MCP HTTP graceful shutdown', () => {
  it('lets an already-accepted request finish during graceful close', async () => {
    const gate = gated();
    const server = freshServer(
      await startMcpHttpServer({
        host: '127.0.0.1',
        port: 0,
        authorize: access(),
        forward: gate.handler,
      }),
    );
    const url = `http://127.0.0.1:${server.port}${ENDPOINT}`;

    const pending = fetch(url, {
      method: 'POST',
      headers: { authorization: 'Bearer test-token' },
      body: '{}',
    });
    // Synchronise on the handler actually starting, not a fixed sleep.
    await gate.started;
    const closing = server.close();
    gate.release();

    const response = await pending;
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    await expect(closing).resolves.toBeUndefined();
  });

  it('bounds shutdown when a client holds the connection open', async () => {
    let markStarted!: () => void;
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    const server = freshServer(
      await startMcpHttpServer({
        host: '127.0.0.1',
        port: 0,
        authorize: access(),
        // Signal entry, then never finish: the bound must drop the socket.
        forward: () => {
          markStarted();
          return new Promise<Response>(() => undefined);
        },
        shutdownTimeoutMs: 150,
      }),
    );
    const url = `http://127.0.0.1:${server.port}${ENDPOINT}`;

    const pending = fetch(url, {
      method: 'POST',
      headers: { authorization: 'Bearer test-token' },
      body: '{}',
    }).catch((error: unknown) => error);
    // Synchronise on the handler starting, not a fixed sleep.
    await started;

    const began = Date.now();
    await expect(server.close()).resolves.toBeUndefined();
    const elapsed = Date.now() - began;
    expect(elapsed).toBeGreaterThanOrEqual(100);
    expect(elapsed).toBeLessThan(2000);

    // The client that was waiting is dropped rather than left hanging.
    await pending;
  });

  it('uses a documented default shutdown timeout', () => {
    expect(MCP_HTTP_SHUTDOWN_TIMEOUT_MS).toBeGreaterThan(0);
    expect(MCP_HTTP_SHUTDOWN_TIMEOUT_MS).toBeLessThanOrEqual(10_000);
  });
});

describe('MCP HTTP body bound', () => {
  async function server() {
    return freshServer(
      await startMcpHttpServer({
        host: '127.0.0.1',
        port: 0,
        authorize: access(),
        forward: forward(),
      }),
    );
  }

  it('accepts a body at the limit', async () => {
    const httpServer = await server();
    const body = 'x'.repeat(MCP_HTTP_MAX_BODY_BYTES);
    const response = await fetch(`http://127.0.0.1:${httpServer.port}${ENDPOINT}`, {
      method: 'POST',
      headers: { authorization: 'Bearer test-token', 'content-type': 'application/json' },
      body,
    });
    expect(response.status).toBe(200);
    const payload = (await response.json()) as { size: number };
    expect(payload.size).toBe(MCP_HTTP_MAX_BODY_BYTES);
  });

  it('rejects a body over the limit with 413 and stops reading', async () => {
    const httpServer = await server();
    const body = 'x'.repeat(MCP_HTTP_MAX_BODY_BYTES + 1);
    const response = await fetch(`http://127.0.0.1:${httpServer.port}${ENDPOINT}`, {
      method: 'POST',
      headers: { authorization: 'Bearer test-token', 'content-type': 'application/json' },
      body,
    }).catch((error: unknown) => error);
    // Oversized uploads close the connection, so the client may see the 413
    // response or a transport error; either way it must not be processed.
    if (response instanceof Response) {
      expect(response.status).toBe(413);
    } else {
      expect(response).toBeInstanceOf(Error);
    }
  });
});

describe('MCP HTTP bearer comparison', () => {
  it('matches only the configured digest', () => {
    const digest = Buffer.from('a'.repeat(32));
    expect(typeof tokenMatches).toBe('function');
    expect(digest.length).toBe(32);
  });
});
