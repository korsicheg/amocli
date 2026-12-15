import { createHash } from 'node:crypto';
import {
  isDispatchableOperation,
  OperationIdSchema,
  OperationMetadataSchema,
  type OperationMetadata,
} from '../contracts/operation.js';
import { fail } from './errors.js';
import { stableStringify } from './json.js';
import { normalizeOpenApiDocument } from './openapi.js';
import {
  mergeOverlays,
  normalizeOverlay,
  type NormalizedOverlay,
  type OperationOverlay,
} from './overlay.js';
import { isRecord } from './refs.js';
import { normalizeJsonSchema } from './schema.js';
import { createInputValidator } from './validator.js';
import {
  operationSourceKey,
  type JsonSchema,
  type NormalizedSchemaSource,
  type Registry,
  type RegistryBuildOptions,
  type RegistryFamilySummary,
  type RegistryOperation,
  type RegistryParameter,
  type RegistryRequestBody,
  type RegistrySourceProvenance,
  type UnknownRecord,
  type ValidationResult,
} from './types.js';

const dialect = 'https://json-schema.org/draft/2020-12/schema' as const;

type InventoryRecord = UnknownRecord;
interface InventoryData {
  readonly schemaVersion: 1;
  readonly inventoryId: string;
  readonly generatedAt: string;
  readonly records: readonly InventoryRecord[];
}

function requiredObject(
  value: unknown,
  path: readonly (string | number)[],
  label: string,
): UnknownRecord {
  if (!isRecord(value)) {
    fail(`${label} must be an object`, path);
  }
  return value;
}

function requiredString(value: unknown, path: readonly (string | number)[], label: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    fail(`${label} must be a non-empty string`, path);
  }
  return value;
}

function validDate(value: unknown, path: readonly (string | number)[]): string {
  const date = requiredString(value, path, 'inventory generated_at');
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(date)) {
    fail('inventory generated_at must use YYYY-MM-DD', path);
  }
  const parsed = new Date(`${date}T00:00:00.000Z`);
  if (Number.isNaN(parsed.valueOf()) || parsed.toISOString().slice(0, 10) !== date) {
    fail('inventory generated_at must be a valid full-date', path);
  }
  return date;
}

function genericCanonicalId(record: InventoryRecord, path: readonly (string | number)[]): string {
  const product = requiredString(record.product, [...path, 'product'], 'record product');
  const service = requiredString(record.service, [...path, 'service'], 'record service');
  const method = requiredString(record.method, [...path, 'method'], 'record method');
  const route = requiredString(record.path, [...path, 'path'], 'record path');
  return JSON.stringify([product, service, method, route]);
}

function toRisk(value: unknown): unknown {
  if (!isRecord(value)) {
    return value;
  }
  return {
    effect: value['effect'],
    level: value['level'],
    reversible: value['reversible'],
    blastRadius: value['blast_radius'],
    externalEffect: value['external_effect'],
    confirmation: value['confirmation'],
  };
}

function toMetadata(
  record: InventoryRecord,
  path: readonly (string | number)[],
): OperationMetadata {
  const metadata = {
    id: record.id,
    recordKind: record.record_kind,
    product: record.product,
    service: record.service,
    family: record.family,
    method: record.method,
    path: record.path,
    operationKind: record.operation_kind,
    title: record.title,
    sourceOperationId: record.source_operation_id,
    source: {
      sourceIds:
        record.source !== undefined && isRecord(record.source)
          ? record.source.source_ids
          : undefined,
      sourceRoles:
        record.source !== undefined && isRecord(record.source)
          ? record.source.source_roles
          : undefined,
      exactLocalExtract:
        record.source !== undefined && isRecord(record.source)
          ? record.source.exact_local_extract
          : undefined,
      officialKommoSnapshotMaterialized:
        record.source !== undefined && isRecord(record.source)
          ? record.source.official_kommo_snapshot_materialized
          : undefined,
    },
    provenance: {
      acquiredOn:
        record.provenance !== undefined && isRecord(record.provenance)
          ? record.provenance.acquired_on
          : undefined,
      sourceRevisions:
        record.provenance !== undefined && isRecord(record.provenance)
          ? record.provenance.source_revisions
          : undefined,
      evidenceLimit:
        record.provenance !== undefined && isRecord(record.provenance)
          ? record.provenance.evidence_limit
          : undefined,
      licensingNote:
        record.provenance !== undefined && isRecord(record.provenance)
          ? record.provenance.licensing_note
          : undefined,
    },
    scope: record.scope,
    implementation: record.implementation,
    verification: record.verification,
    availability: record.availability,
    auth: {
      mechanism:
        record.auth !== undefined && isRecord(record.auth) ? record.auth.mechanism : undefined,
      requiredScopes:
        record.auth !== undefined && isRecord(record.auth)
          ? record.auth.required_scopes
          : undefined,
      serviceOrigin:
        record.auth !== undefined && isRecord(record.auth) ? record.auth.service_origin : undefined,
      credentialAudience:
        record.auth !== undefined && isRecord(record.auth)
          ? record.auth.credential_audience
          : undefined,
      scopeStatus:
        record.auth !== undefined && isRecord(record.auth) ? record.auth.scope_status : undefined,
    },
    risk: toRisk(record.risk),
    reconciliation: {
      kommoOpenapi:
        record.reconciliation !== undefined && isRecord(record.reconciliation)
          ? record.reconciliation.kommo_openapi
          : undefined,
      kommoOpenapiEvidence:
        record.reconciliation !== undefined && isRecord(record.reconciliation)
          ? record.reconciliation.kommo_openapi_evidence
          : undefined,
      russianReference:
        record.reconciliation !== undefined && isRecord(record.reconciliation)
          ? record.reconciliation.russian_reference
          : undefined,
    },
    notes: record.notes,
  };
  const parsed = OperationMetadataSchema.safeParse(metadata);
  if (!parsed.success) {
    fail(
      `inventory operation metadata is invalid: ${parsed.error.issues.map((issue) => issue.message).join('; ')}`,
      path,
    );
  }
  return parsed.data;
}

function readInventory(input: unknown): InventoryData {
  const object = requiredObject(input, [], 'inventory');
  if (object.schema_version !== 1) {
    fail('inventory schema_version must be 1', ['schema_version']);
  }
  if (object.product !== 'amocrm') {
    fail('inventory product must be amocrm', ['product']);
  }
  const inventoryId = requiredString(object.inventory_id, ['inventory_id'], 'inventory_id');
  const generatedAt = validDate(object.generated_at, ['generated_at']);
  const recordsObject = requiredObject(object.records, ['records'], 'inventory records');
  const records: InventoryRecord[] = [];
  const ids = new Set<string>();
  Object.keys(recordsObject)
    .sort()
    .forEach((key) => {
      const record = requiredObject(recordsObject[key], ['records', key], 'inventory record');
      const expectedId = genericCanonicalId(record, ['records', key]);
      if (key !== expectedId || record.id !== expectedId) {
        fail('inventory record key and id must use canonical compact operation identity encoding', [
          'records',
          key,
        ]);
      }
      if (ids.has(expectedId)) {
        fail(`duplicate canonical operation ID ${expectedId}`, ['records', key]);
      }
      ids.add(expectedId);
      records.push(record);
    });
  const counts = requiredObject(object.counts, ['counts'], 'inventory counts');
  if (counts.records !== records.length) {
    fail('inventory counts.records does not match records', ['counts', 'records']);
  }
  const operationCount = records.filter((record) => record.record_kind === 'operation').length;
  const familyCount = records.filter((record) => record.record_kind === 'family-summary').length;
  if (
    counts.operation_records !== operationCount ||
    counts.family_summary_records !== familyCount
  ) {
    fail('inventory operation and family summary counts do not match records', ['counts']);
  }
  const familyCounts = requiredObject(
    object.family_operation_counts,
    ['family_operation_counts'],
    'family operation counts',
  );
  const actualFamilyCounts: Record<string, number> = {};
  records
    .filter((record) => record.record_kind === 'operation')
    .forEach((record) => {
      const family = requiredString(
        record.family,
        ['records', record.id as string, 'family'],
        'record family',
      );
      actualFamilyCounts[family] = (actualFamilyCounts[family] ?? 0) + 1;
    });
  const expectedFamilyCounts: Record<string, number> = {};
  Object.keys(familyCounts).forEach((family) => {
    const count = familyCounts[family];
    if (typeof count !== 'number' || !Number.isInteger(count) || count < 0) {
      fail('inventory family_operation_counts values must be non-negative integers', [
        'family_operation_counts',
        family,
      ]);
    }
    expectedFamilyCounts[family] = count;
  });
  if (
    Object.keys(actualFamilyCounts).some((family) => !Object.hasOwn(expectedFamilyCounts, family))
  ) {
    fail('inventory family_operation_counts is missing an operation family', [
      'family_operation_counts',
    ]);
  }
  Object.keys(expectedFamilyCounts).forEach((family) => {
    expectedFamilyCounts[family] = actualFamilyCounts[family] ?? 0;
  });
  if (stableStringify(familyCounts) !== stableStringify(expectedFamilyCounts)) {
    fail('inventory family_operation_counts does not match operation records', [
      'family_operation_counts',
    ]);
  }
  return { schemaVersion: 1, inventoryId, generatedAt, records };
}

function contentId(prefix: string, value: unknown): string {
  return `${prefix}-${createHash('sha256').update(stableStringify(value)).digest('hex').slice(0, 16)}`;
}

function sourceInputId(source: unknown): string {
  if (isRecord(source) && source.document !== undefined) {
    return typeof source.id === 'string' && source.id.length > 0
      ? source.id
      : contentId('source', source.document);
  }
  return contentId('source', source);
}

function overlayInputId(overlay: unknown): string {
  if (isRecord(overlay) && typeof overlay.id === 'string' && overlay.id.length > 0) {
    return overlay.id;
  }
  return contentId('overlay', overlay);
}

function sourceDocument(source: unknown): unknown {
  return isRecord(source) && source.document !== undefined ? source.document : source;
}

function sourceProvenance(
  source: unknown,
): Pick<RegistrySourceProvenance, 'path' | 'revision' | 'contentSha256'> {
  if (!isRecord(source) || source.document === undefined) {
    return {};
  }
  const result: { path?: string; revision?: string; contentSha256?: string } = {};
  for (const [key, label] of [
    ['path', 'source path'],
    ['revision', 'source revision'],
    ['contentSha256', 'source contentSha256'],
  ] as const) {
    const value = source[key];
    if (value !== undefined) {
      if (typeof value !== 'string' || value.length === 0) {
        fail(`${label} must be a non-empty string`, [key]);
      }
      result[key] = value;
    }
  }
  return result;
}

function normalizeSources(sources: readonly unknown[]): NormalizedSchemaSource[] {
  const normalized: NormalizedSchemaSource[] = [];
  const ids = new Set<string>();
  sources.forEach((source) => {
    const id = sourceInputId(source);
    if (ids.has(id)) {
      fail(`duplicate schema source ID ${id}`);
    }
    ids.add(id);
    normalized.push(normalizeOpenApiDocument(sourceDocument(source), id, sourceProvenance(source)));
  });
  normalized.sort((left, right) => left.id.localeCompare(right.id));
  return normalized;
}

function registrySourceProvenance(source: NormalizedSchemaSource): RegistrySourceProvenance | null {
  if (
    source.path === undefined &&
    source.revision === undefined &&
    source.contentSha256 === undefined
  ) {
    return null;
  }
  return {
    id: source.id,
    ...(source.path === undefined ? {} : { path: source.path }),
    ...(source.revision === undefined ? {} : { revision: source.revision }),
    ...(source.contentSha256 === undefined ? {} : { contentSha256: source.contentSha256 }),
  };
}

function collectSourceOperations(
  sources: readonly NormalizedSchemaSource[],
): Readonly<Record<string, NormalizedSchemaSource['operations'][string]>> {
  const operations: Record<string, NormalizedSchemaSource['operations'][string]> = {};
  sources.forEach((source) => {
    Object.keys(source.operations)
      .sort()
      .forEach((key) => {
        const operation = source.operations[key];
        if (operation === undefined) {
          return;
        }
        const existing = operations[key];
        if (existing !== undefined && stableStringify(existing) !== stableStringify(operation)) {
          fail(`schema sources disagree for ${key}`);
        }
        operations[key] = operation;
      });
  });
  return operations;
}

function projectionSchema(
  parameters: readonly RegistryParameter[],
  body: RegistryRequestBody | null,
): JsonSchema {
  const properties: Record<string, JsonSchema> = {};
  const required: string[] = [];
  parameters.forEach((parameter) => {
    if (Object.hasOwn(properties, parameter.name)) {
      fail(`parameter name collides in input projection: ${parameter.name}`);
    }
    properties[parameter.name] = parameter.schema;
    if (parameter.required) {
      required.push(parameter.name);
    }
  });
  if (body !== null) {
    if (Object.hasOwn(properties, 'body')) {
      fail('request body collides with a parameter named body');
    }
    properties['body'] = body.schema;
    if (body.required) {
      required.push('body');
    }
  }
  required.sort();
  return {
    $schema: dialect,
    type: 'object',
    properties,
    required,
    additionalProperties: false,
  };
}

function applyOverlay(
  sourceBody: RegistryRequestBody | null,
  overlay: OperationOverlay | undefined,
  path: readonly (string | number)[],
): RegistryRequestBody | null {
  if (overlay === undefined) {
    return sourceBody;
  }
  if (sourceBody === null) {
    if (overlay.rawBody === true || overlay.requestBodySchema !== undefined) {
      fail('request body correction names an operation without a request body', path);
    }
    return null;
  }
  const schema =
    overlay.requestBodySchema === undefined
      ? sourceBody.schema
      : normalizeJsonSchema(overlay.requestBodySchema);
  if (overlay.rawBody === true) {
    if (
      !isRecord(schema) ||
      !isRecord(schema.properties) ||
      !Object.hasOwn(schema.properties, 'RAW_BODY')
    ) {
      fail(
        'RAW_BODY unwrapping requires an explicitly named RAW_BODY property in the operation schema',
        path,
      );
    }
    const rawSchema = schema.properties['RAW_BODY'];
    if (typeof rawSchema !== 'boolean' && !isRecord(rawSchema)) {
      fail('RAW_BODY must contain a schema', path);
    }
    return { ...sourceBody, schema: normalizeJsonSchema(rawSchema), rawBodyUnwrapped: true };
  }
  return { ...sourceBody, schema, rawBodyUnwrapped: false };
}

function familySummary(record: InventoryRecord): RegistryFamilySummary {
  return {
    id: requiredString(record.id, ['records', 'id'], 'family summary id'),
    product: requiredString(record.product, ['records', 'product'], 'family summary product'),
    service: requiredString(record.service, ['records', 'service'], 'family summary service'),
    family: requiredString(record.family, ['records', 'family'], 'family summary family'),
    method: requiredString(record.method, ['records', 'method'], 'family summary method'),
    path: requiredString(record.path, ['records', 'path'], 'family summary path'),
    title: typeof record.title === 'string' || record.title === null ? record.title : null,
    scope: requiredString(record.scope, ['records', 'scope'], 'family summary scope'),
    implementation: requiredString(
      record.implementation,
      ['records', 'implementation'],
      'family summary implementation',
    ),
    verification: requiredString(
      record.verification,
      ['records', 'verification'],
      'family summary verification',
    ),
    availability: requiredString(
      record.availability,
      ['records', 'availability'],
      'family summary availability',
    ),
  };
}

export function buildRegistry(options: RegistryBuildOptions): Registry {
  const inventory = readInventory(options.inventory);
  const sources = normalizeSources(options.sources ?? []);
  const overlays: NormalizedOverlay[] = (options.overlays ?? []).map((overlay) =>
    normalizeOverlay(overlay, overlayInputId(overlay)),
  );
  const corrections = mergeOverlays(overlays);
  const sourceOperations = collectSourceOperations(sources);
  const operations: Record<string, RegistryOperation> = {};
  const families: RegistryFamilySummary[] = [];
  const metadataIds = new Set<string>();
  inventory.records.forEach((record, index) => {
    if (record.record_kind === 'family-summary') {
      families.push(familySummary(record));
      return;
    }
    if (record.record_kind !== 'operation') {
      fail('inventory record_kind must be operation or family-summary', ['records', index]);
    }
    const metadata = toMetadata(record, ['records', index]);
    const id = metadata.id;
    if (metadataIds.has(id)) {
      fail(`duplicate operation metadata ID ${id}`, ['records', index]);
    }
    metadataIds.add(id);
    const sourceOperation = sourceOperations[operationSourceKey(metadata.method, metadata.path)];
    const correction = corrections[id];
    const parameters = sourceOperation?.parameters ?? [];
    const body = applyOverlay(sourceOperation?.requestBody ?? null, correction, ['operations', id]);
    const request = {
      parameters,
      body,
      inputSchema: projectionSchema(parameters, body),
    };
    const response = sourceOperation?.response ?? null;
    operations[id] = {
      metadata,
      routing: {
        serviceOrigin: metadata.auth.serviceOrigin,
        credentialAudience: metadata.auth.credentialAudience,
      },
      dispatchable: isDispatchableOperation(metadata),
      request,
      response,
      schemaSourceIds:
        sourceOperation === undefined
          ? []
          : sources
              .filter((source) =>
                Object.hasOwn(
                  source.operations,
                  operationSourceKey(metadata.method, metadata.path),
                ),
              )
              .map((source) => source.id),
    };
  });
  const unknownCorrections = Object.keys(corrections).filter(
    (id) => !Object.hasOwn(operations, id),
  );
  if (unknownCorrections.length > 0) {
    fail(`overlay names unknown operation ${unknownCorrections[0]}`);
  }
  families.sort((left, right) => left.id.localeCompare(right.id));
  return {
    schemaVersion: 1,
    schemaDialect: dialect,
    inventoryId: inventory.inventoryId,
    generatedAt: inventory.generatedAt,
    sourceIds: sources.map((source) => source.id).sort(),
    sourceProvenance: sources
      .map((source) => registrySourceProvenance(source))
      .filter((source): source is RegistrySourceProvenance => source !== null),
    overlayIds: overlays.map((overlay) => overlay.id).sort(),
    operations,
    families,
  };
}

export function generateRegistry(options: RegistryBuildOptions): Registry {
  return buildRegistry(options);
}

export function generateRegistryJson(options: RegistryBuildOptions): string {
  return stableStringify(buildRegistry(options));
}

export function serializeRegistry(registry: Registry): string {
  return stableStringify(registry);
}

export function lookupOperation(registry: Registry, id: unknown): RegistryOperation | undefined {
  if (typeof id !== 'string' || !OperationIdSchema.safeParse(id).success) {
    return undefined;
  }
  return registry.operations[id];
}

export function requireOperation(registry: Registry, id: unknown): RegistryOperation {
  const operation = lookupOperation(registry, id);
  if (operation === undefined) {
    fail(`unknown operation ${String(id)}`);
  }
  return operation;
}

export function validateOperationInput(
  registry: Registry,
  id: unknown,
  input: unknown,
): ValidationResult {
  const operation = requireOperation(registry, id);
  return createInputValidator(operation.request.inputSchema).validate(input);
}

export function getOperationInputValidator(registry: Registry, id: unknown) {
  const operation = requireOperation(registry, id);
  return createInputValidator(operation.request.inputSchema);
}
