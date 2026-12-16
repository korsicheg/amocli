import type { JsonSchema, Registry } from '../registry/types.js';
import { inputProperties, safePageSize, schemaOptions } from './arguments.js';
import { DIRECTORY_SELECTORS, directoryOptions } from './directories.js';
import type { PublicCommandDescriptor } from './routes.js';
import { GENERIC_ALIASES } from './generic-routes.js';
import { resolveCommandName } from './catalog.js';
import { exampleFor } from './schema-views.js';
import { classifyConfirmation } from '../confirmation/index.js';
import { hasCompleteRouteCoverage } from './route-coverage.js';

export interface PublicInput {
  readonly name: string;
  readonly type: string;
  readonly required: boolean;
  readonly minimum?: number;
  readonly maximum?: number;
  readonly enum?: readonly unknown[];
  readonly conflicts?: readonly string[];
  readonly requires?: readonly string[];
  readonly requiredUnless?: readonly string[];
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly minItems?: number;
  readonly maxItems?: number;
  readonly properties?: readonly PublicInput[];
  readonly items?: PublicInput;
}
export interface PublicLeafHelp {
  readonly arguments: readonly PublicInput[];
  readonly options: readonly PublicInput[];
  readonly inputSources: readonly string[];
  readonly examples: readonly { readonly invocation?: string; readonly input?: unknown }[];
  readonly effects: readonly { readonly type: string; readonly confirmationRequired: boolean }[];
  readonly effectScope:
    'single' | 'batch' | 'composite' | 'multiple' | 'operation-dependent' | 'offline';
  readonly exampleUnavailable?: string;
  readonly prerequisite?: string;
  readonly completeInputSelectors?: readonly PublicInput[];
}

const completeSources = ['--input', '--stdin'];
const outputModes = ['--json', '--table', '--plain'];
const isComposite = (group: string, action: string) =>
  group === 'leads' && ['show', 'contacts', 'tasks', 'notes', 'timeline'].includes(action);

// Some schemas wrap the structural type in allOf with additional constraints.
// A union is only classified when every alternative has the same known type.
function schemaType(schema: JsonSchema | undefined): string | undefined {
  if (!schema || typeof schema !== 'object') return undefined;
  if (typeof schema.type === 'string') return schema.type;
  if (Array.isArray(schema.type)) {
    const types: unknown[] = schema.type;
    return typeof types[0] === 'string' && types.every((type) => type === types[0])
      ? types[0]
      : undefined;
  }
  for (const key of ['anyOf', 'oneOf'] as const) {
    const variants = schema[key];
    if (Array.isArray(variants)) {
      const types = variants.map((item) => schemaType(item as JsonSchema));
      return types[0] && types.every((type) => type === types[0]) ? types[0] : undefined;
    }
  }
  if (Array.isArray(schema['allOf'])) {
    const types = schema['allOf']
      .map((item) => schemaType(item as JsonSchema))
      .filter((type) => type !== undefined);
    return types.length && types.every((type) => type === types[0]) ? types[0] : undefined;
  }
  return undefined;
}

function structuralSchema(schema: JsonSchema | undefined): JsonSchema | undefined {
  if (!schema || typeof schema !== 'object' || !Array.isArray(schema['allOf'])) return schema;
  return (
    (schema['allOf'].find((item) => schemaType(item as JsonSchema) === schemaType(schema)) as
      JsonSchema | undefined) ?? schema
  );
}

function displayType(schema: JsonSchema | undefined): string {
  const type = schemaType(schema);
  if (type) return type;
  if (schema && typeof schema === 'object') {
    if (Array.isArray(schema.type))
      return (
        schema.type.filter((item): item is string => typeof item === 'string').join(' | ') ||
        'unknown'
      );
    for (const key of ['anyOf', 'oneOf'] as const) {
      const variants = schema[key];
      if (Array.isArray(variants))
        return [...new Set(variants.map((item) => displayType(item as JsonSchema)))].join(' | ');
    }
  }
  return schema === undefined ? 'string' : 'unknown';
}

// These routes return collections despite having scoped or nonstandard names.
const COLLECTION_ROUTES = new Set([
  'notes.list-for-entity',
  'links.list-for-entity',
  'customers.list-transactions',
  'customers.list-customer-transactions',
  'sources.buttons-list',
]);

function field(
  name: string,
  schema: JsonSchema | undefined,
  extra: Partial<PublicInput> = {},
  depth = 0,
): PublicInput {
  const structural = structuralSchema(schema);
  const shape = typeof structural === 'object' && structural !== null ? structural : {};
  return {
    name,
    type: displayType(schema),
    required: false,
    ...(typeof shape.minimum === 'number' ? { minimum: shape.minimum } : {}),
    ...(typeof shape.maximum === 'number' ? { maximum: shape.maximum } : {}),
    ...(Array.isArray(shape.enum) ? { enum: shape.enum } : {}),
    ...Object.fromEntries(
      ['minLength', 'maxLength', 'minItems', 'maxItems']
        .filter((key) => typeof shape[key] === 'number')
        .map((key) => [key, shape[key]]),
    ),
    ...(depth < 2 &&
    shape.properties &&
    typeof shape.properties === 'object' &&
    !Array.isArray(shape.properties)
      ? {
          properties: Object.entries(shape.properties as Record<string, JsonSchema>).map(
            ([key, child]) =>
              field(
                key,
                child,
                { required: Array.isArray(shape.required) && shape.required.includes(key) },
                depth + 1,
              ),
          ),
        }
      : {}),
    ...(depth < 2 &&
    shape.items &&
    (typeof shape.items === 'object' || typeof shape.items === 'boolean') &&
    !Array.isArray(shape.items)
      ? { items: field('item', shape.items as JsonSchema, {}, depth + 1) }
      : {}),
    ...extra,
  };
}

/** Flags accepted by a resource route, shared with parsing and completion. */
export function resourceFlags(
  group: string,
  action: string,
  target: string,
  registry: Registry,
): { values: string[]; flags: string[] } {
  const properties = inputProperties(registry, target);
  const supports = (names: string[]) => schemaOptions(registry, target, names);
  if (isComposite(group, action)) return { values: [], flags: [] };
  if (group === 'notes' && action === 'add')
    return { values: ['--lead', '--text'], flags: ['--dry-run', '--confirm'] };
  if (group === 'leads' && ['move', 'assign'].includes(action))
    return {
      values: [action === 'move' ? '--status' : '--user'],
      flags: ['--preview', '--dry-run', '--confirm'],
    };
  if (group === 'tasks' && action === 'complete')
    return { values: ['--result'], flags: ['--dry-run', '--confirm'] };
  const flags = ['--stdin', '--dry-run', '--confirm', '--human'];
  let values = ['--input'];
  if (GENERIC_ALIASES.some(([name]) => name === target)) return { values, flags };
  if (DIRECTORY_SELECTORS[target]) values = [...values, ...directoryOptions(target, registry)];
  else if (action === 'get') values = [...values, ...supports(['--id', '--with'])];
  else if (action === 'list' || action === 'search') {
    values = [
      ...values,
      ...supports(
        group === 'tasks'
          ? ['--page', '--limit', '--filter', '--order']
          : ['--query', '--page', '--limit', '--with', '--filter', '--order'],
      ),
    ];
    if (group === 'leads' && Object.hasOwn(properties, 'filter'))
      values.push('--pipeline', '--status', '--responsible');
    if (
      group !== 'tasks' &&
      Object.hasOwn(properties, 'page') &&
      safePageSize(properties['limit']) !== undefined
    ) {
      flags.push('--all');
      values.push('--max-items');
    }
  } else {
    values = [...values, ...supports(['--body', ...(action === 'update' ? ['--id'] : [])])];
    if (group !== 'tasks' && action !== 'update-batch' && Object.hasOwn(properties, 'body'))
      values.push('--name', ...(group === 'leads' ? ['--price'] : []));
  }
  return { values, flags };
}

export function publicLeafHelp(
  path: readonly string[],
  descriptor: PublicCommandDescriptor,
  registry: Registry,
): PublicLeafHelp {
  const [group = '', action = ''] = path;
  const target = descriptor.target;
  const generic = !!target && GENERIC_ALIASES.some(([name]) => name === target);
  const customer = ['customers', 'customer-statuses', 'customer-segments'].includes(group);
  const operation = target ? registry.operations[resolveCommandName(target)] : undefined;
  const properties = inputProperties(registry, target);
  const operationSchema = target
    ? registry.operations[resolveCommandName(target)]?.request.inputSchema
    : undefined;
  const requiredInputs =
    typeof operationSchema === 'object' && Array.isArray(operationSchema.required)
      ? operationSchema.required
      : [];
  const composite = isComposite(group, action);
  const special =
    composite ||
    (group === 'leads' && ['move', 'assign'].includes(action)) ||
    (group === 'tasks' && action === 'complete') ||
    (group === 'notes' && action === 'add');
  const write =
    operation && !special
      ? operation.metadata.risk.effect !== 'read'
      : [
          'create',
          'create-complex',
          'update',
          'update-batch',
          'move',
          'assign',
          'complete',
          'add',
        ].includes(action);
  const selectors = generic
    ? []
    : target && DIRECTORY_SELECTORS[target]
      ? DIRECTORY_SELECTORS[target]
      : action === 'search'
        ? ['query']
        : ['get', 'update'].includes(action) ||
            composite ||
            ['move', 'assign', 'complete'].includes(action)
          ? ['id']
          : [];
  const hasComplete = !!target && !special;
  const args = selectors.map((name) =>
    field(name, properties[name], {
      required: true,
      ...(name === 'id' || name.endsWith('_id') ? { type: 'integer', minimum: 1 } : {}),
      conflicts: [`--${name.replaceAll('_', '-')}`, ...(hasComplete ? completeSources : [])],
      ...(name === 'query'
        ? { requiredUnless: ['--query', ...(hasComplete ? completeSources : [])] }
        : hasComplete
          ? {
              requiredUnless: [
                ...(name === 'id' && ['get', 'update'].includes(action) ? ['--id'] : []),
                ...completeSources,
              ],
            }
          : {}),
    }),
  );
  let spec = target
    ? resourceFlags(group, action, target, registry)
    : { values: [] as string[], flags: [] as string[] };
  if (group === 'ops')
    spec = { values: ['--query', '--family', '--page'], flags: ['--dispatchable'] };
  if (group === 'operations' && action === 'search') spec = { values: ['--query'], flags: [] };
  if ((group === 'operations' && ['schema', 'describe'].includes(action)) || group === 'schema')
    spec = { values: [], flags: ['--required', '--input-only', '--example'] };
  if (group === 'call')
    spec = { values: ['--input'], flags: ['--stdin', '--dry-run', '--confirm', '--human'] };
  if ((group === 'ops' || group === 'operations') && action === 'search')
    args.push(
      field('query', undefined, {
        required: true,
        conflicts: ['--query'],
        requiredUnless: ['--query'],
      }),
    );
  if (
    (group === 'operations' && ['schema', 'describe'].includes(action)) ||
    group === 'schema' ||
    group === 'call'
  )
    args.push(field('operation-id', undefined, { required: true }));
  if (group === 'completion')
    args.push(field('shell', undefined, { required: true, enum: ['bash', 'zsh', 'fish'] }));
  const options = [...spec.values, ...spec.flags]
    .filter((name) => name !== '--human' || group === 'call' || !hasCompleteRouteCoverage(registry))
    .map((name) => {
      const key = name.slice(2).replaceAll('-', '_');
      const isFlag = spec.flags.includes(name);
      const conflicts =
        name === '--input'
          ? ['--stdin', ...spec.values.filter((value) => value !== '--input'), ...selectors]
          : name === '--stdin'
            ? ['--input', ...spec.values.filter((value) => value !== '--input'), ...selectors]
            : name === '--all'
              ? ['--page', '--input', '--stdin', '--dry-run']
              : name === '--body'
                ? [
                    ...['--name', '--price'].filter((flag) => spec.values.includes(flag)),
                    ...(hasComplete ? completeSources : []),
                  ]
                : name === '--preview'
                  ? ['--dry-run', '--confirm']
                  : name === '--human'
                    ? outputModes
                    : hasComplete && name !== '--input' && !isFlag
                      ? [
                          ...completeSources,
                          ...(['--name', '--price'].includes(name) ? ['--body'] : []),
                          ...(selectors.includes(key) ? [key] : []),
                        ]
                      : [];
      return field(name, properties[key], {
        ...(isFlag ? { type: 'boolean' } : {}),
        ...(['--lead', '--status', '--user', '--pipeline', '--responsible', '--max-items'].includes(
          name,
        )
          ? { type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER }
          : {}),
        ...(group === 'ops' && name === '--page'
          ? { type: 'integer', minimum: 1, maximum: Math.floor(Number.MAX_SAFE_INTEGER / 50) + 1 }
          : {}),
        ...(name === '--price'
          ? { type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER }
          : {}),
        required:
          (group === 'notes' && action === 'add' && ['--lead', '--text'].includes(name)) ||
          (group === 'tasks' && action === 'complete' && name === '--result') ||
          (group === 'leads' &&
            ((action === 'move' && name === '--status') ||
              (action === 'assign' && name === '--user'))),
        ...(conflicts.length ? { conflicts } : {}),
        ...(name === '--max-items'
          ? { requires: ['--all'] }
          : name === '--status' && action === 'list'
            ? { requires: ['--pipeline'] }
            : {}),
      });
    });
  const projection =
    target &&
    /^(leads|contacts|companies|tasks|users|pipelines|statuses|fields)\.(list|get)$/.test(target) &&
    !special;
  options.push(
    field('--help', undefined, { type: 'boolean' }),
    field('--json', undefined, {
      type: 'boolean',
      conflicts: [
        '--table',
        '--plain',
        ...(!hasCompleteRouteCoverage(registry) || group === 'call' ? ['--human'] : []),
      ],
    }),
  );
  if (projection)
    options.push(
      ...['--table', '--plain'].map((name) =>
        field(name, undefined, {
          type: 'boolean',
          conflicts: [
            ...outputModes.filter((other) => other !== name),
            ...(!hasCompleteRouteCoverage(registry) ? ['--human'] : []),
          ],
        }),
      ),
      field('--fields', undefined),
    );
  if ((target && !special) || group === 'call')
    options.push(field('--no-color', undefined, { type: 'boolean' }));
  let example =
    group === 'completion'
      ? 'bash'
      : selectors
          .map((name) => (name === 'entity_type' ? 'leads' : name === 'query' ? 'example' : '123'))
          .join(' ');
  if (group === 'notes' && action === 'add') example = '--lead 123 --text "Example" --dry-run';
  else if (group === 'tasks' && action === 'complete') example = '123 --result "Done" --dry-run';
  else if (group === 'leads' && ['move', 'assign'].includes(action))
    example = `123 ${action === 'move' ? '--status' : '--user'} 456 --dry-run`;
  else if (write) example = '--input args.json --dry-run';
  else if (generic)
    example = `--input args.json${operation && classifyConfirmation(operation).required ? ' --dry-run' : ''}`;
  else if ((group === 'ops' || group === 'operations') && action === 'search') example = 'leads';
  const examples: { invocation?: string; input?: unknown }[] =
    ['call', 'schema'].includes(group) ||
    (group === 'operations' && ['describe', 'schema'].includes(action))
      ? []
      : [{ invocation: `amocli ${path.join(' ')}${example ? ` ${example}` : ''}` }];
  if (operation && hasComplete) {
    const input =
      action === 'search'
        ? { query: 'example' }
        : group === 'customers' && action === 'create-transactions'
          ? { customer_id: 123, body: [{ price: 500 }] }
          : operation && exampleFor(operation);
    if (input !== undefined) examples.push({ input });
  }
  return {
    arguments: args,
    ...(hasComplete
      ? {
          completeInputSelectors: Object.keys(properties).map((name) =>
            field(name, properties[name], { required: requiredInputs.includes(name) }),
          ),
        }
      : {}),
    options,
    inputSources: hasComplete || group === 'call' ? completeSources : [],
    examples,
    ...(customer
      ? {
          prerequisite:
            'Customer features and account permissions are required; availability does not imply authorization.',
        }
      : {}),
    ...(operation && hasComplete && !examples.some((item) => item.input !== undefined)
      ? {
          exampleUnavailable:
            'A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.',
        }
      : {}),
    effectScope: composite
      ? 'composite'
      : !special && write && schemaType(properties['body']) === 'array'
        ? 'batch'
        : (['list', 'search'].includes(action) || COLLECTION_ROUTES.has(`${group}.${action}`)) &&
            target
          ? 'multiple'
          : target || group === 'notes'
            ? 'single'
            : group === 'call'
              ? 'operation-dependent'
              : 'offline',
    effects: [
      {
        type: composite
          ? 'composite-read'
          : write
            ? 'write'
            : target
              ? 'read'
              : group === 'call'
                ? 'operation-dependent'
                : 'offline',
        confirmationRequired: operation ? classifyConfirmation(operation).required : write,
      },
    ],
  };
}

export function renderResourceHelp(
  path: readonly string[],
  descriptor: PublicCommandDescriptor,
  registry: Registry,
): string {
  const help = publicLeafHelp(path, descriptor, registry);
  const [group, action] = path;
  const argumentsText = help.arguments.map((argument) => `<${argument.name}>`).join(' ');
  const options = help.options
    .map((option) => {
      const bounds =
        option.minimum !== undefined && option.maximum !== undefined
          ? `${option.minimum}-${option.maximum}`
          : option.type;
      return `  ${option.name}${option.type === 'boolean' ? '' : ` <${bounds}>`}${option.required ? ' (required)' : ''}`;
    })
    .join('\n');
  const example = help.examples[0]?.invocation;
  const composite = help.effects[0]?.type === 'composite-read';
  const inputExample = help.examples.find((item) => item.input !== undefined)?.input;
  return `Usage: amocli ${path.join(' ')}${argumentsText ? ` ${argumentsText}` : ''} [options]\n${descriptor.summary}\nEffect scope: ${help.effectScope}\n${help.prerequisite ? `${help.prerequisite}\n` : ''}${example ? `Example: ${example}\n` : ''}${inputExample === undefined ? '' : `Example complete input: ${JSON.stringify(inputExample)}\n`}${help.exampleUnavailable ? `${help.exampleUnavailable}\n` : ''}${help.completeInputSelectors?.length ? `Complete input fields: ${help.completeInputSelectors.map((item) => `${item.name}: ${item.type}${item.required ? ' (required)' : ''}`).join(', ')}\n` : ''}Options:\n${options}\n${help.inputSources.length ? 'Complete input: --input <file>, --input -, or --stdin; cannot be combined with argument flags.\n' : ''}${help.effects[0]?.confirmationRequired ? 'Protected operations require --confirm; --dry-run validates without dispatch.\n' : ''}${composite ? 'Reads related resources; each page is limited to 32 records.\n' : ''}${group === 'leads' && ['move', 'assign'].includes(action ?? '') ? '--preview reads without writing; a concurrent change may invalidate the comparison.\n' : ''}${help.options.some((option) => option.name === '--all') ? '--all uses at most 100 pages and cannot be combined with --page, complete input or --dry-run. --max-items requires --all.\n' : ''}`;
}
