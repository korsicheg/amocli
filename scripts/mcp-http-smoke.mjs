import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const READY_TIMEOUT_MS = 10000;
const EXIT_TIMEOUT_MS = 5000;
const CYCLE_TIMEOUT_MS = 10000;
const SIGNAL_CYCLES = 5;
const MAX_STDERR_BYTES = 16 * 1024;
const PROTOCOL_VERSION = '2026-07-28';
const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const serverPath = resolve(repositoryRoot, 'dist/mcp/main.js');

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

function withTimeout(promise, timeoutMs, message) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function delay(timeoutMs) {
  return new Promise((resolveDelay) => setTimeout(resolveDelay, timeoutMs));
}

function baseEnvironment(token) {
  const environment = {
    ...process.env,
    AMOCRM_ACCOUNT_ID: '12345678',
    AMOCRM_SUBDOMAIN: 'example',
    AMOCRM_MCP_HTTP_TOKEN: token,
  };
  // The smoke owns the bind; a parent's AMOCRM_* values must not leak in.
  delete environment.AMOCRM_MCP_HTTP_TOKEN_FILE;
  delete environment.AMOCRM_TOKEN;
  delete environment.AMOCRM_ACCESS_TOKEN;
  delete environment.AMOCRM_TOKEN_FILE;
  delete environment.AMOCRM_MCP_HTTP_PORT;
  delete environment.AMOCRM_MCP_HTTP_HOST;
  return environment;
}

async function waitForListening(url, token, child, stderr) {
  const deadline = Date.now() + READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`MCP HTTP server exited during startup: ${stderr()}`);
    }
    try {
      // Every request needs the bearer token; a stateless GET answers 405 once
      // the listener is up.
      const response = await fetch(url, {
        method: 'GET',
        headers: { authorization: `Bearer ${token}` },
      });
      if (response.status === 405) return;
    } catch {
      // not listening yet
    }
    await delay(25);
  }
  throw new Error(`MCP HTTP server did not become ready: ${stderr()}`);
}

async function startServer(port) {
  const token = randomBytes(16).toString('hex');
  const child = spawn(
    process.execPath,
    [serverPath, '--transport', 'http', '--host', '127.0.0.1', '--port', String(port)],
    { cwd: repositoryRoot, env: baseEnvironment(token), stdio: ['ignore', 'pipe', 'pipe'] },
  );
  let stderr = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => {
    stderr = `${stderr}${chunk}`.slice(-MAX_STDERR_BYTES);
  });
  child.stdout.on('data', () => {
    // stdout must stay free of protocol output in HTTP mode.
  });
  const url = new URL(`http://127.0.0.1:${port}/mcp`);
  await waitForListening(url, token, child, () => stderr);
  return { child, token, url, getStderr: () => stderr };
}

async function connectClient(session, label) {
  const client = new Client(
    { name: `amocli-http-smoke-${label}`, version: '0.1.0' },
    { versionNegotiation: { mode: { pin: PROTOCOL_VERSION } } },
  );
  const transport = new StreamableHTTPClientTransport(session.url, {
    authProvider: { token: async () => session.token },
  });
  await withTimeout(
    client.connect(transport),
    READY_TIMEOUT_MS,
    `MCP HTTP connect timeout [${label}]`,
  );
  return { client, transport };
}

async function closeClient(client) {
  await withTimeout(client.close(), EXIT_TIMEOUT_MS, 'MCP HTTP client cleanup timed out').catch(
    (error) => errorMessage(error),
  );
}

function waitForExit(child, timeoutMs, label) {
  return withTimeout(
    new Promise((resolveExit) => {
      if (child.exitCode !== null) {
        resolveExit({ code: child.exitCode, signal: child.signalCode });
        return;
      }
      child.once('exit', (code, signal) => resolveExit({ code, signal }));
    }),
    timeoutMs,
    `MCP HTTP ${label} exit timeout`,
  );
}

async function runProtocolProbe(port) {
  const session = await startServer(port);
  try {
    const { client } = await connectClient(session, 'protocol');
    try {
      const tools = await withTimeout(
        client.listTools(),
        READY_TIMEOUT_MS,
        'MCP HTTP tools/list timeout [protocol]',
      );
      for (const name of ['status', 'operations_search', 'operations_describe', 'operation_call']) {
        if (!tools.tools.some((tool) => tool.name === name)) {
          throw new Error(`MCP HTTP tools/list missing ${name}`);
        }
      }
      const status = await withTimeout(
        client.callTool({ name: 'status', arguments: {} }),
        READY_TIMEOUT_MS,
        'MCP HTTP tools/call timeout [protocol]',
      );
      const text = status.content.find((item) => item.type === 'text');
      if (!text || !text.text.includes('offline-bootstrap')) {
        throw new Error('MCP HTTP tools/call smoke check failed');
      }

      // Invalid tool arguments must be rejected over HTTP exactly like stdio.
      const invalid = await withTimeout(
        client.callTool({ name: 'status', arguments: { detail: 'invalid' } }),
        READY_TIMEOUT_MS,
        'MCP HTTP invalid-input timeout [protocol]',
      );
      if (!invalid.isError) {
        throw new Error('MCP HTTP invalid-input smoke check failed');
      }
    } finally {
      await closeClient(client);
    }

    const unauthorized = await fetch(session.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
    });
    if (unauthorized.status !== 401) {
      throw new Error(`MCP HTTP unauthorized probe expected 401, received ${unauthorized.status}`);
    }

    // Authenticated GET has no standalone SSE stream in 2026-07-28; it is 405.
    const getProbe = await fetch(session.url, {
      method: 'GET',
      headers: { authorization: `Bearer ${session.token}` },
    });
    if (getProbe.status !== 405) {
      throw new Error(`MCP HTTP authenticated GET expected 405, received ${getProbe.status}`);
    }

    const legacy = await fetch(session.url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${session.token}`,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-11-25',
          capabilities: {},
          clientInfo: { name: 'legacy', version: '1' },
        },
      }),
    });
    if (legacy.status !== 400) {
      throw new Error(`MCP HTTP legacy probe expected 400, received ${legacy.status}`);
    }
  } finally {
    await stopServer(session, 'protocol');
  }
}

async function stopServer(session, label) {
  if (session.child.exitCode !== null) return;
  session.child.kill('SIGTERM');
  try {
    const exit = await waitForExit(session.child, EXIT_TIMEOUT_MS, `${label} SIGTERM`);
    if (exit.code !== 0) {
      throw new Error(`MCP HTTP ${label} unclean exit code=${exit.code} signal=${exit.signal}`);
    }
  } catch (error) {
    session.child.kill('SIGKILL');
    throw error;
  }
}

async function runSignalCycle(signal, cycle, port) {
  const label = `${signal.toLowerCase()}-${cycle}`;
  const session = await startServer(port);
  try {
    const { client } = await connectClient(session, label);
    try {
      await withTimeout(
        client.listTools(),
        READY_TIMEOUT_MS,
        `MCP HTTP listTools timeout [${label}]`,
      );
    } finally {
      await closeClient(client);
    }
    session.child.kill(signal);
    const exit = await waitForExit(session.child, CYCLE_TIMEOUT_MS, label);
    if (exit.code !== 0) {
      throw new Error(`MCP HTTP ${label} unclean exit code=${exit.code} signal=${exit.signal}`);
    }
  } catch (error) {
    session.child.kill('SIGKILL');
    throw error;
  }
}

async function assertRejectsNonLoopbackBind() {
  const child = spawn(
    process.execPath,
    [serverPath, '--transport', 'http', '--host', '0.0.0.0', '--port', '0'],
    {
      cwd: repositoryRoot,
      env: baseEnvironment('non-loopback-token'),
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  let stderr = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => {
    stderr = `${stderr}${chunk}`.slice(-MAX_STDERR_BYTES);
  });
  const exit = await waitForExit(child, EXIT_TIMEOUT_MS, 'non-loopback');
  if (exit.code !== 2) {
    throw new Error(`MCP HTTP non-loopback bind expected exit 2, received ${exit.code}`);
  }
  if (!stderr.includes('loopback-only')) {
    throw new Error(`MCP HTTP non-loopback bind message unexpected: ${stderr.trim()}`);
  }
  if (stderr.includes('non-loopback-token')) {
    throw new Error('MCP HTTP diagnostics leaked a token value');
  }
}

function freePortBlock() {
  return 20000 + Math.floor(Math.random() * 20000);
}

const basePort = freePortBlock();
await assertRejectsNonLoopbackBind();
await runProtocolProbe(basePort);
for (let cycle = 1; cycle <= SIGNAL_CYCLES; cycle += 1) {
  await runSignalCycle('SIGTERM', cycle, basePort + cycle);
  await runSignalCycle('SIGINT', cycle, basePort + 100 + cycle);
}
process.stdout.write(`MCP HTTP smoke passed (${SIGNAL_CYCLES * 2 + 1} lifecycle runs)\n`);
