import { entityNotesByParentCreateId } from '../operations/activity/notes/by-parent/index.js';
import { positiveId } from './arguments.js';

export { entityNotesByParentCreateId as noteAddOperationId };
export const NOTE_ADD_VALUES = new Set(['--lead', '--text']);

export function noteAddArguments(
  lead: string | undefined,
  text: string | undefined,
): { arguments: Record<string, unknown> } | { error: string } {
  const id = positiveId(lead);
  if (id === undefined) return { error: 'A positive safe integer --lead is required' };
  if (text === undefined || text.length === 0) return { error: 'Non-empty --text is required' };
  if (Buffer.byteLength(text, 'utf8') > 1024 * 1024)
    return { error: 'input exceeds the safe size limit' };
  return {
    arguments: {
      entity_type: 'leads',
      entity_id: id,
      body: [{ note_type: 'common', params: { text } }],
    },
  };
}
