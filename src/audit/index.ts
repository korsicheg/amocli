import type { AuditMetadata } from '../contracts/audit.js';
import { AuditValidationError } from './errors.js';
import { sanitizeAuditMetadata } from './metadata.js';
import { deepFreeze } from './validation.js';
import type { AuditEventSink } from './types.js';

export * from './errors.js';
export * from './file-sink.js';
export * from './memory-sink.js';
export * from './metadata.js';
export * from './options.js';
export * from './redaction.js';
export * from './types.js';

export async function appendAuditEvent(
  sink: AuditEventSink,
  input: unknown,
  options: unknown = {},
): Promise<void> {
  const event = deepFreeze(sanitizeAuditMetadata(input, options));
  if (typeof sink === 'function') {
    await sink(event);
    return;
  }
  if (sink === null || typeof sink !== 'object') {
    throw new AuditValidationError('audit sink is invalid');
  }
  if ('append' in sink && typeof sink.append === 'function') {
    await sink.append(event);
    return;
  }
  if ('write' in sink && typeof sink.write === 'function') {
    await sink.write(event);
    return;
  }
  throw new AuditValidationError('audit sink is invalid');
}

export const emitAuditEvent = appendAuditEvent;
export const writeAuditEvent = appendAuditEvent;

export function auditEventMetadata(event: AuditMetadata): AuditMetadata {
  return sanitizeAuditMetadata(event);
}
