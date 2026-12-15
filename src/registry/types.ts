import type { OperationId, OperationMetadata } from '../contracts/operation.js';

export interface UnknownRecord {
  readonly [key: string]: unknown;
  readonly $ref?: unknown;
  readonly $dynamicRef?: unknown;
  readonly $recursiveRef?: unknown;
  readonly $schema?: unknown;
  readonly openapi?: unknown;
  readonly paths?: unknown;
  readonly schema?: unknown;
  readonly type?: unknown;
  readonly name?: unknown;
  readonly in?: unknown;
  readonly content?: unknown;
  readonly required?: unknown;
  readonly requestBody?: unknown;
  readonly operationId?: unknown;
  readonly responses?: unknown;
  readonly properties?: unknown;
  readonly parameters?: unknown;
  readonly request?: unknown;
  readonly location?: unknown;
  readonly repeated?: unknown;
  readonly body?: unknown;
  readonly mediaType?: unknown;
  readonly rawBodyUnwrapped?: unknown;
  readonly inputSchema?: unknown;
  readonly response?: unknown;
  readonly metadata?: unknown;
  readonly routing?: unknown;
  readonly dispatchable?: unknown;
  readonly schemaSourceIds?: unknown;
  readonly families?: unknown;
  readonly schemaVersion?: unknown;
  readonly schemaDialect?: unknown;
  readonly inventoryId?: unknown;
  readonly sourceIds?: unknown;
  readonly overlayIds?: unknown;
  readonly id?: unknown;
  readonly rawBody?: unknown;
  readonly unwrapRawBody?: unknown;
  readonly raw_body?: unknown;
  readonly requestBodySchema?: unknown;
  readonly request_body_schema?: unknown;
  readonly operations?: unknown;
  readonly corrections?: unknown;
  readonly document?: unknown;
  readonly product?: unknown;
  readonly service?: unknown;
  readonly method?: unknown;
  readonly path?: unknown;
  readonly family?: unknown;
  readonly record_kind?: unknown;
  readonly operation_kind?: unknown;
  readonly title?: unknown;
  readonly source_operation_id?: unknown;
  readonly source?: unknown;
  readonly source_ids?: unknown;
  readonly source_roles?: unknown;
  readonly exact_local_extract?: unknown;
  readonly official_kommo_snapshot_materialized?: unknown;
  readonly provenance?: unknown;
  readonly acquired_on?: unknown;
  readonly source_revisions?: unknown;
  readonly evidence_limit?: unknown;
  readonly licensing_note?: unknown;
  readonly scope?: unknown;
  readonly implementation?: unknown;
  readonly verification?: unknown;
  readonly availability?: unknown;
  readonly auth?: unknown;
  readonly mechanism?: unknown;
  readonly required_scopes?: unknown;
  readonly service_origin?: unknown;
  readonly credential_audience?: unknown;
  readonly scope_status?: unknown;
  readonly risk?: unknown;
  readonly reconciliation?: unknown;
  readonly kommo_openapi?: unknown;
  readonly kommo_openapi_evidence?: unknown;
  readonly russian_reference?: unknown;
  readonly notes?: unknown;
  readonly schema_version?: unknown;
  readonly inventory_id?: unknown;
  readonly generated_at?: unknown;
  readonly generatedAt?: unknown;
  readonly serviceOrigin?: unknown;
  readonly credentialAudience?: unknown;
  readonly records?: unknown;
  readonly counts?: unknown;
  readonly operation_records?: unknown;
  readonly family_summary_records?: unknown;
  readonly family_operation_counts?: unknown;
  readonly nullable?: unknown;
  readonly const?: unknown;
  readonly enum?: unknown;
  readonly minLength?: unknown;
  readonly maxLength?: unknown;
  readonly pattern?: unknown;
  readonly patternProperties?: unknown;
  readonly propertyNames?: unknown;
  readonly minProperties?: unknown;
  readonly maxProperties?: unknown;
  readonly format?: unknown;
  readonly multipleOf?: unknown;
  readonly minimum?: unknown;
  readonly maximum?: unknown;
  readonly exclusiveMinimum?: unknown;
  readonly exclusiveMaximum?: unknown;
  readonly minItems?: unknown;
  readonly maxItems?: unknown;
  readonly uniqueItems?: unknown;
  readonly prefixItems?: unknown;
  readonly items?: unknown;
  readonly contains?: unknown;
  readonly minContains?: unknown;
  readonly maxContains?: unknown;
  readonly additionalProperties?: unknown;
  readonly dependentRequired?: unknown;
  readonly dependentSchemas?: unknown;
  readonly not?: unknown;
  readonly if?: unknown;
  readonly then?: unknown;
  readonly else?: unknown;
  readonly revision?: unknown;
  readonly contentSha256?: unknown;
  readonly sourceProvenance?: unknown;
}

export type OpenApiDialect = '3.0' | '3.1';
export type JsonSchemaObject = UnknownRecord;
export type JsonSchema = boolean | JsonSchemaObject;

export type RegistryParameterLocation = 'path' | 'query' | 'header';

export interface RegistryParameter {
  readonly name: string;
  readonly location: RegistryParameterLocation;
  readonly required: boolean;
  readonly repeated: boolean;
  readonly nullable: boolean;
  readonly schema: JsonSchema;
}

export interface RegistryRequestBody {
  readonly required: boolean;
  readonly mediaType: string;
  readonly schema: JsonSchema;
  readonly rawBodyUnwrapped: boolean;
}

export interface RegistryRequestProjection {
  readonly parameters: readonly RegistryParameter[];
  readonly body: RegistryRequestBody | null;
  readonly inputSchema: JsonSchema;
}

export interface RegistryResponseProjection {
  readonly mediaType: string;
  readonly schema: JsonSchema;
}

export interface RegistryOperation {
  readonly metadata: OperationMetadata;
  readonly routing: {
    readonly serviceOrigin: OperationMetadata['auth']['serviceOrigin'];
    readonly credentialAudience: OperationMetadata['auth']['credentialAudience'];
  };
  readonly dispatchable: boolean;
  readonly request: RegistryRequestProjection;
  readonly response: RegistryResponseProjection | null;
  readonly schemaSourceIds: readonly string[];
}

export interface RegistryFamilySummary {
  readonly id: string;
  readonly product: string;
  readonly service: string;
  readonly family: string;
  readonly method: string;
  readonly path: string;
  readonly title: string | null;
  readonly scope: string;
  readonly implementation: string;
  readonly verification: string;
  readonly availability: string;
}

export interface RegistrySourceProvenance {
  readonly id: string;
  readonly path?: string;
  readonly revision?: string;
  readonly contentSha256?: string;
}

export interface RegistryDocument {
  readonly schemaVersion: 1;
  readonly schemaDialect: 'https://json-schema.org/draft/2020-12/schema';
  readonly inventoryId: string;
  readonly generatedAt: string;
  readonly sourceIds: readonly string[];
  readonly sourceProvenance: readonly RegistrySourceProvenance[];
  readonly overlayIds: readonly string[];
  readonly operations: Readonly<Record<string, RegistryOperation>>;
  readonly families: readonly RegistryFamilySummary[];
}

export type Registry = RegistryDocument;

export interface RegistrySourceInput {
  readonly id?: string;
  readonly document: unknown;
  readonly path?: string;
  readonly revision?: string;
  readonly contentSha256?: string;
}

export interface RegistryBuildOptions {
  readonly inventory: unknown;
  readonly sources?: readonly (RegistrySourceInput | Record<string, unknown>)[];
  readonly overlays?: readonly unknown[];
}

export interface ValidationIssue {
  readonly path: readonly (string | number)[];
  readonly message: string;
  readonly keyword?: string;
}

export interface ValidationSuccess {
  readonly success: true;
  readonly data: unknown;
}

export interface ValidationFailure {
  readonly success: false;
  readonly issues: readonly ValidationIssue[];
}

export type ValidationResult = ValidationSuccess | ValidationFailure;

export interface InputValidator {
  readonly schema: JsonSchema;
  readonly validate: (input: unknown) => ValidationResult;
  readonly safeParse: (input: unknown) => ValidationResult;
  readonly parse: (input: unknown) => unknown;
}

export interface NormalizedSchemaSourceOperation {
  readonly path: string;
  readonly method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  readonly operationId: string | null;
  readonly parameters: readonly RegistryParameter[];
  readonly requestBody: RegistryRequestBody | null;
  readonly response: RegistryResponseProjection | null;
}

export interface NormalizedSchemaSource {
  readonly id: string;
  readonly dialect: '3.0' | '3.1';
  readonly path?: string;
  readonly revision?: string;
  readonly contentSha256?: string;
  readonly operations: Readonly<Record<string, NormalizedSchemaSourceOperation>>;
}

export type CanonicalOperationKey = `${string} ${string}`;

export function operationSourceKey(method: string, path: string): CanonicalOperationKey {
  return `${method.toUpperCase()} ${path}`;
}

export function operationIdKey(id: OperationId): string {
  return id;
}
