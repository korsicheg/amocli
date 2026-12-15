import { ERROR_CODES } from '../contracts/result.js';

export class AuditValidationError extends Error {
  readonly code = ERROR_CODES.VALIDATION_ERROR;
  readonly errorCode = ERROR_CODES.VALIDATION_ERROR;

  constructor(message = 'audit metadata is invalid') {
    super(message);
    this.name = 'AuditValidationError';
  }
}

export class AuditSinkError extends Error {
  readonly code = ERROR_CODES.UPSTREAM_FAILURE;
  readonly errorCode = ERROR_CODES.UPSTREAM_FAILURE;

  constructor(message = 'audit sink failed') {
    super(message);
    this.name = 'AuditSinkError';
  }
}
