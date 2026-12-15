import {
  OperationIdSchema,
  operationIdentityFromId,
  type OperationId,
} from '../../../contracts/operation.js';
import { normalizeOverlay, type NormalizedOverlay } from '../../../registry/overlay.js';
import type { JsonSchema, Registry, RegistryOperation } from '../../../registry/types.js';
import {
  productSettingsEvidence,
  productSettingsOverlayProjection,
  productsSettingsId,
  productsUpdateSettingsId,
} from './overlay.js';

export {
  PRODUCT_SETTINGS_PATH,
  PRODUCTS_SETTINGS_PATH,
  Products_settings,
  Products_updateSettings,
  productSettingsEvidence,
  productSettingsGetId,
  productSettingsOperationIds,
  productSettingsOverlay,
  productSettingsOverlayOperations,
  productSettingsOverlayProjection,
  productSettingsUpdateId,
  productsSettingsId,
  productsSettingsOperationIds,
  productsSettingsOverlayOperations,
  productsSettingsOverlayProjection,
  productsUpdateSettingsId,
  productsOverlay,
} from './overlay.js';

const unresolvedInputSchema: JsonSchema = Object.freeze({
  type: 'object',
  properties: {},
  required: [],
  additionalProperties: false,
});

export type ProductSettingsOperationDefinition = {
  readonly id: OperationId;
  readonly request: {
    readonly parameters: readonly [];
    readonly body: null;
    readonly inputSchema: JsonSchema;
  };
  readonly response: null;
};
export type ProductsSettingsOperationDefinition = ProductSettingsOperationDefinition;

const definitions: readonly ProductSettingsOperationDefinition[] = Object.freeze([
  {
    id: productsSettingsId,
    request: { parameters: [], body: null, inputSchema: unresolvedInputSchema },
    response: null,
  },
  {
    id: productsUpdateSettingsId,
    request: { parameters: [], body: null, inputSchema: unresolvedInputSchema },
    response: null,
  },
]);

function keyed<T extends { readonly id: string }>(
  items: readonly T[],
): Readonly<Record<string, T>> {
  return Object.freeze(
    Object.fromEntries(items.map((item) => [item.id, item])) as Record<string, T>,
  );
}

export const productSettingsOperationDefinitions = keyed(definitions);
export const productsSettingsOperationDefinitions = productSettingsOperationDefinitions;
export const productSettingsArgumentSchemas = Object.freeze(
  Object.fromEntries(
    definitions.map((definition) => [definition.id, definition.request.inputSchema]),
  ),
) as Readonly<Record<string, JsonSchema>>;
export const productsSettingsArgumentSchemas = productSettingsArgumentSchemas;

function expectedRisk(operationId: OperationId): {
  readonly effect: 'read' | 'update';
  readonly level: 'low' | 'high';
  readonly reversible: true;
  readonly blastRadius: 'single' | 'account';
  readonly externalEffect: 'none' | 'account-configuration-change';
  readonly confirmation: 'never' | 'required';
} {
  return operationId === productsSettingsId
    ? {
        effect: 'read',
        level: 'low',
        reversible: true,
        blastRadius: 'single',
        externalEffect: 'none',
        confirmation: 'never',
      }
    : {
        effect: 'update',
        level: 'high',
        reversible: true,
        blastRadius: 'account',
        externalEffect: 'account-configuration-change',
        confirmation: 'required',
      };
}

const descriptorNotes = [
  productSettingsEvidence.reason,
  productSettingsEvidence.conflict,
  productSettingsEvidence.capability,
].join(' ');

export function normalizeProductSettingsOverlay(
  input: unknown = productSettingsOverlayProjection,
): NormalizedOverlay {
  const normalized = normalizeOverlay(input, 't15c-product-settings');
  const expected = Object.keys(productSettingsOperationDefinitions).sort();
  const actual = Object.keys(normalized.operations).sort();
  if (expected.length !== actual.length || expected.some((id, index) => id !== actual[index])) {
    throw new Error('product-settings overlay must contain exactly the two operations');
  }
  for (const operationId of expected) {
    const correction = normalized.operations[operationId];
    if (correction?.rawBody !== false || correction.requestBodySchema !== undefined) {
      throw new Error(`product-settings overlay must not assert a request body: ${operationId}`);
    }
  }
  return normalized;
}

export const normalizeProductsSettingsOverlay = normalizeProductSettingsOverlay;
export const normalizeProductSettings = normalizeProductSettingsOverlay;

export function productSettingsOperationDefinition(
  operationId: unknown,
): ProductSettingsOperationDefinition {
  const parsed = OperationIdSchema.safeParse(operationId);
  if (!parsed.success) throw new TypeError('product-settings operation ID is invalid');
  const definition = productSettingsOperationDefinitions[parsed.data];
  if (definition === undefined) {
    throw new TypeError(`product-settings operation is not defined: ${parsed.data}`);
  }
  return definition;
}

export const productsSettingsOperationDefinition = productSettingsOperationDefinition;

export function composeProductSettingsOperation(
  operation: RegistryOperation,
  definition: ProductSettingsOperationDefinition,
): RegistryOperation {
  if (operation.metadata.id !== definition.id) {
    throw new Error(`product-settings operation definition does not match ${definition.id}`);
  }
  const identity = operationIdentityFromId(definition.id);
  const risk = expectedRisk(definition.id);
  if (
    identity.product !== 'amocrm' ||
    identity.service !== 'crm' ||
    operation.metadata.family !== 'product-settings' ||
    operation.metadata.method !== identity.method ||
    operation.metadata.path !== identity.path ||
    operation.metadata.risk.effect !== risk.effect ||
    operation.metadata.risk.level !== risk.level ||
    operation.metadata.risk.reversible !== risk.reversible ||
    operation.metadata.risk.blastRadius !== risk.blastRadius ||
    operation.metadata.risk.externalEffect !== risk.externalEffect ||
    operation.metadata.risk.confirmation !== risk.confirmation ||
    operation.request.parameters.length !== 0 ||
    operation.request.body !== null ||
    operation.response !== null ||
    operation.schemaSourceIds.length !== 0
  ) {
    throw new Error(`product-settings operation evidence or risk is not owned: ${definition.id}`);
  }
  return {
    ...operation,
    dispatchable: false,
    metadata: {
      ...operation.metadata,
      implementation: 'descriptor',
      verification: 'schema-tested',
      notes: descriptorNotes,
    },
    request: operation.request,
    response: operation.response,
  };
}

export const composeProductsSettingsOperation = composeProductSettingsOperation;

export function composeProductSettingsRegistry(
  registry: Registry,
  overlayInput: unknown = productSettingsOverlayProjection,
): Registry {
  const overlay = normalizeProductSettingsOverlay(overlayInput);
  const operations: Record<string, RegistryOperation> = { ...registry.operations };
  for (const operationId of [productsSettingsId, productsUpdateSettingsId]) {
    if (overlay.operations[operationId] === undefined) {
      throw new Error(`product-settings overlay operation is missing: ${operationId}`);
    }
    const operation = operations[operationId];
    if (operation === undefined) {
      throw new Error(`product-settings operation is missing: ${operationId}`);
    }
    operations[operationId] = composeProductSettingsOperation(
      operation,
      productSettingsOperationDefinition(operationId),
    );
  }
  return { ...registry, operations };
}

export const composeProductsSettingsRegistry = composeProductSettingsRegistry;
export const composeProductSettings = composeProductSettingsRegistry;
