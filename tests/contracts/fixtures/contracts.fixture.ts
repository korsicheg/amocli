import {
  canonicalOperationId,
  type AccountConfig,
  type AuditMetadata,
  type CredentialMaterial,
  type OperationIdentity,
  type OperationMetadata,
  type RequestArguments,
  type RequestContent,
  type RetryPolicy,
} from '../../../src/contracts/index.js';

export const readIdentity: OperationIdentity = {
  product: 'amocrm',
  service: 'crm',
  method: 'GET',
  path: '/api/v4/leads',
};

export const readOperationId = canonicalOperationId(readIdentity);

export const readOperationMetadata: OperationMetadata = {
  id: readOperationId,
  recordKind: 'operation',
  product: 'amocrm',
  service: 'crm',
  family: 'leads',
  method: 'GET',
  path: '/api/v4/leads',
  operationKind: 'operation',
  title: 'List leads',
  sourceOperationId: 'getLeads',
  source: {
    sourceIds: ['hexlet-openapi'],
    sourceRoles: { 'hexlet-openapi': 'local secondary schema extract' },
    exactLocalExtract: true,
    officialKommoSnapshotMaterialized: false,
  },
  provenance: {
    acquiredOn: '2026-09-11',
    sourceRevisions: { 'hexlet-openapi': '5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3' },
    evidenceLimit: 'local inventory metadata only',
    licensingNote: 'metadata retained under the local evidence policy',
  },
  scope: 'included',
  implementation: 'missing',
  verification: 'untested',
  availability: 'documented',
  auth: {
    mechanism: 'long-lived-token',
    requiredScopes: null,
    serviceOrigin: 'account-subdomain',
    credentialAudience: 'crm-service',
    scopeStatus: 'not-confirmed',
  },
  risk: {
    effect: 'read',
    level: 'low',
    reversible: true,
    blastRadius: 'selected entities',
    externalEffect: 'none',
    confirmation: 'never',
  },
  reconciliation: {
    kommoOpenapi: 'reported-present',
    kommoOpenapiEvidence: 'research-note-only; snapshot-not-materialized',
    russianReference: 'local-or-checked-in-evidence',
  },
  notes: 'Deterministic contract fixture.',
};

export const accountConfig: AccountConfig = {
  identity: {
    accountId: '12345',
    subdomain: 'example',
  },
  origins: [
    {
      serviceOrigin: 'account-subdomain',
      credentialAudience: 'crm-service',
      baseUrl: 'https://example.amocrm.ru',
    },
    {
      serviceOrigin: 'drive-subdomain',
      credentialAudience: 'files-service',
      baseUrl: 'https://drive.amocrm.ru/',
    },
  ],
};

export const credential: CredentialMaterial = {
  audience: 'crm-service',
  scheme: 'bearer',
  secret: 'fixture-secret-do-not-log',
};

export const requestArguments: RequestArguments = {
  nullValue: null,
  falseValue: false,
  zeroValue: 0,
  numericStringValue: '10',
  rootArrayValue: [null, false, '10', 0],
};

export const jsonRequestContent: RequestContent = {
  body: {
    kind: 'json',
    value: [null, false, '10', 0],
  },
};

export const retryPolicy: RetryPolicy = {
  mode: 'safe-only',
  maxAttempts: 3,
  totalDeadlineMs: 5000,
  baseDelayMs: 100,
  maxDelayMs: 1000,
  retryableMethods: ['GET'],
  retryableEffects: ['read'],
  retryableStatusCodes: [408, 429, 500, 502, 503, 504],
  honorRetryAfter: true,
};

export const auditMetadata: AuditMetadata = {
  version: 1,
  timestamp: '2026-09-11T00:00:00.000Z',
  correlationId: 'correlation-fixture',
  accountId: '12345',
  operationId: readOperationId,
  outcome: 'completed',
  httpStatus: 200,
  attempt: 1,
  durationMs: 24,
  itemCount: 2,
  byteCount: 128,
};
