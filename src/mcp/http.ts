import { createHash, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { type Socket } from 'node:net';
import type { Duplex } from 'node:stream';
import {
  createMcpHandler,
  hostHeaderValidationResponse,
  localhostAllowedHostnames,
  localhostAllowedOrigins,
  originValidationResponse,
  type AuthInfo,
  type McpHttpHandler,
  type McpRequestContext,
} from '@modelcontextprotocol/server';
import { readBoundedSecureTokenFile, SecureTokenFileError } from '../secrets/secure-token-file.js';
import type { McpServerDependencies } from './server.js';

/** MCP protocol revision served by the HTTP transport. */
export const MCP_HTTP_PROTOCOL_VERSION = '2026-07-28';
/** Fixed HTTP path that serves the MCP endpoint. */
export const MCP_HTTP_PATH = '/mcp';
/** Environment variable holding the bearer token directly. */
export const MCP_HTTP_TOKEN_ENV = 'AMOCRM_MCP_HTTP_TOKEN';
/** Environment variable holding an absolute path to an owner-only bearer token file. */
export const MCP_HTTP_TOKEN_FILE_ENV = 'AMOCRM_MCP_HTTP_TOKEN_FILE';
export const MCP_HTTP_HOST_ENV = 'AMOCRM_MCP_HTTP_HOST';
export const MCP_HTTP_PORT_ENV = 'AMOCRM_MCP_HTTP_PORT';
/** Host the MCP HTTP transport binds to unless told otherwise. */
export const MCP_HTTP_DEFAULT_HOST = '127.0.0.1';
/** Port used when neither `--port` nor the environment override is supplied. */
export const MCP_HTTP_DEFAULT_PORT = 8768;
/**
 * The largest JSON-RPC argument envelope the shared executor accepts is 64 KiB
 * (`src/mcp/server.ts` `MAX_ARGUMENT_BYTES`). The HTTP body bound adds headroom
 * for JSON-RPC framing, the per-request `_meta` envelope, tool arguments, and
 * any transfer encoding, while still bounding buffering well below any real
 * request. Oversized bodies are rejected before they are fully buffered.
 */
export const MCP_HTTP_MAX_BODY_BYTES = 1024 * 1024;
/** Upper bound on graceful shutdown before remaining sockets are destroyed. */
export const MCP_HTTP_SHUTDOWN_TIMEOUT_MS = 3000;

/** Bind hosts the HTTP transport serves. The transport is loopback-only. */
export const MCP_HTTP_LOOPBACK_BIND_HOSTS = Object.freeze([
  '127.0.0.1',
  '::1',
  'localhost',
] as const);

/** Host names allowed in incoming `Host`/`Origin` headers (from the SDK). */
function loopbackHeaderHostnames(): readonly string[] {
  return localhostAllowedHostnames();
}
/** Origins allowed in incoming `Origin` headers (from the SDK). */
function loopbackHeaderOrigins(): readonly string[] {
  return localhostAllowedOrigins();
}

const TCP_PORT_MAX = 65_535;

export type McpHttpConfigErrorCode =
  | 'invalid-port'
  | 'invalid-host'
  | 'missing-token'
  | 'conflicting-token'
  | 'invalid-token'
  | 'token-file-insecure';

export class McpHttpConfigError extends Error {
  readonly code: McpHttpConfigErrorCode;

  constructor(code: McpHttpConfigErrorCode, message: string) {
    super(message);
    this.name = 'McpHttpConfigError';
    this.code = code;
  }
}

export type McpHttpConfig = {
  readonly host: string;
  readonly port: number;
};

export type McpHttpConfigOptions = {
  readonly host?: string | undefined;
  readonly port?: string | number | undefined;
};

export type VerifyMcpHttpToken = (
  authorizationHeader: string | null,
) => Promise<AuthInfo | undefined>;

export type McpHttpRequestHandler = (request: Request) => Promise<Response>;

export type McpHttpServer = {
  readonly server: Server;
  readonly host: string;
  readonly port: number;
  close: () => Promise<void>;
};

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

function normalizePort(value: unknown): number {
  const text = typeof value === 'number' ? String(value) : value;
  if (typeof text !== 'string' || !/^[0-9]{1,5}$/u.test(text)) {
    throw new McpHttpConfigError(
      'invalid-port',
      'MCP HTTP port must be an integer from 0 to 65535',
    );
  }
  const port = Number(text);
  if (port > TCP_PORT_MAX) {
    throw new McpHttpConfigError(
      'invalid-port',
      'MCP HTTP port must be an integer from 0 to 65535',
    );
  }
  return port;
}

function normalizeHost(host: string): string {
  return host
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/gu, '');
}

/** Whether `host` is one of the loopback addresses the transport may bind. */
export function isLoopbackHost(host: string): boolean {
  const value = normalizeHost(host);
  return MCP_HTTP_LOOPBACK_BIND_HOSTS.some((allowed) => allowed === value);
}

export type McpHttpTokenSource =
  | { readonly kind: 'environment'; readonly token: string }
  | { readonly kind: 'file'; readonly path: string };

function assertOpaqueToken(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new McpHttpConfigError(
      'invalid-token',
      'MCP HTTP bearer token must be a non-empty opaque value',
    );
  }
  for (const character of value) {
    const codePoint = character.codePointAt(0);
    if (codePoint === undefined || codePoint < 0x21 || codePoint > 0x7e) {
      throw new McpHttpConfigError(
        'invalid-token',
        'MCP HTTP bearer token must be a non-empty opaque value',
      );
    }
  }
  return value;
}

/**
 * Resolve exactly one bearer-token source. A token is mandatory for every HTTP
 * bind, including loopback. Holding both token variables at once is an error.
 */
export function parseMcpHttpTokenSource(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): McpHttpTokenSource {
  const token = environment[MCP_HTTP_TOKEN_ENV];
  const tokenFile = environment[MCP_HTTP_TOKEN_FILE_ENV];
  if (token !== undefined && tokenFile !== undefined) {
    throw new McpHttpConfigError(
      'conflicting-token',
      'configure exactly one of AMOCRM_MCP_HTTP_TOKEN or AMOCRM_MCP_HTTP_TOKEN_FILE',
    );
  }
  if (token !== undefined) return { kind: 'environment', token: assertOpaqueToken(token) };
  if (tokenFile !== undefined) {
    if (!tokenFile.startsWith('/')) {
      throw new McpHttpConfigError(
        'token-file-insecure',
        'MCP HTTP token file must be an absolute path',
      );
    }
    return { kind: 'file', path: tokenFile };
  }
  throw new McpHttpConfigError(
    'missing-token',
    `MCP HTTP requires a bearer token: set ${MCP_HTTP_TOKEN_ENV} or ${MCP_HTTP_TOKEN_FILE_ENV}`,
  );
}

/**
 * Validate the bind endpoint. The transport is loopback-only and the bearer
 * token is mandatory for every bind, so a misconfigured server can never start
 * exposed or unauthenticated.
 */
export function parseMcpHttpConfig(
  options: McpHttpConfigOptions = {},
  environment: Readonly<Record<string, string | undefined>> = process.env,
): McpHttpConfig {
  const host = options.host ?? environment[MCP_HTTP_HOST_ENV] ?? MCP_HTTP_DEFAULT_HOST;
  const port = normalizePort(
    options.port ?? environment[MCP_HTTP_PORT_ENV] ?? MCP_HTTP_DEFAULT_PORT,
  );
  if (host.length === 0 || /\s/u.test(host) || host.includes('/') || host.includes('://')) {
    throw new McpHttpConfigError(
      'invalid-host',
      'MCP HTTP host must be a single host name or address',
    );
  }
  if (!isLoopbackHost(host)) {
    throw new McpHttpConfigError(
      'invalid-host',
      `MCP HTTP transport is loopback-only; allowed hosts: ${MCP_HTTP_LOOPBACK_BIND_HOSTS.join(', ')}`,
    );
  }
  parseMcpHttpTokenSource(environment);
  return { host, port };
}

// ---------------------------------------------------------------------------
// Bearer token
// ---------------------------------------------------------------------------

function tokenDigest(token: string): Buffer {
  return createHash('sha256').update(token, 'utf8').digest();
}

/** Constant-time comparison of a candidate token against the configured digest. */
export function tokenMatches(candidate: string, expectedDigest: Buffer): boolean {
  return timingSafeEqual(tokenDigest(candidate), expectedDigest);
}

/**
 * Read and validate the token source eagerly. Called before the server starts
 * listening so an unreadable or insecure token file fails startup rather than
 * the first request. The digest is then held in memory for the process
 * lifetime; rotating the token file therefore requires a restart.
 */
export async function loadTokenDigest(source: McpHttpTokenSource): Promise<Buffer> {
  if (source.kind === 'environment') return tokenDigest(assertOpaqueToken(source.token));
  try {
    // Strict HTTP policy: exact 0600 with a bounded read.
    return tokenDigest(assertOpaqueToken(await readBoundedSecureTokenFile(source.path)));
  } catch (error) {
    if (error instanceof SecureTokenFileError) {
      throw new McpHttpConfigError('token-file-insecure', error.message);
    }
    throw new McpHttpConfigError('token-file-insecure', 'MCP HTTP token file could not be read');
  }
}

function extractBearer(authorizationHeader: string | null | undefined): string | undefined {
  if (typeof authorizationHeader !== 'string') return undefined;
  const match = /^Bearer[ ]+([^\s]+)$/iu.exec(authorizationHeader.trim());
  return match?.[1];
}

export type BearerVerifierOptions = {
  /** Pre-computed digest; the token file is never re-read after startup. */
  readonly expectedDigest: Buffer;
  /** Injected clock for deterministic tests; defaults to `Date.now`. */
  readonly now?: () => number;
};

/** Build a constant-time bearer verifier over an already-loaded token digest. */
export function createBearerVerifier(options: BearerVerifierOptions): VerifyMcpHttpToken {
  const now = options.now ?? Date.now;
  return (authorizationHeader) => {
    const candidate = extractBearer(authorizationHeader);
    if (candidate === undefined) return Promise.resolve(undefined);
    if (!tokenMatches(candidate, options.expectedDigest)) return Promise.resolve(undefined);
    return Promise.resolve({
      token: candidate,
      clientId: 'amocrm-mcp-http',
      scopes: [],
      // Satisfies the AuthInfo expiry contract; the transport re-verifies the
      // token on every request regardless.
      expiresAt: Math.floor(now() / 1000) + 3600,
    });
  };
}

// ---------------------------------------------------------------------------
// Request adapter
// ---------------------------------------------------------------------------

function toWebRequest(
  req: IncomingMessage,
  body: Uint8Array | undefined,
  signal: AbortSignal,
): Request {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) for (const item of value) headers.append(key, item);
    else headers.set(key, value);
  }
  const init: RequestInit = { method: req.method ?? 'GET', headers, signal };
  if (body !== undefined && body.byteLength > 0) init.body = body;
  return new Request(url, init);
}

class RequestRejectedError extends Error {
  readonly response: Response;

  constructor(response: Response) {
    super('request rejected by the MCP HTTP gate');
    this.name = 'RequestRejectedError';
    this.response = response;
  }
}

/**
 * Read the request body with the size bound enforced while chunks arrive, so an
 * oversized or rejected body is never fully buffered.
 */
function readBody(req: IncomingMessage, limit: number): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let settled = false;
    const settle = (fn: () => void): void => {
      if (settled) return;
      settled = true;
      cleanup();
      fn();
    };
    const cleanup = (): void => {
      req.off('data', onData);
      req.off('end', onEnd);
      req.off('error', onError);
      req.off('aborted', onAborted);
    };
    const onData = (chunk: Buffer): void => {
      size += chunk.length;
      if (size > limit) {
        settle(() => reject(new RequestRejectedError(entityTooLarge())));
        return;
      }
      chunks.push(chunk);
    };
    const onEnd = (): void => settle(() => resolve(Buffer.concat(chunks)));
    const onError = (error: Error): void => settle(() => reject(error));
    const onAborted = (): void => settle(() => reject(new Error('request aborted')));
    req.on('data', onData);
    req.on('end', onEnd);
    req.on('error', onError);
    req.on('aborted', onAborted);
  });
}

/**
 * Drain and discard the rest of a rejected request body without buffering it,
 * then close the connection so an oversized upload stops promptly instead of
 * being read to completion.
 */
function discardBody(req: IncomingMessage, socket: Duplex | null): void {
  req.removeAllListeners('data');
  req.on('data', () => undefined);
  req.resume();
  req.once('end', () => socket?.end());
  // A client that keeps pushing after the limit is cut off immediately.
  req.once('error', () => socket?.destroy());
}

/** Write one chunk, resolving `false` when the client has gone away. */
function writeChunk(res: ServerResponse, chunk: Uint8Array): Promise<boolean> {
  return new Promise((resolve) => {
    if (res.destroyed || res.writableEnded) {
      resolve(false);
      return;
    }
    if (res.write(chunk)) {
      resolve(true);
      return;
    }
    const cleanup = (): void => {
      res.off('drain', onDrain);
      res.off('close', onClose);
      res.off('error', onClose);
    };
    const onDrain = (): void => {
      cleanup();
      resolve(true);
    };
    const onClose = (): void => {
      cleanup();
      resolve(false);
    };
    res.once('drain', onDrain);
    res.once('close', onClose);
    res.once('error', onClose);
  });
}

async function writeWebResponse(res: ServerResponse, response: Response): Promise<void> {
  res.statusCode = response.status;
  response.headers.forEach((value, key) => {
    if (key.toLowerCase() !== 'set-cookie') res.setHeader(key, value);
  });
  if (response.body === null || res.destroyed) {
    if (!res.writableEnded) res.end();
    return;
  }
  const reader = response.body.getReader();
  try {
    for (;;) {
      const chunk = (await reader.read()) as { done: boolean; value?: Uint8Array };
      if (chunk.done || chunk.value === undefined) break;
      // Stop promptly when the client disconnects instead of waiting on drain.
      if (!(await writeChunk(res, chunk.value))) break;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  if (!res.writableEnded && !res.destroyed) res.end();
}

function jsonResponse(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
  });
}

function entityTooLarge(): Response {
  // Stop the connection so the client stops sending the rest of the body.
  return jsonResponse(413, { error: 'request body too large' }, { connection: 'close' });
}

function unauthorized(): Response {
  return jsonResponse(
    401,
    { error: 'unauthorized' },
    { 'www-authenticate': 'Bearer realm="amocrm-mcp"' },
  );
}

export type McpHttpAccessDecision =
  | { readonly kind: 'ok'; readonly authInfo: AuthInfo }
  | { readonly kind: 'rejected'; readonly response: Response };

/**
 * The transport-level gate, run against headers only (never the body):
 *
 * 1. the fixed `/mcp` path,
 * 2. DNS-rebinding `Host`/`Origin` validation,
 * 3. the mandatory bearer token.
 *
 * Returns a ready-to-send response on rejection, or the verified `authInfo`
 * when the request may proceed. Keeping this a single function lets the server
 * decide before reading any body and prevents the checks from being repeated.
 */
export async function authorizeMcpHttpRequest(
  request: Request,
  verifyToken: VerifyMcpHttpToken,
): Promise<McpHttpAccessDecision> {
  const url = new URL(request.url);
  if (url.pathname !== MCP_HTTP_PATH) {
    return { kind: 'rejected', response: jsonResponse(404, { error: 'not found' }) };
  }
  const rejected =
    hostHeaderValidationResponse(request, [...loopbackHeaderHostnames()]) ??
    originValidationResponse(request, [...loopbackHeaderOrigins()]);
  if (rejected !== undefined) return { kind: 'rejected', response: rejected };
  const authInfo = await verifyToken(request.headers.get('authorization'));
  if (authInfo === undefined) return { kind: 'rejected', response: unauthorized() };
  return { kind: 'ok', authInfo };
}

// ---------------------------------------------------------------------------
// Handler + server
// ---------------------------------------------------------------------------

export type CreateMcpHttpHandlerOptions = {
  readonly dependencies: McpServerDependencies;
  readonly environment?: Readonly<Record<string, string | undefined>>;
  readonly now?: () => number;
};

export type McpHttpRuntime = {
  readonly handler: McpHttpHandler;
  readonly authorize: (request: Request) => Promise<McpHttpAccessDecision>;
  readonly forward: (request: Request, authInfo: AuthInfo) => Promise<Response>;
  readonly tokenSource: McpHttpTokenSource;
};

/**
 * Build the MCP HTTP runtime for one account. The bearer token is loaded and
 * validated before the caller starts listening. The server is constructed per
 * request from the injected factory; the modern 2026-07-28 revision is
 * stateless, so no session registry is created.
 */
export async function createMcpHttpRuntime(
  options: CreateMcpHttpHandlerOptions,
): Promise<McpHttpRuntime> {
  const environment = options.environment ?? process.env;
  const tokenSource = parseMcpHttpTokenSource(environment);
  // Validate the token source (and any token file) before the listener exists.
  const expectedDigest = await loadTokenDigest(tokenSource);
  const { createMcpServer } = await import('./server.js');
  const handler = createMcpHandler(
    (context: McpRequestContext) => {
      // `era` is always modern: legacy traffic is rejected before a factory call.
      void context;
      return createMcpServer(options.dependencies);
    },
    {
      legacy: 'reject',
      onerror: () => {
        process.stderr.write('amocli-mcp protocol error\n');
      },
    },
  );
  const verifyToken = createBearerVerifier({
    expectedDigest,
    ...(options.now ? { now: options.now } : {}),
  });
  return {
    handler,
    authorize: (request) => authorizeMcpHttpRequest(request, verifyToken),
    // Forward the already-authenticated request to the SDK handler; it never
    // re-validates path/auth. Authenticated GET/DELETE become `405` there.
    forward: (request, authInfo) => handler.fetch(request, { authInfo }),
    tokenSource,
  };
}

export type StartMcpHttpServerOptions = {
  readonly authorize: (request: Request) => Promise<McpHttpAccessDecision>;
  readonly forward: (request: Request, authInfo: AuthInfo) => Promise<Response>;
  readonly host?: string;
  readonly port?: number;
  /** Graceful-shutdown bound; in-flight work gets this long before sockets drop. */
  readonly shutdownTimeoutMs?: number;
};

/**
 * Start the Streamable HTTP server. `close()` stops accepting new connections
 * and lets already-accepted requests finish, but destroys whatever remains
 * after the bounded shutdown timeout so shutdown can never hang on a client
 * holding a stream open.
 */
export async function startMcpHttpServer(
  options: StartMcpHttpServerOptions,
): Promise<McpHttpServer> {
  const host = options.host ?? MCP_HTTP_DEFAULT_HOST;
  const port = options.port ?? MCP_HTTP_DEFAULT_PORT;
  const shutdownTimeoutMs = options.shutdownTimeoutMs ?? MCP_HTTP_SHUTDOWN_TIMEOUT_MS;
  const sockets = new Set<Socket>();
  let closing: Promise<void> | undefined;
  let closingRequested = false;
  const server = createServer((req, res) => {
    res.setHeader('mcp-protocol-version', MCP_HTTP_PROTOCOL_VERSION);
    // Abort the in-flight handler when the client disconnects before we finish.
    const controller = new AbortController();
    const onClose = (): void => {
      if (!res.writableEnded) controller.abort();
    };
    res.once('close', onClose);
    const handle = async (): Promise<void> => {
      // Build the web request with headers only; the body is read later, and
      // only after path, Host/Origin, and bearer checks all pass.
      const probe = toWebRequest(req, undefined, controller.signal);
      const decision = await options.authorize(probe);
      if (decision.kind === 'rejected') {
        if (req.method === 'POST') discardBody(req, res.socket);
        await writeWebResponse(res, decision.response);
        return;
      }
      let body: Uint8Array | undefined;
      if (req.method === 'POST') {
        try {
          body = await readBody(req, MCP_HTTP_MAX_BODY_BYTES);
        } catch (error) {
          if (error instanceof RequestRejectedError) {
            await writeWebResponse(res, error.response);
            return;
          }
          if (controller.signal.aborted || res.destroyed) return;
          throw error;
        }
      }
      const request = toWebRequest(req, body, controller.signal);
      const response = await options.forward(request, decision.authInfo);
      await writeWebResponse(res, response);
    };
    handle()
      .catch(() => {
        if (!res.writableEnded && !res.destroyed) {
          res.statusCode = 500;
          res.end(JSON.stringify({ error: 'internal error' }));
        }
      })
      .finally(() => {
        res.off('close', onClose);
        // Once this request is done and shutdown has begun, drop idle
        // keep-alive sockets so close() does not wait for the timeout.
        if (closingRequested) res.socket?.end();
      });
  });
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
  });

  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error): void => {
      server.off('listening', onListening);
      reject(error);
    };
    const onListening = (): void => {
      server.off('error', onError);
      resolve();
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, host);
  });
  const address = server.address();
  const boundPort = typeof address === 'object' && address !== null ? address.port : port;
  return {
    server,
    host,
    port: boundPort,
    close: () => {
      if (closing !== undefined) return closing;
      closingRequested = true;
      closing = new Promise<void>((resolve) => {
        let settled = false;
        const finish = (): void => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve();
        };
        // Bound the graceful window; force-drop anything still open afterwards.
        const timer = setTimeout(() => {
          for (const socket of sockets) socket.destroy();
          finish();
        }, shutdownTimeoutMs);
        timer.unref?.();
        server.close(() => finish());
        // Idle keep-alive sockets would otherwise delay close(); drop them.
        server.closeIdleConnections?.();
      });
      return closing;
    },
  };
}
