import { z } from 'zod';

export const ScopeStateSchema = z.enum(['included', 'deferred', 'excluded-with-reason']);
export type ScopeState = z.infer<typeof ScopeStateSchema>;

export const ImplementationStateSchema = z.enum([
  'missing',
  'descriptor',
  'custom-workflow',
  'implemented',
]);
export type ImplementationState = z.infer<typeof ImplementationStateSchema>;

export const VerificationStateSchema = z.enum([
  'untested',
  'schema-tested',
  'wire-tested',
  'live-verified',
]);
export type VerificationState = z.infer<typeof VerificationStateSchema>;

export const AvailabilityStateSchema = z.enum(['documented', 'feature-gated', 'unknown']);
export type AvailabilityState = z.infer<typeof AvailabilityStateSchema>;

export const CoverageStateSchema = z
  .object({
    scope: ScopeStateSchema,
    implementation: ImplementationStateSchema,
    verification: VerificationStateSchema,
    availability: AvailabilityStateSchema,
  })
  .strict();
export type CoverageState = z.infer<typeof CoverageStateSchema>;
