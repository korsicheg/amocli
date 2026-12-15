import { ERROR_CODES, NormalizedErrorSchema, type NormalizedError } from '../contracts/result.js';
import type { OperationMetadata } from '../contracts/operation.js';
import type { ExternalEffectClass, RateLimit } from '../contracts/risk.js';
import type { RegistryOperation } from '../registry/types.js';

export const CONFIRMATION_REASONS = Object.freeze({
  NON_READ_EFFECT: 'non-read-effect',
  EXTERNAL_EFFECT: 'external-effect',
  SALESBOT_FAMILY: 'salesbot-family',
  WEBHOOK_SUBSCRIPTION: 'webhook-subscription',
} as const);

export type ConfirmationReason = (typeof CONFIRMATION_REASONS)[keyof typeof CONFIRMATION_REASONS];

export type ConfirmationClassification = {
  readonly operationId: OperationMetadata['id'];
  readonly family: string;
  readonly effect: OperationMetadata['risk']['effect'];
  readonly externalEffect: ExternalEffectClass;
  readonly required: boolean;
  readonly reasons: readonly ConfirmationReason[];
  readonly rateLimit: RateLimit;
};

const RATE_LIMITS: Record<ExternalEffectClass, RateLimit> = {
  none: { maxRequestsPerSecond: 6, burst: 32 },
  'internal-crm-change': { maxRequestsPerSecond: 4, burst: 16 },
  'association-change': { maxRequestsPerSecond: 4, burst: 16 },
  'account-configuration-change': { maxRequestsPerSecond: 2, burst: 8 },
  'financial-record-change': { maxRequestsPerSecond: 2, burst: 8 },
  'file-data-change': { maxRequestsPerSecond: 2, burst: 8 },
  'creates-public-link': { maxRequestsPerSecond: 1, burst: 4 },
  'may-contact-recipient': { maxRequestsPerSecond: 1, burst: 2 },
  'external-message-or-channel-change': { maxRequestsPerSecond: 1, burst: 1 },
};

function metadataFor(operation: OperationMetadata | RegistryOperation): OperationMetadata {
  return 'metadata' in operation ? operation.metadata : operation;
}

function isWebhookSubscription(metadata: OperationMetadata): boolean {
  if (metadata.family !== 'webhooks') return false;
  return /subscribe|unsubscribe/iu.test(
    `${metadata.sourceOperationId ?? ''} ${metadata.title ?? ''} ${metadata.path}`,
  );
}

export function classifyConfirmation(
  operation: OperationMetadata | RegistryOperation,
): ConfirmationClassification {
  const metadata = metadataFor(operation);
  const reasons: ConfirmationReason[] = [];
  if (metadata.risk.effect !== 'read') reasons.push(CONFIRMATION_REASONS.NON_READ_EFFECT);
  if (metadata.risk.externalEffect !== 'none') reasons.push(CONFIRMATION_REASONS.EXTERNAL_EFFECT);
  if (metadata.family.toLowerCase().includes('salesbot')) {
    reasons.push(CONFIRMATION_REASONS.SALESBOT_FAMILY);
  }
  if (isWebhookSubscription(metadata)) reasons.push(CONFIRMATION_REASONS.WEBHOOK_SUBSCRIPTION);
  return Object.freeze({
    operationId: metadata.id,
    family: metadata.family,
    effect: metadata.risk.effect,
    externalEffect: metadata.risk.externalEffect,
    required: reasons.length > 0,
    reasons: Object.freeze(reasons),
    rateLimit: Object.freeze({ ...RATE_LIMITS[metadata.risk.externalEffect] }),
  });
}

export function confirmationRequiredError(): NormalizedError {
  return NormalizedErrorSchema.parse({
    code: ERROR_CODES.POLICY_DENIED,
    message: 'server-side confirmation is required before dispatch',
    retryability: 'never',
    details: { reason: 'confirmation-required' },
  });
}
