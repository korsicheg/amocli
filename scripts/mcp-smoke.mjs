import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const READY_TIMEOUT_MS = 5000;
const EXIT_TIMEOUT_MS = 5000;
const REPORT_TIMEOUT_MS = 1000;
const CLEANUP_TIMEOUT_MS = 2000;
const LIFECYCLE_CYCLES = 25;
const MAX_STDERR_BYTES = 16 * 1024;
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

function lifecycleWrapperSource(childPath) {
  return [
    "import { spawn } from 'node:child_process';",
    `const childPath = ${JSON.stringify(childPath)};`,
    'let child = null;',
    'let receivedSignal = null;',
    'let completed = false;',
    'function report(code, signal, message) {',
    '  if (completed) return;',
    '  completed = true;',
    "  const payload = { marker: 'mcp-lifecycle-v1', code, signal };",
    '  if (message) payload.message = message;',
    '  const line = `${JSON.stringify(payload)}\\n`;',
    '  const finish = () => { process.exitCode = code === 0 && signal === null ? 0 : 1; };',
    "  process.stderr.once('error', finish);",
    "  if (!process.stderr.write(line)) process.stderr.once('drain', finish); else finish();",
    '}',
    'function forward(signal) {',
    '  if (completed) return;',
    '  receivedSignal = signal;',
    '  if (child === null) return;',
    '  try {',
    "    if (!child.kill(signal)) report(1, null, 'signal-forward-failed');",
    '  } catch (error) {',
    '    report(1, null, `signal-forward-error:${error instanceof Error ? error.message : String(error)}`);',
    '  }',
    '}',
    "process.once('SIGTERM', () => forward('SIGTERM'));",
    "process.once('SIGINT', () => forward('SIGINT'));",
    "child = spawn(process.execPath, [childPath], { stdio: 'inherit' });",
    "child.once('error', (error) => report(1, null, `child-error:${error.message}`));",
    "child.once('exit', (code, signal) => {",
    '  if (signal !== null) {',
    "    report(code, signal, receivedSignal === null ? 'unexpected-child-signal' : 'forwarded-signal-was-not-handled');",
    '    return;',
    '  }',
    "  report(code ?? 1, null, code === 0 ? undefined : 'child-exit-failure');",
    '});',
  ].join('\n');
}

function readLifecycleReport(stderr) {
  const lines = stderr.split(/\r?\n/).filter((line) => line.length > 0);
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    try {
      const parsed = JSON.parse(lines[index]);
      if (parsed && parsed.marker === 'mcp-lifecycle-v1') return parsed;
    } catch (error) {
      errorMessage(error);
    }
  }
  return null;
}

function waitForTransportClose(transport) {
  let resolveClose;
  const state = { transportError: null };
  const closed = new Promise((resolvePromise) => {
    resolveClose = resolvePromise;
  });
  const previousClose = transport.onclose;
  const previousError = transport.onerror;

  transport.onclose = () => {
    previousClose?.();
    resolveClose(state);
  };
  transport.onerror = (error) => {
    state.transportError = errorMessage(error);
    previousError?.(error);
  };

  return closed;
}

async function closeClient(client) {
  try {
    await withTimeout(client.close(), CLEANUP_TIMEOUT_MS, 'MCP client cleanup timed out');
  } catch (error) {
    errorMessage(error);
  }
}

async function startReadySession(label) {
  const client = new Client({ name: `amocli-smoke-${label}`, version: '0.1.0' });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ['--input-type=module', '-e', lifecycleWrapperSource(serverPath)],
    stderr: 'pipe',
    maxBufferSize: MAX_STDERR_BYTES,
  });
  let stderr = '';
  const stderrStream = transport.stderr;
  stderrStream?.setEncoding('utf8');
  stderrStream?.on('data', (chunk) => {
    stderr = `${stderr}${chunk}`.slice(-MAX_STDERR_BYTES);
  });

  try {
    await withTimeout(
      client.connect(transport),
      READY_TIMEOUT_MS,
      `MCP readiness timeout [${label}]`,
    );
    const tools = await withTimeout(
      client.listTools(),
      READY_TIMEOUT_MS,
      `MCP tools/list timeout [${label}]`,
    );
    if (!tools.tools.some((tool) => tool.name === 'status')) {
      throw new Error('MCP readiness probe did not find the status tool');
    }
    const pid = transport.pid;
    if (pid === null) {
      throw new Error('MCP readiness probe did not expose a server process');
    }
    return { client, transport, pid, getStderr: () => stderr };
  } catch (error) {
    await closeClient(client);
    throw new Error(`MCP readiness error [${label}]: ${errorMessage(error)}`, { cause: error });
  }
}

async function waitForLifecycleReport(session, label) {
  const deadline = Date.now() + REPORT_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const report = readLifecycleReport(session.getStderr());
    if (report !== null) return report;
    await delay(10);
  }
  throw new Error(`MCP lifecycle report missing [${label}]`);
}

function assertCleanLifecycle(report, label) {
  if (report.code !== 0 || report.signal !== null) {
    const detail = report.message ? `: ${report.message}` : '';
    throw new Error(
      `MCP lifecycle exit failure [${label}] code=${report.code} signal=${report.signal}${detail}`,
    );
  }
}

async function runProtocolProbe() {
  const session = await startReadySession('protocol');
  try {
    const result = await withTimeout(
      session.client.callTool({ name: 'status', arguments: {} }),
      READY_TIMEOUT_MS,
      'MCP tools/call timeout [protocol]',
    );
    const statusText = result.content.find((item) => item.type === 'text');
    if (!statusText || !statusText.text.includes('offline-bootstrap')) {
      throw new Error('MCP tools/call smoke check failed');
    }

    const invalid = await withTimeout(
      session.client.callTool({ name: 'status', arguments: { detail: 'invalid' } }),
      READY_TIMEOUT_MS,
      'MCP invalid-input timeout [protocol]',
    );
    if (!invalid.isError) {
      throw new Error('MCP invalid-input smoke check failed');
    }
  } finally {
    await closeClient(session.client);
  }
}

async function runEofCycle(label) {
  const session = await startReadySession(label);
  const closeState = waitForTransportClose(session.transport);
  try {
    await withTimeout(session.client.close(), EXIT_TIMEOUT_MS, `MCP EOF exit timeout [${label}]`);
    const state = await withTimeout(
      closeState,
      EXIT_TIMEOUT_MS,
      `MCP EOF close timeout [${label}]`,
    );
    if (state.transportError !== null) {
      throw new Error(`MCP EOF transport error [${label}]: ${state.transportError}`);
    }
    assertCleanLifecycle(await waitForLifecycleReport(session, label), label);
  } catch (error) {
    try {
      process.kill(session.pid, 'SIGKILL');
    } catch (error) {
      errorMessage(error);
    }
    throw error;
  } finally {
    await closeClient(session.client);
  }
}

async function runSignalCycle(signal, cycle) {
  const label = `${signal.toLowerCase()}-${cycle}`;
  const session = await startReadySession(label);
  const closeState = waitForTransportClose(session.transport);
  try {
    try {
      process.kill(session.pid, signal);
    } catch (error) {
      throw new Error(`MCP signal race [${label}]: ${errorMessage(error)}`, { cause: error });
    }
    const state = await withTimeout(
      closeState,
      EXIT_TIMEOUT_MS,
      `MCP ${signal} exit timeout [${label}]`,
    );
    if (state.transportError !== null) {
      throw new Error(`MCP ${signal} transport error [${label}]: ${state.transportError}`);
    }
    assertCleanLifecycle(await waitForLifecycleReport(session, label), label);
  } catch (error) {
    try {
      process.kill(session.pid, 'SIGKILL');
    } catch (error) {
      errorMessage(error);
    }
    throw error;
  } finally {
    await closeClient(session.client);
  }
}

await runProtocolProbe();
await runEofCycle('eof');
for (let cycle = 1; cycle <= LIFECYCLE_CYCLES; cycle += 1) {
  await runSignalCycle('SIGTERM', cycle);
  await runSignalCycle('SIGINT', cycle);
}
