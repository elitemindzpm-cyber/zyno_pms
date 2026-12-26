/**
 * The maintenance screens use camelCase records; the MariaDB tables use snake_case columns.
 * These convert between the two. Raw columns are kept on the record so a save does not lose them.
 */
const num = (v: unknown) => Number(v ?? 0) || 0;
const day = (v: unknown) => (v ? String(v).slice(0, 10) : "");

/** Actual cost once there is one, otherwise the estimate. */
const storedCost = (r: any) => num(r.actual_cost) || num(r.estimated_cost);

export function workOrderFromRow(r: any) {
  return {
    ...r,
    ticketId: r.ticket_id || undefined,
    property: r.property || "",
    unitRef: r.unit_ref || "",
    category: r.category || "",
    assigneeType: "in_house",
    technicianName: r.assigned_to || undefined,
    scheduledDate: day(r.scheduled_date),
    completionDate: day(r.completed_date) || undefined,
    // The table holds one total, not the labour / materials split, nor the chargeback decision.
    labourCost: 0,
    materialsCost: 0,
    totalCost: storedCost(r),
    chargebackToTenant: false,
    scopeOfWork: r.notes || "",
    budgetHeadCode: r.budget_head_code || undefined,
  };
}

export function workOrderToRow(w: any) {
  const total = num(w.totalCost);
  const loaded = w.estimated_cost !== undefined;
  return {
    id: String(w.id || crypto.randomUUID()).slice(0, 36),
    wo_number: String(w.wo_number || w.id),
    ticket_id: w.ticketId || null,
    property: w.property || null,
    unit_ref: w.unitRef || null,
    title: String(w.title || "Work Order"),
    category: w.category || null,
    priority: String(w.priority || "medium"),
    status: String(w.status || "open"),
    assigned_to: w.technicianName || w.vendorName || null,
    scheduled_date: w.scheduledDate || null,
    completed_date: w.completionDate || null,
    // A loaded order keeps its estimate; a total changed on screen is the new actual cost.
    estimated_cost: loaded ? num(w.estimated_cost) : total,
    actual_cost: loaded && total !== storedCost(w) ? total : num(w.actual_cost),
    budget_head_code: w.budgetHeadCode || null,
    notes: w.scopeOfWork || null,
  };
}

const PPM_STATUS: Record<string, string> = { active: "Active", scheduled: "Active", upcoming: "Upcoming", overdue: "Overdue" };

export function ppmScheduleFromRow(r: any) {
  return {
    ...r,
    property: r.property || "",
    unitRef: r.asset_name || undefined,
    category: r.category || "",
    nextDueDate: day(r.next_due_date),
    lastDoneDate: day(r.last_completed_date) || undefined,
    assignedVendorName: r.assigned_to || undefined,
    // No columns for these.
    estimatedCost: 0,
    checklist: [] as string[],
    status: PPM_STATUS[String(r.status || "").toLowerCase()] || "Active",
  };
}

const TECH_STATUS: Record<string, string> = { available: "Available", "on-site": "On-Site", "on-leave": "On-Leave" };

export function technicianFromRow(r: any) {
  return {
    ...r,
    specialty: r.specialty || "",
    phone: r.phone || "",
    email: r.email || "",
    activeWorkload: num(r.active_jobs),
    status: TECH_STATUS[String(r.status || "").toLowerCase()] || "Available",
    rating: num(r.rating),
    completedJobsCount: 0,
  };
}
