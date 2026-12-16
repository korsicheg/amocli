export type LeadChangeField = 'status_id' | 'responsible_user_id';

export function leadChangeArguments(
  action: 'move' | 'assign',
  rawId: string,
  rawTarget: string | undefined,
):
  | { arguments: { id: number; body: Record<LeadChangeField, number> }; field: LeadChangeField }
  | undefined {
  const id = positiveId(rawId);
  const target = positiveId(rawTarget);
  if (id === undefined || target === undefined) return undefined;
  const field = action === 'move' ? 'status_id' : 'responsible_user_id';
  return {
    arguments: {
      id,
      body: { [field]: target } as Record<LeadChangeField, number>,
    },
    field,
  };
}
import { positiveId } from './arguments.js';
