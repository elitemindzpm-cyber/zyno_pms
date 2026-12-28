// server/lib/work-order-guard.ts
// The maintenance screen saves every work order it has loaded, so an old page can send back stale values.
import { HttpError } from './errors';

/**
 * What a save may change on an existing work order: nothing once it is closed, and never an actual cost below
 * the materials already released to it. Returns null when the save must be ignored.
 */
export function guardedChanges<T extends Record<string, any>>(existing: { status?: string | null }, changes: T, releasedCost: number): T | null {
  if (String(existing.status) === 'closed') return null;
  if (String(changes.status) === 'closed') throw new HttpError(409, 'Close a work order with the Close Work Order button');
  if (changes.actual_cost === undefined || Number(changes.actual_cost) >= releasedCost) return changes;
  const { actual_cost: _stale, ...rest } = changes;
  return rest as T;
}
