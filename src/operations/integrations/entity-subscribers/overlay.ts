import { canonicalOperationId, type OperationId } from '../../../contracts/operation.js';

export const ENTITY_SUBSCRIBERS_FAMILY = 'entity-subscribers';
export const ENTITY_SUBSCRIBERS_PATH = '/api/v4/{entity_type}/{entity_id}/followers';
export const ENTITY_SUBSCRIPTIONS_PATH = '/api/v4/{entity_type}/{entity_id}/subscriptions';
export const ENTITY_SUBSCRIBERS_FAMILY_PATH = '@family/entity-subscribers';

export const entitySubscribersFamilyId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'ANY',
  path: ENTITY_SUBSCRIBERS_FAMILY_PATH,
});

export const entitySubscriptionsId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'ANY',
  path: ENTITY_SUBSCRIPTIONS_PATH,
});
export const entitySubscribersSubscriptionsId = entitySubscriptionsId;
export const entitySubscriptionsRouteId = entitySubscriptionsId;
export const EntitySubscriptions = entitySubscriptionsId;

export const entityFollowersRemoveId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'DELETE',
  path: ENTITY_SUBSCRIBERS_PATH,
});

export const entityFollowersListId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'GET',
  path: ENTITY_SUBSCRIBERS_PATH,
});

export const entityFollowersAddId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'POST',
  path: ENTITY_SUBSCRIBERS_PATH,
});

export const EntityFollowers_remove = entityFollowersRemoveId;
export const EntityFollowers_list = entityFollowersListId;
export const EntityFollowers_add = entityFollowersAddId;

export const entitySubscribersOperationIds = Object.freeze({
  EntityFollowers_list,
  EntityFollowers_add,
  EntityFollowers_remove,
});
export const entitySubscriberOperationIds = entitySubscribersOperationIds;
export const entityFollowersOperationIds = entitySubscribersOperationIds;

export const entitySubscribersDeferredOperationIds = Object.freeze([
  EntityFollowers_list,
  EntityFollowers_add,
  EntityFollowers_remove,
]);
export const entitySubscriberDeferredOperationIds = entitySubscribersDeferredOperationIds;
export const entitySubscribersDeferredOperations = entitySubscribersDeferredOperationIds;

export const entitySubscribersNonCallableIds = Object.freeze([
  entitySubscribersFamilyId,
  entitySubscriptionsId,
]);

export const entitySubscribersDescriptorIds = entitySubscribersNonCallableIds;
export const entitySubscribersNonCallableOperationIds = entitySubscribersNonCallableIds;
export const entitySubscriberNonCallableIds = entitySubscribersNonCallableIds;

export const entitySubscribersEvidence = Object.freeze({
  family: ENTITY_SUBSCRIBERS_FAMILY,
  deferredOperations: Object.freeze([
    {
      id: EntityFollowers_list,
      sourceOperationId: 'EntityFollowers_list',
      status: 'deferred',
    },
    {
      id: EntityFollowers_add,
      sourceOperationId: 'EntityFollowers_add',
      status: 'deferred',
    },
    {
      id: EntityFollowers_remove,
      sourceOperationId: 'EntityFollowers_remove',
      status: 'deferred',
    },
  ] as const),
  nonCallable: Object.freeze([
    {
      id: entitySubscribersFamilyId,
      status: 'descriptor',
      dispatchable: false,
      note: 'Family-summary ANY is coverage metadata, a non-dispatch descriptor, not an HTTP operation.',
    },
    {
      id: entitySubscriptionsId,
      status: 'unresolved',
      dispatchable: false,
      note: 'The inventory method is ANY with no asserted method set; it is retained for coverage and must never be dispatched.',
    },
  ] as const),
} as const);

export type EntitySubscribersOverlayOperation = {
  readonly id: OperationId;
  readonly rawBody: false;
};

export const entitySubscribersOverlayOperations: Readonly<
  Record<string, EntitySubscribersOverlayOperation>
> = Object.freeze({});

export const entitySubscribersOverlayProjection = {
  schema_version: 1,
  source_metadata: {
    route_evidence: {
      path: 'https://github.com/Hexlet/amocrm-api/blob/5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3/tsp-output/schema/openapi.yaml',
      revision: '5a24b11242c66c5b64e4a0d1c107a45ee9dfbab3',
      role: 'exact route, method, operation-id and title evidence for deferred follower descriptors',
      operation_ids: ['EntityFollowers_list', 'EntityFollowers_add', 'EntityFollowers_remove'],
    },
    subscription_evidence: {
      sdk_path:
        'https://github.com/amocrm/amocrm-api-php/tree/a0072fec651b84500c6767f98bbab6d1c8df9ce4',
      sdk_revision: 'a0072fec651b84500c6767f98bbab6d1c8df9ce4',
      research_path: 'https://www.amocrm.ru/developers/content/crm_platform/api-reference',
      research_revision: '8d30323e6f3ace88e28e5fc06c9526ed1e6f9626',
      role: 'route-pattern corroboration with method coverage intentionally unresolved',
    },
    evidence_limit:
      'The follower methods are deferred evidence only; the ANY subscription route has no asserted method set. No request or response schema is claimed.',
  },
  composition: {
    consumer: 'operation registry',
    registry: 'composeEntitySubscribersRegistry',
    handlers: 'none',
    extractors: 'none',
    status: 'descriptor-only; no callable operations',
  },
  operations: {},
} as const;

export const entitySubscriberOverlayProjection = entitySubscribersOverlayProjection;
export const entitySubscribersOverlay = Object.freeze({
  schemaVersion: 1 as const,
  source: 'specs/overlays/integrations/entity-subscribers/operations.json',
  operations: entitySubscribersOverlayOperations,
});
export const entitySubscriberOverlay = entitySubscribersOverlay;
