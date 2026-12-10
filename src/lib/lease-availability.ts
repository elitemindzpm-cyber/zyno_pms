type LeaseWindow = {
  status?: unknown;
  startDate?: unknown;
  endDate?: unknown;
  commencement_date?: unknown;
  expiry_date?: unknown;
};

const ACTIVE_STATUSES = new Set(["active", "pending", "fully_signed", "collection_completed"]);
const NON_BILLABLE_STATUSES = new Set([
  "cancelled",
  "canceled",
  "checkout",
  "checked_out",
  "closed",
  "expired",
  "renewed",
  "terminated",
]);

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

export function isLeaseBillable(lease: LeaseWindow): boolean {
  return !NON_BILLABLE_STATUSES.has(String(lease.status ?? "").trim().toLowerCase());
}
