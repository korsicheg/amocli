import { constants } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import { join, parse, resolve, sep } from 'node:path';
import { formatStatus, formatVersion } from '../app/status.js';
import {
  DeadlineSchema,
  ERROR_CODES,
  OperationIdSchema,
  ResultEnvelopeSchema,
  errorResult,
  redactResult,
  type Deadline,
  type ResultEnvelope,
} from '../contracts/index.js';
import { createOperationExecutor, executorError } from '../executor/index.js';
import type { ExecutorAccount } from '../executor/types.js';
import {
  composeCoreReadRegistry,
  coreReadOperationDefinitions,
} from '../operations/core-read/index.js';
import { composeOperationRegistry, hasIntegratedOperationSurface } from '../operations/index.js';
import {
  generatedRegistry,
  lookupOperation,
  parseJsonDocument,
  stableStringify,
} from '../registry/index.js';
import type { Registry, RegistryOperation } from '../registry/types.js';

export const CLI_EXIT_CODES = Object.freeze({
  SUCCESS: 0,
  OPERATION_FAILED: 1,
  USAGE: 2,
  CONFIGURATION: 3,
  OUTPUT_LIMIT: 4,
  TIMEOUT: 124,
  INTERNAL: 70,
  CANCELLED: 130,
});

export const CLI_LIMITS = Object.freeze({
  maxInputBytes: 1024 * 1024,
  maxOutputBytes: 64 * 1024,
});

const CORE_READ_OPERATION_IDS = Object.keys(coreReadOperationDefinitions);
const COMPOSED_GENERATED_REGISTRY = composeOperationRegistry(generatedRegistry);

const HELP_TEXT = `Usage: amocli <command> [options]

Commands:
  operations list                         List registered operations
  operations search <query>               Search registered operations
  operations describe <operation-id>      Describe an operation and its schemas
  schema <operation-id>                  Describe an operation and its schemas
  call <operation-id>                     Execute one operation through the shared executor

Call options:
  --input <file>       Read executor arguments as JSON from a file; use - for stdin
  --stdin              Read executor arguments as JSON from stdin
  --dry-run            Validate without dispatching
  --confirm            Provide required server-side confirmation before dispatch
  --human              Use explicit human-readable call output

Options:
  -h, --help           Show help
  -v, --version        Show version
  --status             Show offline runtime status

Default output is deterministic JSON. Operation input is an executor arguments object; put an
HTTP request body under its body property. No credential, host, method, auth, risk, or effect
options are accepted.

Exit codes:
  0  Success
  1  Operation returned an error or partial result
  2  Invalid command, option, operation ID, or JSON input
  3  Runtime account or executor configuration is unavailable
  4  Output exceeded the safe size limit
  124 Deadline exceeded
  70 Internal adapter failure
  130 Cancelled by SIGINT
`;

const GLOBAL_OPTIONS = new Map([
  ['--help', '--help'],
  ['-h', '--help'],
  ['--version', '--version'],
  ['-v', '--version'],
  ['--status', '--status'],
]);

const CALL_FLAGS = new Set(['--stdin', '--dry-run', '--confirm', '--human']);
const CALL_VALUES = new Set(['--input']);
const SEARCH_VALUES = new Set(['--query']);
const FILE_READ_FLAGS =
  constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);

type ParsedCommand =
  | { readonly kind: 'help' }
  | { readonly kind: 'version' }
  | { readonly kind: 'status' }
  | { readonly kind: 'operations-list'; readonly registry: true }
  | { readonly kind: 'operations-search'; readonly query: string }
  | { readonly kind: 'operations-describe'; readonly operationId: string }
  | {
      readonly kind: 'call';
      readonly operationId: string;
      readonly input: InputSource;
      readonly dryRun: boolean;
      readonly confirmationProvided: boolean;
      readonly human: boolean;
    };

type InputSource =
  | { readonly kind: 'none' }
  | { readonly kind: 'stdin' }
  | { readonly kind: 'file'; readonly path: string };

type ParsedOptions = {
  readonly positionals: readonly string[];
  readonly flags: ReadonlySet<string>;
  readonly values: ReadonlyMap<string, string>;
};

export interface SharedOperationExecutor {
  execute(request: unknown): Promise<ResultEnvelope>;
}

export type CliInputStream = AsyncIterable<Uint8Array | string> & {
  readonly destroy?: (error?: Error) => void;
};

export type CliAccountFactory = (context: {
  readonly registry: Registry;
  readonly signal: AbortSignal;
}) => ExecutorAccount | Promise<ExecutorAccount>;

export type CliExecutorFactory = (context: {
  readonly registry: Registry;
  readonly account: ExecutorAccount;
  readonly signal: AbortSignal;
}) => SharedOperationExecutor | Promise<SharedOperationExecutor>;

export type CliRuntime = {
  readonly executor: SharedOperationExecutor;
  readonly account?: ExecutorAccount;
};

export type CliRuntimeFactory = (context: {
  readonly registry: Registry;
  readonly signal: AbortSignal;
}) => CliRuntime | SharedOperationExecutor | Promise<CliRuntime | SharedOperationExecutor>;

export type CliFileReader = (path: string, signal: AbortSignal) => Promise<string | Uint8Array>;

export type CliInputPathPhase = 'before-open' | 'after-open' | 'after-read';
export type CliInputPathHook = (phase: CliInputPathPhase, path: string) => void | Promise<void>;

export type CliOptions = {
  readonly registry?: Registry;
  readonly executor?: SharedOperationExecutor;
  readonly runtimeFactory?: CliRuntimeFactory;
  readonly account?: ExecutorAccount;
  readonly accountFactory?: CliAccountFactory;
  readonly executorFactory?: CliExecutorFactory;
  readonly stdin?: CliInputStream;
  readonly readFile?: CliFileReader;
  readonly inputPathHook?: CliInputPathHook;
  readonly signal?: AbortSignal;
  readonly deadline?: Deadline | number;
  readonly now?: () => number;
};

export type CliResult = {
  exitCode: number;
  stdout?: string;
  stderr?: string;
};

class CliUsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CliUsageError';
  }
}

class CliConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CliConfigurationError';
  }
}

class CliOutputLimitError extends Error {
  constructor() {
    super('output exceeds the safe size limit');
    this.name = 'CliOutputLimitError';
  }
}

class CliCancellationError extends Error {
  constructor() {
    super('operation cancelled');
    this.name = 'CliCancellationError';
  }
}

function failure(message: string): CliResult {
  return { exitCode: CLI_EXIT_CODES.USAGE, stderr: `${message}\nUse --help for usage.\n` };
}

function configurationFailure(): CliResult {
  return {
    exitCode: CLI_EXIT_CODES.CONFIGURATION,
    stderr: 'Live execution is unavailable: no runtime executor is configured.\n',
  };
}

function cancellationResult(operationId: string, kind: CliAbortKind): CliResult {
  const reason = kind === 'deadline' ? 'cli-deadline-exceeded' : 'cli-cancelled';
  const result = errorResult(
    operationId,
    executorError(ERROR_CODES.TIMEOUT, 'never', undefined, reason),
  );
  return {
    exitCode: kind === 'deadline' ? CLI_EXIT_CODES.TIMEOUT : CLI_EXIT_CODES.CANCELLED,
    stdout: callResultOutput(result, false),
  };
}

function internalFailure(): CliResult {
  return { exitCode: CLI_EXIT_CODES.INTERNAL, stderr: 'CLI execution failed.\n' };
}

function outputLimitFailure(): CliResult {
  return { exitCode: CLI_EXIT_CODES.OUTPUT_LIMIT, stderr: 'Output exceeds the safe size limit.\n' };
}

function optionName(token: string): string {
  const equals = token.indexOf('=');
  return equals < 0 ? token : token.slice(0, equals);
}

function findUnknownOption(
  tokens: readonly string[],
  flags: ReadonlySet<string>,
  values: ReadonlySet<string>,
): string | undefined {
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]!;
    if (!token.startsWith('-')) continue;
    const name = optionName(token);
    if (!flags.has(name) && !values.has(name)) return name;
    if (values.has(name) && !token.includes('=') && index + 1 < tokens.length) index += 1;
  }
  return undefined;
}

function parseOptionTokens(
  tokens: readonly string[],
  flags: ReadonlySet<string>,
  values: ReadonlySet<string>,
): ParsedOptions | CliResult {
  const unknown = findUnknownOption(tokens, flags, values);
  if (unknown !== undefined) return failure(`Unknown option: ${unknown}`);

  const positionals: string[] = [];
  const parsedFlags = new Set<string>();
  const parsedValues = new Map<string, string>();
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]!;
    if (!token.startsWith('-')) {
      positionals.push(token);
      continue;
    }
    const name = optionName(token);
    const equals = token.indexOf('=');
    if (values.has(name)) {
      if (parsedValues.has(name)) return failure(`Duplicate option: ${name}`);
      let value: string;
      if (equals >= 0) {
        value = token.slice(equals + 1);
      } else {
        const next = tokens[index + 1];
        if (next === undefined || (next.startsWith('-') && next !== '-')) {
          return failure(`Option ${name} requires a value`);
        }
        value = next;
        index += 1;
      }
      parsedValues.set(name, value);
      continue;
    }
    if (equals >= 0) return failure(`Option ${name} does not take a value`);
    if (parsedFlags.has(name)) return failure(`Duplicate option: ${name}`);
    parsedFlags.add(name);
  }
  return { positionals, flags: parsedFlags, values: parsedValues };
}

function parseGlobalOptions(args: readonly string[]): CliResult | ParsedCommand {
  const unknown = args.find((arg) => arg.startsWith('-') && !GLOBAL_OPTIONS.has(arg));
  if (unknown !== undefined) return failure(`Unknown option: ${optionName(unknown)}`);
  const positionals = args.filter((arg) => !arg.startsWith('-'));
  if (positionals.length > 0) return failure(`Unexpected arguments: ${positionals.join(' ')}`);
  const optionNames = args
    .filter((arg) => arg.startsWith('-'))
    .map((arg) => GLOBAL_OPTIONS.get(arg) as string);
  const uniqueOptions = new Set(optionNames);
  if (uniqueOptions.size < optionNames.length) {
    const duplicate = optionNames.find((option, index) => optionNames.indexOf(option) !== index);
    return failure(`Duplicate option: ${duplicate}`);
  }
  if (uniqueOptions.size > 1) {
    return failure(`Options cannot be combined: ${Array.from(uniqueOptions).sort().join(' ')}`);
  }
  switch (optionNames[0]) {
    case '--help':
      return { kind: 'help' };
    case '--version':
      return { kind: 'version' };
    case '--status':
      return { kind: 'status' };
    default:
      return failure(`Unknown option: ${args[0] ?? ''}`);
  }
}

function requireOnePositional(parsed: ParsedOptions, label: string): string | CliResult {
  if (parsed.positionals.length !== 1) {
    return failure(
      parsed.positionals.length === 0
        ? `${label} is required`
        : `Unexpected arguments: ${parsed.positionals.slice(1).join(' ')}`,
    );
  }
  return parsed.positionals[0]!;
}

function parseSearch(args: readonly string[]): CliResult | ParsedCommand {
  const parsed = parseOptionTokens(args, new Set(), SEARCH_VALUES);
  if ('exitCode' in parsed) return parsed;
  if (parsed.positionals.length > 1) {
    return failure(`Unexpected arguments: ${parsed.positionals.slice(1).join(' ')}`);
  }
  const positional = parsed.positionals[0];
  const optionQuery = parsed.values.get('--query');
  if (positional !== undefined && optionQuery !== undefined) {
    return failure('Search query was provided more than once');
  }
  const query = optionQuery ?? positional;
  if (query === undefined || query.length === 0) return failure('Search query is required');
  return { kind: 'operations-search', query };
}

function parseDescribe(args: readonly string[]): CliResult | ParsedCommand {
  const parsed = parseOptionTokens(args, new Set(), new Set());
  if ('exitCode' in parsed) return parsed;
  const operationId = requireOnePositional(parsed, 'Operation ID');
  if (typeof operationId !== 'string') return operationId;
  return { kind: 'operations-describe', operationId };
}

function parseCall(args: readonly string[]): CliResult | ParsedCommand {
  const parsed = parseOptionTokens(args, CALL_FLAGS, CALL_VALUES);
  if ('exitCode' in parsed) return parsed;
  const operationId = requireOnePositional(parsed, 'Operation ID');
  if (typeof operationId !== 'string') return operationId;
  const inputPath = parsed.values.get('--input');
  const stdin = parsed.flags.has('--stdin');
  if (inputPath !== undefined && stdin) return failure('Input file and stdin cannot be combined');
  const input: InputSource = stdin
    ? { kind: 'stdin' }
    : inputPath === undefined
      ? { kind: 'none' }
      : inputPath === '-'
        ? { kind: 'stdin' }
        : { kind: 'file', path: inputPath };
  return {
    kind: 'call',
    operationId,
    input,
    dryRun: parsed.flags.has('--dry-run'),
    confirmationProvided: parsed.flags.has('--confirm'),
    human: parsed.flags.has('--human'),
  };
}

function parseCommand(args: readonly string[]): CliResult | ParsedCommand {
  if (args.length === 0) return { kind: 'help' };
  if (args[0]!.startsWith('-') || args.some((arg) => GLOBAL_OPTIONS.has(arg))) {
    return parseGlobalOptions(args);
  }
  const command = args[0]!;
  if (command === 'call') return parseCall(args.slice(1));
  if (command === 'schema') return parseDescribe(args.slice(1));
  if (command === 'operations') {
    const subcommand = args[1];
    if (subcommand === undefined) return failure('Operations command is required');
    if (subcommand.startsWith('-')) {
      return failure(`Unknown option: ${optionName(subcommand)}`);
    }
    if (subcommand === 'list') {
      const parsed = parseOptionTokens(args.slice(2), new Set(), new Set());
      if ('exitCode' in parsed) return parsed;
      if (parsed.positionals.length > 0) {
        return failure(`Unexpected arguments: ${parsed.positionals.join(' ')}`);
      }
      return { kind: 'operations-list', registry: true };
    }
    if (subcommand === 'search') return parseSearch(args.slice(2));
    if (subcommand === 'describe' || subcommand === 'schema') return parseDescribe(args.slice(2));
    return failure(`Unknown operations command: ${subcommand}`);
  }
  return failure(`Unknown command: ${command}`);
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function operationsIn(registry: Registry): RegistryOperation[] {
  return Object.values(registry.operations).sort((left, right) =>
    compareText(left.metadata.id, right.metadata.id),
  );
}

function discoveryRegistry(registry: Registry): Registry {
  if (registry === generatedRegistry) return COMPOSED_GENERATED_REGISTRY;
  if (hasIntegratedOperationSurface(registry)) return composeOperationRegistry(registry);
  if (CORE_READ_OPERATION_IDS.every((id) => Object.hasOwn(registry.operations, id))) {
    return composeCoreReadRegistry(registry);
  }
  return registry;
}

function operationSummary(operation: RegistryOperation): Record<string, unknown> {
  const metadata = operation.metadata;
  return {
    availability: metadata.availability,
    family: metadata.family,
    id: metadata.id,
    implementation: metadata.implementation,
    method: metadata.method,
    path: metadata.path,
    scope: metadata.scope,
    title: metadata.title,
  };
}

function operationMatches(operation: RegistryOperation, query: string): boolean {
  const normalized = query.toLowerCase();
  const metadata = operation.metadata;
  return [
    metadata.id,
    metadata.title ?? '',
    metadata.family,
    metadata.method,
    metadata.path,
    metadata.scope,
    metadata.implementation,
    metadata.availability,
  ].some((value) => value.toLowerCase().includes(normalized));
}

function describeOperation(operation: RegistryOperation): Record<string, unknown> {
  return {
    dispatchable: operation.dispatchable,
    id: operation.metadata.id,
    inputSchema: operation.request.inputSchema,
    metadata: operation.metadata,
    request: operation.request,
    response: operation.response,
    routing: operation.routing,
    schemaSourceIds: operation.schemaSourceIds,
  };
}

function boundedText(output: string): string {
  if (Buffer.byteLength(output, 'utf8') > CLI_LIMITS.maxOutputBytes) {
    throw new CliOutputLimitError();
  }
  return output;
}

function boundedJson(value: unknown): string {
  let output: string;
  try {
    output = stableStringify(value);
  } catch {
    throw new Error('output cannot be serialized');
  }
  return boundedText(output);
}

function discoveryResult(command: ParsedCommand, registry: Registry): CliResult {
  try {
    if (command.kind === 'operations-list') {
      const operations = operationsIn(registry).map(operationSummary);
      return {
        exitCode: CLI_EXIT_CODES.SUCCESS,
        stdout: boundedJson({
          version: 1,
          command: 'operations.list',
          count: operations.length,
          operations,
        }),
      };
    }
    if (command.kind === 'operations-search') {
      const operations = operationsIn(registry)
        .filter((operation) => operationMatches(operation, command.query))
        .map(operationSummary);
      return {
        exitCode: CLI_EXIT_CODES.SUCCESS,
        stdout: boundedJson({
          version: 1,
          command: 'operations.search',
          query: command.query,
          count: operations.length,
          operations,
        }),
      };
    }
    if (command.kind === 'operations-describe') {
      const operation = operationValidation(command, registry);
      if ('exitCode' in operation) return operation;
      return {
        exitCode: CLI_EXIT_CODES.SUCCESS,
        stdout: boundedJson({
          version: 1,
          command: 'operations.describe',
          operation: describeOperation(operation),
        }),
      };
    }
    return { exitCode: CLI_EXIT_CODES.SUCCESS, stdout: HELP_TEXT };
  } catch (error) {
    if (error instanceof CliOutputLimitError) return outputLimitFailure();
    return internalFailure();
  }
}

function operationValidation(
  command: Extract<ParsedCommand, { readonly kind: 'call' | 'operations-describe' }>,
  registry: Registry,
): CliResult | RegistryOperation {
  if (!OperationIdSchema.safeParse(command.operationId).success) {
    return failure(`Invalid operation ID: ${command.operationId}`);
  }
  const operation = lookupOperation(registry, command.operationId);
  if (operation === undefined) return failure(`Unknown operation: ${command.operationId}`);
  return operation;
}

type CliAbortKind = 'cancelled' | 'deadline';

type CliSignalControl = {
  readonly signal: AbortSignal;
  readonly deadline?: Deadline;
  readonly abortKind: () => CliAbortKind | undefined;
  readonly close: () => void;
};

function normalizeDeadline(value: Deadline | number | undefined): Deadline | undefined {
  if (value === undefined) return undefined;
  const parsed =
    typeof value === 'number'
      ? DeadlineSchema.safeParse({ deadlineAt: value })
      : DeadlineSchema.safeParse(value);
  if (!parsed.success) throw new CliConfigurationError('deadline is invalid');
  return parsed.data;
}

function clockNow(options: CliOptions): number {
  const value = options.now?.() ?? Date.now();
  return Number.isFinite(value) && value >= 0 ? Math.floor(value) : Date.now();
}

function createSignalControl(options: CliOptions): CliSignalControl {
  const parent = options.signal;
  const deadline = normalizeDeadline(options.deadline);
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let kind: CliAbortKind | undefined;
  const abort = (abortKind: CliAbortKind, reason: unknown): void => {
    if (controller.signal.aborted) return;
    kind = abortKind;
    controller.abort(reason);
  };
  const abortFromParent = (): void => {
    const parentReason = parent?.reason as unknown;
    abort(
      parentReason instanceof DOMException && parentReason.name === 'TimeoutError'
        ? 'deadline'
        : 'cancelled',
      parentReason ?? new DOMException('aborted', 'AbortError'),
    );
  };
  if (parent?.aborted) abortFromParent();
  else parent?.addEventListener('abort', abortFromParent, { once: true });
  if (deadline !== undefined) {
    const remaining = deadline.deadlineAt - clockNow(options);
    if (remaining <= 0) {
      abort('deadline', new DOMException('deadline exceeded', 'TimeoutError'));
    } else {
      timer = setTimeout(
        () => abort('deadline', new DOMException('deadline exceeded', 'TimeoutError')),
        Math.min(remaining, 2_147_483_647),
      );
    }
  }
  return {
    signal: controller.signal,
    ...(deadline === undefined ? {} : { deadline }),
    abortKind: () => kind,
    close: () => {
      if (timer !== undefined) clearTimeout(timer);
      parent?.removeEventListener('abort', abortFromParent);
    },
  };
}

function ensureNotAborted(signal: AbortSignal): void {
  if (signal.aborted) throw new CliCancellationError();
}

function awaitWithAbort<T>(
  operation: () => Promise<T>,
  signal: AbortSignal,
  onAbort?: () => void,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const cleanup = (): void => signal.removeEventListener('abort', abort);
    const abort = (): void => {
      if (settled) return;
      settled = true;
      try {
        onAbort?.();
      } catch {
        void 0;
      }
      cleanup();
      reject(new CliCancellationError());
    };
    if (signal.aborted) {
      abort();
      return;
    }
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) {
      abort();
      return;
    }
    let pending: Promise<T>;
    try {
      pending = operation();
    } catch (error) {
      settled = true;
      cleanup();
      reject(error instanceof Error ? error : new Error('filesystem operation failed'));
      return;
    }
    pending.then(
      (value) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(value);
      },
      (error: unknown) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(error instanceof Error ? error : new Error('filesystem operation failed'));
      },
    );
  });
}

async function nextWithAbort(
  iterator: AsyncIterator<Uint8Array | string>,
  stream: CliInputStream,
  signal: AbortSignal,
): Promise<IteratorResult<Uint8Array | string>> {
  ensureNotAborted(signal);
  return new Promise<IteratorResult<Uint8Array | string>>((resolve, reject) => {
    const onAbort = (): void => {
      stream.destroy?.();
      void Promise.resolve(iterator.return?.()).catch(() => undefined);
      reject(new CliCancellationError());
    };
    signal.addEventListener('abort', onAbort, { once: true });
    Promise.resolve(iterator.next()).then(
      (result) => {
        signal.removeEventListener('abort', onAbort);
        resolve(result);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(error instanceof Error ? error : new Error('input stream failed'));
      },
    );
  });
}

async function readStreamBounded(stream: CliInputStream, signal: AbortSignal): Promise<Uint8Array> {
  const iterator = stream[Symbol.asyncIterator]();
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    while (true) {
      const next = await nextWithAbort(iterator, stream, signal);
      if (next.done) break;
      const chunkSize =
        typeof next.value === 'string'
          ? Buffer.byteLength(next.value, 'utf8')
          : next.value.byteLength;
      if (size + chunkSize > CLI_LIMITS.maxInputBytes) {
        throw new CliUsageError('input exceeds the safe size limit');
      }
      const chunk =
        typeof next.value === 'string' ? Buffer.from(next.value) : Buffer.from(next.value);
      size += chunkSize;
      chunks.push(chunk);
    }
  } finally {
    if (signal.aborted) stream.destroy?.();
  }
  return Buffer.concat(chunks);
}

type InputFileStats = Awaited<ReturnType<typeof lstat>>;

type InputPathIdentity = {
  readonly device: string;
  readonly inode: string;
};

type InputPathEntry = {
  readonly path: string;
  readonly realPath: string;
  readonly identity: InputPathIdentity;
  readonly directory: boolean;
};

type InputPathSnapshot = {
  readonly canonicalPath: string;
  readonly entries: readonly InputPathEntry[];
};

function inputPathIdentity(stats: InputFileStats): InputPathIdentity {
  return { device: String(stats.dev), inode: String(stats.ino) };
}

function sameInputPathIdentity(left: InputPathIdentity, right: InputPathIdentity): boolean {
  return left.device === right.device && left.inode === right.inode;
}

function assertOwnerReadableRegularFile(stats: InputFileStats): void {
  if (!stats.isFile()) throw new CliUsageError('input path is not a regular file');
  const uid = typeof process.getuid === 'function' ? process.getuid() : undefined;
  if (
    uid === undefined ||
    stats.uid !== uid ||
    typeof stats.mode !== 'number' ||
    (stats.mode & 0o400) === 0
  ) {
    throw new CliUsageError('input file must be owner-readable');
  }
}

function inputPathPrefixes(filePath: string): readonly string[] {
  const absolutePath = resolve(filePath);
  const root = parse(absolutePath).root;
  const prefixes = [root];
  let current = root;
  for (const component of absolutePath.slice(root.length).split(sep).filter(Boolean)) {
    current = join(current, component);
    prefixes.push(current);
  }
  return prefixes;
}

function inputPathIdentityChanged(): CliUsageError {
  return new CliUsageError(
    'input path identity changed during read; same-user replacement races cannot be fully excluded without openat-style directory handles',
  );
}

async function captureInputPath(filePath: string, signal: AbortSignal): Promise<InputPathSnapshot> {
  const prefixes = inputPathPrefixes(filePath);
  const finalIndex = prefixes.length - 1;
  const entries: InputPathEntry[] = [];
  for (const [index, prefix] of prefixes.entries()) {
    ensureNotAborted(signal);
    const stats = await awaitWithAbort(() => lstat(prefix), signal);
    if (stats.isSymbolicLink()) throw new CliUsageError('input path cannot contain symlinks');
    const realPath = await awaitWithAbort(() => realpath(prefix), signal);
    if (realPath !== prefix) throw new CliUsageError('input path cannot contain symlinks');
    const directory = stats.isDirectory();
    if (index === finalIndex) {
      assertOwnerReadableRegularFile(stats);
    } else if (!directory) {
      throw new CliUsageError('input path contains a non-directory component');
    }
    entries.push({ path: prefix, realPath, identity: inputPathIdentity(stats), directory });
  }
  return { canonicalPath: entries[finalIndex]!.realPath, entries };
}

function assertInputPathSnapshot(expected: InputPathSnapshot, actual: InputPathSnapshot): void {
  if (expected.canonicalPath !== actual.canonicalPath) throw inputPathIdentityChanged();
  if (expected.entries.length !== actual.entries.length) throw inputPathIdentityChanged();
  for (let index = 0; index < expected.entries.length; index += 1) {
    const expectedEntry = expected.entries[index]!;
    const actualEntry = actual.entries[index]!;
    if (
      expectedEntry.path !== actualEntry.path ||
      expectedEntry.realPath !== actualEntry.realPath ||
      expectedEntry.directory !== actualEntry.directory ||
      !sameInputPathIdentity(expectedEntry.identity, actualEntry.identity)
    ) {
      throw inputPathIdentityChanged();
    }
  }
}

function assertHandleMatchesInputPath(
  handleStats: InputFileStats,
  snapshot: InputPathSnapshot,
): void {
  const finalEntry = snapshot.entries.at(-1)!;
  if (!sameInputPathIdentity(inputPathIdentity(handleStats), finalEntry.identity)) {
    throw inputPathIdentityChanged();
  }
}

async function invokeInputPathHook(
  hook: CliInputPathHook | undefined,
  phase: CliInputPathPhase,
  path: string,
  signal: AbortSignal,
): Promise<void> {
  if (hook === undefined) return;
  await awaitWithAbort(() => Promise.resolve(hook(phase, path)), signal);
}

async function revalidateInputPath(
  snapshot: InputPathSnapshot,
  signal: AbortSignal,
): Promise<InputPathSnapshot> {
  const current = await captureInputPath(snapshot.canonicalPath, signal);
  assertInputPathSnapshot(snapshot, current);
  return current;
}

async function readFileBounded(
  path: string,
  signal: AbortSignal,
  hook?: CliInputPathHook,
): Promise<Uint8Array> {
  let handle: Awaited<ReturnType<typeof open>> | undefined;
  let closePromise: Promise<void> | undefined;
  const closeHandle = async (): Promise<void> => {
    if (handle === undefined) return;
    closePromise ??= (async () => {
      await handle?.close().catch(() => undefined);
    })();
    await closePromise;
  };
  try {
    const beforeOpen = await captureInputPath(path, signal);
    await invokeInputPathHook(hook, 'before-open', beforeOpen.canonicalPath, signal);
    ensureNotAborted(signal);
    const opening = open(beforeOpen.canonicalPath, FILE_READ_FLAGS);
    void opening.then(
      (opened) => {
        if (signal.aborted) void opened.close().catch(() => undefined);
      },
      () => undefined,
    );
    const openedHandle = await awaitWithAbort(() => opening, signal);
    handle = openedHandle;
    const openedStats = await awaitWithAbort(
      () => openedHandle.stat(),
      signal,
      () => {
        void closeHandle();
      },
    );
    assertOwnerReadableRegularFile(openedStats);
    await invokeInputPathHook(hook, 'after-open', beforeOpen.canonicalPath, signal);
    const afterOpen = await revalidateInputPath(beforeOpen, signal);
    assertHandleMatchesInputPath(openedStats, afterOpen);
    if (openedStats.size > CLI_LIMITS.maxInputBytes) {
      throw new CliUsageError('input exceeds the safe size limit');
    }
    const chunks: Buffer[] = [];
    const buffer = Buffer.allocUnsafe(64 * 1024);
    let size = 0;
    while (true) {
      const read = await awaitWithAbort(
        () => openedHandle.read(buffer, 0, buffer.byteLength, null),
        signal,
        () => {
          void closeHandle();
        },
      );
      if (read.bytesRead === 0) break;
      const chunk = Buffer.from(buffer.subarray(0, read.bytesRead));
      size += chunk.byteLength;
      if (size > CLI_LIMITS.maxInputBytes) {
        throw new CliUsageError('input exceeds the safe size limit');
      }
      chunks.push(chunk);
    }
    await invokeInputPathHook(hook, 'after-read', beforeOpen.canonicalPath, signal);
    const afterRead = await revalidateInputPath(beforeOpen, signal);
    const afterReadStats = await awaitWithAbort(
      () => openedHandle.stat(),
      signal,
      () => {
        void closeHandle();
      },
    );
    assertOwnerReadableRegularFile(afterReadStats);
    assertHandleMatchesInputPath(afterReadStats, afterRead);
    return Buffer.concat(chunks);
  } catch (error) {
    if (error instanceof CliUsageError || error instanceof CliCancellationError) throw error;
    throw new CliUsageError('input file cannot be read');
  } finally {
    await closeHandle();
  }
}

function parseInputDocument(input: string | Uint8Array): unknown {
  try {
    return parseJsonDocument(input, 'input');
  } catch (error) {
    throw new CliUsageError(error instanceof Error ? error.message : 'input is not valid JSON');
  }
}

async function readInput(
  source: InputSource,
  options: CliOptions,
  signal: AbortSignal,
): Promise<unknown> {
  if (source.kind === 'none') return {};
  let input: string | Uint8Array;
  if (source.kind === 'stdin') {
    if (options.stdin === undefined) throw new CliConfigurationError('stdin is unavailable');
    input = await readStreamBounded(options.stdin, signal);
  } else if (options.readFile === undefined) {
    input = await readFileBounded(source.path, signal, options.inputPathHook);
  } else {
    try {
      input = await options.readFile(source.path, signal);
    } catch (error) {
      if (error instanceof CliCancellationError) throw error;
      throw new CliUsageError('input file cannot be read');
    }
  }
  ensureNotAborted(signal);
  if (typeof input === 'string' && Buffer.byteLength(input, 'utf8') > CLI_LIMITS.maxInputBytes) {
    throw new CliUsageError('input exceeds the safe size limit');
  }
  if (input instanceof Uint8Array && input.byteLength > CLI_LIMITS.maxInputBytes) {
    throw new CliUsageError('input exceeds the safe size limit');
  }
  return parseInputDocument(input);
}

function isSharedOperationExecutor(value: unknown): value is SharedOperationExecutor {
  return (
    typeof value === 'object' &&
    value !== null &&
    'execute' in value &&
    typeof value.execute === 'function'
  );
}

async function createExecutor(
  options: CliOptions,
  registry: Registry,
  signal: AbortSignal,
): Promise<SharedOperationExecutor> {
  ensureNotAborted(signal);
  if (options.executor !== undefined) return options.executor;
  try {
    if (options.runtimeFactory !== undefined) {
      const runtime = await options.runtimeFactory({ registry, signal });
      if (isSharedOperationExecutor(runtime)) return runtime;
      if (
        typeof runtime === 'object' &&
        runtime !== null &&
        'executor' in runtime &&
        isSharedOperationExecutor(runtime.executor)
      ) {
        return runtime.executor;
      }
      throw new CliConfigurationError('runtime factory did not provide an executor');
    }
    const account =
      options.account ??
      (options.accountFactory === undefined
        ? undefined
        : await options.accountFactory({ registry, signal }));
    if (account === undefined)
      throw new CliConfigurationError('account configuration is unavailable');
    const factory =
      options.executorFactory ??
      ((context: {
        readonly registry: Registry;
        readonly account: ExecutorAccount;
        readonly signal: AbortSignal;
      }) =>
        createOperationExecutor({
          registry: context.registry,
          account: context.account,
        }));
    const executor = await factory({ registry, account, signal });
    if (!isSharedOperationExecutor(executor)) {
      throw new CliConfigurationError('executor factory did not provide an executor');
    }
    return executor;
  } catch (error) {
    if (error instanceof CliCancellationError || signal.aborted) throw error;
    throw new CliConfigurationError('runtime configuration is unavailable');
  }
}

type ExecutorRaceOutcome =
  | { readonly kind: 'result'; readonly result: ResultEnvelope }
  | { readonly kind: 'error'; readonly error: unknown }
  | { readonly kind: 'abort'; readonly abortKind: CliAbortKind };

type AbortWait = {
  readonly promise: Promise<Extract<ExecutorRaceOutcome, { readonly kind: 'abort' }>>;
  readonly close: () => void;
};

function waitForAbort(signal: AbortSignal, control: CliSignalControl): AbortWait {
  let listener: (() => void) | undefined;
  const promise = new Promise<Extract<ExecutorRaceOutcome, { readonly kind: 'abort' }>>(
    (resolve) => {
      const onAbort = (): void => {
        resolve({
          kind: 'abort',
          abortKind:
            control.abortKind() ?? (control.deadline === undefined ? 'cancelled' : 'deadline'),
        });
      };
      listener = onAbort;
      if (signal.aborted) onAbort();
      else signal.addEventListener('abort', onAbort, { once: true });
    },
  );
  return {
    promise,
    close: () => {
      if (listener !== undefined) signal.removeEventListener('abort', listener);
    },
  };
}

function observeExecutor(
  executor: SharedOperationExecutor,
  request: unknown,
  signal: AbortSignal,
): Promise<ExecutorRaceOutcome> {
  return Promise.resolve()
    .then(() => {
      ensureNotAborted(signal);
      return executor.execute(request);
    })
    .then(
      (result) => ({ kind: 'result', result }) as const,
      (error: unknown) => ({ kind: 'error', error }) as const,
    );
}

function callResultOutput(result: ResultEnvelope, human: boolean): string {
  const safe = redactResult(ResultEnvelopeSchema.parse(result));
  if (!human) return boundedJson(safe);
  return boundedText(`${safe.operationId}: ${safe.outcome}\n${boundedJson(safe)}`);
}

async function runCall(
  command: Extract<ParsedCommand, { readonly kind: 'call' }>,
  options: CliOptions,
  registry: Registry,
): Promise<CliResult> {
  const operation = operationValidation(command, registry);
  if ('exitCode' in operation) return operation;
  let control: CliSignalControl | undefined;
  let abortWait: AbortWait | undefined;
  let executorOutcomeWon = false;
  try {
    control = createSignalControl(options);
    const signal = control.signal;
    ensureNotAborted(signal);
    const input = await readInput(command.input, options, signal);
    ensureNotAborted(signal);
    const executor = await createExecutor(options, registry, signal);
    const request = {
      operationId: operation.metadata.id,
      arguments: input,
      dryRun: command.dryRun,
      ...(command.confirmationProvided ? { confirmationProvided: true } : {}),
      ...(options.signal === undefined && options.deadline === undefined ? {} : { signal }),
      ...(control.deadline === undefined ? {} : { deadline: control.deadline }),
    };
    abortWait = waitForAbort(signal, control);
    const executorOutcome = observeExecutor(executor, request, signal);
    const outcome = await Promise.race([executorOutcome, abortWait.promise]);
    if (outcome.kind === 'abort')
      return cancellationResult(operation.metadata.id, outcome.abortKind);
    executorOutcomeWon = true;
    if (outcome.kind === 'error') throw outcome.error;
    const parsed = ResultEnvelopeSchema.parse(outcome.result);
    if (parsed.operationId !== operation.metadata.id) {
      throw new Error('executor returned a mismatched operation ID');
    }
    const stdout = callResultOutput(parsed, command.human);
    return {
      exitCode:
        parsed.outcome === 'success' ? CLI_EXIT_CODES.SUCCESS : CLI_EXIT_CODES.OPERATION_FAILED,
      stdout,
    };
  } catch (error) {
    if (!executorOutcomeWon && control?.signal.aborted) {
      return cancellationResult(
        operation.metadata.id,
        control.abortKind() ?? (control.deadline === undefined ? 'cancelled' : 'deadline'),
      );
    }
    if (!executorOutcomeWon && error instanceof CliCancellationError) {
      return cancellationResult(
        operation.metadata.id,
        control?.abortKind() ?? (control?.deadline === undefined ? 'cancelled' : 'deadline'),
      );
    }
    if (error instanceof CliUsageError) return failure(error.message);
    if (error instanceof CliConfigurationError) return configurationFailure();
    if (error instanceof CliOutputLimitError) return outputLimitFailure();
    return internalFailure();
  } finally {
    abortWait?.close();
    control?.close();
  }
}

function runOffline(command: ParsedCommand | CliResult, registry: Registry): CliResult {
  if ('exitCode' in command) return command;
  if (command.kind === 'call') {
    const operation = operationValidation(command, registry);
    return 'exitCode' in operation ? operation : configurationFailure();
  }
  if (command.kind === 'operations-describe') {
    const operation = operationValidation(command, registry);
    if ('exitCode' in operation) return operation;
  }
  if (command.kind === 'help') return { exitCode: CLI_EXIT_CODES.SUCCESS, stdout: HELP_TEXT };
  if (command.kind === 'version')
    return { exitCode: CLI_EXIT_CODES.SUCCESS, stdout: `${formatVersion()}\n` };
  if (command.kind === 'status')
    return { exitCode: CLI_EXIT_CODES.SUCCESS, stdout: `${formatStatus()}\n` };
  return discoveryResult(command, registry);
}

export async function runCliAsync(
  args: readonly string[],
  options: CliOptions = {},
): Promise<CliResult> {
  const parsed = parseCommand(args);
  if ('exitCode' in parsed) return parsed;
  const registry = discoveryRegistry(options.registry ?? generatedRegistry);
  if (parsed.kind !== 'call') return runOffline(parsed, registry);
  return runCall(parsed, options, registry);
}

export function runCli(args: readonly string[]): CliResult;
export function runCli(args: readonly string[], options: CliOptions): Promise<CliResult>;
export function runCli(
  args: readonly string[],
  options?: CliOptions,
): CliResult | Promise<CliResult> {
  if (options === undefined) return runOffline(parseCommand(args), COMPOSED_GENERATED_REGISTRY);
  return runCliAsync(args, options);
}
