import { OperationIdSchema, type OperationId } from '../../../contracts/operation.js';
import { normalizeOverlay, type NormalizedOverlay } from '../../../registry/overlay.js';
import type { Registry, RegistryOperation } from '../../../registry/types.js';
import {
  ENTITY_SUBSCRIBERS_FAMILY,
  entityFollowersAddId,
  entityFollowersListId,
  entityFollowersRemoveId,
  entitySubscribersDeferredOperationIds,
  entitySubscribersEvidence,
  entitySubscribersFamilyId,
  entitySubscribersOverlayProjection,
  entitySubscriptionsId,
} from './overlay.js';

export * from './overlay.js';

export type EntitySubscriberDescriptorStatus = 'descriptor' | 'unresolved';

export type EntitySubscriberDescriptor = {
  readonly id: OperationId;
  readonly status: EntitySubscriberDescriptorStatus;
  readonly dispatchable: false;
  readonly note: string;
};

export type EntitySubscriberDeferredEvidence = {
  readonly id: OperationId;
  readonly sourceOperationId:
    'EntityFollowers_list' | 'EntityFollowers_add' | 'EntityFollowers_remove';
  readonly status: 'deferred';
};

export const entitySubscriberDescriptors: readonly EntitySubscriberDescriptor[] = Object.freeze(
  entitySubscribersEvidence.nonCallable,
);
export const entitySubscribersDescriptors = entitySubscriberDescriptors;
export const entitySubscribersNonCallableDescriptors = entitySubscriberDescriptors;

export const entitySubscriberDeferredEvidence: readonly EntitySubscriberDeferredEvidence[] =
  Object.freeze(entitySubscribersEvidence.deferredOperations);
export const entitySubscribersDeferredEvidence = entitySubscriberDeferredEvidence;

export const entitySubscriberOperationDefinitions = Object.freeze({});
export const entitySubscribersOperationDefinitions = entitySubscriberOperationDefinitions;
export const entitySubscriberArgumentSchemas = Object.freeze({});
export const entitySubscribersArgumentSchemas = entitySubscriberArgumentSchemas;
export const entitySubscriberResponseValidators = Object.freeze({});
export const entitySubscribersResponseValidators = entitySubscriberResponseValidators;
export const entitySubscriberMutationFieldExtractors = Object.freeze({});
export const entitySubscribersMutationFieldExtractors = entitySubscriberMutationFieldExtractors;

export function normalizeEntitySubscribersOverlay(
  input: unknown = entitySubscribersOverlayProjection,
): NormalizedOverlay {
  const normalized = normalizeOverlay(input, 't19c-entity-subscribers');
  if (Object.keys(normalized.operations).length !== 0) {
    throw new Error('entity-subscribers overlay must contain no callable operation corrections');
  }
  return normalized;
}

export const normalizeEntitySubscriberOverlay = normalizeEntitySubscribersOverlay;
export const normalizeEntitySubscribers = normalizeEntitySubscribersOverlay;

function requireOperation(registry: Registry, id: OperationId): RegistryOperation {
  const operation = registry.operations[id];
  if (operation === undefined) throw new Error(`entity-subscribers operation is missing: ${id}`);
  return operation;
}

function assertDeferredEvidence(registry: Registry): void {
  for (const operationId of entitySubscribersDeferredOperationIds) {
    const operation = requireOperation(registry, operationId);
    if (
      operation.metadata.family !== ENTITY_SUBSCRIBERS_FAMILY ||
      operation.metadata.scope !== 'deferred' ||
      operation.metadata.implementation !== 'missing' ||
      operation.metadata.verification !== 'untested' ||
      operation.metadata.availability !== 'unknown'
    ) {
      throw new Error(`entity-subscribers deferred evidence is not authoritative: ${operationId}`);
    }
  }
}

export function entitySubscriberDescriptor(descriptorId: unknown): EntitySubscriberDescriptor {
  const parsed = OperationIdSchema.safeParse(descriptorId);
  if (!parsed.success) throw new TypeError('entity-subscribers descriptor ID is invalid');
  const descriptor = entitySubscriberDescriptors.find((item) => item.id === parsed.data);
  if (descriptor === undefined) {
    throw new TypeError(`entity-subscribers descriptor is not defined: ${parsed.data}`);
  }
  return descriptor;
}

export const entitySubscribersDescriptor = entitySubscriberDescriptor;

export function composeEntitySubscribersOperation(operation: RegistryOperation): RegistryOperation {
  if (operation.metadata.id !== entitySubscriptionsId) {
    throw new Error(`entity-subscribers descriptor does not match ${operation.metadata.id}`);
  }
  if (
    operation.metadata.product !== 'amocrm' ||
    operation.metadata.service !== 'crm' ||
    operation.metadata.family !== ENTITY_SUBSCRIBERS_FAMILY ||
    operation.metadata.method !== 'ANY' ||
    operation.metadata.path !== '/api/v4/{entity_type}/{entity_id}/subscriptions' ||
    operation.metadata.operationKind !== 'unresolved-operation' ||
    operation.metadata.scope !== 'deferred' ||
    operation.metadata.availability !== 'unknown' ||
    operation.dispatchable !== false
  ) {
    throw new Error(
      `entity-subscribers descriptor metadata is not authoritative: ${entitySubscriptionsId}`,
    );
  }
  return {
    ...operation,
    dispatchable: false,
    metadata: {
      ...operation.metadata,
      implementation: 'descriptor',
      verification: 'schema-tested',
    },
  };
}

export const composeEntitySubscriberOperation = composeEntitySubscribersOperation;

export function composeEntitySubscribersRegistry(
  registry: Registry,
  overlayInput: unknown = entitySubscribersOverlayProjection,
): Registry {
  normalizeEntitySubscribersOverlay(overlayInput);
  assertDeferredEvidence(registry);

  const family = registry.families.find((item) => item.id === entitySubscribersFamilyId);
  if (family === undefined) {
    throw new Error(
      `entity-subscribers family descriptor is missing: ${entitySubscribersFamilyId}`,
    );
  }
  if (
    family.family !== ENTITY_SUBSCRIBERS_FAMILY ||
    family.method !== 'ANY' ||
    family.path !== '@family/entity-subscribers' ||
    family.scope !== 'deferred' ||
    family.availability !== 'unknown'
  ) {
    throw new Error(
      `entity-subscribers family descriptor is not authoritative: ${entitySubscribersFamilyId}`,
    );
  }

  const descriptor = composeEntitySubscribersOperation(
    requireOperation(registry, entitySubscriptionsId),
  );
  const operations: Record<string, RegistryOperation> = {
    ...registry.operations,
    [entitySubscriptionsId]: descriptor,
  };
  const families = registry.families.map((item) =>
    item.id !== entitySubscribersFamilyId
      ? item
      : {
          ...item,
          implementation: 'descriptor',
          verification: 'schema-tested',
        },
  );
  return { ...registry, operations, families };
}

export const composeEntitySubscriberRegistry = composeEntitySubscribersRegistry;
export const composeEntitySubscribers = composeEntitySubscribersRegistry;

export const entitySubscribersDeferredIds = entitySubscribersDeferredOperationIds;
export const EntityFollowersList = entityFollowersListId;
export const EntityFollowersAdd = entityFollowersAddId;
export const EntityFollowersRemove = entityFollowersRemoveId;
