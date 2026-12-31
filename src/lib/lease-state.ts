/**
 * One rule for what a lease is today, shared by All Leases, Renewals and unit assignment.
 *   CLOSED    moved out, closed or terminated, or ended and the unit has since gone to a different tenant
 *   RENEWED   the same tenant has a follow-on contract
 *   EXPIRED   end date passed but the tenant has not been closed out: still holds the unit
 *   EXPIRING  ends within 90 days: still holds the unit
 *   ACTIVE    otherwise
 */
export type LeaseState = "CLOSED" | "RENEWED" | "EXPIRED" | "EXPIRING" | "ACTIVE";

export interface LeaseFacts {
  id: string;
  ref?: string;
  unit: string;
  property: string;
  tenant: string;
  customerId?: string;
  start: string;
  end: string;
  status: string;
  vacated?: string;
  /** id or number of the lease this one renews */
  renews?: string;
}

const CLOSED = ["closed", "terminated", "checkout", "checked_out"];
const VOID = ["cancelled", "canceled", "draft"];
const lower = (v: unknown) => String(v ?? "").trim().toLowerCase();
const day = (v: unknown) => String(v ?? "").slice(0, 10);
const nameKey = (v: unknown) => lower(v).replace(/\b(mr|mrs|ms|miss|m\/s|messrs|dr)\b/g, "").replace(/[^a-z0-9]/g, "");
const addDays = (d: string, n: number) => new Date(Date.parse(d) + n * 86400000).toISOString().slice(0, 10);

// "—" and "Unit" are the screens' placeholders for a lease with no unit: those never match each other.
const sameUnit = (a: LeaseFacts, b: LeaseFacts) =>
  !["", "—", "unit"].includes(lower(a.unit)) && lower(a.unit) === lower(b.unit) && lower(a.property) === lower(b.property);
const sameTenant = (a: LeaseFacts, b: LeaseFacts) =>
  (!!a.customerId && a.customerId === b.customerId) || (!!nameKey(a.tenant) && nameKey(a.tenant) === nameKey(b.tenant));

export function leaseState(lease: LeaseFacts, all: LeaseFacts[], today = new Date().toISOString().slice(0, 10)): LeaseState {
  const status = lower(lease.status);
  const start = day(lease.start);
  const end = day(lease.end);
  if (CLOSED.includes(status) || (day(lease.vacated) && day(lease.vacated) <= today)) return "CLOSED";
  if (status === "renewed") return "RENEWED";

  const others = all.filter((o) => o.id !== lease.id && !["cancelled", "canceled"].includes(lower(o.status)));
  if (others.some((o) => o.renews && (o.renews === lease.id || o.renews === lease.ref))) return "RENEWED";

  const later = others.filter((o) => !VOID.includes(lower(o.status)) && sameUnit(lease, o) && day(o.start) > start);
  if (end && later.some((o) => sameTenant(lease, o) && day(o.start) >= addDays(end, -30))) return "RENEWED";

  if (end && end < today) return later.some((o) => !sameTenant(lease, o)) ? "CLOSED" : "EXPIRED";
  if (end && end <= addDays(today, 90)) return "EXPIRING";
  return "ACTIVE";
}

/**
 * Status of a lease's renewal case. The lease data decides it on every refresh; only a status staff set
 * by hand is kept, and not once the lease is actually renewed or closed.
 */
export function renewalStatus<T extends string>(state: LeaseState, overdue: boolean, manual?: T) {
  if (state === "CLOSED") return "closed";
  if (state === "RENEWED") return "renewal_confirmed";
  return manual ?? (overdue ? "expired" : "awaiting_response");
}

const BEFORE_ACTIVATION = ["draft", "documents_pending", "documents_verified", "tenant_signed_pending_collection", "pending_landlord_signature"];

/** True while a lease is still being drafted or signed, so it is not running yet. */
export const isBeforeActivation = (status: unknown): boolean => BEFORE_ACTIVATION.includes(lower(status));

/** Facts from the app's in-memory lease (leasing screens). */
export function toLeaseFacts(l: any): LeaseFacts {
  return {
    id: String(l.id),
    ref: l.contractNumber,
    unit: l.unit,
    property: l.property,
    tenant: l.tenantName,
    customerId: l.customerId,
    start: l.startDate,
    end: l.endDate,
    status: String(l.status || l.lease_status || ""),
    vacated: l.actualVacateDate,
    renews: l.previousLeaseId || l.renewalOf || l.renewal_of,
  };
}

/** True while this lease keeps its unit from being offered to another tenant. */
export function holdsUnit(lease: LeaseFacts, all: LeaseFacts[], today?: string): boolean {
  if (VOID.includes(lower(lease.status))) return false;
  const state = leaseState(lease, all, today);
  return state !== "CLOSED" && state !== "RENEWED";
}

/**
 * The lease a unit is "Leased" on: signed for a later start while nobody holds the unit today. Returns nothing
 * when a tenant is still in the unit, so a renewal that starts next month leaves it Occupied.
 */
export function upcomingLease(unitLeases: LeaseFacts[], today = new Date().toISOString().slice(0, 10)): LeaseFacts | undefined {
  const live = unitLeases.filter((l) => !VOID.includes(lower(l.status)));
  const held = live.some((l) => {
    if (day(l.start) > today) return false;
    // A renewed lease no longer "holds" the unit, but its tenant is there until it ends.
    return holdsUnit(l, unitLeases, today) || (leaseState(l, unitLeases, today) === "RENEWED" && day(l.end) >= today);
  });
  if (held) return undefined;
  return live
    .filter((l) => day(l.start) > today && !CLOSED.includes(lower(l.status)) && !(day(l.vacated) && day(l.vacated) <= today))
    .sort((a, b) => day(a.start).localeCompare(day(b.start)))[0];
}
