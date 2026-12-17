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
import { COMMAND_ALIASES, resolveCommandName, verifyCommandCatalog } from './catalog.js';
import { DIRECTORY_ALIASES, DIRECTORY_SELECTORS, directoryOptions } from './directories.js';
import { customFieldEntityTypes } from '../operations/metadata/custom-fields/overlay.js';
import { COMPLETION_SHELLS, generateCompletion, type CompletionShell } from './completion.js';
import { compactDiscovery, type DiscoveryOptions } from './discovery.js';
import { leadChangeArguments } from './lead-change.js';
import { noteAddArguments, noteAddOperationId, NOTE_ADD_VALUES } from './notes-add.js';
import { exampleFor, requiredInputs, type SchemaView } from './schema-views.js';
import { collectPages, PAGE_BUDGET } from './pagination.js';
import { formatOutput, type OutputOptions } from './output.js';
import { compactPipelineList } from './pipeline-output.js';
import { TASK_ROUTES } from './tasks.js';
import { PEOPLE_RESOURCES } from './people.js';
import {
  inputProperties,
  positiveId,
  schemaInteger,
  schemaId,
  safePageSize,
  schemaOptions,
  schemaOptionHelp,
} from './arguments.js';
import {
  discoveryCommands,
  findPublicDescriptor,
  PUBLIC_COMMANDS,
  RESOURCE_ROUTES,
} from './routes.js';
import { hasCompleteRouteCoverage } from './route-coverage.js';
import { publicLeafHelp, renderResourceHelp, resourceFlags } from './public-help.js';
import { relatedCollection, responseRecord } from './related-response.js';
import { GENERIC_ALIASES } from './generic-routes.js';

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
verifyCommandCatalog(COMPOSED_GENERATED_REGISTRY, COMMAND_ALIASES);

const HELP_TEXT = `Usage: amocli <command> [options]

Commands:
  ops list                                List operations in compact pages
  ops search <query>                      Search compact operation pages
                                          [--family <family>] [--dispatchable] [--page <number>]
  operations list                         List registered operations
  operations search <query>               Search registered operations
  operations search --query <query>       Search registered operations
  operations describe <operation-id>      Describe an operation and its schemas
  schema <operation-id>                  Describe an operation and its schemas
  call <operation-id>                     Execute one operation through the shared executor
  leads get <id>                          Fetch one lead
  leads list [options]                    List leads
  leads search <query> [options]          Search leads
  leads show|contacts|tasks|notes|timeline <id>  Read related lead details
  leads create|create-complex|update|update-batch  Write leads
  tasks list|get|create|update|update-batch|complete  Manage tasks
  contacts, companies                     Find and edit contacts and companies
  leads move|assign <id>                  Change a lead's stage or owner
  notes add --lead <id> --text <text>      Add a common note to a lead
  account, users, pipelines, statuses, fields, currencies  Browse account and reference data
  completion <bash|zsh|fish>              Generate shell completions
  status                                  Show offline runtime status
  version                                 Show version

Call options:
  --input <file>       Read executor arguments as JSON from a file; use - for stdin
  --stdin              Read executor arguments as JSON from stdin
  --dry-run            Validate without dispatching
  --confirm            Provide required server-side confirmation before dispatch
  --human              Use explicit human-readable call output
  --json | --table | --plain  Choose result format (JSON is default)
  --fields <names>     Select comma-separated record fields in order
  --no-color           Disable terminal colors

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

function visibleHelp(registry: Registry): string {
  if (!hasCompleteRouteCoverage(registry)) return HELP_TEXT;
  return `Usage: amocli <command> [options]\n\nCommands:\n${discoveryCommands(true)
    .map(({ name, summary }) => `  ${name}  ${summary}`)
    .join(
      '\n',
    )}\n\nOptions:\n  -h, --help  Show help\n  -v, --version  Show version\n\nDefault output is deterministic JSON. Use --dry-run to review writes before confirmation.\n`;
}

const GLOBAL_OPTIONS = new Map([
  ['--help', '--help'],
  ['-h', '--help'],
  ['--version', '--version'],
  ['-v', '--version'],
  ['--status', '--status'],
]);

const CALL_FLAGS = new Set(['--stdin', '--dry-run', '--confirm', '--human']);
const CALL_VALUES = new Set(['--input']);
const GET_VALUES = new Set(['--id', '--with']);
const LIST_VALUES = new Set([
  '--query',
  '--page',
  '--limit',
  '--with',
  '--filter',
  '--pipeline',
  '--status',
  '--responsible',
  '--order',
]);
const WRITE_VALUES = new Set(['--body', '--name', '--price', '--id']);
const SEARCH_VALUES = new Set(['--query']);
const FILE_READ_FLAGS =
  constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);

type ParsedCommand =
  | { readonly kind: 'help' }
  | {
      readonly kind: 'lead-summary';
      readonly action: 'show' | 'contacts' | 'tasks' | 'notes' | 'timeline';
      readonly id: number;
    }
  | { readonly kind: 'context-help'; readonly path: readonly string[] }
  | {
      readonly kind: 'lead-preview';
      readonly id: number;
      readonly field: 'status_id' | 'responsible_user_id';
      readonly proposed: number;
    }
  | { readonly kind: 'version' }
  | { readonly kind: 'status' }
  | { readonly kind: 'completion'; readonly shell: CompletionShell }
  | { readonly kind: 'operations-list'; readonly registry: true }
  | { readonly kind: 'operations-search'; readonly query: string }
  | ({ readonly kind: 'ops' } & DiscoveryOptions)
  | {
      readonly kind: 'operations-describe';
      readonly operationId: string;
      readonly view?: SchemaView;
    }
  | {
      readonly kind: 'call';
      readonly operationId: string;
      readonly input: InputSource;
      readonly arguments?: Readonly<Record<string, unknown>>;
      readonly dryRun: boolean;
      readonly confirmationProvided: boolean;
      readonly human: boolean;
      readonly search?: boolean;
      readonly pagination?: { readonly maxItems?: number; readonly collection: string };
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

type Diagnostic = { code: string; message: string; field?: string; suggestion?: string };
const diagnostics = new WeakMap<CliResult, Diagnostic>();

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

function failure(message: string, diagnostic?: Diagnostic): CliResult {
  const result = {
    exitCode: CLI_EXIT_CODES.USAGE,
    stderr: `${message.slice(0, 1024)}\nUse --help for usage.\n`,
  };
  diagnostics.set(
    result,
    diagnostic ?? { code: 'INVALID_INPUT', message: 'Invalid command input.' },
  );
  return result;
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
  return (equals < 0 ? token : token.slice(0, equals)).slice(0, 128);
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
      if (parsedValues.has(name))
        return failure(`Duplicate option: ${name}`, {
          code: 'DUPLICATE_OPTION',
          message: `Option ${name} was provided more than once.`,
          field: name,
        });
      let value: string;
      if (equals >= 0) {
        value = token.slice(equals + 1);
      } else {
        const next = tokens[index + 1];
        if (next === undefined || (next.startsWith('-') && next !== '-')) {
          return failure(`Option ${name} requires a value`, {
            code: 'INVALID_OPTION_VALUE',
            message: `Option ${name} requires a value.`,
            field: name,
          });
        }
        value = next;
        index += 1;
      }
      parsedValues.set(name, value);
      continue;
    }
    if (equals >= 0)
      return failure(`Option ${name} does not take a value`, {
        code: 'INVALID_OPTION_VALUE',
        message: `Option ${name} does not take a value.`,
        field: name,
      });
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
  const parsed = parseOptionTokens(
    args,
    new Set(['--required', '--input-only', '--example']),
    new Set(),
  );
  if ('exitCode' in parsed) return parsed;
  if (parsed.flags.size > 1) return failure('Schema views cannot be combined');
  const operationId = requireOnePositional(parsed, 'Operation ID');
  if (typeof operationId !== 'string') return operationId;
  const flag = [...parsed.flags][0];
  return {
    kind: 'operations-describe',
    operationId,
    ...(flag ? { view: flag.slice(2) as SchemaView } : {}),
  };
}

function parseOps(action: string | undefined, args: readonly string[]): CliResult | ParsedCommand {
  if (action !== 'list' && action !== 'search') return failure('Expected ops list or ops search');
  const parsed = parseOptionTokens(
    args,
    new Set(['--dispatchable']),
    new Set(['--query', '--family', '--page']),
  );
  if ('exitCode' in parsed) return parsed;
  if (parsed.positionals.length > (action === 'search' ? 1 : 0))
    return failure('Unexpected arguments');
  const positional = parsed.positionals[0];
  const optionQuery = parsed.values.get('--query');
  if (positional !== undefined && optionQuery !== undefined)
    return failure('Search query was provided more than once');
  const query = optionQuery ?? positional;
  if (action === 'search' && !query) return failure('Search query is required');
  if (query === '') return failure('Search query is required');
  const family = parsed.values.get('--family');
  if (family === '') return failure('Family cannot be empty');
  const rawPage = parsed.values.get('--page') ?? '1';
  const page = Number(rawPage);
  if (
    !/^[1-9]\d*$/.test(rawPage) ||
    !Number.isSafeInteger(page) ||
    !Number.isSafeInteger((page - 1) * 50)
  )
    return failure('Page must be a positive safe integer');
  return {
    kind: 'ops',
    action,
    ...(query === undefined ? {} : { query }),
    ...(family === undefined ? {} : { family }),
    dispatchable: parsed.flags.has('--dispatchable'),
    page,
  };
}

function parseCall(
  args: readonly string[],
  registry: Registry,
  resourceOperation?: string,
  search = false,
): CliResult | ParsedCommand {
  const operationName = resourceOperation ?? args[0];
  const directory = DIRECTORY_ALIASES.find(
    ([, id]) => id === resolveCommandName(operationName ?? ''),
  )?.[0];
  if (directory !== undefined)
    return parseDirectoryCall(args, directory, resourceOperation !== undefined, registry);
  const resolved = operationName === undefined ? undefined : resolveCommandName(operationName);
  const task = Object.values(TASK_ROUTES).some((name) => resolveCommandName(name) === resolved);
  const is = (action: string): boolean =>
    ['leads', ...PEOPLE_RESOURCES, 'tasks'].some(
      (resource) => resolved === resolveCommandName(`${resource}.${action}`),
    );
  const supportsGet = is('get');
  const isWrite = [
    'leads.create',
    'leads.create-complex',
    'leads.update',
    'leads.update-batch',
    'tasks.create',
    'tasks.update',
    'tasks.update-batch',
    ...PEOPLE_RESOURCES.flatMap((resource) =>
      ['create', 'update', 'update-batch'].map((action) => `${resource}.${action}`),
    ),
  ].some((name) => resolveCommandName(name) === resolved);
  const isUpdate = is('update');
  const isBatch = is('update-batch');
  const supportsList = is('list');
  const supportsPagination = supportsList && !task;
  const isPeople = PEOPLE_RESOURCES.some(
    (resource) =>
      resolved !== undefined &&
      ['list', 'get', 'create', 'update', 'update-batch'].some(
        (action) => resolved === resolveCommandName(`${resource}.${action}`),
      ),
  );
  const properties = inputProperties(registry, operationName);
  const canPaginate =
    supportsPagination &&
    Object.hasOwn(properties, 'page') &&
    safePageSize(properties['limit']) !== undefined;
  const supported = (flags: readonly string[]) =>
    schemaOptions(registry, operationName ?? '', flags);
  let values = supportsGet
    ? new Set([...CALL_VALUES, ...supported([...GET_VALUES])])
    : supportsList
      ? new Set(
          task
            ? [...CALL_VALUES, ...supported(['--page', '--limit', '--filter', '--order'])]
            : [
                ...CALL_VALUES,
                ...supported(['--query', '--page', '--limit', '--with', '--filter', '--order']),
                ...(!isPeople && Object.hasOwn(properties, 'filter')
                  ? ['--pipeline', '--status', '--responsible']
                  : []),
                ...(canPaginate ? ['--max-items'] : []),
              ],
        )
      : isWrite
        ? new Set(
            task
              ? [...CALL_VALUES, ...supported(['--body', ...(isUpdate ? ['--id'] : [])])]
              : [
                  ...CALL_VALUES,
                  ...supported(['--body', '--id']),
                  ...(Object.hasOwn(properties, 'body')
                    ? isPeople
                      ? ['--name']
                      : ['--name', '--price']
                    : []),
                ],
          )
        : CALL_VALUES;
  let flags = canPaginate ? new Set([...CALL_FLAGS, '--all']) : CALL_FLAGS;
  if (resourceOperation !== undefined) {
    const [group, action] = resourceOperation.split('.');
    if (group && action) {
      const shared = resourceFlags(group, search ? 'search' : action, resourceOperation, registry);
      values = new Set(shared.values);
      flags = new Set(shared.flags);
    }
  }
  const parsed = parseOptionTokens(args, flags, values);
  if ('exitCode' in parsed) return parsed;
  if (
    resourceOperation !== undefined &&
    GENERIC_ALIASES.some(([name]) => name === resourceOperation) &&
    parsed.positionals.length
  )
    return failure('Unexpected arguments');
  if (search && !Object.hasOwn(properties, 'query'))
    return failure('Search is not supported by this operation');
  const operationId = resourceOperation ?? requireOnePositional(parsed, 'Operation ID');
  if (typeof operationId !== 'string') return operationId;
  if (resourceOperation !== undefined && parsed.positionals.length > 1)
    return failure('Unexpected arguments');
  const positionalId =
    resourceOperation === undefined || supportsList ? undefined : parsed.positionals[0];
  const positionalQuery = search ? parsed.positionals[0] : undefined;
  if (supportsList && !search && resourceOperation !== undefined && parsed.positionals.length)
    return failure('Unexpected arguments');
  if (positionalQuery !== undefined && parsed.values.has('--query'))
    return failure('Search query was provided more than once');
  if (
    search &&
    !positionalQuery &&
    !parsed.values.get('--query') &&
    !parsed.flags.has('--stdin') &&
    !parsed.values.has('--input')
  )
    return failure('Search query is required');
  const namedId = parsed.values.get('--id');
  if (isWrite && !isUpdate && (positionalId !== undefined || namedId !== undefined))
    return failure('ID is only supported for single-record update');
  if (positionalId !== undefined && namedId !== undefined)
    return failure('ID was provided more than once');
  const inputPath = parsed.values.get('--input');
  const stdin = parsed.flags.has('--stdin');
  const all = parsed.flags.has('--all');
  const rawMax = parsed.values.get('--max-items');
  if (
    rawMax !== undefined &&
    (!all ||
      !/^[0-9]+$/.test(rawMax) ||
      !Number.isSafeInteger(Number(rawMax)) ||
      Number(rawMax) < 1)
  )
    return failure('Invalid --max-items; requires --all and a positive safe integer');
  if (
    all &&
    (parsed.values.has('--page') ||
      stdin ||
      inputPath !== undefined ||
      parsed.flags.has('--dry-run'))
  )
    return failure('--all cannot be combined with --page, complete input, or --dry-run');
  if (inputPath !== undefined && stdin) return failure('Input file and stdin cannot be combined');
  const hasArguments =
    positionalId !== undefined ||
    namedId !== undefined ||
    parsed.values.has('--with') ||
    positionalQuery !== undefined ||
    [...LIST_VALUES].some((value) => parsed.values.has(value)) ||
    [...WRITE_VALUES].some((name) => parsed.values.has(name));
  if ((stdin || inputPath !== undefined) && hasArguments)
    return failure('Input source and argument flags cannot be combined');
  let normalized: Record<string, unknown> | undefined;
  if (supportsList && !stdin && inputPath === undefined) {
    normalized = {};
    const query = positionalQuery ?? parsed.values.get('--query');
    if (query !== undefined) {
      if (!query.trim()) return failure('Search query cannot be empty');
      normalized['query'] = query;
    }
    for (const name of ['page', 'limit'] as const) {
      const raw = parsed.values.get(`--${name}`);
      if (raw === undefined) continue;
      const value = schemaInteger(raw, properties[name]);
      if (value === undefined) return failure(`Invalid ${name}`);
      normalized[name] = value;
    }
    const withValue = parsed.values.get('--with');
    if (withValue !== undefined) {
      if (!withValue) return failure('Invalid with');
      normalized['with'] = withValue;
    }
    let filter: Record<string, unknown> = {};
    const rawFilter = parsed.values.get('--filter');
    if (rawFilter !== undefined) {
      let value: unknown;
      try {
        value = parseJsonDocument(rawFilter, 'filter');
      } catch {
        return failure('Invalid filter JSON');
      }
      if (value === null || typeof value !== 'object' || Array.isArray(value))
        return failure('Filter must be a JSON object');
      filter = { ...value };
    }
    const ids: Record<string, number> = {};
    for (const name of ['pipeline', 'status', 'responsible']) {
      const raw = parsed.values.get(`--${name}`);
      if (raw === undefined) continue;
      const value = positiveId(raw);
      if (value === undefined) return failure(`Invalid ${name}`);
      ids[name] = value;
    }
    if (ids['status'] !== undefined && ids['pipeline'] === undefined)
      return failure('--status requires --pipeline');
    if (ids['pipeline'] !== undefined) {
      if (Object.hasOwn(filter, 'pipeline_id') || Object.hasOwn(filter, 'statuses'))
        return failure('Pipeline filter was provided more than once');
      if (ids['status'] === undefined) filter['pipeline_id'] = ids['pipeline'];
      else filter['statuses'] = [{ pipeline_id: ids['pipeline'], status_id: ids['status'] }];
    }
    if (ids['responsible'] !== undefined) {
      if (Object.hasOwn(filter, 'responsible_user_id'))
        return failure('Responsible filter was provided more than once');
      filter['responsible_user_id'] = ids['responsible'];
    }
    if (rawFilter !== undefined || Object.keys(ids).length) normalized['filter'] = filter;
    const order = parsed.values.get('--order');
    if (order !== undefined) {
      try {
        const value = parseJsonDocument(order, 'order');
        if (value === null || typeof value !== 'object' || Array.isArray(value))
          return failure('Order must be a JSON object');
        normalized['order'] = value;
      } catch {
        return failure('Invalid order JSON');
      }
    }
  }
  if (supportsGet && !stdin && inputPath === undefined) {
    const rawId = positionalId ?? namedId;
    const id = schemaId(rawId, properties['id']);
    if (id === undefined) return failure('A positive safe integer ID is required');
    normalized = { id };
    if (parsed.values.has('--with')) normalized['with'] = parsed.values.get('--with');
  }
  if (
    isWrite &&
    !stdin &&
    inputPath === undefined &&
    (resourceOperation !== undefined || hasArguments)
  ) {
    const body = parsed.values.get('--body');
    const name = parsed.values.get('--name');
    const price = parsed.values.get('--price');
    if (body !== undefined && (name !== undefined || price !== undefined))
      return failure('Raw body and body shortcuts cannot be combined');
    if (isBatch && (name !== undefined || price !== undefined))
      return failure('Batch updates require an explicit body');
    normalized = {};
    if (isUpdate) {
      const rawId = positionalId ?? namedId;
      const id = schemaId(rawId, properties['id']);
      if (id === undefined) return failure('A positive safe integer ID is required');
      normalized['id'] = id;
    }
    if (body !== undefined) {
      if (Buffer.byteLength(body, 'utf8') > CLI_LIMITS.maxInputBytes)
        return failure('input exceeds the safe size limit');
      try {
        normalized['body'] = parseJsonDocument(body, 'body');
      } catch {
        return failure('Body is not valid JSON');
      }
    } else if (name !== undefined || price !== undefined) {
      const fields: Record<string, unknown> = {};
      if (name !== undefined) fields['name'] = name;
      if (price !== undefined) {
        if (!/^[0-9]+$/.test(price) || !Number.isSafeInteger(Number(price)))
          return failure('Price must be a non-negative safe integer');
        fields['price'] = Number(price);
      }
      normalized['body'] = isUpdate ? fields : [fields];
    }
  }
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
    ...(normalized === undefined ? {} : { arguments: normalized }),
    ...(search ? { search: true } : {}),
    dryRun: parsed.flags.has('--dry-run'),
    confirmationProvided: parsed.flags.has('--confirm'),
    human: parsed.flags.has('--human'),
    ...(all
      ? {
          pagination: {
            collection: ['leads', ...PEOPLE_RESOURCES].find(
              (name) => resolved === resolveCommandName(`${name}.list`),
            )!,
            ...(rawMax === undefined ? {} : { maxItems: Number(rawMax) }),
          },
        }
      : {}),
  };
}

function parseDirectoryCall(
  args: readonly string[],
  alias: string,
  resource: boolean,
  registry: Registry,
): CliResult | ParsedCommand {
  const selectors = DIRECTORY_SELECTORS[alias]!;
  const [group, action] = alias.split('.');
  const shared = resourceFlags(group!, action!, alias, registry);
  const allowed = new Set(shared.values);
  const properties = inputProperties(registry, alias);
  const parsed = parseOptionTokens(args, new Set(shared.flags), allowed);
  if ('exitCode' in parsed) return parsed;
  const positionals = resource ? parsed.positionals : parsed.positionals.slice(1);
  if (
    (!resource && parsed.positionals.length === 0) ||
    positionals.length > (resource ? selectors.length : 0)
  )
    return failure('Unexpected arguments');
  const inputPath = parsed.values.get('--input');
  const stdin = parsed.flags.has('--stdin');
  if (stdin && inputPath !== undefined) return failure('Input file and stdin cannot be combined');
  const supplied =
    positionals.length > 0 ||
    [...allowed].some((flag) => flag !== '--input' && parsed.values.has(flag));
  if ((stdin || inputPath !== undefined) && supplied)
    return failure('Input source and argument flags cannot be combined');
  const normalized: Record<string, unknown> = {};
  if (!stdin && inputPath === undefined) {
    for (const [index, selector] of selectors.entries()) {
      const positional = positionals[index];
      const named = parsed.values.get(`--${selector.replaceAll('_', '-')}`);
      if (positional !== undefined && named !== undefined)
        return failure(`${selector} was provided more than once`);
      const raw = positional ?? named;
      if (selector === 'entity_type') {
        if (raw === undefined || !customFieldEntityTypes.some((entity) => entity === raw))
          return failure('A supported entity type is required');
        normalized[selector] = raw;
      } else {
        const id = schemaId(raw, properties[selector]);
        if (id === undefined) return failure(`A positive safe integer ${selector} is required`);
        normalized[selector] = id;
      }
    }
    if (parsed.values.has('--with')) normalized['with'] = parsed.values.get('--with');
    for (const name of ['limit', 'page']) {
      const raw = parsed.values.get(`--${name}`);
      if (raw === undefined) continue;
      const value = schemaInteger(raw, properties[name]);
      if (value === undefined) return failure(`Invalid ${name}`);
      normalized[name] = value;
    }
  }
  return {
    kind: 'call',
    operationId: alias,
    input:
      stdin || inputPath === '-'
        ? { kind: 'stdin' }
        : inputPath === undefined
          ? { kind: 'none' }
          : { kind: 'file', path: inputPath },
    ...(stdin || inputPath !== undefined ? {} : { arguments: normalized }),
    dryRun: parsed.flags.has('--dry-run'),
    confirmationProvided: parsed.flags.has('--confirm'),
    human: parsed.flags.has('--human'),
  };
}

function parseCommand(args: readonly string[], registry: Registry): CliResult | ParsedCommand {
  if (args.length === 0) return { kind: 'help' };
  if (!args[0]!.startsWith('-') && args.some((arg) => arg === '--help' || arg === '-h')) {
    const path: string[] = [];
    for (let index = 0; index < args.length; index += 1) {
      const arg = args[index]!;
      if (arg === '--help' || arg === '-h') continue;
      if (arg.startsWith('-')) {
        if (
          (CALL_VALUES.has(arg) ||
            SEARCH_VALUES.has(arg) ||
            GET_VALUES.has(arg) ||
            LIST_VALUES.has(arg) ||
            WRITE_VALUES.has(arg) ||
            arg === '--user' ||
            arg === '--result' ||
            NOTE_ADD_VALUES.has(arg) ||
            DIRECTORY_ALIASES.some(([alias]) => directoryOptions(alias, registry).includes(arg))) &&
          args[index + 1] !== undefined
        )
          index += 1;
        continue;
      }
      path.push(arg);
    }
    return { kind: 'context-help', path };
  }
  if (args[0]!.startsWith('-')) {
    return parseGlobalOptions(args);
  }
  const command = args[0]!;
  if (command === 'notes' && args[1] === 'add') {
    const parsed = parseOptionTokens(
      args.slice(2),
      new Set(['--dry-run', '--confirm']),
      NOTE_ADD_VALUES,
    );
    if ('exitCode' in parsed) return parsed;
    if (parsed.positionals.length) return failure('Unexpected arguments');
    const normalized = noteAddArguments(parsed.values.get('--lead'), parsed.values.get('--text'));
    if ('error' in normalized) return failure(normalized.error);
    return {
      kind: 'call',
      operationId: noteAddOperationId,
      input: { kind: 'none' },
      arguments: normalized.arguments,
      dryRun: parsed.flags.has('--dry-run'),
      confirmationProvided: parsed.flags.has('--confirm'),
      human: false,
    };
  }
  const routes = RESOURCE_ROUTES[command];
  if (routes !== undefined) {
    const action = args[1];
    if (action === undefined) return failure(`${command} command is required`);
    const operation = findPublicDescriptor(command, action)?.target;
    if (operation === undefined)
      return unknownPath(`${command} command`, action, Object.keys(routes));
    if (
      command === 'leads' &&
      (action === 'show' ||
        action === 'contacts' ||
        action === 'tasks' ||
        action === 'notes' ||
        action === 'timeline')
    ) {
      const parsed = parseOptionTokens(args.slice(2), new Set(), new Set());
      if ('exitCode' in parsed) return parsed;
      const raw = requireOnePositional(parsed, 'Lead ID');
      if (typeof raw !== 'string') return raw;
      const id = positiveId(raw);
      if (id === undefined) return failure('Lead ID must be a positive safe integer');
      return { kind: 'lead-summary', action, id };
    }
    if (command === 'tasks' && action === 'complete') {
      const parsed = parseOptionTokens(
        args.slice(2),
        new Set(['--dry-run', '--confirm']),
        new Set(['--result']),
      );
      if ('exitCode' in parsed) return parsed;
      const id = requireOnePositional(parsed, 'Task ID');
      if (typeof id !== 'string') return id;
      const parsedId = positiveId(id);
      if (parsedId === undefined) return failure('Task ID must be a positive safe integer');
      const text = parsed.values.get('--result');
      if (text === undefined) return failure('--result is required');
      return {
        kind: 'call',
        operationId: operation,
        input: { kind: 'none' },
        arguments: { id: parsedId, body: { is_completed: true, result: { text } } },
        dryRun: parsed.flags.has('--dry-run'),
        confirmationProvided: parsed.flags.has('--confirm'),
        human: false,
      };
    }
    if (command === 'leads' && (action === 'move' || action === 'assign')) {
      const option = action === 'move' ? '--status' : '--user';
      const parsed = parseOptionTokens(
        args.slice(2),
        new Set(['--preview', '--dry-run', '--confirm']),
        new Set([option]),
      );
      if ('exitCode' in parsed) return parsed;
      const id = requireOnePositional(parsed, 'Lead ID');
      if (typeof id !== 'string') return id;
      const change = leadChangeArguments(action, id, parsed.values.get(option));
      if (change === undefined)
        return failure('Lead and target IDs must be positive safe integers');
      if (
        parsed.flags.has('--preview') &&
        (parsed.flags.has('--dry-run') || parsed.flags.has('--confirm'))
      )
        return failure('Preview cannot be combined with --dry-run or --confirm');
      if (parsed.flags.has('--preview'))
        return {
          kind: 'lead-preview',
          id: change.arguments.id,
          field: change.field,
          proposed: change.arguments.body[change.field],
        };
      return {
        kind: 'call',
        operationId: operation,
        input: { kind: 'none' },
        arguments: change.arguments,
        dryRun: parsed.flags.has('--dry-run'),
        confirmationProvided: parsed.flags.has('--confirm'),
        human: false,
      };
    }
    return parseCall(args.slice(2), registry, operation, action === 'search');
  }
  if (command === 'status' || command === 'version') {
    if (args.length !== 1) return failure(`Unexpected arguments: ${args.slice(1).join(' ')}`);
    return { kind: command };
  }
  if (command === 'completion') {
    if (args.length !== 2 || !COMPLETION_SHELLS.includes(args[1] as CompletionShell))
      return failure('Usage: amocli completion <bash|zsh|fish>');
    return { kind: 'completion', shell: args[1] as CompletionShell };
  }
  if (command === 'ops') return parseOps(args[1], args.slice(2));
  if (command === 'call') return parseCall(args.slice(1), registry);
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
    return unknownPath('operations command', subcommand, ['list', 'search', 'describe', 'schema']);
  }
  if (args.some((arg) => GLOBAL_OPTIONS.has(arg))) return parseGlobalOptions(args);
  return unknownPath(
    'command',
    command,
    discoveryCommands(hasCompleteRouteCoverage(registry)).map(({ name }) => name),
  );
}

function editDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 0; i < a.length; i += 1) {
    const next = [i + 1];
    for (let j = 0; j < b.length; j += 1) {
      next.push(
        Math.min(next[j]! + 1, previous[j + 1]! + 1, previous[j]! + (a[i] === b[j] ? 0 : 1)),
      );
    }
    previous = next;
  }
  return previous[b.length]!;
}

function unknownPath(label: string, value: string, candidates: readonly string[]): CliResult {
  value = value.slice(0, 128);
  const ranked = candidates
    .map((candidate) => ({ candidate, distance: editDistance(value, candidate) }))
    .sort((a, b) => a.distance - b.distance);
  const best = ranked[0];
  const suggestion =
    best !== undefined && best.distance <= 2 && best.distance < (ranked[1]?.distance ?? Infinity)
      ? ` Did you mean ${best.candidate}?`
      : '';
  return failure(`Unknown ${label}: ${value}.${suggestion}`, {
    code: 'UNKNOWN_COMMAND',
    message: `Unknown ${label}.`,
    ...(suggestion ? { suggestion: best!.candidate } : {}),
  });
}

function contextHelp(path: readonly string[], registry: Registry): CliResult {
  if (path.some((part) => part.length > 2048) || path.length > 16)
    return failure('Help path exceeds the safe size limit');
  const [command, subcommand, operationId, ...extra] = path;
  if (command && subcommand && PUBLIC_COMMANDS.find((item) => item.name === command)?.children) {
    const descriptor = findPublicDescriptor(command, subcommand);
    if (
      descriptor &&
      (descriptor.target || command === 'notes') &&
      operationId === undefined &&
      extra.length === 0
    )
      return {
        exitCode: 0,
        stdout: renderResourceHelp([command, subcommand], descriptor, registry),
      };
  }
  if (command === 'ops') {
    if (subcommand === undefined)
      return { exitCode: 0, stdout: 'Usage: amocli ops <list|search>\n' };
    if (!['list', 'search'].includes(subcommand))
      return unknownPath('ops command', subcommand, ['list', 'search']);
    if (operationId !== undefined) return failure('Unexpected arguments');
    return {
      exitCode: 0,
      stdout: `Usage: amocli ops ${subcommand}${subcommand === 'search' ? ' <query>' : ''} [--query <query>] [--family <family>] [--dispatchable] [--page <n>]\nPages contain 50 operations.\n`,
    };
  }
  if (command === 'notes' && (subcommand === undefined || subcommand === 'add')) {
    if (subcommand === undefined)
      return {
        exitCode: 0,
        stdout: `Usage: amocli notes <${Object.keys(RESOURCE_ROUTES['notes'] ?? {}).join('|')}>\n${(PUBLIC_COMMANDS.find((item) => item.name === 'notes')?.children ?? []).map((item) => `  ${item.name}  ${item.summary}`).join('\n')}\n`,
      };
    if (subcommand !== 'add') return unknownPath('notes command', subcommand, ['add']);
    if (operationId !== undefined) return failure('Unexpected arguments');
    return {
      exitCode: 0,
      stdout:
        'Usage: amocli notes add --lead <id> --text <text> [--dry-run] [--confirm]\nExample: amocli notes add --lead 123 --text "Conversation" --confirm\nCreates a common note on the lead using the parent-scoped note creation operation. Text may contain Unicode and newlines. --dry-run validates without dispatch; writes require explicit --confirm, enforced by the executor.\n',
    };
  }
  const routes = command === undefined ? undefined : RESOURCE_ROUTES[command];
  if (routes !== undefined) {
    if (subcommand === undefined)
      return {
        exitCode: 0,
        stdout: `Usage: amocli ${command} <${Object.keys(routes).join('|')}>\n${(PUBLIC_COMMANDS.find((item) => item.name === command)?.children ?? []).map((item) => `  ${item.name}  ${item.summary}`).join('\n')}\n`,
      };
    const operation = routes[subcommand];
    if (operation === undefined)
      return unknownPath(`${command} command`, subcommand, Object.keys(routes));
    if (extra.length > 0) return failure(`Unexpected arguments: ${extra.join(' ')}`);
    if (
      command === 'leads' &&
      ['show', 'contacts', 'tasks', 'notes', 'timeline'].includes(subcommand)
    )
      return {
        exitCode: 0,
        stdout: `Usage: amocli leads ${subcommand} <id>\nReads the lead once; contacts are embedded. Tasks, notes and events each use at most one page of 32 records scoped to the lead. Timeline combines notes and events ordered by created_at descending, with deterministic source and ID ties; missing timestamps last. A full page may be incomplete. Failed sections are reported separately.\n`,
      };
    if (command === 'tasks' && subcommand === 'complete')
      return {
        exitCode: 0,
        stdout:
          'Usage: amocli tasks complete <id> --result <text> [--dry-run] [--confirm]\nCompletes the selected task with the required result text. --dry-run validates without dispatch; writes require explicit --confirm, enforced by the executor.\n',
      };
    if (command === 'leads' && (subcommand === 'move' || subcommand === 'assign'))
      return {
        exitCode: 0,
        stdout: `Usage: amocli leads ${subcommand} <id> ${subcommand === 'move' ? '--status' : '--user'} <id> [--preview | --dry-run | --confirm]\n--preview reads the lead without writing; a later concurrent change may invalidate the comparison. --dry-run validates offline. Writes require --confirm.\n`,
      };
    return operationHelp(`${command} ${subcommand}`, operation, registry);
  }
  if (command === 'completion' && path.length === 1)
    return {
      exitCode: 0,
      stdout:
        'Usage: amocli completion <bash|zsh|fish>\nLoad: source <(amocli completion bash) or source <(amocli completion zsh); fish: amocli completion fish | source\n',
    };
  if ((command === 'status' || command === 'version') && path.length === 1)
    return { exitCode: 0, stdout: `Usage: amocli ${command}\n` };
  if (command === 'operations') {
    if (subcommand === undefined)
      return {
        exitCode: 0,
        stdout: `Usage: amocli operations <list|search|describe|schema>\nExample: amocli operations search leads\n`,
      };
    if (!['list', 'search', 'describe', 'schema'].includes(subcommand))
      return unknownPath('operations command', subcommand, [
        'list',
        'search',
        'describe',
        'schema',
      ]);
    if ((subcommand === 'list' || subcommand === 'search') && operationId !== undefined)
      return failure(`Unexpected arguments: ${path.slice(2).join(' ')}`);
    if (extra.length > 0) return failure(`Unexpected arguments: ${extra.join(' ')}`);
    if (subcommand === 'list')
      return {
        exitCode: 0,
        stdout: 'Usage: amocli operations list\nExample: amocli operations list\n',
      };
    if (subcommand === 'search')
      return {
        exitCode: 0,
        stdout:
          'Usage: amocli operations search <query>\n       amocli operations search --query <query>\nExample: amocli operations search leads\n',
      };
    return operationHelp(`operations ${subcommand}`, operationId, registry);
  }
  if (command === 'call' || command === 'schema') {
    if (operationId !== undefined)
      return failure(`Unexpected arguments: ${path.slice(2).join(' ')}`);
    return operationHelp(command, subcommand, registry);
  }
  return unknownPath(
    'command',
    command ?? '',
    discoveryCommands(hasCompleteRouteCoverage(registry)).map(({ name }) => name),
  );
}

function operationHelp(command: string, id: string | undefined, registry: Registry): CliResult {
  let details = '';
  let write = false;
  let update = false;
  let people = false;
  if (id !== undefined) {
    const operation = operationValidation(
      { kind: 'operations-describe', operationId: id },
      registry,
    );
    if ('exitCode' in operation) return operation;
    const schema = operation.request.inputSchema;
    const schemaProperties = inputProperties(registry, id);
    const canPaginate =
      Object.hasOwn(schemaProperties, 'page') &&
      safePageSize(schemaProperties['limit']) !== undefined;
    const required =
      typeof schema === 'object' && Array.isArray(schema.required) && schema.required.length > 0
        ? schema.required
            .slice(0, 64)
            .map((name) => (typeof name === 'string' ? name.slice(0, 128) : ''))
            .join(', ')
        : 'none';
    const alias = COMMAND_ALIASES.find(([, target]) => target === operation.metadata.id)?.[0];
    people = PEOPLE_RESOURCES.some((resource) => alias?.startsWith(`${resource}.`));
    write =
      alias !== undefined &&
      /^(leads|contacts|companies)\.(create|create-complex|update|update-batch)$/.test(alias);
    update = alias !== undefined && /^(leads|contacts|companies)\.update$/.test(alias);
    const properties =
      alias !== undefined &&
      /^(leads|contacts|companies)\.get$/.test(alias) &&
      typeof schema === 'object' &&
      schema !== null &&
      typeof schema.properties === 'object' &&
      schema.properties !== null
        ? Object.keys(schema.properties).filter((name) => GET_VALUES.has(`--${name}`))
        : [];
    const legacy = command === 'call' || command === 'schema' || command.startsWith('operations ');
    details = `\n${legacy ? `Operation: ${operation.metadata.id.slice(0, 1024)}\n` : ''}${alias ? `Short name: ${alias.slice(0, 128)}\n` : ''}${(operation.metadata.title ?? '').slice(0, 1024)}\nRequired ${legacy ? 'executor ' : ''}inputs: ${required.slice(0, 2048)}\n${properties
      .map((name) => `  --${name}`)
      .join('\n')
      .slice(0, 2048)}\n`;
    if (alias === 'leads.list')
      details += `Options: ${schemaOptionHelp(registry, alias, ['--query', '--page', '--limit', '--with', '--filter', '--order'])}${Object.hasOwn(schemaProperties, 'filter') ? ', --pipeline <id>, --status <id>, --responsible <id>' : ''}${canPaginate ? ', --all, --max-items <positive integer>' : ''}.\n${canPaginate ? `--all uses at most ${PAGE_BUDGET} pages; cannot combine with --page, complete input or --dry-run. --max-items requires --all.\n` : ''}${Object.hasOwn(schemaProperties, 'filter') ? '--status requires --pipeline. Filters may require account access.\n' : ''}`;
    if (alias === 'tasks.list')
      details += `Options: ${schemaOptionHelp(registry, alias, ['--page', '--limit', '--filter', '--order'])}. Filter fields: id, responsible_user_id, is_completed, task_type, entity_type and entity_id (entity fields must be paired). Order: complete_till asc or desc.\n`;
    if (alias?.startsWith('tasks.') && (command.startsWith('tasks ') || command === 'call')) {
      const taskWrite = ['tasks.create', 'tasks.update', 'tasks.update-batch'].includes(alias);
      const taskId = alias === 'tasks.get' || alias === 'tasks.update';
      return {
        exitCode: 0,
        stdout: `Usage: amocli ${command}${command === 'call' ? ` ${alias}` : taskId ? ' <id>' : ''} [options]\n${details}${taskId && command === 'call' ? 'Selector: --id <positive safe integer>\n' : ''}${taskWrite ? `Use --body <JSON ${alias === 'tasks.update' ? 'object' : 'array'}>; ${alias === 'tasks.create' ? 'each task requires text and complete_till' : alias === 'tasks.update-batch' ? 'each task requires id' : 'provide fields to update'}.\n` : ''}Input sources: --input <file>, --input -, or --stdin (complete executor arguments); do not combine with argument flags.\nOptions: --dry-run, --confirm, --human, --json, --no-color${taskWrite ? '' : ', --table, --plain, --fields <names>'}\nWrites require explicit --confirm, enforced by the executor.\n`,
      };
    }
    if (people && alias?.endsWith('.list'))
      details += `Options: ${schemaOptionHelp(registry, alias, ['--query', '--page', '--limit', '--with', '--filter', '--order'])}${canPaginate ? ', --all, --max-items <positive integer>' : ''}.\n${canPaginate ? `--all uses at most ${PAGE_BUDGET} pages; cannot combine with --page, complete input or --dry-run. --max-items requires --all.\n` : ''}`;
  }
  const call = command === 'call';
  const resource = ['leads', ...PEOPLE_RESOURCES].some((name) => command.startsWith(`${name} `));
  const usage = resource
    ? update || command.endsWith(' get')
      ? '<id> [options]'
      : command.endsWith(' search')
        ? '<query> [options]'
        : '[options]'
    : `<operation-id>${call ? ' [options]' : ''}`;
  const example = resource
    ? write
      ? update
        ? '123 --name "Example" --confirm'
        : '--body \'[{"name":"Example"}]\' --confirm'
      : command.endsWith(' get')
        ? '123 --with contacts'
        : command.endsWith(' search')
          ? 'example --limit 25'
          : '--limit 25'
    : `'<operation-id>'${call ? ' --input args.json' : ''}`;
  const directorySelectors = id === undefined ? undefined : DIRECTORY_SELECTORS[id];
  if (
    id !== undefined &&
    directorySelectors !== undefined &&
    command !== 'call' &&
    command !== 'schema' &&
    !command.startsWith('operations ')
  ) {
    const selectors = directorySelectors.map((name) => `<${name}>`).join(' ');
    const flags = directorySelectors.map((name) => `--${name.replaceAll('_', '-')}`).join(', ');
    const queryFlags = schemaOptionHelp(registry, id, ['--with', '--limit', '--page']);
    return {
      exitCode: 0,
      stdout: `Usage: amocli ${command}${selectors ? ` ${selectors}` : ''} [options]\n${details}${flags ? `Selectors: ${flags}\n` : ''}${queryFlags ? `Query options: ${queryFlags}\n` : ''}${id.startsWith('fields.') ? `Supported entities: ${customFieldEntityTypes.join(', ')}\n` : ''}Input sources: --input <file>, --input -, or --stdin (JSON executor arguments).\nOptions: --dry-run, --confirm, --human, --json, --no-color${id === 'account.get' ? '' : ', --table, --plain, --fields <names>'}\nWrites and other protected operations require explicit --confirm.\n`,
    };
  }
  return {
    exitCode: 0,
    stdout: `Usage: amocli ${command} ${usage}\nExample: amocli ${command} ${example}\n${details}${write ? `Write options: --body <json>${update ? ', --id <id>' : ''}${id?.endsWith('.update-batch') ? '' : people ? ', --name <text>' : ', --name <text>, --price <integer>'}\n` : ''}${call || resource ? `\nInput sources: --input <file>, --input -, or --stdin (JSON executor arguments). Complete sources cannot be combined with argument flags. --body cannot be combined with --name${people ? '' : ' or --price'}.\nOptions: --dry-run, --confirm, --human, --json, --table, --plain, --fields <names>, --no-color\nWrites and other protected operations require explicit --confirm; confirmation is enforced by the executor.\n` : ''}`,
  };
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
    if (command.kind === 'ops') {
      return {
        exitCode: CLI_EXIT_CODES.SUCCESS,
        stdout: boundedJson(compactDiscovery(operationsIn(registry), command)),
      };
    }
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
      if (command.view === 'required')
        return {
          exitCode: CLI_EXIT_CODES.SUCCESS,
          stdout: boundedJson(requiredInputs(operation.request.inputSchema)),
        };
      if (command.view === 'input-only')
        return {
          exitCode: CLI_EXIT_CODES.SUCCESS,
          stdout: boundedJson(operation.request.inputSchema),
        };
      if (command.view === 'example') {
        const example = exampleFor(operation);
        if (example === undefined)
          return failure(
            'No validated example is available: no reviewed fixture or schema-valid simple read example exists',
          );
        return { exitCode: CLI_EXIT_CODES.SUCCESS, stdout: boundedJson(example) };
      }
      return {
        exitCode: CLI_EXIT_CODES.SUCCESS,
        stdout: boundedJson({
          version: 1,
          command: 'operations.describe',
          operation: describeOperation(operation),
        }),
      };
    }
    return { exitCode: CLI_EXIT_CODES.SUCCESS, stdout: visibleHelp(registry) };
  } catch (error) {
    if (error instanceof CliOutputLimitError) return outputLimitFailure();
    return internalFailure();
  }
}

function operationValidation(
  command: Extract<ParsedCommand, { readonly kind: 'call' | 'operations-describe' }>,
  registry: Registry,
): CliResult | RegistryOperation {
  const id = resolveCommandName(command.operationId);
  if (!OperationIdSchema.safeParse(id).success) {
    return failure(`Invalid operation ID: ${command.operationId}`);
  }
  const operation = lookupOperation(registry, id);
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
): Promise<{ executor: SharedOperationExecutor; account?: ExecutorAccount }> {
  ensureNotAborted(signal);
  if (options.executor !== undefined)
    return { executor: options.executor, ...(options.account ? { account: options.account } : {}) };
  try {
    if (options.runtimeFactory !== undefined) {
      const runtime = await options.runtimeFactory({ registry, signal });
      if (isSharedOperationExecutor(runtime))
        return { executor: runtime, ...(options.account ? { account: options.account } : {}) };
      if (
        typeof runtime === 'object' &&
        runtime !== null &&
        'executor' in runtime &&
        isSharedOperationExecutor(runtime.executor)
      ) {
        return {
          executor: runtime.executor,
          ...(runtime.account
            ? { account: runtime.account }
            : options.account
              ? { account: options.account }
              : {}),
        };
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
    return { executor, account };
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
  if (!human) {
    try {
      return boundedJson(safe);
    } catch (error) {
      if (
        !(error instanceof CliOutputLimitError) ||
        safe.operationId !== '["amocrm","crm","GET","/api/v4/leads/pipelines"]'
      )
        throw error;
      for (const compact of compactPipelineList(safe)) {
        try {
          return boundedJson(compact);
        } catch (compactError) {
          if (!(compactError instanceof CliOutputLimitError)) throw compactError;
        }
      }
      throw error;
    }
  }
  return boundedText(`${safe.operationId}: ${safe.outcome}\n${boundedJson(safe)}`);
}

async function runLeadPreview(
  command: Extract<ParsedCommand, { readonly kind: 'lead-preview' }>,
  options: CliOptions,
  registry: Registry,
): Promise<CliResult> {
  const field = command.field;
  const read = await runCall(
    {
      kind: 'call',
      operationId: 'leads.get',
      input: { kind: 'none' },
      arguments: { id: command.id },
      dryRun: false,
      confirmationProvided: false,
      human: false,
    },
    options,
    registry,
    { mode: 'json' },
  );
  if (read.exitCode !== CLI_EXIT_CODES.SUCCESS || read.stdout === undefined) return read;
  try {
    const envelope = JSON.parse(read.stdout) as { value?: unknown };
    const value = envelope.value;
    if (
      typeof value !== 'object' ||
      value === null ||
      Array.isArray(value) ||
      !Object.hasOwn(value, field) ||
      (value as Record<string, unknown>)['id'] !== command.id ||
      typeof (value as Record<string, unknown>)[field] !== 'number' ||
      !Number.isSafeInteger((value as Record<string, unknown>)[field]) ||
      ((value as Record<string, number>)[field] ?? 0) <= 0
    )
      return {
        exitCode: CLI_EXIT_CODES.OPERATION_FAILED,
        stderr: 'Lead read did not return the requested field.\n',
      };
    return {
      exitCode: CLI_EXIT_CODES.SUCCESS,
      stdout: boundedJson({
        field,
        id: command.id,
        old: (value as Record<string, unknown>)[field],
        proposed: command.proposed,
      }),
    };
  } catch (error) {
    return error instanceof CliOutputLimitError ? outputLimitFailure() : internalFailure();
  }
}

async function runCall(
  command: Extract<ParsedCommand, { readonly kind: 'call' }>,
  options: CliOptions,
  registry: Registry,
  output: OutputOptions,
): Promise<CliResult> {
  const operation = operationValidation(command, registry);
  if ('exitCode' in operation) return operation;
  const alias = COMMAND_ALIASES.find(([, id]) => id === operation.metadata.id)?.[0];
  const projection = alias?.match(
    /^(leads|contacts|companies|tasks|users|pipelines|statuses|fields)\.(list|get)$/,
  );
  if ((output.fields || output.mode !== 'json') && !projection)
    return failure('Output projection is not supported for this operation');
  const collection =
    projection?.[2] === 'list'
      ? projection[1] === 'fields'
        ? 'custom_fields'
        : projection[1]
      : undefined;
  let control: CliSignalControl | undefined;
  let abortWait: AbortWait | undefined;
  let executorOutcomeWon = false;
  try {
    control = createSignalControl(options);
    const signal = control.signal;
    ensureNotAborted(signal);
    const input = command.arguments ?? (await readInput(command.input, options, signal));
    if (
      command.search &&
      (input === null ||
        typeof input !== 'object' ||
        Array.isArray(input) ||
        typeof (input as Record<string, unknown>)['query'] !== 'string' ||
        !(input as Record<string, string>)['query']?.trim())
    )
      return failure('Search query is required');
    ensureNotAborted(signal);
    const runtime = await createExecutor(options, registry, signal);
    const executor = runtime.executor;
    const request = {
      operationId: operation.metadata.id,
      arguments: input,
      dryRun: command.dryRun,
      ...(command.confirmationProvided ? { confirmationProvided: true } : {}),
      ...(options.signal === undefined && options.deadline === undefined ? {} : { signal }),
      ...(control.deadline === undefined ? {} : { deadline: control.deadline }),
    };
    abortWait = waitForAbort(signal, control);
    const executorOutcome =
      command.pagination === undefined
        ? observeExecutor(executor, request, signal)
        : collectPages(
            operation.metadata.id,
            command.pagination.collection,
            command.pagination.maxItems,
            async (page) => {
              const args: Record<string, unknown> = { ...(input as Record<string, unknown>), page };
              const limitSchema = inputProperties(registry, command.operationId)['limit'];
              const pageSize = safePageSize(
                limitSchema,
                typeof args['limit'] === 'number' ? args['limit'] : 32,
              );
              if (pageSize === undefined)
                throw new CliUsageError('No supported page size is safe for --all');
              args['limit'] = pageSize;
              const outcome = await observeExecutor(
                executor,
                { ...request, arguments: args },
                signal,
              );
              if (outcome.kind !== 'result')
                throw outcome.kind === 'error' ? outcome.error : new CliCancellationError();
              const result = ResultEnvelopeSchema.parse(outcome.result);
              if (result.operationId !== operation.metadata.id)
                throw new Error('executor returned a mismatched operation ID');
              return redactResult(result);
            },
            (result) => {
              boundedJson(result);
            },
            runtime.account === undefined
              ? undefined
              : ('config' in runtime.account
                  ? runtime.account.config
                  : runtime.account
                ).origins.find((origin) => origin.credentialAudience === 'crm-service')?.baseUrl,
          ).then(
            (result): ExecutorRaceOutcome => ({ kind: 'result', result }),
            (error: unknown): ExecutorRaceOutcome => ({ kind: 'error', error }),
          );
    const outcome = await Promise.race([executorOutcome, abortWait.promise]);
    if (outcome.kind === 'abort')
      return cancellationResult(operation.metadata.id, outcome.abortKind);
    executorOutcomeWon = true;
    if (outcome.kind === 'error') throw outcome.error;
    const parsed = ResultEnvelopeSchema.parse(outcome.result);
    if (parsed.operationId !== operation.metadata.id) {
      throw new Error('executor returned a mismatched operation ID');
    }
    const safe = command.pagination === undefined ? redactResult(parsed) : parsed;
    const stdout =
      output.fields || output.mode !== 'json'
        ? boundedText(formatOutput(safe, output, collection))
        : command.pagination === undefined
          ? callResultOutput(parsed, command.human)
          : boundedJson(safe);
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

async function runLeadSummary(
  command: Extract<ParsedCommand, { kind: 'lead-summary' }>,
  options: CliOptions,
  registry: Registry,
): Promise<CliResult> {
  const read = (operationId: string, args: Record<string, unknown>) =>
    runCall(
      {
        kind: 'call',
        operationId,
        input: { kind: 'none' },
        arguments: args,
        dryRun: false,
        confirmationProvided: false,
        human: false,
      },
      options,
      registry,
      { mode: 'json' },
    );
  const primary = await read('leads.get', {
    id: command.id,
    ...(command.action === 'show' || command.action === 'contacts' ? { with: 'contacts' } : {}),
  });
  if (primary.exitCode !== CLI_EXIT_CODES.SUCCESS || primary.stdout === undefined) return primary;
  try {
    const lead = JSON.parse(primary.stdout) as { value?: unknown };
    if (!responseRecord(lead.value) || lead.value['id'] !== command.id)
      return { exitCode: CLI_EXIT_CODES.OPERATION_FAILED, stderr: 'Lead read returned no lead.\n' };
    const sections: Record<string, unknown> = {};
    if (command.action === 'show' || command.action === 'contacts') {
      const embedded = lead.value['_embedded'];
      const contacts = responseRecord(embedded) ? embedded['contacts'] : undefined;
      sections['contacts'] =
        Array.isArray(contacts) &&
        (!Object.hasOwn(lead.value, '_links') || responseRecord(lead.value['_links'])) &&
        contacts.every(
          (contact) =>
            responseRecord(contact) &&
            Number.isSafeInteger(contact['id']) &&
            (contact['id'] as number) > 0,
        )
          ? {
              outcome: 'success',
              value: contacts,
              incomplete: contacts.length >= 32,
            }
          : { outcome: 'error', message: 'Invalid contacts section' };
    }
    let taskFailed = false;
    if (command.action === 'show' || command.action === 'tasks') {
      const tasks = await read('tasks.list', {
        filter: { entity_type: 'leads', entity_id: command.id },
        page: 1,
        limit: 32,
      });
      if (tasks.exitCode === CLI_EXIT_CODES.CANCELLED || tasks.exitCode === CLI_EXIT_CODES.TIMEOUT)
        return tasks;
      if (tasks.exitCode !== 0 || !tasks.stdout) {
        taskFailed = true;
        sections['tasks'] = {
          outcome: 'error',
          ...(tasks.stdout
            ? { result: JSON.parse(tasks.stdout) as unknown }
            : { message: 'Task read failed' }),
        };
      } else {
        const result = JSON.parse(tasks.stdout) as { value?: unknown };
        const collection = relatedCollection(result.value, 'tasks');
        if (
          !collection ||
          collection.items.some(
            (item) =>
              (item['entity_id'] !== undefined &&
                (!Number.isSafeInteger(item['entity_id']) || (item['entity_id'] as number) < 1)) ||
              (item['entity_type'] !== undefined && typeof item['entity_type'] !== 'string'),
          )
        ) {
          taskFailed = true;
          sections['tasks'] = { outcome: 'error', message: 'Invalid task section' };
        } else {
          sections['tasks'] = {
            outcome: 'success',
            value: collection.items,
            incomplete: collection.incomplete,
          };
        }
      }
    }
    for (const source of command.action === 'timeline'
      ? ['notes', 'events']
      : command.action === 'notes' || command.action === 'show'
        ? ['notes']
        : []) {
      const isNotes = source === 'notes';
      const operationId = isNotes
        ? '["amocrm","crm","GET","/api/v4/{entity_type}/{entity_id}/notes"]'
        : '["amocrm","crm","GET","/api/v4/events"]';
      const args = isNotes
        ? { entity_type: 'leads', entity_id: command.id, page: 1, limit: 32 }
        : { filter: { entity: 'lead', entity_id: command.id }, page: 1, limit: 32 };
      const response = await read(operationId, args);
      if (
        response.exitCode === CLI_EXIT_CODES.CANCELLED ||
        response.exitCode === CLI_EXIT_CODES.TIMEOUT
      )
        return response;
      if (response.exitCode !== 0 || !response.stdout) {
        sections[source] = {
          outcome: 'error',
          ...(response.stdout
            ? { result: JSON.parse(response.stdout) as unknown }
            : { message: `${source} read failed` }),
        };
        continue;
      }
      const result = JSON.parse(response.stdout) as { value?: unknown };
      const collection = relatedCollection(result.value, source);
      if (
        !collection ||
        collection.items.some(
          (item) =>
            (item['entity_id'] !== undefined &&
              (!Number.isSafeInteger(item['entity_id']) || (item['entity_id'] as number) < 1)) ||
            (!isNotes &&
              (item['entity_id'] === undefined || typeof item['entity_type'] !== 'string')) ||
            (item['created_at'] !== undefined &&
              (typeof item['created_at'] !== 'number' || !Number.isFinite(item['created_at']))) ||
            (item['id'] !== undefined &&
              typeof item['id'] !== 'number' &&
              typeof item['id'] !== 'string'),
        )
      ) {
        sections[source] = { outcome: 'error', message: `Invalid ${source} section` };
        continue;
      }
      const records = collection.items;
      const scoped = records.filter((record) =>
        isNotes
          ? record['entity_id'] === undefined || record['entity_id'] === command.id
          : record['entity_id'] === command.id && record['entity_type'] === 'lead',
      );
      sections[source] = {
        outcome: 'success',
        value: scoped,
        incomplete: collection.incomplete,
      };
    }
    if (command.action === 'timeline') {
      const timeline = ['notes', 'events'].flatMap((source) => {
        const section = sections[source] as { outcome: string; value?: Record<string, unknown>[] };
        return section.outcome === 'success'
          ? (section.value ?? []).map((value) => ({ source, value }))
          : [];
      });
      timeline.sort((a, b) => {
        const time = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : -Infinity);
        const id = (v: unknown) =>
          typeof v === 'string' || typeof v === 'number' ? String(v) : '';
        return (
          time(b.value['created_at']) - time(a.value['created_at']) ||
          a.source.localeCompare(b.source) ||
          id(a.value['id']).localeCompare(id(b.value['id']), 'en', {
            numeric: true,
          })
        );
      });
      sections['timeline'] = {
        outcome: 'success',
        value: timeline,
        incomplete: ['notes', 'events'].some((source) => {
          const section = sections[source] as { outcome: string; incomplete?: boolean };
          return section.outcome !== 'success' || section.incomplete === true;
        }),
      };
    }
    const failed =
      taskFailed ||
      Object.values(sections).some(
        (section) => (section as { outcome?: string }).outcome === 'error',
      );
    return {
      exitCode: failed ? CLI_EXIT_CODES.OPERATION_FAILED : CLI_EXIT_CODES.SUCCESS,
      stdout: boundedJson({ outcome: failed ? 'partial' : 'success', lead: lead.value, sections }),
    };
  } catch (error) {
    return error instanceof CliOutputLimitError ? outputLimitFailure() : internalFailure();
  }
}

function runOffline(command: ParsedCommand | CliResult, registry: Registry): CliResult {
  if ('exitCode' in command) return command;
  if (command.kind === 'context-help') return contextHelp(command.path, registry);
  if (command.kind === 'lead-summary' || command.kind === 'lead-preview')
    return configurationFailure();
  if (command.kind === 'call') {
    const operation = operationValidation(command, registry);
    return 'exitCode' in operation ? operation : configurationFailure();
  }
  if (command.kind === 'operations-describe') {
    const operation = operationValidation(command, registry);
    if ('exitCode' in operation) return operation;
  }
  if (command.kind === 'help')
    return {
      exitCode: CLI_EXIT_CODES.SUCCESS,
      stdout: visibleHelp(registry),
    };
  if (command.kind === 'version')
    return { exitCode: CLI_EXIT_CODES.SUCCESS, stdout: `${formatVersion()}\n` };
  if (command.kind === 'status')
    return { exitCode: CLI_EXIT_CODES.SUCCESS, stdout: `${formatStatus()}\n` };
  if (command.kind === 'completion')
    return {
      exitCode: CLI_EXIT_CODES.SUCCESS,
      stdout: generateCompletion(command.shell, registry),
    };
  return discoveryResult(command, registry);
}

function jsonResult(result: CliResult, json: boolean): CliResult {
  if (!json || result.exitCode !== CLI_EXIT_CODES.USAGE) return result;
  const diagnostic = diagnostics.get(result) ?? {
    code: 'INVALID_INPUT',
    message: 'Invalid command input.',
  };
  return { exitCode: CLI_EXIT_CODES.USAGE, stderr: `${JSON.stringify(diagnostic)}\n` };
}

function jsonHelp(args: readonly string[], registry: Registry): CliResult | undefined {
  if (!args.includes('--json') || !args.some((arg) => arg === '--help' || arg === '-h'))
    return undefined;
  const parsed = jsonArguments(args);
  if (parsed.error) return jsonResult(parsed.error, true);
  const command = parseCommand(parsed.args, registry);
  if ('exitCode' in command) return jsonResult(command, true);
  if (command.kind !== 'help' && command.kind !== 'context-help') return undefined;
  const path = command.kind === 'help' ? [] : command.path;
  if (
    (['call', 'schema'].includes(path[0] ?? '') && path.length > 1) ||
    (path[0] === 'operations' && ['describe', 'schema'].includes(path[1] ?? '') && path.length > 2)
  )
    return undefined;
  if (path.some((part) => part.length > 2048) || path.length > 16)
    return jsonResult(failure('Help path exceeds the safe size limit'), true);
  let candidates = path.length
    ? PUBLIC_COMMANDS
    : discoveryCommands(hasCompleteRouteCoverage(registry));
  let descriptor: (typeof PUBLIC_COMMANDS)[number] | undefined;
  for (const [index, token] of path.entries()) {
    descriptor = candidates.find((item) => item.name === token);
    if (!descriptor)
      return jsonResult(
        unknownPath(
          'command',
          token,
          (index === 0 ? discoveryCommands(hasCompleteRouteCoverage(registry)) : candidates).map(
            (item) => item.name,
          ),
        ),
        true,
      );
    candidates = descriptor.children ?? [];
  }
  const kind = descriptor?.kind ?? 'root';
  const document = {
    version: 1,
    path,
    summary: descriptor?.summary ?? 'Discover amoCRM commands',
    kind,
    ...(kind === 'root' || kind === 'group'
      ? { commands: candidates.map(({ name, summary }) => ({ name, summary })) }
      : publicLeafHelp(path, descriptor!, registry)),
  };
  return { exitCode: 0, stdout: boundedJson(document) };
}

function jsonArguments(args: readonly string[]): {
  args: readonly string[];
  json: boolean;
  output: OutputOptions;
  error?: CliResult;
} {
  const filtered: string[] = [];
  let json = false;
  let mode: OutputOptions['mode'] = 'json';
  let modes = 0;
  let fields: string[] | undefined;
  let error: CliResult | undefined;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]!;
    if (arg === '--json' || arg === '--table' || arg === '--plain') {
      if (arg === '--json') json = true;
      mode = arg.slice(2) as OutputOptions['mode'];
      if (++modes > 1) error = failure('Output modes cannot be combined');
      continue;
    }
    if (arg === '--no-color') continue;
    if (arg === '--fields' || arg.startsWith('--fields=')) {
      const raw = arg === '--fields' ? args[++index] : arg.slice('--fields='.length);
      if (fields || !raw || raw.startsWith('-')) error = failure('Invalid or duplicate --fields');
      else {
        fields = raw.split(',').map((field) => field.trim());
        if (
          fields.some((field) => !/^[A-Za-z_][A-Za-z0-9_]*$/.test(field)) ||
          new Set(fields).size !== fields.length
        )
          error = failure('Invalid --fields');
      }
      continue;
    }
    filtered.push(arg);
    if ((CALL_VALUES.has(arg) || SEARCH_VALUES.has(arg)) && args[index + 1] === '--json') {
      // An option cannot consume another option as its value.
      continue;
    }
    if ((CALL_VALUES.has(arg) || SEARCH_VALUES.has(arg)) && args[index + 1] !== undefined) {
      filtered.push(args[++index]!);
    }
  }
  if (modes && filtered.includes('--human')) error = failure('Output modes cannot be combined');
  return {
    args: filtered,
    json,
    output: { mode, ...(fields ? { fields } : {}) },
    ...(error ? { error } : {}),
  };
}

export async function runCliAsync(
  args: readonly string[],
  options: CliOptions = {},
): Promise<CliResult> {
  const output = jsonArguments(args);
  if (output.error) return jsonResult(output.error, output.json);
  const registry = discoveryRegistry(options.registry ?? generatedRegistry);
  const help = jsonHelp(args, registry);
  if (help) return help;
  const parsed = parseCommand(output.args, registry);
  if ('exitCode' in parsed) return jsonResult(parsed, output.json);
  if (parsed.kind === 'lead-summary' || parsed.kind === 'lead-preview') {
    if (output.output.fields || output.output.mode !== 'json')
      return jsonResult(
        failure('Output projection is not supported for this workflow'),
        output.json,
      );
    return parsed.kind === 'lead-summary'
      ? runLeadSummary(parsed, options, registry)
      : runLeadPreview(parsed, options, registry);
  }
  if (parsed.kind !== 'call') return jsonResult(runOffline(parsed, registry), output.json);
  return jsonResult(await runCall(parsed, options, registry, output.output), output.json);
}

export function runCli(args: readonly string[]): CliResult;
export function runCli(args: readonly string[], options: CliOptions): Promise<CliResult>;
export function runCli(
  args: readonly string[],
  options?: CliOptions,
): CliResult | Promise<CliResult> {
  if (options === undefined) {
    const help = jsonHelp(args, COMPOSED_GENERATED_REGISTRY);
    if (help) return help;
    const output = jsonArguments(args);
    if (output.error) return jsonResult(output.error, output.json);
    return jsonResult(
      runOffline(
        parseCommand(output.args, COMPOSED_GENERATED_REGISTRY),
        COMPOSED_GENERATED_REGISTRY,
      ),
      output.json,
    );
  }
  return runCliAsync(args, options);
}
