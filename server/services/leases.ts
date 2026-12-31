// server/services/leases.ts
// Lease rules, shared by POST /api/leases and by the generic DB API (which the UI uses).
// PDCs are stored in fin_pdc_register, the single PDC store the UI and the PDC engine both use.
import { assertModulePeriodOpen } from '../lib/module-periods';
import prisma from '../lib/prisma';
import { txn } from '../lib/prisma';
import { HttpError } from '../lib/errors';
import { postGlEvent } from './posting';
import { postManualVoucher, resolveUnitSl } from '../lib/finance-rpc';
import { num, money } from '../lib/money';
import { computeDepositSettlement } from '../lib/settlement';
import { inApprovalRun } from '../lib/approval-run';
import { activeWorkflow } from './workflows';
import { holdLease, registerLeaseKind } from './held-approvals';

export { num, money, computeDepositSettlement };

export const ACTIVE_LEASE_STATUSES = ['ACTIVE', 'Active', 'active', 'PENDING', 'Pending', 'pending'];
/** A cheque that has not been deposited, so it can still be voided when a lease ends. */
const UNMATURED_PDC_STATUSES = ['In Hand', 'IN HAND', 'in hand', 'SCHEDULED', 'Scheduled', 'ISSUED'];
/** Placeholder rows generated from number_of_pdc; a real cheque entered for the lease fills one of these. */
export const SCHEDULED_SLOT = 'SCHEDULED';

export const isActiveLease = (s: unknown) => ACTIVE_LEASE_STATUSES.includes(String(s ?? ''));
export const isTerminatedLease = (s: unknown) => String(s ?? '').toUpperCase() === 'TERMINATED';

function addMonths(d: Date, months: number): Date {
  const x = new Date(d);
  x.setUTCMonth(x.getUTCMonth() + months);
  return x;
}

/** Date-only strings from the UI are stored as UTC midnight (Prisma DateTime fields need a full ISO value). */
export function normaliseDates<T extends Record<string, any>>(obj: T): T {
  const out: Record<string, any> = { ...obj };
  for (const k of Object.keys(out)) {
    const v = out[k];
    if (/_date$/.test(k) && typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) out[k] = `${v}T00:00:00.000Z`;
  }
  return out as T;
}

const toDate = (v: unknown) => {
  const s = String(v);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00.000Z`) : new Date(s);
};

const numericOrNull = (v: unknown) => (v !== undefined && v !== null && /^\d+$/.test(String(v)) ? BigInt(String(v)) : null);
const strOrNull = (v: unknown) => (v !== undefined && v !== null && String(v).trim() !== '' ? String(v).trim() : null);

const BANK_ALIASES: Array<[string, string[]]> = [
  ['qnb', ['qatar national bank', 'qnb bank', 'qnb']],
  ['cbq', ['commercial bank of qatar', 'commercial bank', 'cbq bank', 'cbq']],
  ['qib', ['qatar islamic bank', 'qib']],
  ['dukhan', ['dukhan bank', 'dukhan', 'barwa']],
  ['alrayan', ['masraf al rayan', 'alrayan bank', 'al rayan', 'alrayan']],
  ['doha', ['doha bank', 'doha']],
  ['hsbc', ['hsbc qatar', 'hsbc']],
  ['qiib', ['qatar international islamic bank', 'qiib']],
  ['ahli', ['ahlibank', 'ahli bank', 'ahli']],
  ['arab', ['arab bank', 'arab']],
];

export function matchBankFromList<T extends { id: any; name: string; code: string }>(
  banks: T[],
  bankName: string,
): T | undefined {
  const want = bankName.trim().toLowerCase();
  if (!want) return undefined;
  const parenMatch = want.match(/\(([^)]+)\)/);
  const wantCode = parenMatch ? parenMatch[1].trim() : '';
  const wantBase = want.replace(/\([^)]*\)/g, '').trim();

  const direct =
    banks.find((b) => b.name.trim().toLowerCase() === want || b.code.trim().toLowerCase() === want)
    ?? (wantCode ? banks.find((b) => b.code.trim().toLowerCase() === wantCode || b.name.trim().toLowerCase() === wantCode) : undefined)
    ?? banks.find((b) => {
      const bn = b.name.trim().toLowerCase();
      return (wantBase && (bn === wantBase || bn.includes(wantBase) || wantBase.includes(bn))) || want.includes(bn) || bn.includes(want);
    });
  if (direct) return direct;

  for (const [, terms] of BANK_ALIASES) {
    if (terms.some((t) => want.includes(t))) {
      const hit = banks.find((b) => {
        const bn = b.name.trim().toLowerCase();
        const bc = b.code.trim().toLowerCase();
        return terms.some((t) => bn.includes(t) || bc === t);
      });
      if (hit) return hit;
    }
  }
  return undefined;
}

/** Resolves a bank name to fin_banks.id, creating the bank row if the user entered a new bank name. */
export async function resolveOrCreateBankId(name: string): Promise<number | null> {
  const clean = name.trim();
  if (!clean) return null;
  const banks = await prisma.fin_banks.findMany({ select: { id: true, name: true, code: true } });
  const hit = matchBankFromList(banks, clean);
  if (hit) return Number(hit.id);

  const baseCode = clean.toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'BANK';
  const existingCodes = new Set(banks.map((b) => b.code.trim().toUpperCase()));
  let code = baseCode;
  let suffix = 2;
  while (existingCodes.has(code)) {
    code = `${baseCode}-${suffix++}`;
  }
  const created = await prisma.fin_banks.create({
    data: { code, name: clean, status: 'Active' },
  });
  return Number(created.id);
}

/** A cheque described by bank name (renewals, bulk imports) gets the matching fin_banks id so the bank shows everywhere. */
async function withBankId(row: Record<string, any>): Promise<Record<string, any>> {
  if (numericOrNull(row.bank_id) !== null) return row;
  const name = strOrNull(row.bank_name ?? row.bank);
  if (!name) return row;
  const bankId = await resolveOrCreateBankId(name);
  return bankId !== null ? { ...row, bank_id: bankId } : row;
}

/** Maps a PDC as the UI or API describes it onto fin_pdc_register columns. */
function registerData(row: Record<string, any>, leaseId: string | null, id?: bigint | null) {
  const chequeNumber = row.cheque_number !== undefined && row.cheque_number !== null ? String(row.cheque_number).trim() : '';
  if (!chequeNumber) throw new HttpError(422, 'cheque_number is required for a PDC');
  const maturity = row.cheque_date ?? row.maturity_date;
  if (!maturity) throw new HttpError(422, 'maturity_date is required for a PDC');
  const data: Record<string, any> = {
    lease_id: leaseId,
    cheque_number: chequeNumber,
    cheque_date: toDate(maturity),
    amount: money(num(row.amount)),
    status: row.status || 'In Hand',
  };
  if (id !== undefined && id !== null) data.id = id;
  if (row.deposit_date) data.deposit_date = toDate(row.deposit_date);
  const customer = strOrNull(row.customer_id);
  const property = strOrNull(row.property_id);
  const unit = strOrNull(row.unit_id);
  const bank = numericOrNull(row.bank_id);
  if (customer !== null) data.customer_id = customer;
  if (property !== null) data.property_id = property;
  if (unit !== null) data.unit_id = unit;
  if (bank !== null) data.bank_id = bank;
  return data;
}

/**
 * Inserts one PDC. A cheque already on the lease is not stored twice, and a real cheque fills the
 * earliest unclaimed scheduled slot instead of adding a row.
 */
export async function insertPdc(row: Record<string, any>) {
  row = await withBankId(row);
  let leaseId = row.lease_id ? String(row.lease_id) : null;
  if (!leaseId) {
    // A cheque must belong to a lease. When the caller did not name one, accept it only if the customer + unit
    // identify exactly one live lease; otherwise refuse rather than store a cheque that belongs to nobody.
    const unitId = strOrNull(row.unit_id), custId = strOrNull(row.customer_id);
    const found = unitId && custId
      ? await prisma.leases.findMany({ where: { unit_id: unitId, customer_id: custId, lease_status: { in: ACTIVE_LEASE_STATUSES } }, select: { id: true }, take: 2 })
      : [];
    if (found.length !== 1) throw new HttpError(422, 'A PDC must be linked to a lease (lease_id is required)');
    leaseId = found[0].id;
    row = { ...row, lease_id: leaseId };
  }
  if (leaseId) {
    // A cheque on a lease always belongs to that lease's customer, property and unit, whatever the caller sent.
    const lease = await prisma.leases.findUnique({ where: { id: leaseId }, select: { customer_id: true, property_id: true, unit_id: true } });
    if (lease) {
      row = { ...row, customer_id: lease.customer_id ?? row.customer_id, property_id: lease.property_id ?? row.property_id, unit_id: lease.unit_id ?? row.unit_id };
    }
  }
  if (leaseId && row.cheque_number) {
    const dup = await prisma.fin_pdc_register.findFirst({ where: { lease_id: leaseId, cheque_number: String(row.cheque_number) } });
    if (dup) return dup;
  }
  // The same cheque saved twice under a different number (for example a second save that auto-numbers the
  // cheques): same lease, same maturity date and amount while the first one is still live is a duplicate.
  const maturityRaw = row.cheque_date ?? row.maturity_date;
  if (leaseId && maturityRaw && num(row.amount) > 0) {
    const twin = await prisma.fin_pdc_register.findFirst({
      where: {
        lease_id: leaseId,
        cheque_date: toDate(maturityRaw),
        amount: money(num(row.amount)),
        status: { notIn: [SCHEDULED_SLOT, 'Cancelled', 'Returned', 'Bounced', 'Replaced'] },
      },
    });
    if (twin) return twin;
  }
  if (leaseId) {
    const slot = await prisma.fin_pdc_register.findFirst({
      where: { lease_id: leaseId, status: SCHEDULED_SLOT }, orderBy: { cheque_date: 'asc' },
    });
    if (slot) {
      const { id: _ignored, ...data } = registerData(row, leaseId, slot.id);
      return prisma.fin_pdc_register.update({ where: { id: slot.id }, data: data as any });
    }
  }
  const explicitId = numericOrNull(row.id);
  return prisma.fin_pdc_register.create({ data: registerData(row, leaseId, explicitId) as any });
}

/**
 * Records one deposit row. The same receipt (lease, type, reference and amount) saved again returns the row that is
 * already there instead of adding a second one, which doubled the deposit in the register and the ledgers.
 */
export async function insertDeposit(row: Record<string, any>) {
  const leaseId = strOrNull(row.lease_id);
  const ref = strOrNull(row.receipt_ref);
  const amount = money(num(row.amount));
  if (leaseId && ref) {
    const same = await prisma.fin_deposits.findFirst({
      where: { lease_id: leaseId, receipt_ref: ref, deposit_type: String(row.deposit_type ?? ''), amount },
    });
    if (same) return same;
  }
  const { id: _ignored, ...rest } = row;
  const data: Record<string, any> = { ...rest, amount };
  return prisma.fin_deposits.create({ data: data as any });
}

/** Creates a lease, its PDCs and its unit status in one transaction. */
registerLeaseKind(createLease);

/** A stored lease may not be switched to active around the approval of new leases. */
export async function assertLeaseActivationApproved(where: any, data: any) {
  if (!isActiveLease(data?.lease_status?.set ?? data?.lease_status) || !(await activeWorkflow('LEASE'))) return;
  if (await prisma.leases.count({ where: { AND: [where, { NOT: { lease_status: { in: ACTIVE_LEASE_STATUSES } } }] } })) {
    throw new HttpError(409, 'New leases need approval. Create the lease or renewal again, so it can be sent for approval.');
  }
}

export async function createLease(input: Record<string, any>) {
  if (isActiveLease(input?.lease_status) && !inApprovalRun() && await activeWorkflow('LEASE')) await holdLease(input);
  const { pdc_schedule, pdcs, previous_lease_number, transaction_date, approval_followup: _followup, ...raw } = input || {};
  // The date the cheques are booked in the ledger (Dr PDC In Hand / Cr Customer PDC Liability). Defaults to today.
  const txnDate = /^\d{4}-\d{2}-\d{2}$/.test(String(transaction_date || '').slice(0, 10)) ? String(transaction_date).slice(0, 10) : '';
  const body = normaliseDates({ ...raw });
  const start = body.commencement_date ? new Date(body.commencement_date) : null;
  const end = body.expiry_date ? new Date(body.expiry_date) : null;
  if (!start || !end || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    throw new HttpError(422, 'commencement_date and expiry_date are required');
  }
  if (end.getTime() <= start.getTime()) throw new HttpError(422, 'End date must be strictly after start date');

  await assertModulePeriodOpen('LEASING', start);

  // The cheques to store: the ones supplied with the lease, or an evenly spread placeholder schedule.
  let cheques: Record<string, any>[] = [];
  if (Array.isArray(pdcs) && pdcs.length) {
    cheques = pdcs;
  } else {
    const n = Number(body.number_of_pdc ?? 0);
    // Placeholder slots are opt-in: only a caller that asks for them (pdc_schedule: 'placeholder') gets them.
    if (n > 0 && pdc_schedule === 'placeholder') {
      const rent = num(body.rental_amount);
      const per = money(rent / n);
      const months = Number(body.lease_period_months) || 12;
      cheques = Array.from({ length: n }, (_, i) => ({
        cheque_number: `${body.lease_number}-${String(i + 1).padStart(2, '0')}`,
        amount: i === n - 1 ? money(rent - per * (n - 1)) : per,
        maturity_date: addMonths(start, Math.round((i * months) / n)),
        status: SCHEDULED_SLOT,
      }));
    }
  }
  const lease = await txn(async (tx) => {
    // A renewal names the lease it replaces by id or by lease number. The new lease is created and the old one
    // marked RENEWED in this one transaction, so a refused renewal leaves the old lease exactly as it was.
    const prevRef = String(body.previous_lease_id || previous_lease_number || '').trim();
    if (prevRef) {
      const prev = await tx.leases.findFirst({ where: { OR: [{ id: prevRef }, { lease_number: prevRef }] } });
      if (!prev) throw new HttpError(404, `The lease being renewed (${prevRef}) was not found`);
      body.previous_lease_id = prev.id;
      // The renewal belongs to the same customer, property and unit unless the caller says otherwise.
      body.unit_id = body.unit_id || prev.unit_id;
      body.property_id = body.property_id || prev.property_id;
      body.customer_id = body.customer_id || prev.customer_id;
      // The electricity / water deposit stays held for the tenant, so the renewal keeps it.
      if (body.utility_deposit == null) body.utility_deposit = prev.utility_deposit;
    }
    if (body.customer_id) {
      const customer = await tx.customers.findUnique({ where: { id: body.customer_id } });
      if (customer && String(customer.customer_status || '').toLowerCase() === 'blacklisted') {
        throw new HttpError(403, `Cannot create lease for blacklisted customer. Reason: ${customer.remarks || 'Blacklisted'}`);
      }
    }
    if (body.unit_id && isActiveLease(body.lease_status)) {
      // Serialise lease creation per unit, then look for an overlapping live lease.
      const units = await tx.$queryRaw<{ id: string; unit_ref: string }[]>`
        SELECT id, unit_ref FROM units WHERE id = ${body.unit_id} FOR UPDATE`;
      const unitRef = units[0]?.unit_ref ?? String(body.unit_id);
      const conflict = await tx.leases.findFirst({
        where: {
          unit_id: body.unit_id,
          // A renewal may overlap the lease it replaces; that parent is marked RENEWED in this transaction.
          ...(body.previous_lease_id ? { id: { not: body.previous_lease_id } } : {}),
          lease_status: { in: ACTIVE_LEASE_STATUSES },
          commencement_date: { lte: end },
          expiry_date: { gte: start },
        },
      });
      if (conflict) {
        const fmt = (d: Date | null) => (d ? new Date(d).toISOString().slice(0, 10) : '?');
        throw new HttpError(409,
          `Unit ${unitRef} has an active lease conflict between ${fmt(start)} and ${fmt(conflict.expiry_date)}`);
      }
    }

    const created = await tx.leases.create({ data: body as any });

    if (created.unit_id && isActiveLease(created.lease_status)) {
      // The unit shows its current contract: number, dates, rent and tenant (rent is the term total over its months).
      const cust = created.customer_id
        ? await tx.customers.findUnique({ where: { id: created.customer_id }, select: { full_name: true } })
        : null;
      const months = Number(created.lease_period_months) > 0 ? Number(created.lease_period_months) : 12;
      await tx.units.updateMany({
        where: { id: created.unit_id },
        data: {
          status: 'Occupied',
          lease_status: 'ACTIVE',
          contract_no: created.lease_number,
          contract_start_date: created.commencement_date,
          contract_end_date: created.expiry_date,
          current_rent: money(num(created.rental_amount) / months) as any,
          ...(cust?.full_name ? { current_tenant: cust.full_name } : {}),
        } as any,
      });
    }
    if (created.previous_lease_id) {
      await tx.leases.updateMany({ where: { id: created.previous_lease_id }, data: { lease_status: 'RENEWED' } });
    }

    const createdCheques: Array<{ cheque_number: string; amount: number; status: string; unit_id: string | null; property_id: string | null; customer_id: string | null }> = [];
    for (const chequeRow of cheques) {
      const row = await withBankId(chequeRow);
      const data = registerData(
        {
          ...row,
          customer_id: row.customer_id ?? created.customer_id,
          property_id: row.property_id ?? created.property_id,
          unit_id: row.unit_id ?? created.unit_id,
        },
        created.id,
      );
      const dup = await tx.fin_pdc_register.findFirst({ where: { lease_id: created.id, cheque_number: data.cheque_number } });
      if (!dup) {
        await tx.fin_pdc_register.create({ data: data as any });
        createdCheques.push({
          cheque_number: String(data.cheque_number),
          amount: money(data.amount),
          status: String(data.status || 'In Hand'),
          unit_id: data.unit_id ? String(data.unit_id) : null,
          property_id: data.property_id ? String(data.property_id) : null,
          customer_id: data.customer_id ? String(data.customer_id) : null,
        });
      }
    }
    return { created, createdCheques };
  });

  // Post GL recognition entries (Dr 12900001 PDC In Hand / Cr 21400[unit SL]) for newly recorded
  // non-placeholder In Hand cheques so renewals and new leases update the Trial Balance immediately.
  const todayYmd = txnDate || new Date().toISOString().slice(0, 10);
  const inHandCheques = lease.createdCheques.filter(
    (c) => c.status.trim().toUpperCase() === 'IN HAND' && c.amount > 0 && c.unit_id && c.property_id,
  );
  if (inHandCheques.length > 0) {
    const unitIds = Array.from(new Set(inHandCheques.map((c) => c.unit_id!).filter(Boolean)));
    const unitRows = await prisma.units.findMany({
      where: { id: { in: unitIds } },
      select: { id: true, unit_ref: true },
    });
    const unitRefMap = new Map(unitRows.map((u) => [String(u.id), String(u.unit_ref || '')]));
    const slCache = new Map<string, string>();

    for (const c of inHandCheques) {
      try {
        const unitRef = unitRefMap.get(c.unit_id!) || c.unit_id!;
        const cacheKey = `${c.unit_id}|${c.property_id}`;
        let liabilityCode = slCache.get(cacheKey);
        if (!liabilityCode) {
          const [sl] = await resolveUnitSl(c.unit_id!, c.property_id!, '21400', unitRef);
          liabilityCode = sl?.sl_code || '21400';
          slCache.set(cacheKey, liabilityCode);
        }
        await postManualVoucher({
          voucher_date: todayYmd,
          voucher_type: 'Receipt',
          reference_no: c.cheque_number,
          description: `PDC Received – ${c.cheque_number} – ${unitRef}`,
          property_id: c.property_id,
          unit_id: c.unit_id,
          customer_id: c.customer_id,
          lease_id: lease.created.id,
          source_type: 'PDC_EVENT',
          source_id: lease.created.id,
          idempotency_key: `LEASE_PDC_RCV|${lease.created.id}|${c.unit_id}|${c.cheque_number}`,
          lines: [
            {
              account_code: '12900001',
              debit: c.amount,
              credit: 0,
              description: `PDC In Hand – ${c.cheque_number} – ${unitRef}`,
              property_id: c.property_id,
            },
            {
              account_code: liabilityCode,
              debit: 0,
              credit: c.amount,
              description: `Customer PDC Liability – ${unitRef}`,
              property_id: c.property_id,
            },
          ],
        });
      } catch (err: any) {
        console.warn(`[createLease] GL posting skipped for cheque ${c.cheque_number}:`, err?.message || err);
      }
    }
  }

  // The security deposit on the lease is the AGREED amount, not money received. It is booked (Dr Bank/Cash,
  // Cr Deposits liability) when it is actually collected, through the collection flow. Posting it here as
  // "received" put a deposit in the trial balance and the customer's statement for leases that had none.
  return lease.created;
}

/** E5: Server-side lease termination settlement preview without mutating DB state. */
export async function previewLeaseSettlement(id: string, input: Record<string, any> = {}) {
  const lease = await prisma.leases.findUnique({ where: { id } });
  if (!lease) throw new HttpError(404, 'Lease not found');
  const settlement = computeDepositSettlement(num(lease.security_deposit), num(input.damage_charges), num(input.early_termination_penalty));
  const unmaturedPdcs = await prisma.fin_pdc_register.findMany({
    where: { lease_id: id, status: { in: UNMATURED_PDC_STATUSES }, cheque_date: { gt: new Date() } },
    select: { amount: true },
  });
  const unmaturedAmount = money(unmaturedPdcs.reduce((s, p) => s + num(p.amount), 0));
  return {
    lease_id: id,
    lease_number: lease.lease_number,
    ...settlement,
    unmatured_pdc_count: unmaturedPdcs.length,
    unmatured_pdc_amount: unmaturedAmount,
  };
}

/** E5: Server-side late-fee calculation using lease grace_period_days and penalty terms. */
export async function calculateLateFee(leaseId: string, input: { due_date?: string; as_of?: string; overdue_amount?: unknown }) {
  const lease = await prisma.leases.findUnique({ where: { id: leaseId } });
  if (!lease) throw new HttpError(404, 'Lease not found');
  const due = new Date(String(input.due_date || ''));
  const asOf = input.as_of ? new Date(String(input.as_of)) : new Date();
  if (Number.isNaN(due.getTime()) || Number.isNaN(asOf.getTime())) throw new HttpError(400, 'Valid due_date and as_of dates are required');
  const daysPastDue = Math.max(0, Math.floor((asOf.getTime() - due.getTime()) / 86400000));
  const graceDays = Number(lease.grace_period_days ?? 5);
  const chargeableDays = Math.max(0, daysPastDue - graceDays);
  const base = money(num(input.overdue_amount));
  const pct = num(lease.late_penalty_percentage);
  const fixed = num(lease.late_penalty_fixed);
  const fee = chargeableDays > 0 ? money(fixed + (base * pct) / 100) : 0;
  return { lease_id: leaseId, days_past_due: daysPastDue, grace_period_days: graceDays, chargeable_days: chargeableDays, late_fee: fee };
}

/**
 * A unit is not marked vacant while a lease still runs on it: the unit would be offered to a new tenant while the old
 * lease stays active and billed. Units already vacant, and leases that ended or have a move-out date, are not affected.
 */
export async function assertUnitsHaveNoRunningLease(where: any, db: any = prisma): Promise<void> {
  const units: any[] = await db.units.findMany({ where, select: { id: true, unit_ref: true, lease_status: true } });
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  for (const unit of units) {
    if (String(unit.lease_status ?? '').toUpperCase() === 'VACANT') continue;
    const running = await db.leases.findFirst({
      where: {
        unit_id: unit.id,
        lease_status: { in: ACTIVE_LEASE_STATUSES },
        commencement_date: { lte: today },
        expiry_date: { gte: today },
        actual_vacate_date: null,
      },
      select: { lease_number: true },
    });
    if (running) {
      throw new HttpError(409, `Unit ${unit.unit_ref || ''} is still held by lease ${running.lease_number || ''}. Complete the check-out of that lease first.`);
    }
  }
}

/**
 * Terminates a lease: cancels unmatured PDCs, releases the unit, and settles the security deposit.
 *   applied  = min(deposit, damage + early-termination penalty)   -> income from the deposit
 *   excess   = deductions beyond the deposit                      -> billed to the tenant
 *   refund   = deposit - applied                                  -> refund voucher to the tenant
 */
export async function terminateLease(id: string, input: Record<string, any> = {}) {
  const lease = await prisma.leases.findUnique({ where: { id } });
  if (!lease) throw new HttpError(404, 'Lease not found');
  if (isTerminatedLease(lease.lease_status)) throw new HttpError(409, 'Lease is already terminated');

  const { deposit, damage_charges: damage, early_termination_penalty: penalty, applied_from_deposit: applied, billed_to_tenant: excess, refund } =
    computeDepositSettlement(num(lease.security_deposit), num(input.damage_charges), num(input.early_termination_penalty));

  const cancelled = await txn(async (tx) => {
    await tx.leases.updateMany({ where: { id }, data: { lease_status: 'TERMINATED' } });
    const res = await tx.fin_pdc_register.updateMany({
      where: { lease_id: id, status: { in: UNMATURED_PDC_STATUSES }, cheque_date: { gt: new Date() } },
      data: { status: 'Cancelled' },
    });
    if (lease.unit_id) {
      const today = new Date();
      today.setUTCHours(0, 0, 0, 0);
      const otherLeases = await tx.leases.findMany({
        where: {
          unit_id: lease.unit_id,
          id: { not: id },
          lease_status: { in: ACTIVE_LEASE_STATUSES },
          expiry_date: { gte: today },
        },
        select: { commencement_date: true },
      });
      if (!otherLeases.some((other) => !other.commencement_date || other.commencement_date <= today)) {
        await tx.units.updateMany({
          where: { id: lease.unit_id },
          data: {
            status: 'Available',
            lease_status: 'VACANT',
            current_tenant: null,
            contract_no: null,
            contract_start_date: null,
            contract_end_date: null,
            current_rent: null,
          },
        });
      }
    }
    return res.count;
  });

  const ref = { leaseId: lease.id, unitId: lease.unit_id, customerId: lease.customer_id, propertyId: lease.property_id };
  const label = lease.lease_number;
  let adjustment: string | null = null;
  let refundVoucher: string | null = null;

  if (applied > 0) {
    const p = await postGlEvent({
      eventType: 'SECURITY_DEPOSIT_ADJUSTED', sourceType: 'LEASE_TERMINATION', sourceId: id,
      idempotencyKey: `termination-deduct:${id}`, description: `Deposit applied to damages and penalties - ${label}`,
      lines: [
        { code: '21500', debit: applied, credit: 0 },
        { code: '41201', debit: 0, credit: applied },
      ], ...ref,
    });
    adjustment = p.voucherNumber;
  }
  if (excess > 0) {
    await postGlEvent({
      eventType: 'ADJUSTMENT', sourceType: 'LEASE_TERMINATION', sourceId: id,
      idempotencyKey: `termination-excess:${id}`, description: `Damages billed to tenant beyond deposit - ${label}`,
      lines: [
        { code: '12413', debit: excess, credit: 0 },
        { code: '41201', debit: 0, credit: excess },
      ], ...ref,
    });
  }
  if (refund > 0) {
    const p = await postGlEvent({
      eventType: 'SECURITY_DEPOSIT_REFUNDED', sourceType: 'LEASE_TERMINATION', sourceId: id,
      idempotencyKey: `termination-refund:${id}`, description: `Security deposit refund - ${label}`,
      lines: [
        { code: '21500', debit: refund, credit: 0 },
        { code: '12000', debit: 0, credit: refund },
      ], ...ref,
    });
    refundVoucher = p.voucherNumber;
  }

  return {
    lease_id: id,
    deposit,
    damage_charges: damage,
    early_termination_penalty: penalty,
    applied_from_deposit: applied,
    billed_to_tenant: excess,
    refund,
    refund_voucher: refundVoucher,
    deduction_voucher: adjustment,
    pdcs_cancelled: cancelled,
  };
}
