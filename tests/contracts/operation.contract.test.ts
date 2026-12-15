import { describe, expect, it } from 'vitest';
import {
  AvailabilityStateSchema,
  CoverageStateSchema,
  FullDateSchema,
  OperationIdSchema,
  OperationMetadataSchema,
  canonicalOperationId,
  isDispatchableOperation,
  operationIdentityFromId,
} from '../../src/contracts/index.js';
import {
  readIdentity,
  readOperationId,
  readOperationMetadata,
} from './fixtures/contracts.fixture.js';

describe('operation identity and coverage contracts', () => {
  it('uses the canonical compact identity encoding', () => {
    expect(readOperationId).toBe('["amocrm","crm","GET","/api/v4/leads"]');
    expect(canonicalOperationId(readIdentity)).toBe(readOperationId);
    expect(operationIdentityFromId(readOperationId)).toEqual(readIdentity);
  });

  it('rejects non-canonical IDs and absolute URL identities', () => {
    expect(OperationIdSchema.safeParse('["amocrm", "crm", "GET", "/api/v4/leads"]').success).toBe(
      false,
    );
    expect(() =>
      canonicalOperationId({
        ...readIdentity,
        path: 'https://other.example/api/v4/leads',
      }),
    ).toThrow();
  });

  it('validates inventory metadata and keeps dispatchability separate from coverage state', () => {
    expect(OperationMetadataSchema.safeParse(readOperationMetadata).success).toBe(true);
    expect(isDispatchableOperation(readOperationMetadata)).toBe(true);

    const inconsistent = {
      ...readOperationMetadata,
      id: canonicalOperationId({ ...readIdentity, path: '/api/v4/contacts' }),
    };
    const mismatchedAudience = {
      ...readOperationMetadata,
      auth: {
        ...readOperationMetadata.auth,
        serviceOrigin: 'amojo' as const,
      },
    };
    expect(OperationMetadataSchema.safeParse(inconsistent).success).toBe(false);
    expect(OperationMetadataSchema.safeParse(mismatchedAudience).success).toBe(false);
  });

  it('marks descriptor operations as non-dispatchable', () => {
    const descriptor = {
      ...readOperationMetadata,
      implementation: 'descriptor' as const,
    };

    expect(OperationMetadataSchema.safeParse(descriptor).success).toBe(true);
    expect(isDispatchableOperation(descriptor)).toBe(false);
  });

  it('rejects family placeholders as callable operations', () => {
    const family = {
      ...readOperationMetadata,
      id: canonicalOperationId({ ...readIdentity, method: 'ANY', path: '@family/leads' }),
      recordKind: 'family-summary' as const,
      method: 'ANY' as const,
      path: '@family/leads' as const,
      operationKind: 'family-summary' as const,
    };

    expect(OperationMetadataSchema.safeParse(family).success).toBe(true);
    expect(isDispatchableOperation(family)).toBe(false);
  });

  it('validates full dates at calendar boundaries', () => {
    expect(FullDateSchema.safeParse('2024-02-29').success).toBe(true);
    expect(FullDateSchema.safeParse('2023-02-29').success).toBe(false);
    expect(FullDateSchema.safeParse('20260911').success).toBe(false);
  });

  it('exposes all independent coverage dimensions', () => {
    expect(
      CoverageStateSchema.parse({
        scope: 'deferred',
        implementation: 'custom-workflow',
        verification: 'wire-tested',
        availability: 'feature-gated',
      }),
    ).toEqual({
      scope: 'deferred',
      implementation: 'custom-workflow',
      verification: 'wire-tested',
      availability: 'feature-gated',
    });
    expect(AvailabilityStateSchema.safeParse('implemented').success).toBe(false);
  });
});
