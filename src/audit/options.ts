import { z } from 'zod';

const RecognizedSecretsSchema = z.array(z.string().min(1).max(4_096)).max(64).optional();

export const AuditSanitizationOptionsSchema = z
  .object({
    recognizedSecrets: RecognizedSecretsSchema,
  })
  .strict();

export const MemoryAuditSinkOptionsSchema = z
  .object({
    recognizedSecrets: RecognizedSecretsSchema,
    maxEvents: z.number().int().min(1).max(100_000).optional(),
  })
  .strict();

export const FileAuditSinkOptionsSchema = z
  .object({
    recognizedSecrets: RecognizedSecretsSchema,
    maxBytes: z
      .number()
      .finite()
      .int()
      .min(1)
      .max(1024 * 1024 * 1024)
      .optional(),
  })
  .strict();
