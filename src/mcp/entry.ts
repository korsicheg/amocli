import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { createRuntimeFactory } from '../runtime/index.js';
import {
  createMcpHttpRuntime,
  parseMcpHttpConfig,
  startMcpHttpServer,
  type McpHttpConfig,
  type McpHttpServer,
} from './http.js';
import { createDefaultMcpDependencies, createMcpServer } from './server.js';

export type McpTransportMode = 'stdio' | 'http';

export type McpEntryOptions = {
  readonly transport: McpTransportMode;
  /** HTTP bind values; parsed only for the `http` transport. */
  readonly host?: string;
  readonly port?: string;
};

export const MCP_USAGE = `Usage: amocli-mcp [--transport stdio|http] [--host <host>] [--port <n>]

Options:
  --transport <stdio|http>  Transport to serve (default: stdio)
  --host <host>             HTTP bind host (default: 127.0.0.1)
  --port <n>                HTTP bind port (default: 8768)
  -h, --help                Show help

HTTP mode serves the MCP 2026-07-28 Streamable HTTP transport at /mcp.
Every HTTP bind requires a bearer token, read from AMOCRM_MCP_HTTP_TOKEN or
an owner-only AMOCRM_MCP_HTTP_TOKEN_FILE; it is never accepted on the
command line. stdio mode ignores the AMOCRM_MCP_HTTP_* variables.
`;

export class McpEntryUsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'McpEntryUsageError';
  }
}

function parseTransport(value: string): McpTransportMode {
  if (value === 'stdio' || value === 'http') return value;
  throw new McpEntryUsageError(`Unsupported transport: ${value}`);
}

/**
 * Parse the entry flags. `--transport` defaults to `stdio` so existing local
 * configurations keep spawning the same stdio server they always have. HTTP
 * bind values are captured here but only validated when the transport is
 * `http`, so stdio ignores the HTTP variables entirely.
 */
export function parseMcpEntryOptions(args: readonly string[]): McpEntryOptions | 'help' {
  let transport: McpTransportMode = 'stdio';
  let host: string | undefined;
  let port: string | undefined;
  for (let index = 0; index < args.length; index += 1) {
    const token = args[index]!;
    const equals = token.indexOf('=');
    const name = equals < 0 ? token : token.slice(0, equals);
    if (name === '--help' || name === '-h') return 'help';
    const inline = equals < 0 ? undefined : token.slice(equals + 1);
    if (name === '--transport' || name === '--host' || name === '--port') {
      const value = inline ?? args[index + 1];
      if (
        value === undefined ||
        value.length === 0 ||
        (inline === undefined && value.startsWith('-'))
      ) {
        throw new McpEntryUsageError(`Option ${name} requires a value`);
      }
      if (inline === undefined) index += 1;
      if (name === '--transport') transport = parseTransport(value);
      else if (name === '--host') host = value;
      else port = value;
      continue;
    }
    throw new McpEntryUsageError(`Unknown option: ${name}`);
  }
  return {
    transport,
    ...(host === undefined ? {} : { host }),
    ...(port === undefined ? {} : { port }),
  };
}

export type RunMcpEntryOptions = {
  readonly args?: readonly string[];
  readonly environment?: Readonly<Record<string, string | undefined>>;
  readonly now?: () => number;
  readonly writeStdout?: (text: string) => void;
  readonly shutdownTimeoutMs?: number;
};

function installSignalShutdown(close: () => Promise<void>): void {
  let closing = false;
  const shutdown = (): void => {
    if (closing) return;
    closing = true;
    void close().catch(() => {
      process.stderr.write('amocli-mcp shutdown error\n');
    });
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

function serveStdioTransport(): void {
  const dependencies = createDefaultMcpDependencies({ runtimeFactory: createRuntimeFactory() });
  const handle = serveStdio(() => createMcpServer(dependencies), {
    onerror: () => {
      process.stderr.write('amocli-mcp protocol error\n');
    },
  });
  installSignalShutdown(() => handle.close());
}

async function serveHttpTransport(
  options: McpEntryOptions,
  environment: Readonly<Record<string, string | undefined>>,
  now: (() => number) | undefined,
  shutdownTimeoutMs: number | undefined,
): Promise<McpHttpServer> {
  // The token source (and any token file) is validated inside the runtime
  // before the listener exists, so an insecure token fails startup.
  const config: McpHttpConfig = parseMcpHttpConfig(
    { host: options.host, port: options.port },
    environment,
  );
  const runtime = await createMcpHttpRuntime({
    dependencies: createDefaultMcpDependencies({ runtimeFactory: createRuntimeFactory() }),
    environment,
    ...(now ? { now } : {}),
  });
  const server = await startMcpHttpServer({
    authorize: runtime.authorize,
    forward: runtime.forward,
    host: config.host,
    port: config.port,
    ...(shutdownTimeoutMs === undefined ? {} : { shutdownTimeoutMs }),
  });
  process.stderr.write(
    `amocli-mcp http listening on http://${config.host}:${server.port}/mcp (MCP 2026-07-28)\n`,
  );
  return server;
}

/**
 * Resolve the entry mode and start the matching transport. Help and usage
 * errors return/throw without starting a server. Returns once the transport is
 * running (the process keeps running via the open stdio pipes or listener).
 */
export async function runMcpEntry(options: RunMcpEntryOptions = {}): Promise<void> {
  const environment = options.environment ?? process.env;
  const parsed = parseMcpEntryOptions(options.args ?? process.argv.slice(2));
  const writeStdout = options.writeStdout ?? ((text) => process.stdout.write(text));
  if (parsed === 'help') {
    writeStdout(MCP_USAGE);
    return;
  }
  if (parsed.transport === 'stdio') {
    // The stdio transport never reads HTTP configuration.
    serveStdioTransport();
    return;
  }
  const server = await serveHttpTransport(
    parsed,
    environment,
    options.now,
    options.shutdownTimeoutMs,
  );
  installSignalShutdown(() => server.close());
}
