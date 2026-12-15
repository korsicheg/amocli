import {
  ERROR_CODES,
  NormalizedErrorSchema,
  type ErrorCode,
  type ErrorRetryability,
  type NormalizedError,
} from '../contracts/result.js';

export class ExecutorConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ExecutorConfigurationError';
  }
}

export class ExecutorValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ExecutorValidationError';
  }
}

const ERROR_MESSAGES: Record<ErrorCode, string> = {
  [ERROR_CODES.POLICY_DENIED]: 'request requires server-side confirmation',
  [ERROR_CODES.VALIDATION_ERROR]: 'request arguments are invalid',
  [ERROR_CODES.AUTHENTICATION_ERROR]: 'authentication failed',
  [ERROR_CODES.FEATURE_UNAVAILABLE]: 'operation is unavailable',
  [ERROR_CODES.THROTTLED]: 'request was throttled',
  [ERROR_CODES.TIMEOUT]: 'request timed out',
  [ERROR_CODES.UNKNOWN_OUTCOME]: 'mutation dispatch outcome is unknown',
  [ERROR_CODES.UPSTREAM_FAILURE]: 'upstream request failed',
  [ERROR_CODES.PARTIAL_BATCH]: 'one or more batch items did not complete successfully',
};

export function executorError<const Code extends ErrorCode>(
  code: Code,
  retryability: ErrorRetryability,
  status?: number,
  reason?: string,
  details?: Readonly<Record<string, string>>,
): NormalizedError & { readonly code: Code } {
  const safeDetails =
    reason === undefined && details === undefined
      ? undefined
      : { ...(reason === undefined ? {} : { reason }), ...(details ?? {}) };
  return NormalizedErrorSchema.parse({
    code,
    message: ERROR_MESSAGES[code],
    retryability,
    ...(status === undefined ? {} : { status }),
    ...(safeDetails === undefined ? {} : { details: safeDetails }),
  }) as NormalizedError & { readonly code: Code };
}

export function validationResultError(reason = 'invalid-request'): NormalizedError {
  return executorError(ERROR_CODES.VALIDATION_ERROR, 'never', undefined, reason);
}

export function unavailableResultError(
  reason: string,
  coverage?: Readonly<Record<string, string>>,
): NormalizedError {
  return executorError(ERROR_CODES.FEATURE_UNAVAILABLE, 'never', undefined, reason, coverage);
}

export function transportResultError(
  code: ErrorCode,
  mutation: boolean,
  status?: number,
  reason = 'transport-failure',
): NormalizedError {
  if (code === ERROR_CODES.UNKNOWN_OUTCOME) {
    return executorError(code, 'after-reconciliation', status, reason);
  }
  if (code === ERROR_CODES.TIMEOUT) {
    return executorError(code, mutation ? 'after-reconciliation' : 'safe', status, reason);
  }
  if (code === ERROR_CODES.THROTTLED) {
    return executorError(code, mutation ? 'never' : 'safe', status, reason);
  }
  return executorError(code, 'never', status, reason);
}

export function errorCodeFromUnknown(value: unknown): ErrorCode | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const code = (value as Record<string, unknown>)['code'];
  return typeof code === 'string' && Object.values(ERROR_CODES).includes(code as ErrorCode)
    ? (code as ErrorCode)
    : undefined;
}
