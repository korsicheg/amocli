import { canonicalOperationId, type OperationId } from '../../../contracts/operation.js';

export const eventOverlayOperationIds = Object.freeze({
  Events_list: canonicalOperationId({
    product: 'amocrm',
    service: 'crm',
    method: 'GET',
    path: '/api/v4/events',
  }),
  Events_getById: canonicalOperationId({
    product: 'amocrm',
    service: 'crm',
    method: 'GET',
    path: '/api/v4/events/{id}',
  }),
  Events_listTypes: canonicalOperationId({
    product: 'amocrm',
    service: 'crm',
    method: 'GET',
    path: '/api/v4/events/types',
  }),
});

export type EventOverlayOperation = {
  readonly id: OperationId;
  readonly rawBody: false;
};

export const eventOverlayOperations: Readonly<Record<string, EventOverlayOperation>> =
  Object.freeze({
    [eventOverlayOperationIds.Events_list]: {
      id: eventOverlayOperationIds.Events_list,
      rawBody: false,
    },
    [eventOverlayOperationIds.Events_getById]: {
      id: eventOverlayOperationIds.Events_getById,
      rawBody: false,
    },
    [eventOverlayOperationIds.Events_listTypes]: {
      id: eventOverlayOperationIds.Events_listTypes,
      rawBody: false,
    },
  });

export const eventOverlay = Object.freeze({
  schemaVersion: 1 as const,
  source: 'specs/overlays/activity/events/events.json',
  operations: eventOverlayOperations,
});
