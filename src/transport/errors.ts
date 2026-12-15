import type { ErrorCode, ErrorRetryability } from '../contracts/index.js';

export class TransportError extends Error {
  readonly code: ErrorCode;
  readonly retryability: ErrorRetryability;
  readonly status?: number;

  constructor(code: ErrorCode, message: string, retryability: ErrorRetryability, status?: number) {
    super(message);
    this.name = 'TransportError';
    this.code = code;
    this.retryability = retryability;
    if (status !== undefined) this.status = status;
  }
}

export function validationError(message: string): TransportError {
  return new TransportError('VALIDATION_ERROR', message, 'never');
}

export function timeoutError(message: string, mutation: boolean): TransportError {
  return new TransportError(
    mutation ? 'UNKNOWN_OUTCOME' : 'TIMEOUT',
    mutation ? 'mutation dispatch outcome is unknown' : message,
    mutation ? 'after-reconciliation' : 'safe',
  );
}

export function upstreamError(message: string, mutation: boolean, status?: number): TransportError {
  return new TransportError(
    mutation ? 'UNKNOWN_OUTCOME' : 'UPSTREAM_FAILURE',
    mutation ? 'mutation dispatch outcome is unknown' : message,
    mutation ? 'after-reconciliation' : 'never',
    status,
  );
}
