import { z } from 'zod';
import {
  AvailabilityStateSchema,
  ImplementationStateSchema,
  ScopeStateSchema,
  VerificationStateSchema,
} from './coverage.js';
import { CredentialAudienceSchema, ServiceOriginSchema, isOriginAudiencePair } from './origin.js';
import { RiskClassificationSchema } from './risk.js';

export const ProductSchema = z.literal('amocrm');
export type Product = z.infer<typeof ProductSchema>;

export const ServiceSchema = z.enum(['crm', 'files', 'chats', 'oauth', 'amma']);
export type Service = z.infer<typeof ServiceSchema>;

export const HttpMethodSchema = z.enum(['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'ANY']);
export type HttpMethod = z.infer<typeof HttpMethodSchema>;

export const CallableHttpMethodSchema = z.enum(['GET', 'POST', 'PATCH', 'PUT', 'DELETE']);
export type CallableHttpMethod = z.infer<typeof CallableHttpMethodSchema>;
export const OperationPathSchema = z
  .string()
  .min(1)
  .refine(
    (path) => (path.startsWith('/') && !path.startsWith('//')) || path.startsWith('@family/'),
    {
      message: 'operation paths must be absolute API paths or @family placeholders',
    },
  )
  .refine((path) => !path.includes('://') && !path.includes('?') && !path.includes('#'), {
    message: 'operation paths cannot contain an origin, query, or fragment',
  })
  .refine(
    (path) =>
      ![...path].some((character) => {
        const codePoint = character.codePointAt(0);
        return codePoint !== undefined && (codePoint <= 0x1f || codePoint === 0x7f);
      }),
    {
      message: 'operation paths cannot contain control characters',
    },
  );
export type OperationPath = z.infer<typeof OperationPathSchema>;

export const FullDateSchema = z
  .string()
  .regex(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/)
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
  }, 'date must be a valid RFC3339 full-date');
export type FullDate = z.infer<typeof FullDateSchema>;

export const OperationIdentitySchema = z
  .object({
    product: ProductSchema,
    service: ServiceSchema,
    method: HttpMethodSchema,
    path: OperationPathSchema,
  })
  .strict();
export type OperationIdentity = z.infer<typeof OperationIdentitySchema>;

const OperationIdTupleSchema = z.tuple([
  ProductSchema,
  ServiceSchema,
  HttpMethodSchema,
  OperationPathSchema,
]);

export const OperationIdSchema = z
  .string()
  .min(1)
  .refine((value) => {
    try {
      const parsed: unknown = JSON.parse(value);
      const tuple = OperationIdTupleSchema.safeParse(parsed);
      return tuple.success && JSON.stringify(tuple.data) === value;
    } catch {
      return false;
    }
  }, 'operation ID must be the canonical compact JSON encoding of [product, service, method, path]')
  .brand<'OperationId'>();
export type OperationId = z.infer<typeof OperationIdSchema>;

export function canonicalOperationId(input: unknown): OperationId {
  const identity = OperationIdentitySchema.parse(input);
  return OperationIdSchema.parse(
    JSON.stringify([identity.product, identity.service, identity.method, identity.path]),
  );
}

export function operationIdentityFromId(input: unknown): OperationIdentity {
  const id = OperationIdSchema.parse(input);
  const parsed: unknown = JSON.parse(id);
  const tuple = OperationIdTupleSchema.parse(parsed);
  return {
    product: tuple[0],
    service: tuple[1],
    method: tuple[2],
    path: tuple[3],
  };
}

export const OperationRecordKindSchema = z.enum(['operation', 'family-summary']);
export type OperationRecordKind = z.infer<typeof OperationRecordKindSchema>;

export const OperationKindSchema = z.enum(['operation', 'family-summary', 'unresolved-operation']);
export type OperationKind = z.infer<typeof OperationKindSchema>;

export const OperationSourceSchema = z
  .object({
    sourceIds: z.array(z.string().min(1)).min(1),
    sourceRoles: z.record(z.string(), z.string()),
    exactLocalExtract: z.boolean(),
    officialKommoSnapshotMaterialized: z.literal(false),
  })
  .strict();
export type OperationSource = z.infer<typeof OperationSourceSchema>;

export const OperationProvenanceSchema = z
  .object({
    acquiredOn: FullDateSchema,
    sourceRevisions: z.record(z.string(), z.string().min(1)),
    evidenceLimit: z.string(),
    licensingNote: z.string(),
  })
  .strict();
export type OperationProvenance = z.infer<typeof OperationProvenanceSchema>;

export const OperationAuthSchema = z
  .object({
    mechanism: z.string().min(1),
    requiredScopes: z.array(z.string()).nullable(),
    serviceOrigin: ServiceOriginSchema,
    credentialAudience: CredentialAudienceSchema,
    scopeStatus: z.string().min(1),
  })
  .strict();
export type OperationAuth = z.infer<typeof OperationAuthSchema>;

export const OperationReconciliationSchema = z
  .object({
    kommoOpenapi: z.string(),
    kommoOpenapiEvidence: z.string(),
    russianReference: z.string(),
  })
  .strict();
export type OperationReconciliation = z.infer<typeof OperationReconciliationSchema>;

export const OperationMetadataSchema = z
  .object({
    id: OperationIdSchema,
    recordKind: OperationRecordKindSchema,
    product: ProductSchema,
    service: ServiceSchema,
    family: z.string().min(1),
    method: HttpMethodSchema,
    path: OperationPathSchema,
    operationKind: OperationKindSchema,
    title: z.string().nullable(),
    sourceOperationId: z.string().nullable(),
    source: OperationSourceSchema,
    provenance: OperationProvenanceSchema,
    scope: ScopeStateSchema,
    implementation: ImplementationStateSchema,
    verification: VerificationStateSchema,
    availability: AvailabilityStateSchema,
    auth: OperationAuthSchema,
    risk: RiskClassificationSchema,
    reconciliation: OperationReconciliationSchema,
    notes: z.string(),
  })
  .strict()
  .superRefine((metadata, context) => {
    const expectedId = canonicalOperationId({
      product: metadata.product,
      service: metadata.service,
      method: metadata.method,
      path: metadata.path,
    });
    if (metadata.id !== expectedId) {
      context.addIssue({
        code: 'custom',
        path: ['id'],
        message: 'operation ID does not match product, service, method, and path',
      });
    }
    if (metadata.recordKind === 'family-summary' && metadata.path.startsWith('/')) {
      context.addIssue({
        code: 'custom',
        path: ['path'],
        message: 'family summaries require an @family placeholder path',
      });
    }
    if (metadata.recordKind === 'operation' && metadata.path.startsWith('@family/')) {
      context.addIssue({
        code: 'custom',
        path: ['path'],
        message: 'operations cannot use an @family placeholder path',
      });
    }
    if (metadata.operationKind === 'unresolved-operation' && metadata.method !== 'ANY') {
      context.addIssue({
        code: 'custom',
        path: ['method'],
        message: 'unresolved operations must use method ANY',
      });
    }
    if (!isOriginAudiencePair(metadata.auth.serviceOrigin, metadata.auth.credentialAudience)) {
      context.addIssue({
        code: 'custom',
        path: ['auth'],
        message: 'service origin and credential audience are not an allowed pair',
      });
    }
  });
export type OperationMetadata = z.infer<typeof OperationMetadataSchema>;

export function isDispatchableOperation(metadata: OperationMetadata): boolean {
  return (
    metadata.recordKind === 'operation' &&
    metadata.operationKind === 'operation' &&
    metadata.implementation !== 'descriptor' &&
    metadata.method !== 'ANY' &&
    metadata.path.startsWith('/')
  );
}
