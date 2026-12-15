import { describe, expect, it } from 'vitest';
import {
  AuditMetadataSchema,
  BatchItemSchema,
  CancellationContextSchema,
  ErrorCodeSchema,
  HostPolicySchema,
  JsonValueSchema,
  RedirectPolicySchema,
  RequestBodySchema,
  RequestContractSchema,
  RequestContentSchema,
  RetryPolicySchema,
  ResultEnvelopeSchema,
  NormalizedErrorSchema,
  redactResult,
  deadlineFromNow,
  hasRequestArgument,
  isDeadlineExceeded,
  parseRequestArguments,
  requestArgumentValue,
  serializeAuditMetadata,
  serializeResult,
  successResult,
  errorResult,
  partialResult,
  type JsonValue,
} from '../../src/contracts/index.js';
import {
  auditMetadata,
  credential,
  jsonRequestContent,
  readOperationId,
  requestArguments,
  retryPolicy,
} from './fixtures/contracts.fixture.js';

type JsonRecord = { readonly [key: string]: JsonValue };

function isJsonRecord(value: JsonValue): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asRecord(value: JsonValue | undefined): JsonRecord {
  if (value === undefined || !isJsonRecord(value)) throw new Error('expected a JSON record');
  return value;
}

describe('request, transport, result, audit, and cancellation contracts', () => {
  it('preserves absence, null, false, numeric strings, numbers, and root arrays', () => {
    const parsed = parseRequestArguments({ ...requestArguments, explicitUndefined: undefined });

    expect(hasRequestArgument(parsed, 'missing')).toBe(false);
    expect(hasRequestArgument(parsed, 'explicitUndefined')).toBe(true);
    expect(requestArgumentValue(parsed, 'nullValue')).toBeNull();
    expect(requestArgumentValue(parsed, 'falseValue')).toBe(false);
    expect(requestArgumentValue(parsed, 'zeroValue')).toBe(0);
    expect(requestArgumentValue(parsed, 'numericStringValue')).toBe('10');
    expect(JsonValueSchema.parse(requestArgumentValue(parsed, 'rootArrayValue'))).toEqual([
      null,
      false,
      '10',
      0,
    ]);
  });

  it('distinguishes absent bodies from explicit JSON null and validates content contracts', () => {
    expect(RequestBodySchema.parse({ kind: 'absent' })).toEqual({ kind: 'absent' });
    expect(RequestBodySchema.parse({ kind: 'json', value: null })).toEqual({
      kind: 'json',
      value: null,
    });
    expect(RequestBodySchema.parse({ kind: 'json', value: [false, '10', 0] })).toEqual({
      kind: 'json',
      value: [false, '10', 0],
    });
    expect(RequestContentSchema.parse(jsonRequestContent)).toEqual(jsonRequestContent);
    expect(
      RequestContentSchema.safeParse({ body: { kind: 'json', value: null }, unexpected: true })
        .success,
    ).toBe(false);
  });

  it('allows duplicate form fields as separate deterministic entries', () => {
    expect(
      RequestBodySchema.parse({
        kind: 'urlencoded',
        fields: [
          { name: 'tag', value: 'one' },
          { name: 'tag', value: 'two' },
          { name: 'enabled', value: false },
          { name: 'limit', value: '10' },
        ],
      }),
    ).toEqual({
      kind: 'urlencoded',
      fields: [
        { name: 'tag', value: 'one' },
        { name: 'tag', value: 'two' },
        { name: 'enabled', value: false },
        { name: 'limit', value: '10' },
      ],
    });
  });

  it('freezes retry, redirect, and host safety boundaries', () => {
    expect(RetryPolicySchema.safeParse(retryPolicy).success).toBe(true);
    expect(RetryPolicySchema.safeParse({ ...retryPolicy, maxDelayMs: 99 }).success).toBe(false);
    expect(
      RedirectPolicySchema.safeParse({
        mode: 'error',
        maxHops: 0,
        allowOriginChange: false,
        credentialForwarding: 'never',
      }).success,
    ).toBe(true);
    expect(
      RedirectPolicySchema.safeParse({
        mode: 'manual',
        maxHops: 1,
        allowOriginChange: true,
        credentialForwarding: 'same-origin-only',
      }).success,
    ).toBe(false);
    expect(
      HostPolicySchema.safeParse({
        serviceOrigin: 'account-subdomain',
        credentialAudience: 'crm-service',
        allowedBaseUrl: 'https://example.amocrm.ru/',
        redirect: {
          mode: 'error',
          maxHops: 0,
          allowOriginChange: false,
          credentialForwarding: 'never',
        },
      }).success,
    ).toBe(true);
    expect(
      HostPolicySchema.safeParse({
        serviceOrigin: 'account-subdomain',
        credentialAudience: 'files-service',
        allowedBaseUrl: 'https://example.amocrm.ru/',
        redirect: {
          mode: 'error',
          maxHops: 0,
          allowOriginChange: false,
          credentialForwarding: 'never',
        },
      }).success,
    ).toBe(false);
  });

  it('normalizes success, stable failures, and partial batch outcomes', () => {
    const success = successResult(readOperationId, [false, '10']);
    const failure = errorResult(readOperationId, {
      code: 'POLICY_DENIED',
      message: 'server-side confirmation is required before dispatch',
      retryability: 'never',
      details: { reason: 'confirmation-required' },
    });
    const partial = partialResult(readOperationId, [
      { index: 0, outcome: 'success', value: { id: '1' } },
      {
        index: 1,
        outcome: 'error',
        error: {
          code: 'UPSTREAM_FAILURE',
          message: 'upstream rejected the item',
          retryability: 'safe',
        },
      },
    ]);

    expect(success).toEqual({
      version: 1,
      operationId: readOperationId,
      outcome: 'success',
      value: [false, '10'],
    });
    expect(failure.outcome).toBe('error');
    expect(partial.outcome).toBe('partial');
    if (failure.outcome === 'error' && partial.outcome === 'partial') {
      expect(failure.error.code).toBe('POLICY_DENIED');
      expect(partial.error.code).toBe('PARTIAL_BATCH');
      expect(partial.items).toHaveLength(2);
    }
    expect(ResultEnvelopeSchema.safeParse(success).success).toBe(true);
    expect(ResultEnvelopeSchema.safeParse(failure).success).toBe(true);
    expect(ResultEnvelopeSchema.safeParse(partial).success).toBe(true);
    expect(ErrorCodeSchema.options).toEqual([
      'POLICY_DENIED',
      'VALIDATION_ERROR',
      'AUTHENTICATION_ERROR',
      'FEATURE_UNAVAILABLE',
      'THROTTLED',
      'TIMEOUT',
      'UNKNOWN_OUTCOME',
      'UPSTREAM_FAILURE',
      'PARTIAL_BATCH',
    ]);
    expect(
      ResultEnvelopeSchema.safeParse({ version: 1, operationId: readOperationId, outcome: 'error' })
        .success,
    ).toBe(false);
  });

  it('rejects invalid partial and misplaced outcome codes', () => {
    const partialError = {
      version: 1,
      operationId: readOperationId,
      outcome: 'partial',
      error: {
        code: 'PARTIAL_BATCH',
        message: 'batch was not fully completed',
        retryability: 'after-reconciliation',
      },
      items: [
        { index: 0, outcome: 'success', value: { id: '1' } },
        {
          index: 1,
          outcome: 'error',
          error: { code: 'UPSTREAM_FAILURE', message: 'failed', retryability: 'safe' },
        },
      ],
    };

    expect(ResultEnvelopeSchema.safeParse(partialError).success).toBe(true);
    expect(
      ResultEnvelopeSchema.safeParse({
        ...partialError,
        items: [{ index: 0, outcome: 'success', value: 1 }],
      }).success,
    ).toBe(false);
    expect(
      ResultEnvelopeSchema.safeParse({
        ...partialError,
        items: [
          {
            index: 0,
            outcome: 'error',
            error: { code: 'UPSTREAM_FAILURE', message: 'failed', retryability: 'safe' },
          },
        ],
      }).success,
    ).toBe(false);
    expect(
      ResultEnvelopeSchema.safeParse({
        version: 1,
        operationId: readOperationId,
        outcome: 'error',
        error: { code: 'PARTIAL_BATCH', message: 'wrong location', retryability: 'never' },
      }).success,
    ).toBe(false);
    expect(
      BatchItemSchema.safeParse({
        index: 0,
        outcome: 'error',
        error: {
          code: 'UNKNOWN_OUTCOME',
          message: 'wrong item discriminator',
          retryability: 'after-reconciliation',
        },
      }).success,
    ).toBe(false);
    expect(
      BatchItemSchema.safeParse({
        index: 0,
        outcome: 'unknown-outcome',
        error: {
          code: 'UNKNOWN_OUTCOME',
          message: 'dispatch result was lost',
          retryability: 'after-reconciliation',
        },
      }).success,
    ).toBe(true);
    expect(
      ResultEnvelopeSchema.safeParse({
        version: 1,
        operationId: readOperationId,
        outcome: 'error',
        error: {
          code: 'UNKNOWN_OUTCOME',
          message: 'dispatch result was lost',
          retryability: 'after-reconciliation',
        },
      }).success,
    ).toBe(true);
    expect(() =>
      errorResult(readOperationId, {
        code: 'PARTIAL_BATCH',
        message: 'wrong location',
        retryability: 'never',
      }),
    ).toThrow();
    expect(
      ResultEnvelopeSchema.safeParse(successResult(readOperationId, [{ id: '1' }])).success,
    ).toBe(true);
    expect(
      ResultEnvelopeSchema.safeParse(
        errorResult(readOperationId, {
          code: 'UPSTREAM_FAILURE',
          message: 'all batch items failed',
          retryability: 'safe',
        }),
      ).success,
    ).toBe(true);
  });

  it('redacts recognized credentials structurally while preserving safe text', () => {
    const bearerToken = 'ya29.a0ARrdaM-realistic-bearer-token-123456789';
    const jwt = [
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9',
      'eyJzdWIiOiIxMjM0NTY3ODkwIiwiaWF0IjoxNzAwMDAwMDAwfQ',
      'signature-part-123456789',
    ].join('.');
    const apiKey = ['sk', 'live', '51N3-realistic-api-key-123456789'].join('_');
    const githubToken = ['ghp', '1234567890abcdefghijklmnopqrstuv'].join('_');
    const sensitive = errorResult(readOperationId, {
      code: 'UPSTREAM_FAILURE',
      message: `safe failure context; Authorization: Bearer ${bearerToken}; jwt=${jwt}; api_key="${apiKey}"`,
      retryability: 'after-reconciliation',
      details: {
        safeContext: `token processing completed; preserve this explanation; opaque=${credential.secret}`,
        nestedMetadata: {
          authorization: `Bearer ${bearerToken}`,
          apiKey,
          note: `safe prefix ${githubToken}`,
        },
        assignments: [
          `access_token=${bearerToken}`,
          `private_key='${githubToken}'`,
          { metadata: { refresh_token: jwt, safe: 'keep this nested note' } },
        ],
      },
    });

    const serialized = serializeResult(sensitive, {
      recognizedSecrets: [credential.secret, bearerToken, jwt, apiKey, githubToken],
    });
    const parsedResult = ResultEnvelopeSchema.parse(JSON.parse(serialized));
    if (parsedResult.outcome !== 'error') throw new Error('expected an error result');
    const details = asRecord(parsedResult.error.details);
    const nestedMetadata = asRecord(details['nestedMetadata']);

    expect(serialized).not.toContain(credential.secret);
    expect(serialized).not.toContain(bearerToken);
    expect(serialized).not.toContain(jwt);
    expect(serialized).not.toContain(apiKey);
    expect(serialized).not.toContain(githubToken);
    expect(serialized).toContain('safe failure context');
    expect(serialized).toContain('token processing completed');
    expect(parsedResult.error.message).toContain('[REDACTED]');
    expect(details['safeContext']).toContain('preserve this explanation');
    expect(nestedMetadata['authorization']).toBe('[REDACTED]');
    expect(serialized).toContain('keep this nested note');
    expect(NormalizedErrorSchema.safeParse(parsedResult.error).success).toBe(true);
  });

  it('redacts overlapping, repeated, encoded, Unicode, and short secrets in either order', () => {
    const cases = [
      {
        secrets: ['abcdefgh', 'abcdefghTAIL-CANARY'],
        text: 'abcdefghTAIL-CANARY|abcdefgh|safe',
        expected: '[REDACTED]|[REDACTED]|safe',
      },
      {
        secrets: ['abcdefghij', 'ijklmnop'],
        text: 'abcdefghijklmnop|safe',
        expected: '[REDACTED]|safe',
      },
      {
        secrets: ['aaaaaaaa'],
        text: 'aaaaaaaaaaaa|safe',
        expected: '[REDACTED]|safe',
      },
      {
        secrets: ['abc%2Fdef', 'abc%2FdefTAIL'],
        text: 'abc%2FdefTAIL|safe',
        expected: '[REDACTED]|safe',
      },
      {
        secrets: ['🔒abcdefgh', '🔒abcdefghTAIL'],
        text: '🔒abcdefghTAIL|safe',
        expected: '[REDACTED]|safe',
      },
      {
        secrets: ['q7m9x'],
        text: 'q7m9x|safe',
        expected: '[REDACTED]|safe',
      },
    ] as const;

    for (const testCase of cases) {
      const result = successResult(readOperationId, testCase.text);
      for (const recognizedSecrets of [testCase.secrets, [...testCase.secrets].reverse()]) {
        expect(redactResult(result, { recognizedSecrets })).toMatchObject({
          value: testCase.expected,
        });
      }
    }
  });

  it('keeps audit serialization metadata-only', () => {
    expect(AuditMetadataSchema.safeParse(auditMetadata).success).toBe(true);
    const serialized = serializeAuditMetadata(auditMetadata);

    expect(serialized).not.toContain(credential.secret);
    expect(
      AuditMetadataSchema.safeParse({ ...auditMetadata, body: credential.secret }).success,
    ).toBe(false);
  });

  it('models deadline and cancellation boundaries', () => {
    const deadline = deadlineFromNow(1000, 500);

    expect(deadline).toEqual({ deadlineAt: 1500 });
    expect(isDeadlineExceeded(deadline, 1499)).toBe(false);
    expect(isDeadlineExceeded(deadline, 1500)).toBe(true);
    expect(
      CancellationContextSchema.safeParse({ state: 'cancelled', reason: 'caller requested stop' })
        .success,
    ).toBe(true);
    expect(
      CancellationContextSchema.safeParse({ state: 'active', reason: 'not active' }).success,
    ).toBe(false);
    expect(() => deadlineFromNow(1000, 0)).toThrow();
  });

  it('validates an operation request contract without importing an adapter', () => {
    expect(
      RequestContractSchema.safeParse({
        operationId: readOperationId,
        method: 'GET',
        path: '/api/v4/leads',
        parameters: [
          { name: 'limit', location: 'query', required: false, repeated: false, nullable: false },
        ],
        content: jsonRequestContent,
      }).success,
    ).toBe(true);
  });
});
