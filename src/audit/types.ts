import type { AuditMetadata } from '../contracts/audit.js';

export type AuditEvent = AuditMetadata;

export interface AuditSink {
  append?(event: AuditMetadata): void | Promise<void>;
  write?(event: AuditMetadata): void | Promise<void>;
}

export type AuditEventSink = AuditSink | ((event: AuditMetadata) => void | Promise<void>);

export type AuditSanitizationOptions = {
  readonly recognizedSecrets?: readonly string[];
};

export type MemoryAuditSinkOptions = AuditSanitizationOptions & {
  readonly maxEvents?: number;
};

export type FileAuditSinkOptions = AuditSanitizationOptions & {
  readonly maxBytes?: number;
};
