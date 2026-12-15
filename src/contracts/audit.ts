import { z } from 'zod';
import { AccountIdSchema } from './account.js';
import { ErrorCodeSchema } from './result.js';
import { OperationIdSchema } from './operation.js';

export const CorrelationIdSchema = z.string().min(1).max(128);
export type CorrelationId = z.infer<typeof CorrelationIdSchema>;

export const AuditOutcomeSchema = z.enum([
  'allowed',
  'denied',
  'dispatched',
  'completed',
  'failed',
]);
export type AuditOutcome = z.infer<typeof AuditOutcomeSchema>;

export const AuditMetadataSchema = z
  .object({
    version: z.literal(1),
    timestamp: z.string().datetime({ offset: true }),
    correlationId: CorrelationIdSchema,
    accountId: AccountIdSchema,
    operationId: OperationIdSchema,
    outcome: AuditOutcomeSchema,
    errorCode: ErrorCodeSchema.optional(),
    httpStatus: z.number().int().min(0).max(599).optional(),
    attempt: z.number().int().positive().optional(),
    durationMs: z.number().int().nonnegative().optional(),
    itemCount: z.number().int().nonnegative().optional(),
    byteCount: z.number().int().nonnegative().optional(),
  })
  .strict();
export type AuditMetadata = z.infer<typeof AuditMetadataSchema>;

export function serializeAuditMetadata(metadata: AuditMetadata): string {
  return JSON.stringify(AuditMetadataSchema.parse(metadata));
}
