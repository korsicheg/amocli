import { canonicalOperationId, type OperationId } from '../../../../contracts/operation.js';
import type { JsonSchema } from '../../../../registry/types.js';

const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER;

export const notePinEntityTypes = Object.freeze(['leads', 'contacts', 'companies'] as const);

export const notePinEntityTypeSchema: JsonSchema = {
  type: 'string',
  enum: [...notePinEntityTypes],
};

export const notePinIdSchema: JsonSchema = {
  type: 'integer',
  format: 'int64',
  minimum: 1,
  maximum: MAX_SAFE_ID,
};

function objectSchema(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
  additionalProperties = false,
): JsonSchema {
  return { type: 'object', properties, required, additionalProperties };
}

export const notePinActionInputSchema: JsonSchema = objectSchema(
  {
    entity_type: notePinEntityTypeSchema,
    id: notePinIdSchema,
  },
  ['entity_type', 'id'],
);

export const notePinActionResponseSchema: JsonSchema = false;

export const entityNotesPinId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'POST',
  path: '/api/v4/{entity_type}/notes/{id}/pin',
});

export const entityNotesUnpinId = canonicalOperationId({
  product: 'amocrm',
  service: 'crm',
  method: 'POST',
  path: '/api/v4/{entity_type}/notes/{id}/unpin',
});

export const EntityNotes_pin = entityNotesPinId;
export const EntityNotes_unpin = entityNotesUnpinId;

export const entityNotesPinActionOperationIds = Object.freeze({
  EntityNotes_pin: entityNotesPinId,
  EntityNotes_unpin: entityNotesUnpinId,
});

export type EntityNotesPinActionOperationId =
  (typeof entityNotesPinActionOperationIds)[keyof typeof entityNotesPinActionOperationIds];

export type NotePinActionOverlayOperation = {
  readonly id: OperationId;
  readonly rawBody: false;
};

export const notePinActionOverlayOperations: Readonly<
  Record<string, NotePinActionOverlayOperation>
> = Object.freeze({
  [entityNotesPinId]: { id: entityNotesPinId, rawBody: false },
  [entityNotesUnpinId]: { id: entityNotesUnpinId, rawBody: false },
});

export const notePinActionsOverlayProjection = Object.freeze({
  schema_version: 1 as const,
  operations: notePinActionOverlayOperations,
});

export const entityNotesPinActionsOverlayProjection = notePinActionsOverlayProjection;
export const notePinActionsOverlay = notePinActionsOverlayProjection;
