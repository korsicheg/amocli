import { z } from 'zod';
import { OperationIdSchema } from './operation.js';
import { JsonValueSchema, type JsonValue } from './request.js';

export const ERROR_CODES = {
  POLICY_DENIED: 'POLICY_DENIED',
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  AUTHENTICATION_ERROR: 'AUTHENTICATION_ERROR',
  FEATURE_UNAVAILABLE: 'FEATURE_UNAVAILABLE',
  THROTTLED: 'THROTTLED',
  TIMEOUT: 'TIMEOUT',
  UNKNOWN_OUTCOME: 'UNKNOWN_OUTCOME',
  UPSTREAM_FAILURE: 'UPSTREAM_FAILURE',
  PARTIAL_BATCH: 'PARTIAL_BATCH',
} as const;

export const ErrorCodeSchema = z.enum([
  ERROR_CODES.POLICY_DENIED,
  ERROR_CODES.VALIDATION_ERROR,
  ERROR_CODES.AUTHENTICATION_ERROR,
  ERROR_CODES.FEATURE_UNAVAILABLE,
  ERROR_CODES.THROTTLED,
  ERROR_CODES.TIMEOUT,
  ERROR_CODES.UNKNOWN_OUTCOME,
  ERROR_CODES.UPSTREAM_FAILURE,
  ERROR_CODES.PARTIAL_BATCH,
]);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

export const ErrorRetryabilitySchema = z.enum(['never', 'safe', 'after-reconciliation']);
export type ErrorRetryability = z.infer<typeof ErrorRetryabilitySchema>;

const ErrorResultCodeSchema = z.enum([
  ERROR_CODES.POLICY_DENIED,
  ERROR_CODES.VALIDATION_ERROR,
  ERROR_CODES.AUTHENTICATION_ERROR,
  ERROR_CODES.FEATURE_UNAVAILABLE,
  ERROR_CODES.THROTTLED,
  ERROR_CODES.TIMEOUT,
  ERROR_CODES.UNKNOWN_OUTCOME,
  ERROR_CODES.UPSTREAM_FAILURE,
]);

const BatchItemErrorCodeSchema = z.enum([
  ERROR_CODES.POLICY_DENIED,
  ERROR_CODES.VALIDATION_ERROR,
  ERROR_CODES.AUTHENTICATION_ERROR,
  ERROR_CODES.FEATURE_UNAVAILABLE,
  ERROR_CODES.THROTTLED,
  ERROR_CODES.TIMEOUT,
  ERROR_CODES.UPSTREAM_FAILURE,
]);

export const NormalizedErrorSchema = z
  .object({
    code: ErrorCodeSchema,
    message: z.string().min(1).max(2048),
    retryability: ErrorRetryabilitySchema,
    status: z.number().int().min(0).max(599).optional(),
    details: JsonValueSchema.optional(),
  })
  .strict();
export type NormalizedError = z.infer<typeof NormalizedErrorSchema>;

export const ResultOutcomeSchema = z.enum(['success', 'error', 'partial']);
export type ResultOutcome = z.infer<typeof ResultOutcomeSchema>;

const BatchIndexSchema = z.number().int().nonnegative();

const BatchSuccessItemSchema = z
  .object({
    index: BatchIndexSchema,
    outcome: z.literal('success'),
    value: JsonValueSchema.optional(),
  })
  .strict();
export type BatchSuccessItem = z.infer<typeof BatchSuccessItemSchema>;

const BatchErrorItemSchema = z
  .object({
    index: BatchIndexSchema,
    outcome: z.literal('error'),
    error: NormalizedErrorSchema.extend({ code: BatchItemErrorCodeSchema }).strict(),
  })
  .strict();
export type BatchErrorItem = z.infer<typeof BatchErrorItemSchema>;

const BatchUnknownItemSchema = z
  .object({
    index: BatchIndexSchema,
    outcome: z.literal('unknown-outcome'),
    error: NormalizedErrorSchema.extend({ code: z.literal(ERROR_CODES.UNKNOWN_OUTCOME) }).strict(),
  })
  .strict();
export type BatchUnknownItem = z.infer<typeof BatchUnknownItemSchema>;

export const BatchItemSchema = z.discriminatedUnion('outcome', [
  BatchSuccessItemSchema,
  BatchErrorItemSchema,
  BatchUnknownItemSchema,
]);
export type BatchItem = z.infer<typeof BatchItemSchema>;

const ResultEnvelopeBaseSchema = z
  .object({
    version: z.literal(1),
    operationId: OperationIdSchema,
  })
  .strict();

const SuccessResultEnvelopeSchema = ResultEnvelopeBaseSchema.extend({
  outcome: z.literal('success'),
  value: JsonValueSchema.optional(),
}).strict();

const ErrorResultEnvelopeSchema = ResultEnvelopeBaseSchema.extend({
  outcome: z.literal('error'),
  error: NormalizedErrorSchema.extend({ code: ErrorResultCodeSchema }).strict(),
}).strict();

const PartialResultEnvelopeSchema = ResultEnvelopeBaseSchema.extend({
  outcome: z.literal('partial'),
  error: NormalizedErrorSchema.extend({ code: z.literal(ERROR_CODES.PARTIAL_BATCH) }).strict(),
  items: z.array(BatchItemSchema).min(1).max(1000),
})
  .strict()
  .superRefine((result, context) => {
    const successfulItems = result.items.filter((item) => item.outcome === 'success').length;
    if (successfulItems === 0) {
      context.addIssue({
        code: 'custom',
        path: ['items'],
        message: 'partial results require at least one successful item',
      });
    }
    if (successfulItems === result.items.length) {
      context.addIssue({
        code: 'custom',
        path: ['items'],
        message: 'all-success batches must use a success result',
      });
    }
  });

export const ResultEnvelopeSchema = z.discriminatedUnion('outcome', [
  SuccessResultEnvelopeSchema,
  ErrorResultEnvelopeSchema,
  PartialResultEnvelopeSchema,
]);
export type ResultEnvelope = z.infer<typeof ResultEnvelopeSchema>;

export const ResultSerializationOptionsSchema = z
  .object({
    recognizedSecrets: z.array(z.string().min(1).max(4096)).max(64).optional(),
  })
  .strict();
export type ResultSerializationOptions = z.infer<typeof ResultSerializationOptionsSchema>;

// Pipeline list responses nest status objects six levels below the value root;
// leave room for their link objects while retaining a finite recursion bound.
const MAX_SERIALIZED_DEPTH = 9;
const MAX_SERIALIZED_ENTRIES = 32;
const MAX_SERIALIZED_STRING_LENGTH = 2048;
const MAX_SERIALIZED_BYTES = 64 * 1024;
const REDACTED_VALUE = '[REDACTED]';
const TRUNCATED_VALUE = '[TRUNCATED]';
const SENSITIVE_KEY_PATTERN =
  /(?:authorization|bearer|token|secret|password|api[-_]?key|private[-_]?key|credential)/i;

function isSensitiveKey(key: string): boolean {
  return SENSITIVE_KEY_PATTERN.test(key);
}

type RedactionRange = {
  readonly start: number;
  readonly end: number;
};

function addRange(ranges: RedactionRange[], start: number, end: number): void {
  if (start >= 0 && end > start) ranges.push({ start, end });
}

function redactionRanges(text: string, secrets: readonly string[]): RedactionRange[] {
  const ranges: RedactionRange[] = [];
  for (const secret of secrets) {
    let start = text.indexOf(secret);
    while (start >= 0) {
      addRange(ranges, start, start + secret.length);
      start = text.indexOf(secret, start + 1);
    }
  }

  for (const match of text.matchAll(/\bBearer\s+([A-Za-z0-9._~+/=-]{16,})\b/gi)) {
    const token = match[1];
    if (token && match.index !== undefined) {
      addRange(ranges, match.index + match[0].length - token.length, match.index + match[0].length);
    }
  }

  for (const match of text.matchAll(
    /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
  )) {
    if (match.index !== undefined) addRange(ranges, match.index, match.index + match[0].length);
  }

  for (const match of text.matchAll(
    /\b(?:sk[-_]live|sk-|gh[pousr]_|xox[baprs]-|AIza)[A-Za-z0-9_-]{16,}\b/g,
  )) {
    if (match.index !== undefined) addRange(ranges, match.index, match.index + match[0].length);
  }

  for (const match of text.matchAll(
    /\b(?:api[-_]?key|access[-_]?token|refresh[-_]?token|id[-_]?token|token|secret|password|authorization|private[-_]?key)\b\s*[:=]\s*(?:"([^"]{8,})"|'([^']{8,})'|([A-Za-z0-9._~+/=-]{8,}))/gi,
  )) {
    const value = match[1] ?? match[2] ?? match[3];
    if (value && match.index !== undefined) {
      const valueOffset = match[0].lastIndexOf(value);
      addRange(ranges, match.index + valueOffset, match.index + valueOffset + value.length);
    }
  }

  return ranges;
}

function redactText(text: string, secrets: readonly string[]): string {
  const ranges = redactionRanges(text, secrets).sort(
    (left, right) => left.start - right.start || right.end - left.end,
  );
  const merged: Array<{ start: number; end: number }> = [];
  for (const range of ranges) {
    const previous = merged.at(-1);
    if (previous === undefined || range.start > previous.end) {
      merged.push({ ...range });
    } else if (range.end > previous.end) {
      previous.end = range.end;
    }
  }
  let output = '';
  let cursor = 0;
  for (const range of merged) {
    output += text.slice(cursor, range.start);
    output += REDACTED_VALUE;
    cursor = range.end;
  }
  output += text.slice(cursor);
  return output.length > MAX_SERIALIZED_STRING_LENGTH
    ? `${output.slice(0, MAX_SERIALIZED_STRING_LENGTH)}${TRUNCATED_VALUE}`
    : output;
}

type JsonRecord = { readonly [key: string]: JsonValue };

function isJsonArray(value: JsonValue): value is readonly JsonValue[] {
  return Array.isArray(value);
}

function isJsonRecord(value: JsonValue): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitizeJsonValue(value: JsonValue, secrets: readonly string[], depth: number): JsonValue {
  if (typeof value === 'string') return redactText(value, secrets);
  if (value === null || typeof value === 'number' || typeof value === 'boolean') return value;
  if (depth >= MAX_SERIALIZED_DEPTH) return TRUNCATED_VALUE;

  if (isJsonArray(value)) {
    const sanitized = value
      .slice(0, MAX_SERIALIZED_ENTRIES)
      .map((item) => sanitizeJsonValue(item, secrets, depth + 1));
    if (value.length > MAX_SERIALIZED_ENTRIES) sanitized.push(TRUNCATED_VALUE);
    return sanitized;
  }

  if (!isJsonRecord(value)) return TRUNCATED_VALUE;
  const sanitized: Record<string, JsonValue> = {};
  const keys = Object.keys(value);
  for (const key of keys.slice(0, MAX_SERIALIZED_ENTRIES)) {
    const nestedValue = value[key];
    if (nestedValue === undefined) continue;
    const safeKey = redactText(key, secrets).slice(0, 128);
    sanitized[safeKey] = isSensitiveKey(key)
      ? REDACTED_VALUE
      : sanitizeJsonValue(nestedValue, secrets, depth + 1);
  }
  if (keys.length > MAX_SERIALIZED_ENTRIES) sanitized['__truncated'] = true;
  return sanitized;
}

function sanitizeError(error: NormalizedError, secrets: readonly string[]): NormalizedError {
  const sanitized: Record<string, unknown> = {
    code: error.code,
    message: redactText(error.message, secrets),
    retryability: error.retryability,
  };
  if (error.status !== undefined) sanitized['status'] = error.status;
  if (error.details !== undefined) {
    sanitized['details'] = sanitizeJsonValue(error.details, secrets, 0);
  }
  return NormalizedErrorSchema.parse(sanitized);
}

export function redactResult(result: unknown, options: unknown = {}): ResultEnvelope {
  const parsed = ResultEnvelopeSchema.parse(result);
  const parsedOptions = ResultSerializationOptionsSchema.parse(options);
  const secrets = parsedOptions.recognizedSecrets ?? [];

  if (parsed.outcome === 'success') {
    const safe: Record<string, unknown> = {
      version: parsed.version,
      operationId: parsed.operationId,
      outcome: parsed.outcome,
    };
    if (parsed.value !== undefined) safe['value'] = sanitizeJsonValue(parsed.value, secrets, 0);
    return ResultEnvelopeSchema.parse(safe);
  }

  if (parsed.outcome === 'error') {
    return ResultEnvelopeSchema.parse({
      version: parsed.version,
      operationId: parsed.operationId,
      outcome: parsed.outcome,
      error: sanitizeError(parsed.error, secrets),
    });
  }

  return ResultEnvelopeSchema.parse({
    version: parsed.version,
    operationId: parsed.operationId,
    outcome: parsed.outcome,
    error: sanitizeError(parsed.error, secrets),
    items: parsed.items.map((item) => {
      if (item.outcome === 'success') {
        const safe: Record<string, unknown> = { index: item.index, outcome: item.outcome };
        if (item.value !== undefined) safe['value'] = sanitizeJsonValue(item.value, secrets, 0);
        return safe;
      }
      return {
        index: item.index,
        outcome: item.outcome,
        error: sanitizeError(item.error, secrets),
      };
    }),
  });
}

export function successResult(operationId: string, value?: JsonValue): ResultEnvelope {
  const result =
    value === undefined
      ? { version: 1 as const, operationId, outcome: 'success' as const }
      : { version: 1 as const, operationId, outcome: 'success' as const, value };
  return ResultEnvelopeSchema.parse(result);
}

export function errorResult(operationId: string, error: NormalizedError): ResultEnvelope {
  return ResultEnvelopeSchema.parse({ version: 1, operationId, outcome: 'error', error });
}

export function partialResult(
  operationId: string,
  items: ReadonlyArray<BatchItem>,
): ResultEnvelope {
  return ResultEnvelopeSchema.parse({
    version: 1,
    operationId,
    outcome: 'partial',
    error: {
      code: ERROR_CODES.PARTIAL_BATCH,
      message: 'one or more batch items did not complete successfully',
      retryability: 'after-reconciliation',
    },
    items,
  });
}

export function serializeResult(result: unknown, options: unknown = {}): string {
  const serialized = JSON.stringify(redactResult(result, options));
  if (new TextEncoder().encode(serialized).byteLength > MAX_SERIALIZED_BYTES) {
    throw new Error('serialized result exceeds safe size limit');
  }
  return serialized;
}
