import { OperationIdSchema, type OperationId } from '../../../../contracts/operation.js';
import { normalizeOverlay, type NormalizedOverlay } from '../../../../registry/overlay.js';
import type { Registry, RegistryOperation } from '../../../../registry/types.js';
import {
  SALESBOT_FAMILY,
  SALESBOT_FAMILY_PATH,
  SALESBOT_PATH,
  salesbotDeferredOperationIds,
  salesbotEvidence,
  salesbotFamilyId,
  salesbotOverlayProjection,
} from './overlay.js';

export * from './overlay.js';

export type SalesbotDescriptor = {
  readonly id: OperationId;
  readonly status: 'descriptor';
  readonly dispatchable: false;
  readonly note: string;
};

export type SalesbotDeferredEvidence = {
  readonly id: OperationId;
  readonly sourceOperationId: 'Salesbot_run';
  readonly status: 'deferred';
};

export const salesbotDescriptors: readonly SalesbotDescriptor[] = Object.freeze(
  salesbotEvidence.nonCallable,
);
export const salesbotNonCallableDescriptors = salesbotDescriptors;

export const salesbotDeferredEvidence: readonly SalesbotDeferredEvidence[] = Object.freeze(
  salesbotEvidence.deferredOperations,
);

export const salesbotOperationDefinitions = Object.freeze({});
export const salesbotArgumentSchemas = Object.freeze({});
export const salesbotResponseValidators = Object.freeze({});
export const salesbotMutationFieldExtractors = Object.freeze({});

export function normalizeSalesbotOverlay(
  input: unknown = salesbotOverlayProjection,
): NormalizedOverlay {
  const normalized = normalizeOverlay(input, 't20a-salesbot');
  if (Object.keys(normalized.operations).length !== 0) {
    throw new Error('salesbot overlay must contain no callable operation corrections');
  }
  return normalized;
}

export const normalizeSalesBotOverlay = normalizeSalesbotOverlay;
export const normalizeSalesbot = normalizeSalesbotOverlay;

function requireOperation(registry: Registry, id: OperationId): RegistryOperation {
  const operation = registry.operations[id];
  if (operation === undefined) throw new Error(`salesbot operation is missing: ${id}`);
  return operation;
}

function assertDeferredEvidence(registry: Registry): void {
  for (const operationId of salesbotDeferredOperationIds) {
    const operation = requireOperation(registry, operationId);
    if (
      operation.metadata.product !== 'amocrm' ||
      operation.metadata.service !== 'crm' ||
      operation.metadata.family !== SALESBOT_FAMILY ||
      operation.metadata.method !== 'POST' ||
      operation.metadata.path !== SALESBOT_PATH ||
      operation.metadata.operationKind !== 'operation' ||
      operation.metadata.sourceOperationId !== 'Salesbot_run' ||
      operation.metadata.scope !== 'deferred' ||
      operation.metadata.implementation !== 'missing' ||
      operation.metadata.verification !== 'untested' ||
      operation.metadata.availability !== 'unknown'
    ) {
      throw new Error(`salesbot deferred evidence is not authoritative: ${operationId}`);
    }
  }
}

export function salesbotDescriptor(descriptorId: unknown): SalesbotDescriptor {
  const parsed = OperationIdSchema.safeParse(descriptorId);
  if (!parsed.success) throw new TypeError('salesbot descriptor ID is invalid');
  const descriptor = salesbotDescriptors.find((item) => item.id === parsed.data);
  if (descriptor === undefined) {
    throw new TypeError(`salesbot descriptor is not defined: ${parsed.data}`);
  }
  return descriptor;
}

export const salesBotDescriptor = salesbotDescriptor;

export function composeSalesbotRegistry(
  registry: Registry,
  overlayInput: unknown = salesbotOverlayProjection,
): Registry {
  normalizeSalesbotOverlay(overlayInput);
  assertDeferredEvidence(registry);

  const family = registry.families.find((item) => item.id === salesbotFamilyId);
  if (family === undefined) {
    throw new Error(`salesbot family descriptor is missing: ${salesbotFamilyId}`);
  }
  if (
    family.family !== SALESBOT_FAMILY ||
    family.method !== 'ANY' ||
    family.path !== SALESBOT_FAMILY_PATH ||
    family.scope !== 'included' ||
    family.availability !== 'documented'
  ) {
    throw new Error(`salesbot family descriptor is not authoritative: ${salesbotFamilyId}`);
  }

  const families = registry.families.map((item) =>
    item.id !== salesbotFamilyId
      ? item
      : {
          ...item,
          implementation: 'descriptor',
          verification: 'schema-tested',
        },
  );
  return { ...registry, families };
}

export const composeSalesBotRegistry = composeSalesbotRegistry;
export const composeSalesbot = composeSalesbotRegistry;
