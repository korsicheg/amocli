import { fail } from './errors.js';
import { isRecord } from './refs.js';
import { validateJsonSchema } from './schema.js';
import { stableStringify } from './json.js';
import { OperationIdSchema, type OperationId } from '../contracts/operation.js';
import type { JsonSchema } from './types.js';

export interface OperationOverlay {
  readonly id: OperationId;
  readonly rawBody: boolean | undefined;
  readonly requestBodySchema: JsonSchema | undefined;
}

export interface NormalizedOverlay {
  readonly id: string;
  readonly operations: Readonly<Record<string, OperationOverlay>>;
}

function operationId(value: unknown, path: readonly (string | number)[]): OperationId {
  const parsed = OperationIdSchema.safeParse(value);
  if (!parsed.success) {
    fail('overlay operation id must be a canonical operation ID', path);
  }
  return parsed.data;
}

function schemaValue(value: unknown, path: readonly (string | number)[]): JsonSchema {
  if (typeof value !== 'boolean' && !isRecord(value)) {
    fail('overlay request body schema must be an object or boolean schema', path);
  }
  validateJsonSchema(value);
  return value;
}

function normalizeOperation(
  value: unknown,
  id: unknown,
  path: readonly (string | number)[],
): OperationOverlay {
  const object = isRecord(value)
    ? value
    : fail('overlay operation correction must be an object', path);
  const operationIdValue = operationId(id ?? object.id ?? object.operationId, [...path, 'id']);
  const rawValues = [object.rawBody, object.unwrapRawBody, object.raw_body].filter(
    (item) => item !== undefined,
  );
  if (rawValues.some((item) => typeof item !== 'boolean')) {
    fail('overlay RAW_BODY correction must be boolean', [...path, 'rawBody']);
  }
  let rawBody: boolean | undefined;
  if (rawValues.length > 0) {
    const first = rawValues[0];
    if (typeof first !== 'boolean') {
      fail('overlay RAW_BODY correction must be boolean', [...path, 'rawBody']);
    }
    if (rawValues.some((item) => item !== first)) {
      fail('overlay RAW_BODY correction is specified more than once with conflicting values', [
        ...path,
        'rawBody',
      ]);
    }
    rawBody = first;
  }
  const schemaValues = [
    object.requestBodySchema,
    object.request_body_schema,
    isRecord(object.requestBody) ? object.requestBody.schema : undefined,
  ].filter((item) => item !== undefined);
  if (
    schemaValues.length > 1 &&
    schemaValues.some((item) => stableStringify(item) !== stableStringify(schemaValues[0]))
  ) {
    fail('overlay request body schema is specified more than once with conflicting values', [
      ...path,
      'requestBodySchema',
    ]);
  }
  const schemaInput = schemaValues[0];
  const requestBodySchema =
    schemaInput === undefined
      ? undefined
      : schemaValue(schemaInput, [...path, 'requestBodySchema']);
  return { id: operationIdValue, rawBody, requestBodySchema };
}

export function normalizeOverlay(input: unknown, overlayId: string): NormalizedOverlay {
  if (!isRecord(input)) {
    fail('registry overlay must be an object');
  }
  if (input.schema_version !== 1) {
    fail('registry overlay schema_version must be exactly 1', ['schema_version']);
  }
  const operationsValue = input.operations ?? input.corrections;
  if (!isRecord(operationsValue) && !Array.isArray(operationsValue)) {
    if (
      input.rawBody !== undefined ||
      input.unwrapRawBody !== undefined ||
      input.raw_body !== undefined
    ) {
      fail('RAW_BODY corrections must be nested under an explicitly named operation');
    }
    fail('registry overlay must contain an operations object or array');
  }
  const operations: Record<string, OperationOverlay> = {};
  if (Array.isArray(operationsValue)) {
    operationsValue.forEach((value, index) => {
      const correction = normalizeOperation(value, undefined, ['operations', index]);
      if (Object.hasOwn(operations, correction.id)) {
        fail(`overlay contains duplicate operation correction ${correction.id}`, [
          'operations',
          index,
        ]);
      }
      operations[correction.id] = correction;
    });
  } else {
    Object.keys(operationsValue)
      .sort()
      .forEach((id) => {
        if (id === '*' || id.length === 0) {
          fail('overlay operation corrections must name one canonical operation', [
            'operations',
            id,
          ]);
        }
        const correction = normalizeOperation(operationsValue[id], id, ['operations', id]);
        operations[id] = correction;
      });
  }
  return { id: overlayId, operations };
}

export function mergeOverlays(
  overlays: readonly NormalizedOverlay[],
): Readonly<Record<string, OperationOverlay>> {
  const merged: Record<string, OperationOverlay> = {};
  [...overlays]
    .sort((left, right) => left.id.localeCompare(right.id))
    .forEach((overlay) => {
      Object.keys(overlay.operations)
        .sort()
        .forEach((id) => {
          const incoming = overlay.operations[id];
          if (incoming === undefined) {
            return;
          }
          const existing = merged[id];
          if (existing !== undefined && stableStringify(existing) !== stableStringify(incoming)) {
            fail(`conflicting corrections for operation ${id}`);
          }
          merged[id] = incoming;
        });
    });
  return merged;
}
