/**
 * Check-out and settlement cases are one saved list shared by every user. Saving this screen's copy as it stood removed
 * cases another user had added meanwhile. This puts only this screen's own changes on top of the latest saved list.
 *   latest = the list saved now, base = the list this screen last loaded or saved, mine = the list on this screen
 */
export function mergeCases<T extends { leaseId: string }>(latest: T[], base: T[], mine: T[]): T[] {
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const byLease = (list: T[]) => new Map(list.map((c) => [c.leaseId, c] as const));
  const was = byLease(base);
  const now = byLease(latest);
  const here = byLease(mine);
  const kept = mine
    .filter((c) => now.has(c.leaseId) || !was.has(c.leaseId) || !same(was.get(c.leaseId), c))
    .map((c) => (was.has(c.leaseId) && same(was.get(c.leaseId), c) ? now.get(c.leaseId)! : c));
  const added = latest.filter((c) => !here.has(c.leaseId) && !was.has(c.leaseId));
  return [...kept, ...added];
}
