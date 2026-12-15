type LeaseWindow = {
  status?: unknown;
  startDate?: unknown;
  endDate?: unknown;
  commencement_date?: unknown;
  expiry_date?: unknown;
  actualVacateDate?: unknown;
  actual_vacate_date?: unknown;
};

const ACTIVE_STATUSES = new Set(["active", "pending", "fully_signed", "collection_completed"]);
const NON_BILLABLE_STATUSES = new Set([
  "cancelled",
  "canceled",
  "checkout",
  "checked_out",
  "closed",
  "expired",
  "terminated",
]);
// A RENEWED lease stays billable: it ran until the renewal began, so in the month the renewal starts it owes
// rent for its own days (e.g. 1-19 Nov) and the renewed lease for the rest. Billing prorates each lease by its
// own dates, so a renewed lease adds nothing to the months after it ended.

function dateOnly(value: unknown): string {
  const date = String(value ?? "").slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : "";
}

function isActiveStatus(status: unknown): boolean {
  return ACTIVE_STATUSES.has(String(status ?? "").trim().toLowerCase());
}

export function isLeaseActiveOnDate(lease: LeaseWindow, date = new Date()): boolean {
  if (!isActiveStatus(lease.status)) return false;

  const requestedDate = dateOnly(date.toISOString());
  const startDate = dateOnly(lease.startDate ?? lease.commencement_date);
  const endDate = dateOnly(lease.endDate ?? lease.expiry_date);

  return (!startDate || startDate <= requestedDate) && (!endDate || endDate >= requestedDate);
}

export function leaseOverlapsDateRange(
  lease: LeaseWindow,
  rangeStart: string,
  rangeEnd?: string,
): boolean {
  if (!isActiveStatus(lease.status)) return false;

  const start = dateOnly(lease.startDate ?? lease.commencement_date);
  const end = dateOnly(lease.endDate ?? lease.expiry_date);
  const requestedStart = dateOnly(rangeStart);
  const requestedEnd = dateOnly(rangeEnd);

  return (!end || end >= requestedStart) && (!requestedEnd || !start || start <= requestedEnd);
}

function vacateDateOf(lease: LeaseWindow): string {
  return dateOnly(lease.actualVacateDate ?? lease.actual_vacate_date);
}

const CLOSED_STATUSES = ["closed", "checkout", "checked_out", "terminated"];

function isClosedStatus(lease: LeaseWindow): boolean {
  return CLOSED_STATUSES.includes(String(lease.status ?? "").trim().toLowerCase());
}

/**
 * A lease is billed while it runs. A closed / checked-out / terminated lease is still billed for the days it ran:
 * up to its saved move-out date, or, when none was saved, up to its end date (never past today). See billingEndDate.
 */
export function isLeaseBillable(lease: LeaseWindow): boolean {
  const status = String(lease.status ?? "").trim().toLowerCase();
  if (!NON_BILLABLE_STATUSES.has(status)) return true;
  return isClosedStatus(lease);
}

/**
 * The last day rent is billed for: the lease end date, or the move-out date when the tenant left earlier. A closed
 * lease with no move-out date saved is billed to its end date, capped at today so a lease closed early is not
 * billed for months that have not happened.
 */
export function billingEndDate(lease: LeaseWindow): string {
  const end = dateOnly(lease.endDate ?? lease.expiry_date);
  const vacated = vacateDateOf(lease);
  if (vacated && (!end || vacated < end)) return vacated;
  if (!vacated && isClosedStatus(lease)) {
    const today = new Date().toISOString().slice(0, 10);
    return end && end < today ? end : today;
  }
  return end;
}

/** Billable in the month "YYYY-MM": a closed lease only until the month its tenant moved out (or its end date). */
export function isLeaseBillableInMonth(lease: LeaseWindow, monthKey: string): boolean {
  if (!isLeaseBillable(lease)) return false;
  const end = billingEndDate(lease);
  return !end || !isClosedStatus(lease) || end >= `${monthKey}-01`;
}
