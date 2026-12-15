import { z } from 'zod';
import {
  CredentialAudienceSchema,
  OriginAudienceBindingSchema,
  OriginUrlSchema,
  ServiceOriginSchema,
} from './origin.js';
import { CallableHttpMethodSchema } from './operation.js';
import { RiskEffectSchema } from './risk.js';

export const RetryModeSchema = z.enum(['none', 'safe-only']);
export type RetryMode = z.infer<typeof RetryModeSchema>;

export const RetryPolicySchema = z
  .object({
    mode: RetryModeSchema,
    maxAttempts: z.number().int().min(1).max(8),
    totalDeadlineMs: z.number().int().positive(),
    baseDelayMs: z.number().int().nonnegative(),
    maxDelayMs: z.number().int().positive(),
    retryableMethods: z.array(CallableHttpMethodSchema).min(1),
    retryableEffects: z.array(RiskEffectSchema).min(1),
    retryableStatusCodes: z.array(z.number().int().min(400).max(599)).min(1),
    honorRetryAfter: z.boolean(),
  })
  .strict()
  .superRefine((policy, context) => {
    if (policy.maxDelayMs < policy.baseDelayMs) {
      context.addIssue({
        code: 'custom',
        path: ['maxDelayMs'],
        message: 'maxDelayMs must be greater than or equal to baseDelayMs',
      });
    }
    if (new Set(policy.retryableMethods).size !== policy.retryableMethods.length) {
      context.addIssue({
        code: 'custom',
        path: ['retryableMethods'],
        message: 'retryable methods must be unique',
      });
    }
    if (new Set(policy.retryableEffects).size !== policy.retryableEffects.length) {
      context.addIssue({
        code: 'custom',
        path: ['retryableEffects'],
        message: 'retryable effects must be unique',
      });
    }
    if (new Set(policy.retryableStatusCodes).size !== policy.retryableStatusCodes.length) {
      context.addIssue({
        code: 'custom',
        path: ['retryableStatusCodes'],
        message: 'retryable status codes must be unique',
      });
    }
    if (policy.mode === 'none' && policy.maxAttempts !== 1) {
      context.addIssue({
        code: 'custom',
        path: ['maxAttempts'],
        message: 'a non-retrying policy must have one attempt',
      });
    }
    if (
      policy.mode === 'safe-only' &&
      policy.retryableEffects.some((effect) => effect !== 'read')
    ) {
      context.addIssue({
        code: 'custom',
        path: ['retryableEffects'],
        message: 'safe-only retries may only include read effects',
      });
    }
    if (policy.mode === 'safe-only' && policy.retryableMethods.some((method) => method !== 'GET')) {
      context.addIssue({
        code: 'custom',
        path: ['retryableMethods'],
        message: 'safe-only retries may only include GET requests',
      });
    }
  });
export type RetryPolicy = z.infer<typeof RetryPolicySchema>;

export const RedirectModeSchema = z.enum(['error', 'manual']);
export type RedirectMode = z.infer<typeof RedirectModeSchema>;

export const CredentialForwardingSchema = z.enum(['never', 'same-origin-only']);
export type CredentialForwarding = z.infer<typeof CredentialForwardingSchema>;

export const RedirectPolicySchema = z
  .object({
    mode: RedirectModeSchema,
    maxHops: z.number().int().min(0).max(5),
    allowOriginChange: z.literal(false),
    credentialForwarding: CredentialForwardingSchema,
  })
  .strict()
  .superRefine((policy, context) => {
    if (policy.mode === 'error' && policy.maxHops !== 0) {
      context.addIssue({
        code: 'custom',
        path: ['maxHops'],
        message: 'redirect:error must not allow redirect hops',
      });
    }
    if (policy.mode === 'manual' && policy.maxHops === 0) {
      context.addIssue({
        code: 'custom',
        path: ['maxHops'],
        message: 'manual redirect handling requires a positive hop limit',
      });
    }
  });
export type RedirectPolicy = z.infer<typeof RedirectPolicySchema>;

export const HostPolicySchema = z
  .object({
    serviceOrigin: ServiceOriginSchema,
    credentialAudience: CredentialAudienceSchema,
    allowedBaseUrl: OriginUrlSchema,
    redirect: RedirectPolicySchema,
  })
  .strict()
  .superRefine((policy, context) => {
    const binding = OriginAudienceBindingSchema.safeParse({
      serviceOrigin: policy.serviceOrigin,
      credentialAudience: policy.credentialAudience,
      baseUrl: policy.allowedBaseUrl,
    });
    if (!binding.success) {
      context.addIssue({
        code: 'custom',
        path: ['credentialAudience'],
        message: 'service origin and credential audience are not an allowed pair',
      });
    }
  });
export type HostPolicy = z.infer<typeof HostPolicySchema>;
