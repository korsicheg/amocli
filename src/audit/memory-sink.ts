import type { AuditMetadata } from '../contracts/audit.js';
import { AuditValidationError } from './errors.js';
import { sanitizeAuditMetadata } from './metadata.js';
import { MemoryAuditSinkOptionsSchema } from './options.js';
import type { AuditSanitizationOptions, MemoryAuditSinkOptions, AuditSink } from './types.js';
import { deepFreeze } from './validation.js';

const DEFAULT_MAX_EVENTS = 1_000;

export class MemoryAuditSink implements AuditSink {
  private readonly records: AuditMetadata[] = [];
  private readonly maxEvents: number;
  private readonly sanitizationOptions: AuditSanitizationOptions;

  constructor(options: MemoryAuditSinkOptions = {}) {
    const parsed = MemoryAuditSinkOptionsSchema.safeParse(options);
    if (!parsed.success) throw new AuditValidationError('audit memory sink options are invalid');
    const maxEvents = parsed.data.maxEvents ?? DEFAULT_MAX_EVENTS;
    this.maxEvents = maxEvents;
    this.sanitizationOptions =
      parsed.data.recognizedSecrets === undefined
        ? {}
        : { recognizedSecrets: parsed.data.recognizedSecrets };
  }

  append(event: AuditMetadata): void {
    if (this.records.length >= this.maxEvents) {
      throw new AuditValidationError('audit memory sink limit exceeded');
    }
    const safe = sanitizeAuditMetadata(event, this.sanitizationOptions);
    this.records.push(deepFreeze(safe));
  }

  write(event: AuditMetadata): void {
    this.append(event);
  }

  events(): readonly AuditMetadata[] {
    return this.records.slice();
  }

  clear(): void {
    this.records.length = 0;
  }
}

export function createMemoryAuditSink(options: MemoryAuditSinkOptions = {}): MemoryAuditSink {
  return new MemoryAuditSink(options);
}
