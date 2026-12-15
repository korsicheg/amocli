import { createHash } from 'node:crypto';
import { AuditMetadataSchema, type AuditMetadata } from '../contracts/audit.js';
import { AuditSanitizationOptionsSchema } from './options.js';
import { AuditValidationError } from './errors.js';
import { redactAuditText } from './redaction.js';
import type { AuditEvent } from './types.js';

const MAX_EVENT_BYTES = 16 * 1024;
const DANGEROUS_KEYS = new Set(['__proto__', 'prototype', 'constructor']);

function isSafeMetadataObject(input: unknown): input is Record<string, unknown> {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return false;
  let prototype: object | null;
  try {
    prototype = Reflect.getPrototypeOf(input);
  } catch {
    return false;
  }
  if (prototype !== Object.prototype && prototype !== null) return false;
  for (const key of Reflect.ownKeys(input)) {
    if (typeof key !== 'string' || DANGEROUS_KEYS.has(key)) return false;
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (!descriptor || !('value' in descriptor)) return false;
  }
  return true;
}

const AUDIT_METADATA_KEYS = [
  'version',
  'timestamp',
  'correlationId',
  'accountId',
  'operationId',
  'outcome',
  'errorCode',
  'httpStatus',
  'attempt',
  'durationMs',
  'itemCount',
  'byteCount',
] as const;

function ownMetadataObject(
  input: Record<string, unknown>,
  knownKeys: readonly string[] = [],
): Record<string, unknown> {
  const copy: Record<string, unknown> = {};
  for (const key of Object.keys(input)) {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    copy[key] = descriptor?.value;
  }
  for (const key of knownKeys) {
    if (!Object.hasOwn(copy, key)) copy[key] = undefined;
  }
  return copy;
}

function parseSecrets(options: unknown): readonly string[] {
  const value =
    options !== null && typeof options === 'object' && !Array.isArray(options)
      ? ownMetadataObject(options as Record<string, unknown>, ['recognizedSecrets'])
      : options;
  const parsed = AuditSanitizationOptionsSchema.safeParse(value);
  if (!parsed.success) throw new AuditValidationError('audit sanitization options are invalid');
  return parsed.data.recognizedSecrets ?? [];
}

function boundedCorrelationId(value: string): string {
  if (value.length <= 128) return value;
  return `redacted-${createHash('sha256').update(value).digest('hex')}`;
}

function redactMetadata(parsed: AuditMetadata, secrets: readonly string[]): AuditMetadata {
  const safe: Record<string, unknown> = { ...parsed };
  const redactedCorrelationId = redactAuditText(parsed.correlationId, secrets);
  safe['correlationId'] = boundedCorrelationId(
    redactedCorrelationId.length === 0 ? 'redacted' : redactedCorrelationId,
  );

  const redactedOperationId = redactAuditText(parsed.operationId);
  if (redactedOperationId !== parsed.operationId) {
    throw new AuditValidationError('audit operation ID contains sensitive data');
  }

  const redactedAccountId = redactAuditText(parsed.accountId);
  if (redactedAccountId !== parsed.accountId) {
    throw new AuditValidationError('audit account ID contains sensitive data');
  }
  return AuditMetadataSchema.parse(safe);
}

export function sanitizeAuditMetadata(input: unknown, options: unknown = {}): AuditMetadata {
  const safeObject = (() => {
    try {
      return isSafeMetadataObject(input);
    } catch {
      return false;
    }
  })();
  if (!safeObject) throw new AuditValidationError();
  const parsed = AuditMetadataSchema.safeParse(
    ownMetadataObject(input as Record<string, unknown>, AUDIT_METADATA_KEYS),
  );
  if (!parsed.success) throw new AuditValidationError();
  const secrets = parseSecrets(options);
  return redactMetadata(parsed.data, secrets);
}

export function createAuditEvent(input: unknown, options: unknown = {}): AuditEvent {
  return sanitizeAuditMetadata(input, options);
}

export function serializeAuditEvent(input: unknown, options: unknown = {}): string {
  const serialized = JSON.stringify(sanitizeAuditMetadata(input, options));
  if (new TextEncoder().encode(serialized).byteLength > MAX_EVENT_BYTES) {
    throw new AuditValidationError('audit event exceeds safe size limit');
  }
  return serialized;
}

export const AUDIT_EVENT_MAX_BYTES = MAX_EVENT_BYTES;
export const AuditEventSchema = AuditMetadataSchema;
