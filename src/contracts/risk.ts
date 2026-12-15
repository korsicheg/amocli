import { z } from 'zod';

export const RiskEffectSchema = z.enum([
  'read',
  'create-or-action',
  'update',
  'link-or-replace',
  'delete-or-unlink',
  'unknown',
]);
export type RiskEffect = z.infer<typeof RiskEffectSchema>;

export const RiskLevelSchema = z.enum(['low', 'medium', 'high']);
export type RiskLevel = z.infer<typeof RiskLevelSchema>;

export const ConfirmationRequirementSchema = z.enum(['never', 'conditional', 'required', 'always']);
export type ConfirmationRequirement = z.infer<typeof ConfirmationRequirementSchema>;

export const ExternalEffectClassSchema = z.enum([
  'none',
  'internal-crm-change',
  'association-change',
  'account-configuration-change',
  'financial-record-change',
  'file-data-change',
  'creates-public-link',
  'may-contact-recipient',
  'external-message-or-channel-change',
]);
export type ExternalEffectClass = z.infer<typeof ExternalEffectClassSchema>;

export const RateLimitSchema = z
  .object({
    maxRequestsPerSecond: z.number().positive().lt(7),
    burst: z.number().int().positive().max(32),
  })
  .strict();
export type RateLimit = z.infer<typeof RateLimitSchema>;

export const RiskClassificationSchema = z
  .object({
    effect: RiskEffectSchema,
    level: RiskLevelSchema,
    reversible: z.boolean(),
    blastRadius: z.string().min(1),
    externalEffect: ExternalEffectClassSchema,
    confirmation: ConfirmationRequirementSchema,
  })
  .strict();
export type RiskClassification = z.infer<typeof RiskClassificationSchema>;
