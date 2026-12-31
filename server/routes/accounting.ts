// server/routes/accounting.ts
// Finance / GL / Accounting Events endpoints
import { returnedByGrn } from '../services/goods-return';
import { creditNoteProblem, creditsByInvoice, isRentInvoiceEvent, takeCredit } from '../lib/vacate-reversal';
import { Router, Request, Response } from 'express';
import { randomUUID } from 'crypto';
import { Prisma } from '@prisma/client';
import prisma, { txn } from '../lib/prisma';
import { tenantMiddleware, parsePagination, paginatedResponse } from '../lib/middleware';
import { dbAllowed } from '../lib/db-policy';
import { postManualVoucher, resolveUnitSl, assertPeriodOpen } from '../lib/finance-rpc';
import { assertModulePeriodOpen } from '../lib/module-periods';
import { heldRoute } from '../services/held-approvals';
import { money as money2 } from '../lib/money';
import { apSettlement, grnSettlement } from '../lib/ap-settlement';
import { buildApAgeingItems } from '../lib/ap-ageing';
import {
  ensureStockInventoryAccountTx,
  ensureVendorLedgerTx,
  buildVendorAllocationPlan,
  paymentReferences,
  fitNameList,
  ensureFixedAssetLedgerTx,
} from '../lib/vendor-ledger';
import {
  createBankAccountWithCoa,
  updateBankAccountWithCoa,
  syncBankAccountsToCoa,
} from '../services/bank-accounts';
import { buildBalanceSheet, describeAccounts } from '../lib/financial-statements';
import accrualsRouter from './accruals';

const router = Router();
router.use(tenantMiddleware);
router.use('/accruals', accrualsRouter);

// Accounting Events
router.get('/events', async (req: Request, res: Response) => {
  try {
    const tenantId = (req as any).tenantId;
    const { skip, take, page, limit } = parsePagination(req);
    const status = req.query.status as string;
    const where: any = { tenant_id: tenantId };
    if (status) where.status = status;
    const [data, total] = await Promise.all([
      prisma.fin_accounting_events.findMany({ where, skip, take, orderBy: { created_at: 'desc' }, include: { fin_accounting_event_lines: true } }),
      prisma.fin_accounting_events.count({ where }),
    ]);
    res.json(paginatedResponse(data, total, page, limit));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.get('/events/:id', async (req: Request, res: Response) => {
  try {
    const tenantId = (req as any).tenantId;
    const id = req.params.id as string;
    const item = await prisma.fin_accounting_events.findFirst({
      where: { id, tenant_id: tenantId },
      include: { fin_accounting_event_lines: true },
    });
    if (!item) return res.status(404).json({ error: 'Not found' });
    res.json(item);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// Vouchers
router.get('/vouchers', async (req: Request, res: Response) => {
  try {
    const tenantId = (req as any).tenantId;
    const { skip, take, page, limit } = parsePagination(req);
    const where: any = {};
    const [data, total] = await Promise.all([
      prisma.fin_vouchers.findMany({ where, skip, take, orderBy: { created_at: 'desc' }, include: { fin_voucher_lines: true } }),
      prisma.fin_vouchers.count({ where }),
    ]);
    res.json(paginatedResponse(data, total, page, limit));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// Correct the posting date and/or the receiving bank / cash account of a POSTED voucher. Posted vouchers are locked
// against the generic edit API, so this is the one audited way to change them. The voucher, its lines and its accounting
// event move together, the posting periods involved must be open, and an audit-log row records old and new values.
router.post('/correct-voucher', async (req: Request, res: Response) => {
  try {
    const user = (req as any).user as { sub?: string; id?: string; role?: string } | undefined;
    if (!dbAllowed(user?.role, 'fin_vouchers', 'write')) return res.status(403).json({ error: 'Not authorized to correct posted vouchers' });
    const voucherNumber = String(req.body?.voucherNumber || '').trim();
    const newDate = req.body?.newDate ? String(req.body.newDate).slice(0, 10) : '';
    const newBankCode = req.body?.newBankCode ? String(req.body.newBankCode).trim() : '';
    const reason = String(req.body?.reason || '').trim();
    if (!voucherNumber) return res.status(400).json({ error: 'Voucher reference is required' });
    if (!newDate && !newBankCode) return res.status(400).json({ error: 'Give a new date and/or a new bank account' });
    if (newDate && (!/^\d{4}-\d{2}-\d{2}$/.test(newDate) || Number.isNaN(new Date(newDate + 'T00:00:00Z').getTime()))) {
      return res.status(400).json({ error: 'New date must be YYYY-MM-DD' });
    }
    if (!reason) return res.status(400).json({ error: 'A reason is required for the audit trail' });
    if (newBankCode && !/^(12000\d+|12100\d+)$/.test(newBankCode)) {
      return res.status(400).json({ error: 'The receiving account must be a bank (12000…) or cash (12100…) account' });
    }

    const result = await prisma.$transaction(async (tx) => {
      const vouchers = await tx.$queryRaw<any[]>`
        SELECT id, voucher_number, voucher_date, accounting_event_id, status FROM fin_vouchers WHERE voucher_number = ${voucherNumber} FOR UPDATE`;
      if (vouchers.length === 0) throw Object.assign(new Error(`Voucher ${voucherNumber} was not found`), { status: 404 });
      if (vouchers.length > 1) throw Object.assign(new Error(`More than one voucher is numbered ${voucherNumber}`), { status: 409 });
      const v = vouchers[0];
      if (String(v.status).toLowerCase() !== 'posted') throw Object.assign(new Error('Only posted vouchers are corrected here'), { status: 400 });
      const oldDate = v.voucher_date instanceof Date ? v.voucher_date.toISOString().slice(0, 10) : String(v.voucher_date).slice(0, 10);

      if (newDate && newDate !== oldDate) {
        await assertPeriodOpen(tx, oldDate);
        await assertPeriodOpen(tx, newDate);
      }

      const lines = await tx.$queryRaw<any[]>`SELECT id, account_code, account_name FROM fin_voucher_lines WHERE voucher_id = ${v.id}`;
      let oldBankCode = '';
      let oldBankName = '';
      let newBankName = '';
      if (newBankCode) {
        const coa = await tx.$queryRaw<any[]>`SELECT id, account_code, account_name FROM fin_coa_accounts WHERE account_code = ${newBankCode} AND is_active = TRUE LIMIT 1`;
        if (!coa.length) throw Object.assign(new Error(`Account ${newBankCode} is not an active account in the chart of accounts`), { status: 400 });
        const bankLines = lines.filter((l) => /^(12000\d+|12100\d+)$/.test(String(l.account_code)));
        if (bankLines.length !== 1) {
          throw Object.assign(new Error(`This voucher has ${bankLines.length} bank / cash lines, so the account cannot be changed automatically`), { status: 400 });
        }
        oldBankCode = String(bankLines[0].account_code);
        oldBankName = String(bankLines[0].account_name || '');
        newBankName = String(coa[0].account_name);
        if (oldBankCode !== newBankCode) {
          await tx.$executeRaw`UPDATE fin_voucher_lines SET account_id = ${coa[0].id}, account_code = ${newBankCode}, account_name = ${newBankName} WHERE id = ${bankLines[0].id}`;
          if (v.accounting_event_id) {
            await tx.$executeRaw`UPDATE fin_accounting_event_lines SET account_id = ${coa[0].id}, account_code = ${newBankCode}, account_name = ${newBankName}
              WHERE event_id = ${v.accounting_event_id} AND account_code = ${oldBankCode}`;
          }
        }
      }
      if (newDate && newDate !== oldDate) {
        await tx.$executeRaw`UPDATE fin_vouchers SET voucher_date = ${newDate} WHERE id = ${v.id}`;
        if (v.accounting_event_id) {
          await tx.$executeRaw`UPDATE fin_accounting_events SET event_date = ${newDate}, posting_date = ${newDate} WHERE id = ${v.accounting_event_id}`;
        }
      }
      await tx.security_audit_logs.create({
        data: {
          event_type: 'data_mutation',
          severity: 'warning',
          user_id: user?.sub ?? user?.id ?? null,
          user_role: user?.role ?? null,
          action: 'CORRECT_VOUCHER_DATE_OR_BANK',
          resource: `fin_vouchers:${voucherNumber}`,
          details: JSON.stringify({
            voucher_number: voucherNumber,
            old_date: oldDate,
            new_date: newDate || oldDate,
            old_bank_code: oldBankCode || null,
            new_bank_code: newBankCode || null,
            old_bank_name: oldBankName || null,
            new_bank_name: newBankName || null,
            reason,
          }),
        },
      });
      return { voucherNumber, oldDate, newDate: newDate || oldDate, oldBankCode, newBankCode, newBankName };
    });
    res.json({ data: result });
  } catch (e: any) {
    const status = Number(e?.status) || 500;
    if (status >= 500) console.error('[correct-voucher]', e?.message);
    res.status(status).json({ error: status >= 500 ? 'Failed to correct the voucher' : e.message });
  }
});

// Reserve the next continuous voucher number for a type (same sequence the server uses: PV-2026-000001, JV-…, RV-…).
router.post('/next-voucher-number', async (req: Request, res: Response) => {
  try {
    const role = (req as any).user?.role as string | undefined;
    if (!dbAllowed(role, 'fin_vouchers', 'write')) return res.status(403).json({ error: 'Not authorized' });
    const prefixes: Record<string, string> = { Journal: 'JV', Receipt: 'RV', Payment: 'PV', Contra: 'CV' };
    const type = prefixes[String(req.body?.type)] ? String(req.body.type) : 'Journal';
    const d = /^\d{4}-\d{2}-\d{2}$/.test(String(req.body?.date || '')) ? String(req.body.date) : new Date().toISOString().slice(0, 10);
    const y = Number(d.slice(0, 4));
    const seqName = `voucher_${type.toLowerCase()}_${y}`;
    const number = await prisma.$transaction(async (tx) => {
      // Never hand out a number that is already used (e.g. by an older series in the same format).
      for (let i = 0; i < 1000; i++) {
        await tx.$executeRaw`INSERT INTO app_sequences (name, current_value) VALUES (${seqName}, 1) ON DUPLICATE KEY UPDATE current_value = current_value + 1`;
        const rows = await tx.$queryRaw<{ current_value: bigint }[]>`SELECT current_value FROM app_sequences WHERE name = ${seqName}`;
        const candidate = `${prefixes[type]}-${y}-${String(Number(rows[0].current_value)).padStart(6, '0')}`;
        const used = await tx.$queryRaw<any[]>`SELECT id FROM fin_vouchers WHERE voucher_number = ${candidate} OR reference_no = ${candidate} LIMIT 1`;
        if (!used.length) return candidate;
      }
      throw new Error('Could not allocate a voucher number');
    });
    res.json({ data: { voucher_number: number } });
  } catch (e: any) { console.error('[next-voucher-number]', e?.message); res.status(500).json({ error: 'Failed to allocate a voucher number' }); }
});

// ── Cheque numbers and Bank Reconciliation ─────────────────────────────────────────────────────────────
// Record the cheque number / date of a posted payment or receipt voucher (shown in Bank Reconciliation).
router.post('/voucher-cheque', async (req: Request, res: Response) => {
  try {
    const role = (req as any).user?.role as string | undefined;
    if (!dbAllowed(role, 'fin_vouchers', 'write')) return res.status(403).json({ error: 'Not authorized' });
    const voucherNumber = String(req.body?.voucher_number || '').trim();
    const chequeNo = String(req.body?.cheque_number || '').trim().slice(0, 64);
    const chequeDate = req.body?.cheque_date ? String(req.body.cheque_date).slice(0, 10) : null;
    if (!voucherNumber || !chequeNo) return res.status(400).json({ error: 'voucher_number and cheque_number are required' });
    const n = await prisma.$executeRaw`UPDATE fin_vouchers SET cheque_number = ${chequeNo}, cheque_date = ${chequeDate && /^\d{4}-\d{2}-\d{2}$/.test(chequeDate) ? chequeDate : null}
      WHERE voucher_number = ${voucherNumber} OR reference_no = ${voucherNumber}`;
    if (!n) return res.status(404).json({ error: 'Voucher not found' });
    res.json({ data: { voucher_number: voucherNumber, cheque_number: chequeNo } });
  } catch (e: any) { console.error('[voucher-cheque]', e?.message); res.status(500).json({ error: 'Failed to save the cheque number' }); }
});

// Employees who can be named as the cash collector on a receipt (id, name and employee code only).
router.get('/collectors', async (req: Request, res: Response) => {
  try {
    const role = (req as any).user?.role as string | undefined;
    if (!dbAllowed(role, 'fin_vouchers', 'read')) return res.status(403).json({ error: 'Not authorized' });
    const rows = await prisma.$queryRaw<any[]>`
      SELECT id, employee_id_code AS code, TRIM(CONCAT(COALESCE(first_name, ''), ' ', COALESCE(last_name, ''))) AS name
        FROM employees ORDER BY first_name, last_name`;
    // Admin users who take cash themselves are offered too, as "user:<id>" (they are not in the employee list).
    const admins = await prisma.$queryRaw<any[]>`SELECT id, email FROM users WHERE UPPER(role) = 'ADMIN' ORDER BY email`;
    res.json({ data: [
      ...admins.map((a) => ({ id: `user:${a.id}`, code: null, name: `Admin (${a.email})` })),
      ...rows,
    ] });
  } catch (e: any) { console.error('[collectors]', e?.message); res.status(500).json({ error: 'Failed to load employees' }); }
});

// Records which employee collected the cash on a receipt voucher (cash in place of a PDC, counter receipts).
router.post('/voucher-collector', async (req: Request, res: Response) => {
  try {
    const role = (req as any).user?.role as string | undefined;
    if (!dbAllowed(role, 'fin_vouchers', 'write')) return res.status(403).json({ error: 'Not authorized' });
    const voucherNumber = String(req.body?.voucher_number || '').trim();
    const employeeId = String(req.body?.employee_id || '').trim().slice(0, 41); // employee id, or user:<id> for an admin
    if (!voucherNumber || !employeeId) return res.status(400).json({ error: 'voucher_number and employee_id are required' });
    let name = '';
    if (employeeId.startsWith('user:')) {
      const usr = await prisma.$queryRaw<any[]>`SELECT email FROM users WHERE id = ${employeeId.slice(5)} AND UPPER(role) = 'ADMIN' LIMIT 1`;
      if (!usr.length) return res.status(404).json({ error: 'Admin user not found' });
      name = `Admin (${usr[0].email})`;
    } else {
      const emp = await prisma.$queryRaw<any[]>`SELECT id, first_name, last_name FROM employees WHERE id = ${employeeId} LIMIT 1`;
      if (!emp.length) return res.status(404).json({ error: 'Employee not found' });
      name = `${emp[0].first_name || ''} ${emp[0].last_name || ''}`.trim();
    }
    const n = await prisma.$executeRaw`UPDATE fin_vouchers SET collected_by_employee_id = ${employeeId}, collected_by_name = ${name}
      WHERE voucher_number = ${voucherNumber} OR reference_no = ${voucherNumber}`;
    if (!n) return res.status(404).json({ error: 'Voucher not found' });
    res.json({ data: { voucher_number: voucherNumber, employee_id: employeeId, name } });
  } catch (e: any) { console.error('[voucher-collector]', e?.message); res.status(500).json({ error: 'Failed to save the collector' }); }
});

// Employee Cash Collection Statement: cash receipts tagged with the employee who collected them, with the cash
// account they were posted to and the tenant / unit, between two dates.
router.get('/employee-cash-collections', async (req: Request, res: Response) => {
  try {
    const role = (req as any).user?.role as string | undefined;
    if (!dbAllowed(role, 'fin_vouchers', 'read')) return res.status(403).json({ error: 'Not authorized' });
    const ymdRe = /^\d{4}-\d{2}-\d{2}$/;
    const from = ymdRe.test(String(req.query.from || '')) ? String(req.query.from) : '1900-01-01';
    const to = ymdRe.test(String(req.query.to || '')) ? String(req.query.to) : '2999-12-31';
    const employeeId = String(req.query.employee_id || '').trim();
    const rows = await prisma.$queryRaw<any[]>`
      SELECT v.voucher_number, DATE_FORMAT(v.voucher_date, '%Y-%m-%d') AS d, v.reference_no, v.description,
             v.collected_by_employee_id AS employee_id, v.collected_by_name AS employee_name,
             l.account_code, l.account_name, l.debit_amount AS amount,
             u.unit_ref AS unit, p.title AS property
        FROM fin_vouchers v
        JOIN fin_voucher_lines l ON l.voucher_id = v.id AND l.debit_amount > 0 AND l.account_code LIKE '121%'
        LEFT JOIN units u ON u.id = l.unit_id
        LEFT JOIN properties p ON p.id = l.property_id
       WHERE v.collected_by_employee_id IS NOT NULL
         AND v.voucher_date BETWEEN ${from} AND ${to}
         AND (${employeeId} = '' OR v.collected_by_employee_id = ${employeeId})
       ORDER BY v.collected_by_name, v.voucher_date, v.voucher_number`;
    res.json({ data: rows.map((r) => ({ ...r, amount: Number(r.amount) })) });
  } catch (e: any) { console.error('[employee-cash-collections]', e?.message); res.status(500).json({ error: 'Failed to load cash collections' }); }
});

// Bank Reconciliation workbench: bank accounts from the chart of accounts, the GL book balance as of a date, and every
// bank line up to that date with its cheque number and whether it has been ticked as cleared on the bank statement.
router.get('/bank-rec/workbench', async (req: Request, res: Response) => {
  try {
    const role = (req as any).user?.role as string | undefined;
    if (!dbAllowed(role, 'fin_vouchers', 'read')) return res.status(403).json({ error: 'Not authorized' });
    const banks = await prisma.$queryRaw<any[]>`
      SELECT account_code, account_name FROM fin_coa_accounts
       WHERE is_active = TRUE AND account_code LIKE '12000%' AND LENGTH(account_code) > 5 ORDER BY account_code`;
    const bankCode = String(req.query.bank_code || '').trim();
    const asOf = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.as_of || '')) ? String(req.query.as_of) : new Date().toISOString().slice(0, 10);
    if (!bankCode) return res.json({ data: { banks: banks.map((b) => ({ code: String(b.account_code), name: String(b.account_name) })), lines: [], book_balance: 0 } });
    const lines = await prisma.$queryRaw<any[]>`
      SELECT l.id, DATE_FORMAT(v.voucher_date, '%Y-%m-%d') AS d, v.voucher_number, v.voucher_type, COALESCE(v.description, l.description) AS description,
             v.cheque_number, DATE_FORMAT(v.cheque_date, '%Y-%m-%d') AS cheque_date, v.reference_no,
             l.debit_amount, l.credit_amount, DATE_FORMAT(c.cleared_date, '%Y-%m-%d') AS cleared_date
        FROM fin_voucher_lines l
        JOIN fin_vouchers v ON v.id = l.voucher_id
        LEFT JOIN fin_bank_rec_clearances c ON c.voucher_line_id = l.id
       WHERE LOWER(v.status) = 'posted' AND l.account_code = ${bankCode} AND v.voucher_date <= ${asOf}
       ORDER BY v.voucher_date, v.voucher_number`;
    const book = lines.reduce((a, l) => a + Number(l.debit_amount || 0) - Number(l.credit_amount || 0), 0);
    res.json({
      data: {
        banks: banks.map((b) => ({ code: String(b.account_code), name: String(b.account_name) })),
        book_balance: Math.round(book * 100) / 100,
        lines: lines.map((l) => ({
          line_id: l.id, date: l.d, voucher_number: l.voucher_number, voucher_type: l.voucher_type, description: l.description || '',
          cheque_number: l.cheque_number || '', cheque_date: l.cheque_date || '', reference_no: l.reference_no || '',
          debit: Number(l.debit_amount) || 0, credit: Number(l.credit_amount) || 0, cleared_date: l.cleared_date || null,
        })),
      },
    });
  } catch (e: any) { console.error('[bank-rec:workbench]', e?.message); res.status(500).json({ error: 'Failed to load the bank reconciliation' }); }
});

// Tick / untick bank lines as cleared on the bank statement.
router.post('/bank-rec/clear', async (req: Request, res: Response) => {
  try {
    const role = (req as any).user?.role as string | undefined;
    if (!dbAllowed(role, 'fin_vouchers', 'write')) return res.status(403).json({ error: 'Not authorized' });
    const bankCode = String(req.body?.bank_code || '').trim();
    const items: any[] = Array.isArray(req.body?.items) ? req.body.items : [];
    if (!bankCode) return res.status(400).json({ error: 'bank_code is required' });
    await prisma.$transaction(async (tx) => {
      for (const it of items) {
        const id = String(it?.line_id || '');
        if (!id) continue;
        const d = it?.cleared_date ? String(it.cleared_date).slice(0, 10) : '';
        if (/^\d{4}-\d{2}-\d{2}$/.test(d)) {
          await tx.$executeRaw`INSERT INTO fin_bank_rec_clearances (voucher_line_id, bank_code, cleared_date) VALUES (${id}, ${bankCode}, ${d})
            ON DUPLICATE KEY UPDATE cleared_date = VALUES(cleared_date)`;
        } else {
          await tx.$executeRaw`DELETE FROM fin_bank_rec_clearances WHERE voucher_line_id = ${id}`;
        }
      }
    });
    res.json({ data: { updated: items.length } });
  } catch (e: any) { console.error('[bank-rec:clear]', e?.message); res.status(500).json({ error: 'Failed to save cleared items' }); }
});

// ── Draft / Posted workflow for manual Journal Vouchers and Payable Invoices ─────────────────────────────────
// A DRAFT entry is already in the ledger (so it shows in the financials) and can be edited. POSTED locks it; to edit a
// posted entry it is first returned to DRAFT. Legacy and system vouchers (entry_state NULL) count as POSTED.
const entryStateOf = (v: any) => (String(v?.entry_state || '').toUpperCase() === 'DRAFT' ? 'DRAFT' : 'POSTED');
const ymdOf = (d: any) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d || '').slice(0, 10));

// Draft / Posted state of every manual entry that has one, keyed by voucher number (and by AP invoice number).
router.get('/entry-states', async (req: Request, res: Response) => {
  try {
    const role = (req as any).user?.role as string | undefined;
    if (!dbAllowed(role, 'fin_vouchers', 'read')) return res.status(403).json({ error: 'Not authorized' });
    const rows = await prisma.$queryRaw<any[]>`
      SELECT v.voucher_number, v.reference_no, v.entry_state, a.invoice_no
        FROM fin_vouchers v LEFT JOIN fin_ap_invoices a ON a.voucher_number = v.voucher_number
       WHERE v.entry_state IS NOT NULL`;
    const data: Record<string, string> = {};
    for (const r of rows) {
      const st = entryStateOf(r);
      if (r.voucher_number) data[String(r.voucher_number)] = st;
      if (r.reference_no) data[String(r.reference_no)] = data[String(r.reference_no)] || st;
      if (r.invoice_no) data[`AP:${r.invoice_no}`] = st;
    }
    res.json({ data });
  } catch (e: any) { console.error('[entry-states]', e?.message); res.status(500).json({ error: 'Failed to load entry states' }); }
});

async function findEntryVoucher(db: any, key: string, lock = false) {
  // The key is a voucher number, a client reference number, or "AP:<invoice no>".
  if (key.startsWith('AP:')) {
    const inv = await db.$queryRaw<any[]>`SELECT voucher_number FROM fin_ap_invoices WHERE invoice_no = ${key.slice(3)} LIMIT 1`;
    if (!inv.length || !inv[0].voucher_number) return null;
    key = String(inv[0].voucher_number);
  }
  const rows = lock
    ? await db.$queryRaw<any[]>`SELECT * FROM fin_vouchers WHERE voucher_number = ${key} OR reference_no = ${key} OR id = ${key} ORDER BY (voucher_number = ${key}) DESC LIMIT 1 FOR UPDATE`
    : await db.$queryRaw<any[]>`SELECT * FROM fin_vouchers WHERE voucher_number = ${key} OR reference_no = ${key} OR id = ${key} ORDER BY (voucher_number = ${key}) DESC LIMIT 1`;
  return rows[0] || null;
}

// One manual entry with its lines, for View / Edit / Print.
router.get('/entry/:key', async (req: Request, res: Response) => {
  try {
    const role = (req as any).user?.role as string | undefined;
    if (!dbAllowed(role, 'fin_vouchers', 'read')) return res.status(403).json({ error: 'Not authorized' });
    const v = await findEntryVoucher(prisma, String(req.params.key || ''));
    if (!v) return res.status(404).json({ error: 'Entry not found' });
    const lines = await prisma.$queryRaw<any[]>`
      SELECT l.id, l.account_code, COALESCE(c.account_name, l.account_name) AS account_name, l.debit_amount, l.credit_amount,
             l.description, l.property_id, p.title AS property_name, l.unit_id, u.unit_ref, l.cost_center_id, cc.name AS cost_center_name
        FROM fin_voucher_lines l
        LEFT JOIN fin_coa_accounts c ON c.account_code = l.account_code
        LEFT JOIN properties p ON p.id = l.property_id
        LEFT JOIN units u ON u.id = l.unit_id
        LEFT JOIN fin_cost_centers cc ON CAST(cc.id AS CHAR) = l.cost_center_id
       WHERE l.voucher_id = ${v.id}
       ORDER BY l.created_at, l.id`;
    const ap = await prisma.$queryRaw<any[]>`SELECT invoice_no, vendor, due_date, status, paid_amount FROM fin_ap_invoices WHERE voucher_number = ${v.voucher_number} LIMIT 1`;
    res.json({
      data: {
        voucher_number: v.voucher_number, reference_no: v.reference_no, voucher_type: v.voucher_type,
        date: ymdOf(v.voucher_date), description: v.description || '', total_amount: Number(v.total_amount) || 0,
        entry_state: entryStateOf(v), created_at: v.created_at,
        comment: v.voucher_comment || '',
        ap_invoice: ap[0] ? { invoice_no: ap[0].invoice_no, vendor: ap[0].vendor, due_date: ymdOf(ap[0].due_date), status: ap[0].status, paid_amount: Number(ap[0].paid_amount) || 0 } : null,
        lines: lines.map((l) => ({
          id: l.id, account_code: String(l.account_code || ''), account_name: l.account_name || '',
          debit: Number(l.debit_amount) || 0, credit: Number(l.credit_amount) || 0,
          description: l.description || '', property_id: l.property_id || null, property_name: l.property_name || '', unit_id: l.unit_id || null, unit_ref: l.unit_ref || '',
          cost_center_id: l.cost_center_id ? String(l.cost_center_id) : null, cost_center_name: l.cost_center_name || '',
        })),
      },
    });
  } catch (e: any) { console.error('[entry:get]', e?.message); res.status(500).json({ error: 'Failed to load the entry' }); }
});

// The comment printed on a voucher. It carries no money, so it can be changed on a posted voucher too (audited).
router.post('/entry/:key/comment', async (req: Request, res: Response) => {
  try {
    const user = (req as any).user as { sub?: string; id?: string; role?: string } | undefined;
    if (!dbAllowed(user?.role, 'fin_vouchers', 'write')) return res.status(403).json({ error: 'Not authorized' });
    const comment = String(req.body?.comment || '').trim();
    if (comment.length > 1000) return res.status(400).json({ error: 'The comment can be at most 1000 characters' });
    const v = await findEntryVoucher(prisma, String(req.params.key || ''));
    if (!v) return res.status(404).json({ error: 'Voucher not found' });
    await prisma.$executeRaw`UPDATE fin_vouchers SET voucher_comment = ${comment || null} WHERE id = ${v.id}`;
    await prisma.security_audit_logs.create({
      data: {
        event_type: 'data_mutation', severity: 'info', user_id: user?.sub ?? user?.id ?? null, user_role: user?.role ?? null,
        action: 'SET_VOUCHER_COMMENT', resource: `fin_vouchers:${v.voucher_number}`,
        details: JSON.stringify({ voucher_number: v.voucher_number, from: v.voucher_comment || '', to: comment }),
      },
    });
    res.json({ data: { voucher_number: v.voucher_number, comment } });
  } catch (e: any) { console.error('[entry:comment]', e?.message); res.status(500).json({ error: 'Failed to save the comment' }); }
});

// Move an entry between DRAFT and POSTED (audited).
router.post('/entry/:key/state', async (req: Request, res: Response) => {
  try {
    const user = (req as any).user as { sub?: string; id?: string; role?: string } | undefined;
    if (!dbAllowed(user?.role, 'fin_vouchers', 'write')) return res.status(403).json({ error: 'Not authorized' });
    const target = String(req.body?.state || '').toUpperCase();
    if (target !== 'DRAFT' && target !== 'POSTED') return res.status(400).json({ error: 'state must be DRAFT or POSTED' });
    const result = await prisma.$transaction(async (tx) => {
      const v = await findEntryVoucher(tx, String(req.params.key || ''), true);
      if (!v) throw Object.assign(new Error('Entry not found'), { status: 404 });
      if (String(v.status).toLowerCase() !== 'posted') throw Object.assign(new Error('Only active ledger entries can change state'), { status: 400 });
      const from = v.entry_state ? entryStateOf(v) : 'POSTED';
      if (from === target && v.entry_state) return { voucher_number: v.voucher_number, entry_state: target, changed: false };
      if (target === 'DRAFT') await assertPeriodOpen(tx, ymdOf(v.voucher_date));
      await tx.$executeRaw`UPDATE fin_vouchers SET entry_state = ${target} WHERE id = ${v.id}`;
      await tx.security_audit_logs.create({
        data: {
          event_type: 'data_mutation', severity: 'info', user_id: user?.sub ?? user?.id ?? null, user_role: user?.role ?? null,
          action: target === 'POSTED' ? 'POST_ENTRY' : 'UNPOST_ENTRY_TO_DRAFT', resource: `fin_vouchers:${v.voucher_number}`,
          details: JSON.stringify({ voucher_number: v.voucher_number, from, to: target }),
        },
      });
      return { voucher_number: v.voucher_number, entry_state: target, changed: true };
    });
    res.json({ data: result });
  } catch (e: any) {
    const status = Number(e?.status) || 500;
    if (status >= 500) console.error('[entry:state]', e?.message);
    res.status(status).json({ error: status >= 500 ? 'Failed to change the entry state' : e.message });
  }
});

/** Property, unit and cost center of an edited line: only the ones the request names, with null for "none". */
function sentDimensions(l: any): { property_id?: string | null; unit_id?: string | null; cost_center_id?: string | null } {
  const out: { property_id?: string | null; unit_id?: string | null; cost_center_id?: string | null } = {};
  for (const k of ['property_id', 'unit_id', 'cost_center_id'] as const) if (l[k] !== undefined) out[k] = l[k] ? String(l[k]) : null;
  return out;
}

// Edit a DRAFT entry: date, narration and lines are replaced in the voucher and its accounting event together.
router.put('/entry/:key', async (req: Request, res: Response) => {
  try {
    const user = (req as any).user as { sub?: string; id?: string; role?: string } | undefined;
    if (!dbAllowed(user?.role, 'fin_vouchers', 'write')) return res.status(403).json({ error: 'Not authorized' });
    const b = req.body || {};
    const newDate = String(b.date || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(newDate)) return res.status(400).json({ error: 'Date must be YYYY-MM-DD' });
    const rawLines: any[] = Array.isArray(b.lines) ? b.lines : [];
    const lines = rawLines
      .map((l) => ({
        id: l.id ? String(l.id) : '',
        account_code: String(l.account_code || '').trim(),
        debit: money2(Number(l.debit) || 0), credit: money2(Number(l.credit) || 0),
        description: String(l.description || '').trim() || null,
        // A dimension sent with the line replaces the stored one (null clears it); one that is not sent is kept.
        ...sentDimensions(l),
      }))
      .filter((l) => l.account_code && (l.debit > 0 || l.credit > 0));
    if (lines.some((l) => l.debit > 0 && l.credit > 0)) return res.status(400).json({ error: 'A line is either a debit or a credit, not both' });
    const totalDr = money2(lines.reduce((a, l) => a + l.debit, 0));
    const totalCr = money2(lines.reduce((a, l) => a + l.credit, 0));
    if (!lines.length || totalDr <= 0 || Math.abs(totalDr - totalCr) > 0.005) {
      return res.status(400).json({ error: `The entry must balance (debit ${totalDr} / credit ${totalCr})` });
    }
    const result = await prisma.$transaction(async (tx) => {
      const v = await findEntryVoucher(tx, String(req.params.key || ''), true);
      if (!v) throw Object.assign(new Error('Entry not found'), { status: 404 });
      if (entryStateOf(v) !== 'DRAFT') throw Object.assign(new Error('Posted entries are locked. Change it to Draft to edit it.'), { status: 409 });
      const oldDate = ymdOf(v.voucher_date);
      await assertPeriodOpen(tx, oldDate);
      if (newDate !== oldDate) await assertPeriodOpen(tx, newDate);
      const ap = await tx.$queryRaw<any[]>`SELECT id, paid_amount FROM fin_ap_invoices WHERE voucher_number = ${v.voucher_number} LIMIT 1 FOR UPDATE`;
      if (ap[0] && Number(ap[0].paid_amount) > 0.005) throw Object.assign(new Error('This invoice has payments against it and cannot be edited'), { status: 409 });

      const codes = Array.from(new Set(lines.map((l) => l.account_code)));
      const coa = await tx.$queryRaw<any[]>`SELECT id, account_code, account_name FROM fin_coa_accounts WHERE account_code IN (${Prisma.join(codes)}) AND is_active = TRUE`;
      const byCode = new Map(coa.map((c) => [String(c.account_code), c]));
      const missing = codes.filter((c) => !byCode.has(c));
      if (missing.length) throw Object.assign(new Error(`Not active accounts in the chart of accounts: ${missing.join(', ')}`), { status: 400 });

      const old = await tx.$queryRaw<any[]>`SELECT id, tenant_id, lease_id, unit_id, customer_id, cost_center_id, source_type, source_id, property_id FROM fin_voucher_lines WHERE voucher_id = ${v.id} ORDER BY created_at, id`;
      const keep = old[0] || {};
      // Each line keeps its own unit, tenant and cost center; only a newly added line takes them from the first line.
      const oldById = new Map(old.map((o) => [String(o.id), o]));
      const dimsOf = (l: (typeof lines)[number]) => {
        const dim = { ...(oldById.get(l.id) || keep) };
        if (l.property_id !== undefined) dim.property_id = l.property_id;
        if (l.unit_id !== undefined) dim.unit_id = l.unit_id;
        if (l.cost_center_id !== undefined) dim.cost_center_id = l.cost_center_id;
        return dim;
      };
      const idsOf = (k: 'property_id' | 'unit_id' | 'cost_center_id') => Array.from(new Set(lines.map((l) => dimsOf(l)[k]).filter(Boolean).map(String)));
      const [propIds, unitIds, ccIds] = [idsOf('property_id'), idsOf('unit_id'), idsOf('cost_center_id')];
      const props = propIds.length ? await tx.$queryRaw<any[]>`SELECT id, title FROM properties WHERE id IN (${Prisma.join(propIds)})` : [];
      const unitRows = unitIds.length ? await tx.$queryRaw<any[]>`SELECT id, property_id FROM units WHERE id IN (${Prisma.join(unitIds)})` : [];
      const ccs = ccIds.length ? await tx.$queryRaw<any[]>`SELECT id FROM fin_cost_centers WHERE CAST(id AS CHAR) IN (${Prisma.join(ccIds)})` : [];
      const propTitle = new Map(props.map((p) => [String(p.id), String(p.title || '')]));
      const unitProp = new Map(unitRows.map((u) => [String(u.id), String(u.property_id || '')]));
      const ccKnown = new Set(ccs.map((c) => String(c.id)));
      for (const l of lines) {
        const dim = dimsOf(l);
        if (l.property_id && !propTitle.has(l.property_id)) throw Object.assign(new Error('A line names a property that does not exist'), { status: 400 });
        if (l.cost_center_id && !ccKnown.has(l.cost_center_id)) throw Object.assign(new Error('A line names a cost center that does not exist'), { status: 400 });
        if (l.unit_id && unitProp.get(l.unit_id) !== String(dim.property_id || '')) throw Object.assign(new Error('The unit on a line is not in the property chosen for it'), { status: 400 });
      }
      const tenantId = keep.tenant_id || v.tenant_id;
      await tx.$executeRaw`DELETE FROM fin_voucher_lines WHERE voucher_id = ${v.id}`;
      for (const l of lines) {
        const acc = byCode.get(l.account_code);
        const dim = dimsOf(l);
        await tx.$executeRaw`INSERT INTO fin_voucher_lines
          (id, voucher_id, account_id, account_code, account_name, debit_amount, credit_amount, description, tenant_id, lease_id, property_id, unit_id, customer_id, cost_center_id, source_type, source_id, created_at)
          VALUES (${randomUUID()}, ${v.id}, ${acc.id}, ${l.account_code}, ${acc.account_name}, ${l.debit}, ${l.credit}, ${l.description}, ${tenantId},
                  ${dim.lease_id ?? null}, ${dim.property_id ?? null}, ${dim.unit_id ?? null}, ${dim.customer_id ?? null}, ${dim.cost_center_id ?? null},
                  ${keep.source_type ?? null}, ${keep.source_id ?? null}, NOW(6))`;
      }
      const narration = typeof b.description === 'string' && b.description.trim() ? b.description.trim() : v.description;
      await tx.$executeRaw`UPDATE fin_vouchers SET voucher_date = ${newDate}, total_amount = ${totalDr}, description = ${narration} WHERE id = ${v.id}`;
      if (v.accounting_event_id) {
        await tx.$executeRaw`DELETE FROM fin_accounting_event_lines WHERE event_id = ${v.accounting_event_id}`;
        let n = 1;
        for (const l of lines) {
          const acc = byCode.get(l.account_code);
          const dim = dimsOf(l);
          await tx.$executeRaw`INSERT INTO fin_accounting_event_lines
            (id, event_id, line_number, account_id, account_code, account_name, debit, credit, description, tenant_id, lease_id, property_id, unit_id, customer_id, cost_center_id, metadata, created_at)
            VALUES (${randomUUID()}, ${v.accounting_event_id}, ${n++}, ${acc.id}, ${l.account_code}, ${acc.account_name}, ${l.debit}, ${l.credit}, ${l.description}, ${tenantId},
                    ${dim.lease_id ?? null}, ${dim.property_id ?? null}, ${dim.unit_id ?? null}, ${dim.customer_id ?? null}, ${dim.cost_center_id ?? null}, '{}', NOW(6))`;
        }
        await tx.$executeRaw`UPDATE fin_accounting_events SET event_date = ${newDate}, posting_date = ${newDate}, description = ${narration} WHERE id = ${v.accounting_event_id}`;
        // Reports fall back to the entry's own property and unit when a line has none, so they must not keep the old ones.
        const common = (k: 'property_id' | 'unit_id') => { const all = Array.from(new Set(lines.map((l) => dimsOf(l)[k] || null))); return all.length === 1 ? all[0] : null; };
        if (lines.some((l) => l.property_id !== undefined || l.unit_id !== undefined)) {
          await tx.$executeRaw`UPDATE fin_accounting_events SET property_id = ${common('property_id')}, unit_id = ${common('unit_id')} WHERE id = ${v.accounting_event_id}`;
        }
      }
      if (ap[0]) {
        const expense = lines.filter((l) => l.debit > 0);
        const apLines = expense.map((l) => {
          const dim = dimsOf(l);
          return {
            account: `${l.account_code} - ${byCode.get(l.account_code)?.account_name || ''}`, account_code: l.account_code, amount: l.debit, description: l.description || '',
            property: propTitle.get(String(dim.property_id || '')) || 'Al Ameen Real Estate Head Office',
            ...(dim.property_id ? { property_id: String(dim.property_id) } : {}),
            ...(dim.cost_center_id ? { cost_center_id: String(dim.cost_center_id) } : {}),
          };
        });
        const apProperty = fitNameList(Array.from(new Set(apLines.map((l) => l.property))).join(', '));
        const dueDate = typeof b.due_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.due_date) ? b.due_date : null;
        await tx.$executeRaw`UPDATE fin_ap_invoices SET amount = ${totalDr}, voucher_date = ${newDate}, invoice_date = ${newDate},
            account_code = ${expense[0].account_code}, account = ${apLines.length > 1 ? `Multi-Line (${apLines.length} items)` : apLines[0].account},
            property = ${apProperty}, lines_json = ${JSON.stringify(apLines)}, due_date = COALESCE(${dueDate}, due_date), updated_at = NOW(6)
          WHERE id = ${ap[0].id}`;
      }
      await tx.security_audit_logs.create({
        data: {
          event_type: 'data_mutation', severity: 'info', user_id: user?.sub ?? user?.id ?? null, user_role: user?.role ?? null,
          action: 'EDIT_DRAFT_ENTRY', resource: `fin_vouchers:${v.voucher_number}`,
          details: JSON.stringify({ voucher_number: v.voucher_number, old_date: oldDate, new_date: newDate, old_total: Number(v.total_amount) || 0, new_total: totalDr, lines }),
        },
      });
      return { voucher_number: v.voucher_number, date: newDate, total_amount: totalDr };
    });
    res.json({ data: result });
  } catch (e: any) {
    const status = Number(e?.status) || 500;
    if (status >= 500) console.error('[entry:edit]', e?.message);
    res.status(status).json({ error: status >= 500 ? 'Failed to save the entry' : e.message });
  }
});

// Everything the Leasing > Vouchers tab lists, in ONE call (it used to make ~40 separate table downloads).
// Cheques from both stores (pdcs, and fin_pdc_register rows that have no pdcs twin) with property / unit / customer /
// bank names already joined, plus the security-deposit vouchers.
router.get('/lease-vouchers', async (req: Request, res: Response) => {
  try {
    const role = (req as any).user?.role as string | undefined;
    if (!dbAllowed(role, 'pdcs', 'read') || !dbAllowed(role, 'fin_pdc_register', 'read') || !dbAllowed(role, 'fin_vouchers', 'read')) {
      return res.status(403).json({ error: 'Not authorized to view lease vouchers' });
    }
    const [pdcRows, regRows, sdRows, bankRows] = await Promise.all([
      prisma.$queryRaw<any[]>`
        SELECT p.*, u.unit_ref AS l_unit_ref, u.unit_code AS l_unit_code, pr.title AS l_property_title, pr.property_code AS l_property_code,
               c.display_name AS l_display_name, c.full_name AS l_full_name
          FROM pdcs p
          LEFT JOIN leases l ON l.id = p.lease_id OR l.lease_number = p.lease_id
          LEFT JOIN units u ON u.id = l.unit_id
          LEFT JOIN properties pr ON pr.id = l.property_id
          LEFT JOIN customers c ON c.id = l.customer_id
         ORDER BY p.maturity_date DESC`,
      prisma.$queryRaw<any[]>`
        SELECT r.id, r.lease_id, r.cheque_number, r.cheque_date, r.deposit_date, r.amount, r.status, r.created_at, r.original_pdc_id,
               b.name AS bank_name,
               u.unit_ref AS l_unit_ref, u.unit_code AS l_unit_code, pr.title AS l_property_title, pr.property_code AS l_property_code,
               c.display_name AS l_display_name, c.full_name AS l_full_name
          FROM fin_pdc_register r
          LEFT JOIN fin_banks b ON b.id = r.bank_id
          LEFT JOIN leases l ON l.id = r.lease_id OR l.lease_number = r.lease_id
          LEFT JOIN units u ON u.id = COALESCE(r.unit_id, l.unit_id)
          LEFT JOIN properties pr ON pr.id = COALESCE(r.property_id, l.property_id)
          LEFT JOIN customers c ON c.id = COALESCE(r.customer_id, l.customer_id)
         WHERE UPPER(TRIM(r.status)) <> 'SCHEDULED'
         ORDER BY r.id ASC`,
      prisma.$queryRaw<any[]>`
        SELECT * FROM fin_vouchers
         WHERE source_type = 'SECURITY_DEPOSIT' OR voucher_number LIKE 'VCH-SD-%'
         ORDER BY voucher_date DESC`,
      prisma.$queryRaw<any[]>`SELECT id, code, name, status FROM fin_banks ORDER BY name`,
    ]);

    const labels = (r: any) => ({
      unit: r.l_unit_ref || r.l_unit_code || '',
      property: r.l_property_title || r.l_property_code || '',
      tenant: r.l_display_name || r.l_full_name || '',
    });
    const strip = (r: any) => {
      const o: any = { ...r };
      for (const k of ['l_unit_ref', 'l_unit_code', 'l_property_title', 'l_property_code', 'l_display_name', 'l_full_name', 'bank_name']) delete o[k];
      return o;
    };

    // A lease matched by both its id and its number would repeat the row: keep the first.
    const seen = new Set<string>();
    const pdcs: any[] = [];
    for (const p of pdcRows) {
      const id = String(p.id);
      if (seen.has(id)) continue;
      seen.add(id);
      const l = labels(p);
      const o = strip(p);
      if (!(o.unit_name || o.unit_ref) && l.unit) o.unit_name = l.unit;
      if (!(o.property_code || o.property_name) && l.property) o.property_name = l.property;
      if (!(o.tenant_name || o.drawer_name) && l.tenant) o.tenant_name = l.tenant;
      pdcs.push(o);
    }

    // Register-only cheques (bulk upload, renewal, Register PDC): list them unless a pdcs row is already their twin.
    const haveSl = new Set(pdcRows.filter((x) => x.sl_no != null).map((x) => String(x.sl_no)));
    const haveKey = new Set(pdcRows.map((x) => `${x.lease_id || ''}|${String(x.cheque_number || '').trim()}`));
    for (const r of regRows) {
      if (r.original_pdc_id != null && haveSl.has(String(r.original_pdc_id))) continue;
      if (haveKey.has(`${r.lease_id || ''}|${String(r.cheque_number || '').trim()}`)) continue;
      const l = labels(r);
      pdcs.push({
        id: `reg-${r.id}`,
        reg_id: r.id,
        lease_id: r.lease_id,
        cheque_number: r.cheque_number,
        maturity_date: r.cheque_date,
        deposit_date: r.deposit_date,
        amount: r.amount,
        status: r.status,
        created_at: r.created_at,
        bank: r.bank_name || '',
        unit_name: l.unit || undefined,
        property_name: l.property || undefined,
        tenant_name: l.tenant || undefined,
      });
    }

    res.json({ data: { pdcs, securityDeposits: sdRows, banks: bankRows } });
  } catch (e: any) { console.error('[lease-vouchers]', e?.message); res.status(500).json({ error: 'Failed to load lease vouchers' }); }
});

// Chart of Accounts
router.get('/coa', async (_req: Request, res: Response) => {
  try {
    const data = await prisma.fin_coa_accounts.findMany({
      where: { is_active: true },
      orderBy: { account_code: 'asc' },
    });
    res.json({ data });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// Create 5-Tier Chart of Account (TYPE -> GROUP -> CLASS -> GL -> SL)
router.post('/coa', async (req: Request, res: Response) => {
  try {
    const role = (req as any).user?.role as string | undefined;
    if (!dbAllowed(role, 'coa_sl', 'write')) {
      return res.status(403).json({ error: 'Not authorized to create Chart of Accounts entries' });
    }

    const body = req.body || {};
    const type_code = String(body.type_code ?? '').trim();
    const type_name = String(body.type_name ?? '').trim();
    const group_code = String(body.group_code ?? '').trim();
    const group_name = String(body.group_name ?? '').trim();
    const class_code = String(body.class_code ?? '').trim();
    const class_name = String(body.class_name ?? '').trim();
    const gl_code = String(body.gl_code ?? '').trim();
    const gl_name = String(body.gl_name ?? '').trim();
    const sl_code = String(body.sl_code ?? '').trim();
    const sl_name = String(body.sl_name ?? '').trim();

    const missing: string[] = [];
    if (!type_code) missing.push('TYPE');
    if (!type_name) missing.push('TYPE NAME');
    if (!group_code) missing.push('GROUP');
    if (!group_name) missing.push('GROUP NAME');
    if (!class_code) missing.push('CLASS');
    if (!class_name) missing.push('CLASS NAME');
    if (!gl_code) missing.push('GL');
    if (!gl_name) missing.push('GL NAME');
    if (!sl_code) missing.push('SL');
    if (!sl_name) missing.push('SL NAME');

    if (missing.length > 0) {
      return res.status(400).json({ error: `Missing required COA fields: ${missing.join(', ')}` });
    }

    const isDebit =
      type_code.startsWith('1') ||
      type_code.startsWith('5') ||
      /asset|expenditure|expense|cost/i.test(type_name);
    const normalBalance = isDebit ? 'Debit' : 'Credit';
    const isPnl =
      type_code.startsWith('4') ||
      type_code.startsWith('5') ||
      /revenue|income|expenditure|expense|cost/i.test(type_name);
    const reportType = isPnl ? 'Profit & Loss' : 'Balance Sheet';

    const result = await prisma.$transaction(async (tx) => {
      // 1. TYPE
      let coaType = await tx.coa_types.findUnique({ where: { code: type_code } });
      if (!coaType) {
        coaType = await tx.coa_types.create({
          data: {
            code: type_code,
            name: type_name,
            normal_balance: normalBalance,
            report_type: reportType,
            is_active: true,
          },
        });
      }

      // 2. GROUP
      let coaGroup = await tx.coa_groups.findUnique({ where: { code: group_code } });
      if (!coaGroup) {
        coaGroup = await tx.coa_groups.create({
          data: {
            type_id: coaType.id,
            type_code: coaType.code,
            code: group_code,
            name: group_name,
            is_active: true,
          },
        });
      }

      // 3. CLASS
      let coaClass = await tx.coa_classes.findUnique({ where: { code: class_code } });
      if (!coaClass) {
        coaClass = await tx.coa_classes.create({
          data: {
            group_id: coaGroup.id,
            type_id: coaType.id,
            group_code: coaGroup.code,
            type_code: coaType.code,
            code: class_code,
            name: class_name,
            is_active: true,
          },
        });
      }

      // 4. GL
      let coaGl = await tx.coa_gl.findUnique({ where: { code: gl_code } });
      if (!coaGl) {
        coaGl = await tx.coa_gl.create({
          data: {
            class_id: coaClass.id,
            group_id: coaGroup.id,
            type_id: coaType.id,
            class_code: coaClass.code,
            group_code: coaGroup.code,
            type_code: coaType.code,
            code: gl_code,
            name: gl_name,
            normal_balance: coaType.normal_balance || normalBalance,
            is_active: true,
          },
        });
      }

      // 5. SL
      const existingSl = await tx.coa_sl.findUnique({ where: { code: sl_code } });
      if (existingSl) {
        const err: any = new Error(`Sub-Ledger (SL) code "${sl_code}" already exists (${existingSl.name}).`);
        err.status = 409;
        throw err;
      }

      const coaSl = await tx.coa_sl.create({
        data: {
          gl_id: coaGl.id,
          class_id: coaClass.id,
          group_id: coaGroup.id,
          type_id: coaType.id,
          gl_code: coaGl.code,
          class_code: coaClass.code,
          group_code: coaGroup.code,
          type_code: coaType.code,
          code: sl_code,
          name: sl_name,
          normal_balance: coaGl.normal_balance || coaType.normal_balance || normalBalance,
          is_active: true,
        },
      });

      // 6. Sync erp_chart_of_accounts (ensure parent GL row exists for FK erp_coa_gl_code_fk)
      const existingErpGl = await tx.erp_chart_of_accounts.findUnique({ where: { code: gl_code } });
      if (!existingErpGl) {
        await tx.erp_chart_of_accounts.create({
          data: {
            code: gl_code,
            name: gl_name,
            type: type_name,
            type_code,
            type_name,
            group_code,
            group_name,
            class_code,
            class_name,
            gl_code: null,
            gl_name,
            sl_code: null,
            sl_name: null,
          },
        });
      }

      let erpSl = await tx.erp_chart_of_accounts.findUnique({ where: { code: sl_code } });
      if (!erpSl) {
        erpSl = await tx.erp_chart_of_accounts.create({
          data: {
            code: sl_code,
            name: sl_name,
            type: type_name,
            type_code,
            type_name,
            group_code,
            group_name,
            class_code,
            class_name,
            gl_code: sl_code === gl_code ? null : gl_code,
            gl_name,
            sl_code,
            sl_name,
          },
        });
      } else {
        erpSl = await tx.erp_chart_of_accounts.update({
          where: { code: sl_code },
          data: {
            name: sl_name,
            type: type_name,
            type_code,
            type_name,
            group_code,
            group_name,
            class_code,
            class_name,
            gl_code: sl_code === gl_code ? null : gl_code,
            gl_name,
            sl_code,
            sl_name,
          },
        });
      }

      // 7. Sync fin_coa_accounts (GL parent + SL posting account)
      let finGl = await tx.fin_coa_accounts.findUnique({ where: { account_code: gl_code } });
      if (!finGl) {
        finGl = await tx.fin_coa_accounts.create({
          data: {
            account_code: gl_code,
            account_name: gl_name,
            account_type: type_name,
            group_name,
            class_name,
            account_level: 'GL',
            is_active: true,
          },
        });
      }

      let finSl = await tx.fin_coa_accounts.findUnique({ where: { account_code: sl_code } });
      if (!finSl) {
        finSl = await tx.fin_coa_accounts.create({
          data: {
            account_code: sl_code,
            account_name: sl_name,
            account_type: type_name,
            parent_id: finGl.id,
            parent_account_id: finGl.id,
            group_name,
            class_name,
            account_level: 'SL',
            is_active: true,
          },
        });
      }

      return { coaType, coaGroup, coaClass, coaGl, coaSl, erpAccount: erpSl, finAccount: finSl };
    });

    res.status(201).json({ data: result });
  } catch (e: any) {
    const status = e?.status || 500;
    res.status(status).json({ error: e.message || 'Failed to create Chart of Account' });
  }
});

// Rename a GL or SL ledger account across COA hierarchy, ERP COA master, and fin_coa_accounts.
router.patch('/coa', async (req: Request, res: Response) => {
  try {
    const role = (req as any).user?.role as string | undefined;
    if (!dbAllowed(role, 'coa_sl', 'write')) {
      return res.status(403).json({ error: 'Not authorized to update Chart of Accounts' });
    }
    const code = String(req.body?.code || '').trim();
    const name = String(req.body?.name || '').trim();
    const level = req.body?.level === 'GL' ? 'GL' : req.body?.level === 'SL' ? 'SL' : undefined;
    if (!code || !name) {
      return res.status(400).json({ error: 'Account code and new ledger name are required' });
    }
    if (name.length > 200) {
      return res.status(400).json({ error: 'Account name must be 200 characters or fewer' });
    }

    const updated = await txn(async (tx) => {
      let matched = false;

      if (level !== 'SL') {
        const glRow = await tx.coa_gl.findUnique({ where: { code } });
        if (glRow) {
          matched = true;
          await tx.coa_gl.update({ where: { code }, data: { name } });
          await tx.erp_chart_of_accounts.updateMany({ where: { gl_code: code }, data: { gl_name: name } });
        }
      }

      if (level !== 'GL') {
        const slRow = await tx.coa_sl.findUnique({ where: { code } });
        if (slRow) {
          matched = true;
          await tx.coa_sl.update({ where: { code }, data: { name } });
          await tx.fin_unit_sl_accounts.updateMany({ where: { sl_code: code }, data: { sl_name: name } });
          await tx.unit_coa_mapping.updateMany({ where: { pdc_sl_code: code }, data: { pdc_sl_name: name } });
          await tx.unit_coa_mapping.updateMany({ where: { deposit_sl_code: code }, data: { deposit_sl_name: name } });
          await tx.unit_coa_mapping.updateMany({ where: { receivable_sl_code: code }, data: { receivable_sl_name: name } });
        }
      }

      const erpRow = await tx.erp_chart_of_accounts.findUnique({ where: { code } });
      if (erpRow) {
        matched = true;
        await tx.erp_chart_of_accounts.update({
          where: { code },
          data: {
            name,
            ...(erpRow.sl_code === code ? { sl_name: name } : {}),
            ...(erpRow.gl_code === code ? { gl_name: name } : {}),
          },
        });
      }

      const finRow = await tx.fin_coa_accounts.findUnique({ where: { account_code: code } });
      if (finRow) {
        matched = true;
        await tx.fin_coa_accounts.update({ where: { account_code: code }, data: { account_name: name } });
      }

      if (!matched) {
        throw Object.assign(new Error(`Account code ${code} not found in Chart of Accounts`), { status: 404 });
      }
      return { code, name, level: level || (finRow?.account_level === 'GL' ? 'GL' : 'SL') };
    });

    res.json({ data: updated });
  } catch (e: any) {
    const status = e?.status || 500;
    res.status(status).json({ error: e.message || 'Failed to rename Chart of Account' });
  }
});

// ── Unit ledgers: one PDC In Hand, Deposit and Receivables sub-ledger per unit ──
// Posting resolves a unit's SL from fin_unit_sl_accounts (unit + GL). unit_coa_mapping is the per-unit summary.
const UNIT_LEDGER_GLS = { pdc: '12900', deposit: '21500', receivable: '12413' } as const;
const UNIT_LEDGER_GL_CODES: string[] = Object.values(UNIT_LEDGER_GLS);
const httpError = (status: number, message: string) => Object.assign(new Error(message), { status });

// Lookup data for the Excel importer: units, properties, the three parent GLs and every code already in use.
router.get('/unit-ledgers/context', async (req: Request, res: Response) => {
  try {
    const role = (req as any).user?.role as string | undefined;
    if (!dbAllowed(role, 'coa_sl', 'read')) {
      return res.status(403).json({ error: 'Not authorized to read Chart of Accounts' });
    }
    const [units, properties, glRows, coaSl, coaGl, finAccounts, unitSl, mappings] = await Promise.all([
      prisma.units.findMany({ select: { id: true, property_id: true, unit_ref: true, unit_code: true, unit_name: true } }),
      prisma.properties.findMany({ select: { id: true, title: true, property_code: true } }),
      prisma.coa_gl.findMany({ where: { code: { in: UNIT_LEDGER_GL_CODES } }, select: { code: true, name: true } }),
      prisma.coa_sl.findMany({ select: { code: true } }),
      prisma.coa_gl.findMany({ select: { code: true } }),
      prisma.fin_coa_accounts.findMany({ select: { account_code: true } }),
      prisma.fin_unit_sl_accounts.findMany({ select: { unit_id: true, gl_code: true, sl_code: true } }),
      prisma.unit_coa_mapping.findMany({ select: { unit_id: true } }),
    ]);

    const takenCodes = new Set<string>([
      ...coaSl.map(r => r.code),
      ...coaGl.map(r => r.code),
      ...finAccounts.map(r => r.account_code),
      ...unitSl.map(r => r.sl_code),
    ]);
    const unitsWithLedgers = new Set<string>([
      ...unitSl.filter(r => UNIT_LEDGER_GL_CODES.includes(r.gl_code)).map(r => r.unit_id),
      ...mappings.map(r => r.unit_id),
    ]);

    res.json({
      data: {
        units: units.map(u => ({
          id: u.id,
          property_id: u.property_id,
          unit_code: u.unit_code || u.unit_ref,
          unit_name: u.unit_name || u.unit_ref,
        })),
        properties: properties.map(p => ({ id: p.id, property_code: p.property_code, title: p.title })),
        gls: Object.fromEntries(glRows.map(g => [g.code, { code: g.code, name: g.name }])),
        takenCodes: [...takenCodes],
        unitsWithLedgers: [...unitsWithLedgers],
      },
    });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// Creates the PDC, deposit and receivable SLs for one unit in a single transaction (all or nothing).
router.post('/unit-ledgers', async (req: Request, res: Response) => {
  try {
    const role = (req as any).user?.role as string | undefined;
    if (!dbAllowed(role, 'coa_sl', 'write')) {
      return res.status(403).json({ error: 'Not authorized to create unit ledgers' });
    }

    const body = req.body || {};
    const unitId = String(body.unit_id ?? '').trim();
    const propertyId = String(body.property_id ?? '').trim();
    if (!unitId || !propertyId) {
      return res.status(400).json({ error: 'unit_id and property_id are required' });
    }

    const specs = (
      [
        { kind: 'pdc', gl: UNIT_LEDGER_GLS.pdc, input: body.pdc },
        { kind: 'deposit', gl: UNIT_LEDGER_GLS.deposit, input: body.deposit },
        { kind: 'receivable', gl: UNIT_LEDGER_GLS.receivable, input: body.receivable },
      ] as { kind: string; gl: string; input: any }[]
    ).map(s => ({ ...s, code: String(s.input?.code ?? '').trim(), name: String(s.input?.name ?? '').trim() }));

    const missing = specs.filter(s => !s.code || !s.name).map(s => `${s.kind} code and name`);
    if (missing.length > 0) {
      return res.status(400).json({ error: `Missing required fields: ${missing.join(', ')}` });
    }
    if (new Set(specs.map(s => s.code)).size !== specs.length) {
      return res.status(400).json({ error: 'The PDC, deposit and receivable SL codes must be different' });
    }
    if (specs.some(s => UNIT_LEDGER_GL_CODES.includes(s.code))) {
      return res.status(400).json({ error: 'An SL code cannot be the same as a GL code' });
    }

    const result = await prisma.$transaction(async (tx) => {
      const unit = await tx.units.findUnique({
        where: { id: unitId },
        select: { id: true, property_id: true, unit_ref: true, unit_code: true },
      });
      if (!unit) throw httpError(404, 'Unit not found');
      if ((unit.property_id ?? '') !== propertyId) {
        throw httpError(400, 'Unit does not belong to the given property');
      }
      const unitLabel = unit.unit_code || unit.unit_ref;

      const existingMapping = await tx.unit_coa_mapping.findUnique({ where: { unit_id: unitId } });
      const existingSl = await tx.fin_unit_sl_accounts.findFirst({
        where: { unit_id: unitId, gl_code: { in: UNIT_LEDGER_GL_CODES } },
      });
      if (existingMapping || existingSl) {
        throw httpError(409, `Unit ${unitLabel} already has unit ledgers.`);
      }

      for (const s of specs) {
        const taken =
          (await tx.coa_sl.findUnique({ where: { code: s.code } })) ||
          (await tx.coa_gl.findUnique({ where: { code: s.code } })) ||
          (await tx.fin_coa_accounts.findUnique({ where: { account_code: s.code } })) ||
          (await tx.fin_unit_sl_accounts.findUnique({ where: { sl_code: s.code } }));
        if (taken) throw httpError(409, `Code "${s.code}" is already in use.`);
      }

      const created: Record<string, { coaSl: any; finSl: any }> = {};
      for (const s of specs) {
        const gl = await tx.coa_gl.findUnique({ where: { code: s.gl } });
        if (!gl) throw httpError(422, `GL ${s.gl} is not in the Chart of Accounts. Upload the chart first.`);
        const finGl = await tx.fin_coa_accounts.findUnique({ where: { account_code: s.gl } });
        if (!finGl) throw httpError(422, `GL ${s.gl} is missing from the posting chart (fin_coa_accounts).`);

        const coaSl = await tx.coa_sl.create({
          data: {
            gl_id: gl.id,
            class_id: gl.class_id,
            group_id: gl.group_id,
            type_id: gl.type_id,
            gl_code: gl.code,
            class_code: gl.class_code,
            group_code: gl.group_code,
            type_code: gl.type_code,
            code: s.code,
            name: s.name,
            normal_balance: gl.normal_balance,
            is_active: true,
          },
        });

        const finSl = await tx.fin_coa_accounts.create({
          data: {
            account_code: s.code,
            account_name: s.name,
            account_type: finGl.account_type,
            parent_id: finGl.id,
            parent_account_id: finGl.id,
            group_name: finGl.group_name,
            class_name: finGl.class_name,
            account_level: 'SL',
            is_active: true,
          },
        });

        await tx.fin_unit_sl_accounts.create({
          data: {
            unit_id: unitId,
            property_id: propertyId,
            gl_code: s.gl,
            sl_code: s.code,
            sl_name: s.name,
            coa_account_id: finSl.id,
            is_active: true,
          },
        });

        created[s.kind] = { coaSl, finSl };
      }

      const mapping = await tx.unit_coa_mapping.create({
        data: {
          unit_id: unitId,
          property_id: propertyId,
          unit_code: unitLabel,
          pdc_sl_id: created.pdc.coaSl.id,
          pdc_sl_code: specs[0].code,
          pdc_sl_name: specs[0].name,
          deposit_sl_id: created.deposit.coaSl.id,
          deposit_sl_code: specs[1].code,
          deposit_sl_name: specs[1].name,
          receivable_sl_id: created.receivable.coaSl.id,
          receivable_sl_code: specs[2].code,
          receivable_sl_name: specs[2].name,
          status: 'Active',
        },
      });

      return { unit_id: unitId, unit_code: unitLabel, mapping };
    });

    res.status(201).json({ data: result });
  } catch (e: any) {
    res.status(e?.status || 500).json({ error: e.message || 'Failed to create unit ledgers' });
  }
});

// ── Company bank accounts: each account gets the next GL code from 12000001 and its own posting SL under GL 12000 ──
router.post('/bank-accounts', async (req: Request, res: Response) => {
  try {
    const role = (req as any).user?.role as string | undefined;
    if (!dbAllowed(role, 'coa_sl', 'write')) {
      return res.status(403).json({ error: 'Not authorized to create bank accounts' });
    }

    const result = await createBankAccountWithCoa(req.body || {});
    res.status(201).json({ data: result });
  } catch (e: any) {
    res.status(e?.status || 500).json({ error: e.message || 'Failed to create bank account' });
  }
});

router.patch('/bank-accounts/:id', async (req: Request, res: Response) => {
  try {
    const role = (req as any).user?.role as string | undefined;
    if (!dbAllowed(role, 'fin_bank_accounts', 'write') || !dbAllowed(role, 'coa_sl', 'write')) {
      return res.status(403).json({ error: 'Not authorized to update bank accounts' });
    }
    const id = Number(req.params.id);
    const result = await updateBankAccountWithCoa(id, req.body || {});
    res.json({ data: result });
  } catch (e: any) {
    res.status(e?.status || 500).json({ error: e.message || 'Failed to update bank account' });
  }
});

router.post('/bank-accounts/sync-coa', async (req: Request, res: Response) => {
  try {
    const role = (req as any).user?.role as string | undefined;
    if (!dbAllowed(role, 'coa_sl', 'write')) {
      return res.status(403).json({ error: 'Not authorized to sync Chart of Accounts' });
    }
    const result = await txn((tx) => syncBankAccountsToCoa(tx));
    res.json({ data: result });
  } catch (e: any) {
    res.status(e?.status || 500).json({ error: e.message || 'Failed to sync bank accounts to Chart of Accounts' });
  }
});

// General Ledger: one row per posted voucher line, with property / unit / customer resolved in the database.
// The browser only displays and filters this; it does not build the ledger.
const VOUCHER_SOURCE_LABEL: Record<string, string> = {
  rv: 'Receipt Voucher', receipt: 'Receipt Voucher', 'receipt voucher': 'Receipt Voucher',
  pv: 'Payment Voucher', payment: 'Payment Voucher', 'payment voucher': 'Payment Voucher',
  jv: 'Journal Voucher', journal: 'Journal Voucher', 'journal voucher': 'Journal Voucher',
};
// Employee expenses: posted expense lines charged to an employee's cost center (cost center code = employee code).
// Used by the Employee Expense Report, so the company's total spend on each employee (air tickets, residence permit
// renewals, ...) is read from the ledger, not rebuilt in the browser.
// Expenses charged to each company vehicle (a cost center under Fleet & Transport), from posted ledger lines.
router.get('/vehicle-expenses', async (req: Request, res: Response) => {
  try {
    const role = (req as any).user?.role as string | undefined;
    if (!dbAllowed(role, 'fin_vouchers', 'read')) return res.status(403).json({ error: 'Not authorized to view vehicle expenses' });
    const from = isoDate(req.query.from);
    const to = isoDate(req.query.to);
    const vehicles = await prisma.$queryRaw<any[]>`SELECT id, code, name FROM fin_cost_centers WHERE manager = 'Fleet & Transport' ORDER BY code`;
    const rows = await prisma.$queryRaw<any[]>`
      SELECT l.id, DATE_FORMAT(v.voucher_date, '%Y-%m-%d') AS date, l.cost_center_id AS vehicle_id, l.account_code,
             COALESCE(c.account_name, l.account_name) AS account_name, v.voucher_number AS reference, v.voucher_type,
             (SELECT MAX(a.vendor) FROM fin_ap_invoices a WHERE a.voucher_number = v.voucher_number) AS vendor,
             COALESCE(l.description, v.description) AS description, l.debit_amount AS debit, l.credit_amount AS credit
        FROM fin_voucher_lines l
        JOIN fin_vouchers v ON v.id = l.voucher_id
        JOIN fin_cost_centers cc ON CAST(cc.id AS CHAR) = l.cost_center_id AND cc.manager = 'Fleet & Transport'
        LEFT JOIN fin_coa_accounts c ON c.account_code = l.account_code
       WHERE LOWER(v.status) = 'posted'
         AND l.account_code LIKE '5%'
         AND (${from} IS NULL OR v.voucher_date >= ${from})
         AND (${to} IS NULL OR v.voucher_date <= ${to})
       ORDER BY v.voucher_date DESC, l.created_at ASC`;
    res.json({
      vehicles: vehicles.map((v) => ({ id: String(v.id), code: String(v.code), name: String(v.name || v.code) })),
      data: rows.map((r) => ({
        id: String(r.id), date: r.date, vehicle_id: String(r.vehicle_id), account_code: r.account_code, account_name: r.account_name || r.account_code,
        reference: r.reference, voucher_type: r.voucher_type, vendor: r.vendor || '', description: r.description || '',
        amount: money2((Number(r.debit) || 0) - (Number(r.credit) || 0)),
      })),
    });
  } catch (e: any) { fail(res, 'vehicle-expenses', e, 'Failed to load vehicle expenses'); }
});

router.get('/employee-expenses', async (req: Request, res: Response) => {
  try {
    const role = (req as any).user?.role as string | undefined;
    if (!dbAllowed(role, 'fin_vouchers', 'read')) return res.status(403).json({ error: 'Not authorized to view employee expenses' });
    const from = isoDate(req.query.from);
    const to = isoDate(req.query.to);
    const rows = await prisma.$queryRaw<any[]>`
      SELECT l.id AS id,
             DATE_FORMAT(v.voucher_date, '%Y-%m-%d') AS date,
             emp.employee_id_code AS employee_code,
             CONCAT_WS(' ', emp.first_name, emp.last_name) AS employee_name,
             l.account_code AS account_code,
             COALESCE(c.account_name, l.account_name) AS account_name,
             v.voucher_number AS reference,
             v.voucher_type AS voucher_type,
             COALESCE(l.description, v.description) AS description,
             l.debit_amount AS debit,
             l.credit_amount AS credit,
             p.title AS property_name
        FROM fin_voucher_lines l
        JOIN fin_vouchers v ON v.id = l.voucher_id
        JOIN fin_cost_centers cc ON CAST(cc.id AS CHAR) = l.cost_center_id
        JOIN employees emp ON emp.employee_id_code = cc.code
        LEFT JOIN fin_coa_accounts c ON c.account_code = l.account_code
        LEFT JOIN properties p ON p.id = l.property_id
       WHERE LOWER(v.status) = 'posted'
         AND l.account_code LIKE '5%'
         AND (${from} IS NULL OR v.voucher_date >= ${from})
         AND (${to} IS NULL OR v.voucher_date <= ${to})
       ORDER BY v.voucher_date DESC, l.created_at ASC
       LIMIT 20001`;
    const truncated = rows.length > 20000;
    const data = (truncated ? rows.slice(0, 20000) : rows).map((r) => ({
      id: String(r.id),
      date: r.date,
      employee_code: r.employee_code,
      employee_name: String(r.employee_name || '').trim(),
      account_code: r.account_code,
      account_name: r.account_name || r.account_code,
      reference: r.reference,
      voucher_type: r.voucher_type,
      description: r.description || '',
      // An expense line is a debit; a credit on it (reversal / credit note) reduces the spend.
      amount: money2((Number(r.debit) || 0) - (Number(r.credit) || 0)),
      property_name: r.property_name || '',
    }));
    res.json({ data, truncated });
  } catch (e: any) { fail(res, 'employee-expenses', e, 'Failed to load employee expenses'); }
});

router.get('/general-ledger', async (req: Request, res: Response) => {
  try {
    const role = (req as any).user?.role as string | undefined;
    if (!dbAllowed(role, 'fin_vouchers', 'read')) return res.status(403).json({ error: 'Not authorized to view the general ledger' });

    const from = isoDate(req.query.from);
    const to = isoDate(req.query.to);

    const rows = await prisma.$queryRaw<any[]>`
      SELECT l.id AS id,
             DATE_FORMAT(v.voucher_date, '%Y-%m-%d') AS date,
             l.account_code AS account_code,
             COALESCE(c.account_name, l.account_name) AS account_name,
             c.account_type AS account_type,
             v.voucher_number AS reference,
             v.voucher_type AS voucher_type,
             COALESCE(l.description, v.description) AS description,
             v.description AS narration,
             l.debit_amount AS debit,
             l.credit_amount AS credit,
             COALESCE(p.title, CASE WHEN cc.id IS NOT NULL THEN 'Corporate Office / Head Office' END) AS property_name,
             cc.name AS cost_center_name,
             u.unit_ref AS unit_ref,
             COALESCE(cu.display_name, cu.full_name) AS tenant_name
        FROM fin_voucher_lines l
        JOIN fin_vouchers v ON v.id = l.voucher_id
        LEFT JOIN fin_accounting_events e ON e.id = v.accounting_event_id
        LEFT JOIN fin_coa_accounts c ON c.account_code = l.account_code
        LEFT JOIN properties p ON p.id = COALESCE(l.property_id, e.property_id)
        LEFT JOIN fin_cost_centers cc ON CAST(cc.id AS CHAR) = l.cost_center_id
        LEFT JOIN units u ON u.id = COALESCE(l.unit_id, e.unit_id)
        LEFT JOIN customers cu ON cu.id = COALESCE(l.customer_id, e.customer_id)
       WHERE LOWER(v.status) = 'posted'
         AND (${from} IS NULL OR v.voucher_date >= ${from})
         AND (${to} IS NULL OR v.voucher_date <= ${to})
       ORDER BY v.voucher_date DESC, v.created_at DESC, l.created_at ASC
       LIMIT 20001`;

    const truncated = rows.length > 20000;
    const sliced = truncated ? rows.slice(0, 20000) : rows;
    const data = sliced.map((r) => ({
      id: String(r.id),
      date: r.date,
      account_code: r.account_code,
      account_name: r.account_name || r.account_code,
      account_type: TB_TYPE[String(r.account_type || '').toLowerCase()] || 'Assets',
      reference: r.reference,
      source: VOUCHER_SOURCE_LABEL[String(r.voucher_type || '').toLowerCase()] || r.voucher_type || 'Journal Voucher',
      description: r.description || '',
      narration: r.narration || '',
      debit: Number(r.debit) || 0,
      credit: Number(r.credit) || 0,
      property_name: r.property_name || '',
      cost_center_name: r.cost_center_name || '',
      unit_ref: r.unit_ref || '',
      tenant_name: r.tenant_name || '',
    }));
    const totalDebit = data.reduce((a, r) => a + r.debit, 0);
    const totalCredit = data.reduce((a, r) => a + r.credit, 0);
    res.json({ data, truncated, limit: 20000, totals: { debit: totalDebit, credit: totalCredit, balanced: Math.abs(totalDebit - totalCredit) < 0.01 } });
  } catch (e: any) { res.status(500).json({ error: 'Failed to load the general ledger' }); console.error('[general-ledger]', e?.message); }
});

// Post a hand-entered voucher / journal. The server builds the event and lines and posts them atomically.
router.post('/post-voucher', async (req: Request, res: Response) => {
  try {
    const role = (req as any).user?.role as string | undefined;
    if (!dbAllowed(role, 'fin_vouchers', 'write')) return res.status(403).json({ error: 'Not authorized to post vouchers' });
    const b = req.body || {};
    const result = await postManualVoucher({
      voucher_date: b.voucher_date,
      voucher_type: b.voucher_type,
      reference_no: b.reference_no,
      description: b.description,
      lines: Array.isArray(b.lines) ? b.lines : [],
      property_id: b.property_id,
      unit_id: b.unit_id,
      customer_id: b.customer_id,
      created_by: (req as any).user?.id ?? null,
    });
    res.status(201).json({ data: result });
  } catch (e: any) {
    if (e?.status) return res.status(e.status).json({ error: e.message });
    console.error('[post-voucher]', e?.message);
    res.status(500).json({ error: 'Failed to post the voucher' });
  }
});

// Final settlement: every voucher of one settlement posts in ONE transaction (all or nothing), against the
// lease's own tenant/property/unit as stored in the database. The client only supplies the resolved account
// lines; it can no longer post against placeholder or mismatched dimensions.
router.post('/post-settlement', async (req: Request, res: Response) => {
  try {
    const role = (req as any).user?.role as string | undefined;
    if (!dbAllowed(role, 'fin_vouchers', 'write')) return res.status(403).json({ error: 'Not authorized to post a settlement' });
    const b = req.body || {};
    const leaseId = String(b.lease_id || '').trim();
    const key = String(b.settlement_key || '').trim();
    const vouchers: any[] = Array.isArray(b.vouchers) ? b.vouchers : [];
    if (!leaseId || key.length < 3) return res.status(400).json({ error: 'lease_id and settlement_key are required' });
    if (!vouchers.length || vouchers.length > 40) return res.status(400).json({ error: 'A settlement needs between 1 and 40 vouchers' });
    const leaseRows = await prisma.$queryRaw<any[]>`SELECT id, customer_id, property_id, unit_id FROM leases WHERE id = ${leaseId} LIMIT 1`;
    if (!leaseRows.length) return res.status(404).json({ error: 'Lease not found. A settlement cannot be posted without a real lease.' });
    const lease = leaseRows[0];
    if (!lease.customer_id || !lease.property_id || !lease.unit_id) {
      return res.status(409).json({ error: 'The lease has no tenant, property or unit recorded, so the settlement cannot be dimensioned.' });
    }
    const userId = (req as any).user?.id ?? null;
    const results = await txn(async (tx) => {
      const out: any[] = [];
      for (let i = 0; i < vouchers.length; i += 1) {
        const v = vouchers[i] || {};
        const posted = await postManualVoucher({
          voucher_date: v.voucher_date,
          voucher_type: v.voucher_type,
          reference_no: v.reference_no || null,
          description: v.description || null,
          lines: Array.isArray(v.lines) ? v.lines : [],
          property_id: lease.property_id,
          unit_id: lease.unit_id,
          customer_id: lease.customer_id,
          lease_id: lease.id,
          source_type: 'FINAL_SETTLEMENT',
          source_id: lease.id,
          created_by: userId,
          idempotency_key: `SETTLE|${key}|${i + 1}`,
        }, tx);
        out.push(...posted);
      }
      return out;
    });
    res.status(201).json({ data: results });
  } catch (e: any) {
    if (e?.status) return res.status(e.status).json({ error: e.message });
    console.error('[post-settlement]', e?.message);
    res.status(500).json({ error: 'Failed to post the settlement' });
  }
});

// Early vacate: reverses the unearned part of rent invoices already recognised, in ONE transaction, with the
// amounts computed here from the posted ledger (not by the browser). A repeat call posts nothing twice.
// The client supplies only the two resolved account codes for the reversal entry.
router.post('/early-vacate-reversals', async (req: Request, res: Response) => {
  try {
    const role = (req as any).user?.role as string | undefined;
    if (!dbAllowed(role, 'fin_vouchers', 'write')) return res.status(403).json({ error: 'Not authorized to post reversals' });
    const b = req.body || {};
    const leaseId = String(b.lease_id || '').trim();
    const vacate = ymd(b.vacate_date);
    const leaseEnd = ymd(b.lease_end_date);
    const debitCode = String(b.debit_code || '').trim();
    const creditCode = String(b.credit_code || '').trim();
    if (!leaseId || !vacate || !leaseEnd || !debitCode || !creditCode) {
      return res.status(400).json({ error: 'lease_id, vacate_date, lease_end_date, debit_code and credit_code are required' });
    }
    if (new Date(vacate).getTime() >= new Date(leaseEnd).getTime()) {
      return res.json({ data: { reversedInvoiceCount: 0, reversedRentAmount: 0 } });
    }
    const leaseRows = await prisma.$queryRaw<any[]>`SELECT id, customer_id, property_id, unit_id FROM leases WHERE id = ${leaseId} LIMIT 1`;
    if (!leaseRows.length) return res.status(404).json({ error: 'Lease not found' });
    const lease = leaseRows[0];
    if (!lease.customer_id || !lease.property_id || !lease.unit_id) {
      return res.status(409).json({ error: 'The lease has no tenant, property or unit recorded, so the reversal cannot be dimensioned.' });
    }
    const userId = (req as any).user?.id ?? null;
    const result = await txn(async (tx) => {
      const events = await tx.$queryRaw<any[]>`
        SELECT id, reference_number, posting_date, metadata, source_type, reversed_by_event_id FROM fin_accounting_events
         WHERE lease_id = ${lease.id} AND status = 'POSTED' ORDER BY posting_date ASC FOR UPDATE`;
      const refs = events.map((ev) => String(ev.reference_number || '')).filter(Boolean);
      const notes = refs.length
        ? await tx.$queryRaw<any[]>`SELECT linked_invoice, amount FROM fin_credit_debit_notes
            WHERE note_type = 'CREDIT' AND status = 'POSTED' AND linked_invoice IN (${Prisma.join(refs)})`
        : [];
      const credited = creditsByInvoice(notes);
      const vacateMs = new Date(vacate).getTime();
      let count = 0;
      let total = 0;
      for (const ev of events) {
        let meta: any = {};
        try { meta = typeof ev.metadata === 'string' ? JSON.parse(ev.metadata || '{}') : (ev.metadata || {}); } catch { meta = {}; }
        if (!isRentInvoiceEvent(ev, meta)) continue;
        const ref = String(ev.reference_number || ev.id);
        // Already reversed by an earlier run (any vacate date).
        const reversalKey = `EVACATE|${lease.id}|${ev.id}`;
        const done = await tx.$queryRaw<any[]>`SELECT id FROM fin_accounting_events
          WHERE (idempotency_key = ${reversalKey} OR reference_number = ${`REV-${ref}`}) AND status = 'POSTED' LIMIT 1`;
        if (done.length) continue;
        const lines = await tx.$queryRaw<any[]>`SELECT credit FROM fin_accounting_event_lines WHERE event_id = ${ev.id} AND account_code = '41100001'`;
        const rent = money2(lines.reduce((s, l) => s + Number(l.credit || 0), 0));
        if (rent <= 0) continue;
        let amount = 0;
        const ps = typeof meta.service_period_start === 'string' ? meta.service_period_start : null;
        const pe = typeof meta.service_period_end === 'string' ? meta.service_period_end : null;
        if (ps && pe) {
          const start = new Date(ps).getTime();
          const end = new Date(pe).getTime();
          if (!(end > vacateMs)) continue;
          if (start > vacateMs) amount = rent;
          else {
            // Days are inclusive (1-30 Nov is 30 days). A month-long service period uses the 30-day commercial
            // month the revenue engine uses, so a tenant leaving on the 14th owes 14/30 and 16/30 is reversed.
            const periodDays = Math.max(1, Math.round((end - start) / 86400000) + 1);
            const usedDays = Math.max(0, Math.min(periodDays, Math.round((vacateMs - start) / 86400000) + 1));
            if (periodDays >= 28 && periodDays <= 31) {
              amount = rent * (30 - Math.min(30, usedDays)) / 30;
            } else {
              amount = rent * (periodDays - usedDays) / periodDays;
            }
          }
        } else {
          if (new Date(ev.posting_date).getTime() <= vacateMs) continue;
          amount = rent;
        }
        // Rent already given back by a credit note is not reversed a second time.
        amount = takeCredit(credited, ref, amount);
        if (amount <= 0) continue;
        const posted = await postManualVoucher({
          voucher_date: new Date().toISOString().slice(0, 10),
          voucher_type: 'Journal',
          // No reference: it takes the next JV number, like every other journal. The invoice is named in the description.
          description: `Rent Invoice Reversal - ${ref} (Early tenant vacate effective ${vacate}; contractual expiry was ${leaseEnd})`,
          lines: [
            { account_code: debitCode, debit: amount, credit: 0, description: 'Unearned rent reversal' },
            { account_code: creditCode, debit: 0, credit: amount, description: 'Unearned rent reversal' },
          ],
          property_id: lease.property_id,
          unit_id: lease.unit_id,
          customer_id: lease.customer_id,
          lease_id: lease.id,
          source_type: 'EARLY_VACATE_REVERSAL',
          source_id: lease.id,
          created_by: userId,
          idempotency_key: reversalKey,
        }, tx);
        // The invoice is settled by what was reversed. Left "Pending", it was credited or collected again.
        await settleInvoiceByCredit(tx, ref, amount, posted?.[0]?.voucher_number ?? null);
        count += 1;
        total = money2(total + amount);
      }
      return { reversedInvoiceCount: count, reversedRentAmount: total };
    });
    res.status(201).json({ data: result });
  } catch (e: any) {
    if (e?.status) return res.status(e.status).json({ error: e.message });
    console.error('[early-vacate-reversals]', e?.message);
    res.status(500).json({ error: 'Failed to post the early-vacate reversals' });
  }
});

// Cancels (returns) a lease's unpresented cheques: the cancellation voucher (Dr 21400001 / Cr 12900001) and the
// status change of every cheque happen in ONE transaction (imported cheques carry the lease NUMBER in lease_id), so a posted voucher can never be left with cheques
// still "In Hand", or the other way round. The cheques and amounts are taken from the register, not the browser.
router.post('/cancel-lease-pdcs', async (req: Request, res: Response) => {
  try {
    const role = (req as any).user?.role as string | undefined;
    if (!dbAllowed(role, 'fin_vouchers', 'write')) return res.status(403).json({ error: 'Not authorized to cancel cheques' });
    const b = req.body || {};
    const leaseRef = String(b.lease_id || '').trim();
    const effective = ymd(b.effective_date) || new Date().toISOString().slice(0, 10);
    const cancelAll = b.cancel_all !== false;
    const reason = String(b.reason || 'Lease termination / checkout').slice(0, 200);
    if (!leaseRef) return res.status(400).json({ error: 'lease_id is required' });
    const leaseRows = await prisma.$queryRaw<any[]>`SELECT id, lease_number, customer_id, property_id, unit_id FROM leases WHERE id = ${leaseRef} OR lease_number = ${leaseRef} LIMIT 1`;
    if (!leaseRows.length) return res.status(404).json({ error: 'Lease not found' });
    const lease = leaseRows[0];
    const userId = (req as any).user?.id ?? null;
    const result = await txn(async (tx) => {
      const cheques = await tx.$queryRaw<any[]>`
        SELECT id, cheque_number, amount, cheque_date FROM fin_pdc_register
         WHERE (lease_id = ${lease.id} OR (${lease.lease_number ?? null} IS NOT NULL AND lease_id = ${lease.lease_number ?? null}))
           AND LOWER(status) IN ('in hand', 'received', 'in_hand')
           AND (${cancelAll ? 1 : 0} = 1 OR cheque_date >= ${effective})
         FOR UPDATE`;
      if (!cheques.length) return { count: 0, total: 0, voucher_number: null };
      const total = money2(cheques.reduce((s, c) => s + Number(c.amount || 0), 0));
      let voucherNumber: string | null = null;
      if (total > 0) {
        const ids = cheques.map((c) => String(c.id)).sort();
        const posted = await postManualVoucher({
          voucher_date: new Date().toISOString().slice(0, 10),
          voucher_type: 'Journal',
          description: `PDC Cancellation (${cheques.length} cheque${cheques.length === 1 ? '' : 's'}) - lease ${lease.lease_number || lease.id}: ${reason}`,
          lines: [
            { account_code: '21400001', debit: total, credit: 0, description: 'PDC cancelled' },
            { account_code: '12900001', debit: 0, credit: total, description: 'PDC cancelled' },
          ],
          property_id: lease.property_id,
          unit_id: lease.unit_id,
          customer_id: lease.customer_id,
          lease_id: lease.id,
          source_type: 'PDC_CANCEL',
          source_id: lease.id,
          created_by: userId,
          idempotency_key: `PDCCANCEL|${lease.id}|${ids.join(',')}`,
        }, tx);
        voucherNumber = posted?.[0]?.voucher_number ?? null;
      }
      for (const c of cheques) {
        await tx.$executeRaw`UPDATE fin_pdc_register SET status = 'Cancelled' WHERE id = ${c.id}`;
      }
      return { count: cheques.length, total, voucher_number: voucherNumber };
    });
    res.status(201).json({ data: result });
  } catch (e: any) {
    if (e?.status) return res.status(e.status).json({ error: e.message });
    console.error('[cancel-lease-pdcs]', e?.message);
    res.status(500).json({ error: 'Failed to cancel the cheques' });
  }
});

// Journal ledger: posted journal vouchers, shaped for the Journal Ledger page.
router.get('/journals', async (req: Request, res: Response) => {
  try {
    const role = (req as any).user?.role as string | undefined;
    if (!dbAllowed(role, 'fin_vouchers', 'read')) return res.status(403).json({ error: 'Not authorized to view journals' });
    const rows = await prisma.$queryRaw<any[]>`
      SELECT v.id AS vid, v.voucher_number AS je_no, DATE_FORMAT(v.voucher_date, '%Y-%m-%d') AS posting_date,
             v.reference_no AS reference, v.description AS narration, v.total_amount AS amount,
             l.id AS lid, l.account_code, COALESCE(c.account_name, l.account_name) AS account_name,
             l.debit_amount AS debit, l.credit_amount AS credit, v.source_type AS source_type, u.unit_ref AS unit_ref, cc.name AS cost_center_name,
             COALESCE(p.title, CASE WHEN cc.id IS NOT NULL THEN 'Corporate Office / Head Office' END) AS property_name
        FROM fin_vouchers v
        JOIN fin_voucher_lines l ON l.voucher_id = v.id
        LEFT JOIN fin_coa_accounts c ON c.account_code = l.account_code
        LEFT JOIN properties p ON p.id = l.property_id
        LEFT JOIN units u ON u.id = l.unit_id
        LEFT JOIN fin_cost_centers cc ON CAST(cc.id AS CHAR) = l.cost_center_id
       WHERE LOWER(v.status) = 'posted' AND LOWER(v.voucher_type) IN ('journal', 'jv', 'journal voucher')
       ORDER BY v.voucher_date DESC, v.created_at DESC, l.created_at ASC
       LIMIT 5001`;
    const truncated = rows.length > 5000;
    const sliced = truncated ? rows.slice(0, 5000) : rows;
    const byVoucher = new Map<string, any>();
    for (const r of sliced) {
      let j = byVoucher.get(r.vid);
      if (!j) {
        j = { id: String(r.vid), je_no: r.je_no, posting_date: r.posting_date, reference: r.reference || r.je_no, narration: r.narration || '',
          dr_account: '', dr_code: '', cr_account: '', cr_code: '', amount: Number(r.amount) || 0, status: 'Posted', source_type: r.source_type || undefined, lines: [] as any[] };
        byVoucher.set(r.vid, j);
      }
      const debit = Number(r.debit) || 0; const credit = Number(r.credit) || 0;
      j.lines.push({ id: String(r.lid), type: debit > 0 ? 'DR' : 'CR', account: r.account_name || r.account_code, account_code: r.account_code, amount: debit > 0 ? debit : credit, property_name: r.property_name || '', unit_ref: r.unit_ref || undefined, cost_center_name: r.cost_center_name || undefined });
      if (debit > 0 && !j.dr_code) { j.dr_code = r.account_code; j.dr_account = r.account_name || r.account_code; }
      if (credit > 0 && !j.cr_code) { j.cr_code = r.account_code; j.cr_account = r.account_name || r.account_code; }
    }
    res.json({ data: Array.from(byVoucher.values()), truncated, limit: 5000 });
  } catch (e: any) { console.error('[journals]', e?.message); res.status(500).json({ error: 'Failed to load journals' }); }
});

// Trial Balance: debit / credit totals per account over posted voucher lines, computed in the database.
const TB_TYPE: Record<string, string> = { assets: 'Assets', liabilities: 'Liabilities', capital: 'Capital', revenue: 'Revenue', expenditure: 'Expenses', expenses: 'Expenses' };
const isoDate = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

// Reports show one row per ledger account, not one per unit sub-ledger. Unit sub-ledgers (fin_unit_sl_accounts) and
// the control heads that should never carry postings roll up into the shared posting account for their head.
// Bank accounts (12000xxx) are NOT rolled up: each bank keeps its own row.
const ROLLUP_TARGET: Record<string, string> = {
  '12100': '12100001', '12413': '12413001', '21400': '21400001', '21500': '21500001',
  '12900': '12900001', '41100': '41100001',
};
async function buildRollup(): Promise<Map<string, string>> {
  const coa = await prisma.$queryRaw<any[]>`SELECT account_code FROM fin_coa_accounts WHERE is_active = TRUE`;
  const exists = new Set(coa.map((r) => String(r.account_code)));
  const map = new Map<string, string>();
  for (const [gl, target] of Object.entries(ROLLUP_TARGET)) if (exists.has(target)) map.set(gl, target);
  const units = await prisma.$queryRaw<any[]>`SELECT sl_code, gl_code FROM fin_unit_sl_accounts`;
  for (const u of units) {
    const target = ROLLUP_TARGET[String(u.gl_code)];
    if (target && exists.has(target)) map.set(String(u.sl_code), target);
  }
  return map;
}
function applyRollup<T extends { code: string; debit: number; credit: number }>(rows: T[], rollup: Map<string, string>): T[] {
  const out = new Map<string, T>();
  for (const r of rows) {
    const code = rollup.get(String(r.code)) ?? String(r.code);
    const cur = out.get(code);
    if (cur) { cur.debit += r.debit; cur.credit += r.credit; }
    else out.set(code, { ...r, code });
  }
  return Array.from(out.values()).sort((a, b) => a.code.localeCompare(b.code));
}

router.get('/trial-balance', async (req: Request, res: Response) => {
  try {
    const role = (req as any).user?.role as string | undefined;
    if (!dbAllowed(role, 'fin_vouchers', 'read')) return res.status(403).json({ error: 'Not authorized to view the trial balance' });
    const from = isoDate(req.query.from);
    const to = isoDate(req.query.to);
    const rows = await prisma.$queryRaw<any[]>`
      SELECT l.account_code AS code,
             MAX(COALESCE(c.account_name, l.account_name)) AS name,
             MAX(c.account_type) AS type,
             SUM(l.debit_amount) AS debit,
             SUM(l.credit_amount) AS credit
        FROM fin_voucher_lines l
        JOIN fin_vouchers v ON v.id = l.voucher_id
        LEFT JOIN fin_coa_accounts c ON c.account_code = l.account_code
       WHERE LOWER(v.status) = 'posted'
         AND (${from} IS NULL OR v.voucher_date >= ${from})
         AND (${to} IS NULL OR v.voucher_date <= ${to})
       GROUP BY l.account_code
       ORDER BY l.account_code`;
    const rollup = await buildRollup();
    const coa = await prisma.$queryRaw<any[]>`SELECT account_code, account_name, group_name FROM fin_coa_accounts`;
    const data = describeAccounts(applyRollup(rows.map((r) => ({
      code: String(r.code), name: String(r.name || r.code),
      type: TB_TYPE[String(r.type || '').toLowerCase()] || 'Assets',
      debit: Number(r.debit) || 0, credit: Number(r.credit) || 0, balance: 0,
    })), rollup), coa).map((r) => ({ ...r, balance: r.debit - r.credit }));
    const totalDebit = data.reduce((a, r) => a + r.debit, 0);
    const totalCredit = data.reduce((a, r) => a + r.credit, 0);
    res.json({ data, totals: { debit: totalDebit, credit: totalCredit, balanced: Math.abs(totalDebit - totalCredit) < 0.01 } });
  } catch (e: any) { console.error('[trial-balance]', e?.message); res.status(500).json({ error: 'Failed to load the trial balance' }); }
});

// Property-wise Trial Balance: the same posted lines as the Trial Balance, split by property. A line without a property
// takes its unit's property, else the only property tagged on the same voucher (so the bank side of a receipt or payment
// stays with it). Whatever is left is returned with an empty property, so all the parts add up to the Trial Balance.
router.get('/trial-balance/by-property', async (req: Request, res: Response) => {
  try {
    const role = (req as any).user?.role as string | undefined;
    if (!dbAllowed(role, 'fin_vouchers', 'read')) return res.status(403).json({ error: 'Not authorized to view the trial balance' });
    const from = isoDate(req.query.from);
    const to = isoDate(req.query.to);
    const rows = await prisma.$queryRaw<any[]>`
      SELECT COALESCE(p.title, '') AS property, x.month, x.code, MAX(COALESCE(c.account_name, x.account_name)) AS name,
             MAX(c.account_type) AS type, SUM(x.debit_amount) AS debit, SUM(x.credit_amount) AS credit
        FROM (
          SELECT l.account_code AS code, l.account_name, l.debit_amount, l.credit_amount, DATE_FORMAT(v.voucher_date, '%Y-%m') AS month,
                 COALESCE(l.property_id, u.property_id, s.property_id) AS property_id
            FROM fin_voucher_lines l
            JOIN fin_vouchers v ON v.id = l.voucher_id
            LEFT JOIN units u ON u.id = l.unit_id
            LEFT JOIN (
              SELECT voucher_id, MIN(property_id) AS property_id FROM fin_voucher_lines
               WHERE property_id IS NOT NULL GROUP BY voucher_id HAVING COUNT(DISTINCT property_id) = 1
            ) s ON s.voucher_id = l.voucher_id
           WHERE LOWER(v.status) = 'posted'
             AND (${from} IS NULL OR v.voucher_date >= ${from})
             AND (${to} IS NULL OR v.voucher_date <= ${to})
        ) x
        LEFT JOIN properties p ON p.id = x.property_id
        LEFT JOIN fin_coa_accounts c ON c.account_code = x.code
       GROUP BY COALESCE(p.title, ''), x.month, x.code`;
    const rollup = await buildRollup();
    const coaNames = await prisma.$queryRaw<any[]>`SELECT account_code, account_name FROM fin_coa_accounts`;
    const nameOf = new Map(coaNames.map((r) => [String(r.account_code), String(r.account_name)]));
    const byProperty = new Map<string, Map<string, any[]>>();
    for (const r of rows) {
      const property = String(r.property || '');
      const month = String(r.month || '');
      if (!byProperty.has(property)) byProperty.set(property, new Map());
      const months = byProperty.get(property)!;
      if (!months.has(month)) months.set(month, []);
      months.get(month)!.push({
        code: String(r.code), name: String(r.name || r.code),
        type: TB_TYPE[String(r.type || '').toLowerCase()] || 'Assets',
        debit: Number(r.debit) || 0, credit: Number(r.credit) || 0,
      });
    }
    // One row per account and month.
    const data = Array.from(byProperty, ([property, months]) => ({
      property,
      accounts: Array.from(months, ([month, accounts]) =>
        applyRollup(accounts, rollup).map((a) => ({ ...a, month, name: nameOf.get(a.code) || a.name }))).flat(),
    })).sort((a, b) => a.property.localeCompare(b.property));
    res.json({ data });
  } catch (e: any) { console.error('[trial-balance:by-property]', e?.message); res.status(500).json({ error: 'Failed to load the property-wise trial balance' }); }
});

// Comments on account lines of the property-wise trial balance, one per property and account.
router.get('/trial-balance/notes', async (req: Request, res: Response) => {
  try {
    if (!readGuard(req, res, 'the trial balance')) return;
    const rows = await prisma.$queryRaw<any[]>`SELECT property, account_code, note FROM fin_tb_notes`;
    res.json({ data: rows });
  } catch (e: any) { fail(res, 'trial-balance:notes', e, 'Failed to load the comments'); }
});

router.post('/trial-balance/notes', async (req: Request, res: Response) => {
  try {
    if (!writeGuard(req, res, 'comment on the trial balance')) return;
    const user = (req as any).user as { sub?: string; id?: string; role?: string } | undefined;
    const userId = user?.sub ?? user?.id ?? null;
    const property = String(req.body?.property || '').trim();
    const code = String(req.body?.account_code || '').trim();
    const note = String(req.body?.note || '').trim();
    if (!property || !code || property.length > 191 || code.length > 50) return res.status(400).json({ error: 'A property and an account are required' });
    if (note.length > 1000) return res.status(400).json({ error: 'The comment can be at most 1000 characters' });
    if (note) {
      await prisma.$executeRaw`INSERT INTO fin_tb_notes (property, account_code, note, updated_by) VALUES (${property}, ${code}, ${note}, ${userId})
        ON DUPLICATE KEY UPDATE note = ${note}, updated_by = ${userId}, updated_at = CURRENT_TIMESTAMP(6)`;
    } else {
      await prisma.$executeRaw`DELETE FROM fin_tb_notes WHERE property = ${property} AND account_code = ${code}`;
    }
    await prisma.security_audit_logs.create({
      data: {
        event_type: 'data_mutation', severity: 'info', user_id: userId, user_role: user?.role ?? null,
        action: 'SET_TB_COMMENT', resource: `fin_tb_notes:${property}:${code}`, details: JSON.stringify({ property, account_code: code, note }),
      },
    });
    res.json({ data: { property, account_code: code, note } });
  } catch (e: any) { fail(res, 'trial-balance:notes', e, 'Failed to save the comment'); }
});

// Per-account totals of posted voucher lines (optionally for one calendar month, e.g. "2026-11").
async function accountTotals(month: string | null) {
  const rows = await prisma.$queryRaw<any[]>`
    SELECT l.account_code AS code, MAX(c.account_type) AS type,
           SUM(l.debit_amount) AS debit, SUM(l.credit_amount) AS credit
      FROM fin_voucher_lines l
      JOIN fin_vouchers v ON v.id = l.voucher_id
      LEFT JOIN fin_coa_accounts c ON c.account_code = l.account_code
     WHERE LOWER(v.status) = 'posted'
       AND (${month} IS NULL OR DATE_FORMAT(v.voucher_date, '%Y-%m') = ${month})
     GROUP BY l.account_code`;
  return applyRollup(rows.map((r) => ({
    code: String(r.code || ''),
    type: TB_TYPE[String(r.type || '').toLowerCase()] || 'Assets',
    debit: Number(r.debit) || 0,
    credit: Number(r.credit) || 0,
  })), await buildRollup());
}
const isMonth = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}$/.test(v) ? v : null);

function buildProfitLoss(accounts: Array<{ code: string; type: string; debit: number; credit: number }>) {
  let rentalRevenue = 0, otherRevenue = 0, maintenanceExpense = 0, payrollExpense = 0, utilitiesExpense = 0, cleaningExpense = 0, rentToLandlordExpense = 0, otherExpense = 0;
  let totalRevenue = 0, totalExpenses = 0;
  for (const a of accounts) {
    if (a.type === 'Revenue') {
      const net = a.credit - a.debit;
      totalRevenue += net;
      if (a.code.startsWith('411')) rentalRevenue += net; else otherRevenue += net;
    } else if (a.type === 'Expenses') {
      const net = a.debit - a.credit;
      totalExpenses += net;
      if (a.code.startsWith('51101') || a.code.startsWith('501') || a.code.startsWith('523')) payrollExpense += net;
      else if (a.code.startsWith('51003')) utilitiesExpense += net;
      else if (a.code === '51004007' || a.code === '51001002' || a.code === '51002002') cleaningExpense += net;
      else if (a.code.startsWith('51005')) rentToLandlordExpense += net;
      else if (a.code.startsWith('51004') || a.code.startsWith('502') || a.code.startsWith('521')) maintenanceExpense += net;
      else otherExpense += net;
    }
  }
  return { rentalRevenue, otherRevenue, totalRevenue, maintenanceExpense, payrollExpense, utilitiesExpense, cleaningExpense, rentToLandlordExpense, otherExpense, totalExpenses, netProfit: totalRevenue - totalExpenses };
}

// Profit & Loss from posted voucher lines. ?month=YYYY-MM limits it to one month.
router.get('/profit-loss', async (req: Request, res: Response) => {
  try {
    const role = (req as any).user?.role as string | undefined;
    if (!dbAllowed(role, 'fin_vouchers', 'read')) return res.status(403).json({ error: 'Not authorized to view the profit and loss' });
    const months = await prisma.$queryRaw<any[]>`
      SELECT DISTINCT DATE_FORMAT(v.voucher_date, '%Y-%m') AS m FROM fin_vouchers v WHERE LOWER(v.status) = 'posted' ORDER BY m DESC`;
    const accounts = await accountTotals(isMonth(req.query.month));
    const data = buildProfitLoss(accounts);
    // Ledger-wise detail: every income / expense ledger with postings in the period.
    const coaNames = await prisma.$queryRaw<any[]>`SELECT account_code, account_name FROM fin_coa_accounts`;
    const nameOf = new Map(coaNames.map((r) => [String(r.account_code), String(r.account_name)]));
    const ledgers = accounts
      .filter((a) => a.type === 'Revenue' || a.type === 'Expenses')
      .map((a) => ({
        code: a.code,
        name: nameOf.get(a.code) || a.code,
        section: a.type,
        amount: Math.round((a.type === 'Revenue' ? a.credit - a.debit : a.debit - a.credit) * 100) / 100,
      }))
      .filter((l) => Math.abs(l.amount) >= 0.005)
      .sort((x, y) => x.code.localeCompare(y.code));
    res.json({ data: { ...data, ledgers }, months: months.map((r) => r.m).filter(Boolean) });
  } catch (e: any) { console.error('[profit-loss]', e?.message); res.status(500).json({ error: 'Failed to load the profit and loss' }); }
});

// Balance Sheet from posted voucher lines (all periods), with current-period profit carried into equity.
router.get('/balance-sheet', async (req: Request, res: Response) => {
  try {
    const role = (req as any).user?.role as string | undefined;
    if (!dbAllowed(role, 'fin_vouchers', 'read')) return res.status(403).json({ error: 'Not authorized to view the balance sheet' });
    const accounts = await accountTotals(null);
    const coa = await prisma.$queryRaw<any[]>`SELECT account_code, account_name, group_name FROM fin_coa_accounts`;
    res.json({ data: buildBalanceSheet(describeAccounts(accounts, coa), buildProfitLoss(accounts).netProfit) });
  } catch (e: any) { console.error('[balance-sheet]', e?.message); res.status(500).json({ error: 'Failed to load the balance sheet' }); }
});

// Cash Book: every posted movement on the Cash In Hand accounts (12100*), with a running balance.
router.get('/cash-book', async (req: Request, res: Response) => {
  try {
    const role = (req as any).user?.role as string | undefined;
    if (!dbAllowed(role, 'fin_vouchers', 'read')) return res.status(403).json({ error: 'Not authorized to view the cash book' });
    const rows = await prisma.$queryRaw<any[]>`
      SELECT l.id AS id,
             DATE_FORMAT(v.voucher_date, '%Y-%m-%d') AS date,
             v.voucher_number AS voucher,
             COALESCE(l.description, v.description) AS description,
             l.debit_amount AS cash_in,
             l.credit_amount AS cash_out
        FROM fin_voucher_lines l
        JOIN fin_vouchers v ON v.id = l.voucher_id
       WHERE LOWER(v.status) = 'posted' AND l.account_code LIKE '12100%'
       ORDER BY v.voucher_date ASC, v.created_at ASC, l.created_at ASC`;
    let balance = 0;
    const chrono = rows.map((r) => {
      const cashIn = Number(r.cash_in) || 0;
      const cashOut = Number(r.cash_out) || 0;
      balance += cashIn - cashOut;
      return { id: String(r.id), date: r.date, voucher: r.voucher, description: r.description || '', cash_in: cashIn, cash_out: cashOut, balance };
    });
    const totalIn = chrono.reduce((a, r) => a + r.cash_in, 0);
    const totalOut = chrono.reduce((a, r) => a + r.cash_out, 0);
    res.json({ data: chrono.reverse(), totals: { cash_in: totalIn, cash_out: totalOut, balance: totalIn - totalOut } });
  } catch (e: any) { console.error('[cash-book]', e?.message); res.status(500).json({ error: 'Failed to load the cash book' }); }
});

// Petty cash: movements on the Petty Cash account (12100002). Credits are expenses paid, debits are float top-ups.
const PETTY_CASH_CODE = '12100002';
const CASH_IN_HAND_CODE = '12100001';
router.get('/petty-cash', async (req: Request, res: Response) => {
  try {
    const role = (req as any).user?.role as string | undefined;
    if (!dbAllowed(role, 'fin_vouchers', 'read')) return res.status(403).json({ error: 'Not authorized to view petty cash' });
    const rows = await prisma.$queryRaw<any[]>`
      SELECT l.id AS id, DATE_FORMAT(v.voucher_date, '%Y-%m-%d') AS date, v.voucher_number AS voucher,
             COALESCE(l.description, v.description) AS description, l.debit_amount AS debit, l.credit_amount AS credit,
             (SELECT MAX(p.title) FROM fin_voucher_lines x JOIN properties p ON p.id = x.property_id WHERE x.voucher_id = v.id AND x.debit_amount > 0) AS property,
             (SELECT MAX(c.name) FROM fin_voucher_lines x JOIN fin_cost_centers c ON c.id = x.cost_center_id WHERE x.voucher_id = v.id AND x.debit_amount > 0) AS cost_center
        FROM fin_voucher_lines l
        JOIN fin_vouchers v ON v.id = l.voucher_id
       WHERE LOWER(v.status) = 'posted' AND l.account_code = ${PETTY_CASH_CODE}
       ORDER BY v.voucher_date ASC, v.created_at ASC, l.created_at ASC`;
    let balance = 0;
    const entries = rows.map((r) => {
      const debit = Number(r.debit) || 0; const credit = Number(r.credit) || 0;
      balance += debit - credit;
      const text = String(r.description || '');
      const m = text.match(/^(.*?)\s*\|\s*Paid to:\s*(.*)$/i);
      return { id: String(r.id), date: r.date, voucher: r.voucher, expense: m ? m[1] : text, paid_to: m ? m[2] : '', amount: credit > 0 ? credit : debit, kind: credit > 0 ? 'expense' : 'topup', balance, property: r.property || null, cost_center: r.cost_center || null };
    });
    const spent = entries.filter((e) => e.kind === 'expense').reduce((a, e) => a + e.amount, 0);
    const funded = entries.filter((e) => e.kind === 'topup').reduce((a, e) => a + e.amount, 0);
    res.json({ data: entries.reverse(), totals: { spent, funded, balance: funded - spent } });
  } catch (e: any) { console.error('[petty-cash]', e?.message); res.status(500).json({ error: 'Failed to load petty cash' }); }
});

// Cash on hand: balances of the Cash In Hand and Petty Cash accounts.
router.get('/cash-on-hand', async (req: Request, res: Response) => {
  try {
    const role = (req as any).user?.role as string | undefined;
    if (!dbAllowed(role, 'fin_vouchers', 'read')) return res.status(403).json({ error: 'Not authorized to view cash on hand' });
    const rows = await prisma.$queryRaw<any[]>`
      SELECT l.account_code AS code, SUM(l.debit_amount) AS debit, SUM(l.credit_amount) AS credit
        FROM fin_voucher_lines l JOIN fin_vouchers v ON v.id = l.voucher_id
       WHERE LOWER(v.status) = 'posted' AND l.account_code IN ('12100001', '12100002', '10100')
       GROUP BY l.account_code`;
    let vaultCash = 0; let pettyCashFloat = 0;
    for (const r of rows) {
      const net = (Number(r.debit) || 0) - (Number(r.credit) || 0);
      if (r.code === PETTY_CASH_CODE) pettyCashFloat += net; else vaultCash += net;
    }
    res.json({ data: { vaultCash, pettyCashFloat, siteDesks: 0, totalCashOnHand: vaultCash + pettyCashFloat } });
  } catch (e: any) { console.error('[cash-on-hand]', e?.message); res.status(500).json({ error: 'Failed to load cash on hand' }); }
});

// Cash flow statement from posted voucher lines: cash and bank movements classified by the other side of each voucher.
router.get('/cash-flow', async (req: Request, res: Response) => {
  try {
    const role = (req as any).user?.role as string | undefined;
    if (!dbAllowed(role, 'fin_vouchers', 'read')) return res.status(403).json({ error: 'Not authorized to view the cash flow' });
    // Cash and bank accounts by prefix, so per-property sub-accounts (e.g. 121001201) are included.
    const CASH_PREFIXES = ['10100', '12000', '12001', '12100'];
    const CASH = { has: (code: unknown) => CASH_PREFIXES.some((p) => String(code).startsWith(p)) };
    const rows = await prisma.$queryRaw<any[]>`
      SELECT v.id AS vid, l.account_code AS code, COALESCE(l.description, v.description) AS description,
             l.debit_amount AS debit, l.credit_amount AS credit
        FROM fin_voucher_lines l JOIN fin_vouchers v ON v.id = l.voucher_id
       WHERE LOWER(v.status) = 'posted'
       LIMIT 100001`;
    const truncated = rows.length > 100000;
    const sliced = truncated ? rows.slice(0, 100000) : rows;
    const byVoucher = new Map<string, any[]>();
    for (const r of sliced) { const b = byVoucher.get(r.vid) || []; b.push(r); byVoucher.set(r.vid, b); }
    let operatingInflow = 0, operatingOutflow = 0, investingCash = 0, financingCash = 0;
    byVoucher.forEach((lines) => {
      const cashLines = lines.filter((l) => CASH.has(l.code));
      const nonCash = lines.filter((l) => !CASH.has(l.code));
      if (!cashLines.length || !nonCash.length) return;
      const cashNet = cashLines.reduce((a, l) => a + (Number(l.debit) || 0) - (Number(l.credit) || 0), 0);
      if (Math.abs(cashNet) < 0.005) return;
      const narration = lines.map((l) => l.description || '').join(' ').toLowerCase();
      if (narration.includes('pdc deposited')) return;
      if (nonCash.some((l) => String(l.code).startsWith('13'))) investingCash += cashNet;
      else if (nonCash.some((l) => String(l.code).startsWith('3'))) financingCash += cashNet;
      else if (cashNet > 0) operatingInflow += cashNet;
      else operatingOutflow += Math.abs(cashNet);
    });
    const endingCashBalance = sliced.filter((l) => CASH.has(l.code)).reduce((a, l) => a + (Number(l.debit) || 0) - (Number(l.credit) || 0), 0);
    const netOperatingCash = operatingInflow - operatingOutflow;
    res.json({ data: { operatingInflow, operatingOutflow, netOperatingCash, investingCash, financingCash, netCashChange: netOperatingCash + investingCash + financingCash, endingCashBalance }, truncated, limit: 100000 });
  } catch (e: any) { console.error('[cash-flow]', e?.message); res.status(500).json({ error: 'Failed to load the cash flow' }); }
});

// ── Receivable (AR) and payable (AP) invoices ──────────────────────────────────────────────────────
// Invoices are stored in fin_ar_invoices / fin_ap_invoices; every create and settlement is posted to the ledger
// through postManualVoucher, so the ledger, trial balance and statements always agree with the invoice registers.
const AR_CONTROL_CODE = '12413001';   // Tenant Receivables
const AP_CONTROL_CODE = '21000';      // Sundry Creditors (trade payables control)
const DEFAULT_BANK_CODE = '12000001';
const ymd = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
const dateOnly = (d: any) => (d ? (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10)) : '');

function arRow(r: any) {
  return {
    id: String(r.id), invoice_no: r.invoice_no, tenant: r.tenant || '', property: r.property || '', unit: r.unit || '',
    date: dateOnly(r.invoice_date), due_date: dateOnly(r.due_date), stream: r.stream || '', account_code: r.account_code,
    amount: Number(r.amount) || 0, status: r.status, customerId: r.customer_id || undefined, billingPeriod: r.billing_period || undefined,
    leaseId: r.lease_id || undefined, notes: r.notes || undefined, paidAmount: Number(r.paid_amount) || 0,
  };
}
function apRow(r: any) {
  let lines: any[] | undefined;
  try { lines = r.lines_json ? JSON.parse(r.lines_json) : undefined; } catch { lines = undefined; }
  const settled = apSettlement({ total: r.amount, status: r.status, paidAmount: r.paid_amount, receiptsPaid: r.receipts_paid });
  return {
    id: String(r.id), invoice_no: r.invoice_no, vendor: r.vendor || '', date: dateOnly(r.invoice_date), voucher_date: dateOnly(r.voucher_date) || undefined,
    due_date: dateOnly(r.due_date), account: r.account || '', account_code: r.account_code, stream: r.stream || undefined,
    amount: Number(r.amount) || 0, status: settled.status, paid_amount: settled.paid, property: r.property || undefined, lines,
    voucher_number: r.voucher_number || undefined, payment_voucher_number: r.last_payment_voucher || r.payment_voucher_number || undefined,
  };
}

router.get('/ar-invoices', async (req: Request, res: Response) => {
  try {
    const role = (req as any).user?.role as string | undefined;
    if (!dbAllowed(role, 'fin_vouchers', 'read')) return res.status(403).json({ error: 'Not authorized to view receivable invoices' });
    const rows = await prisma.$queryRaw<any[]>`SELECT * FROM fin_ar_invoices ORDER BY invoice_date DESC, created_at DESC LIMIT 5001`;
    const truncated = rows.length > 5000;
    const sliced = truncated ? rows.slice(0, 5000) : rows;
    res.json({ data: sliced.map(arRow), truncated, limit: 5000 });
  } catch (e: any) { console.error('[ar-invoices]', e?.message); res.status(500).json({ error: 'Failed to load receivable invoices' }); }
});

// The comment printed on a receivable invoice (kept in its notes column).
router.get('/ar-invoices/:invoiceNo/comment', async (req: Request, res: Response) => {
  try {
    if (!readGuard(req, res, 'receivable invoices')) return;
    const rows = await prisma.$queryRaw<any[]>`SELECT notes FROM fin_ar_invoices WHERE invoice_no = ${String(req.params.invoiceNo)} LIMIT 1`;
    if (!rows.length) return res.status(404).json({ error: 'Invoice not found' });
    res.json({ data: { comment: rows[0].notes || '' } });
  } catch (e: any) { fail(res, 'ar-invoices:comment', e, 'Failed to load the comment'); }
});

router.post('/ar-invoices/:invoiceNo/comment', async (req: Request, res: Response) => {
  try {
    if (!writeGuard(req, res, 'comment on invoices')) return;
    const user = (req as any).user as { sub?: string; id?: string; role?: string } | undefined;
    const invoiceNo = String(req.params.invoiceNo);
    const comment = String(req.body?.comment || '').trim();
    if (comment.length > 1000) return res.status(400).json({ error: 'The comment can be at most 1000 characters' });
    const n = await prisma.$executeRaw`UPDATE fin_ar_invoices SET notes = ${comment || null} WHERE invoice_no = ${invoiceNo}`;
    if (!n) return res.status(404).json({ error: 'Invoice not found' });
    await prisma.security_audit_logs.create({
      data: {
        event_type: 'data_mutation', severity: 'info', user_id: user?.sub ?? user?.id ?? null, user_role: user?.role ?? null,
        action: 'SET_INVOICE_COMMENT', resource: `fin_ar_invoices:${invoiceNo}`, details: JSON.stringify({ invoice_no: invoiceNo, comment }),
      },
    });
    res.json({ data: { invoice_no: invoiceNo, comment } });
  } catch (e: any) { fail(res, 'ar-invoices:comment', e, 'Failed to save the comment'); }
});

// The comment printed on a receipt. A receipt that is a stored voucher keeps it on the voucher. Cheque, deposit and
// guarantee rows are built from their registers and have no voucher, so theirs is kept in fin_receipt_comments.
// "keys" are the identifiers of the row; the last one is the key used when no voucher matches.
async function findReceiptTarget(db: any, keys: string[]) {
  for (const key of keys) {
    const v = await findEntryVoucher(db, key);
    if (v) return { voucher: v, key: String(v.voucher_number) };
  }
  return { voucher: null, key: keys[keys.length - 1] };
}
const receiptKeys = (input: unknown) =>
  (Array.isArray(input) ? input : [input]).map((k) => String(k ?? '').trim()).filter((k) => k && k.length <= 191).slice(0, 5);

router.get('/receipt-comment', async (req: Request, res: Response) => {
  try {
    if (!readGuard(req, res, 'receipts')) return;
    const keys = receiptKeys(req.query.key);
    if (!keys.length) return res.status(400).json({ error: 'A receipt key is required' });
    const t = await findReceiptTarget(prisma, keys);
    const comment = t.voucher
      ? t.voucher.voucher_comment
      : (await prisma.$queryRaw<any[]>`SELECT comment FROM fin_receipt_comments WHERE receipt_key = ${t.key} LIMIT 1`)[0]?.comment;
    res.json({ data: { comment: comment || '' } });
  } catch (e: any) { fail(res, 'receipt-comment', e, 'Failed to load the comment'); }
});

router.post('/receipt-comment', async (req: Request, res: Response) => {
  try {
    if (!writeGuard(req, res, 'comment on receipts')) return;
    const user = (req as any).user as { sub?: string; id?: string; role?: string } | undefined;
    const userId = user?.sub ?? user?.id ?? null;
    const keys = receiptKeys(req.body?.keys);
    const comment = String(req.body?.comment || '').trim();
    if (!keys.length) return res.status(400).json({ error: 'A receipt key is required' });
    if (comment.length > 1000) return res.status(400).json({ error: 'The comment can be at most 1000 characters' });
    const t = await findReceiptTarget(prisma, keys);
    if (t.voucher) {
      await prisma.$executeRaw`UPDATE fin_vouchers SET voucher_comment = ${comment || null} WHERE id = ${t.voucher.id}`;
    } else if (comment) {
      await prisma.$executeRaw`INSERT INTO fin_receipt_comments (receipt_key, comment, updated_by) VALUES (${t.key}, ${comment}, ${userId})
        ON DUPLICATE KEY UPDATE comment = ${comment}, updated_by = ${userId}, updated_at = CURRENT_TIMESTAMP(6)`;
    } else {
      await prisma.$executeRaw`DELETE FROM fin_receipt_comments WHERE receipt_key = ${t.key}`;
    }
    await prisma.security_audit_logs.create({
      data: {
        event_type: 'data_mutation', severity: 'info', user_id: userId, user_role: user?.role ?? null,
        action: 'SET_RECEIPT_COMMENT', resource: `${t.voucher ? 'fin_vouchers' : 'fin_receipt_comments'}:${t.key}`,
        details: JSON.stringify({ key: t.key, comment }),
      },
    });
    res.json({ data: { comment } });
  } catch (e: any) { fail(res, 'receipt-comment', e, 'Failed to save the comment'); }
});

// Create one or more AR invoices. A unit already invoiced for the billing period is skipped (reported back).
async function resolveInvoiceDims(tx: any, inv: any): Promise<{ lease_id: string | null; property_id: string | null; unit_id: string | null; customer_id: string | null }> {
  const none = { lease_id: null, property_id: null, unit_id: null, customer_id: null };
  const leaseRef = String(inv.leaseId || inv.lease_id || '').trim();
  if (leaseRef) {
    const rows = await tx.$queryRaw<any[]>`SELECT id, property_id, unit_id, customer_id FROM leases WHERE id = ${leaseRef} OR lease_number = ${leaseRef} LIMIT 1`;
    if (rows.length) return { lease_id: rows[0].id, property_id: rows[0].property_id, unit_id: rows[0].unit_id, customer_id: rows[0].customer_id };
  }
  const unitName = String(inv.unit || '').trim();
  const propName = String(inv.property || '').trim();
  if (unitName && propName) {
    const rows = await tx.$queryRaw<any[]>`
      SELECT u.id, u.property_id FROM units u JOIN properties p ON p.id = u.property_id
       WHERE (u.unit_ref = ${unitName} OR u.unit_code = ${unitName} OR u.unit_name = ${unitName})
         AND (p.title = ${propName} OR p.property_code = ${propName}) LIMIT 2`;
    if (rows.length === 1) {
      const lease = await tx.$queryRaw<any[]>`SELECT id, customer_id FROM leases WHERE unit_id = ${rows[0].id} AND UPPER(lease_status) IN ('ACTIVE','PENDING') ORDER BY created_at DESC LIMIT 1`;
      return { lease_id: lease[0]?.id ?? null, property_id: rows[0].property_id, unit_id: rows[0].id, customer_id: lease[0]?.customer_id ?? null };
    }
  }
  return none;
}

router.post('/ar-invoices', async (req: Request, res: Response) => {
  try {
    const role = (req as any).user?.role as string | undefined;
    if (!dbAllowed(role, 'fin_vouchers', 'write')) return res.status(403).json({ error: 'Not authorized to create invoices' });
    const list: any[] = Array.isArray(req.body?.invoices) ? req.body.invoices : [];
    if (!list.length) return res.status(400).json({ error: 'No invoices supplied' });
    const created: any[] = []; const skipped: any[] = [];
    for (const inv of list) {
      const date = ymd(inv.date); const amount = money2(inv.amount);
      const invoiceNoReq = String(inv.invoice_no || '').trim();
      if (!invoiceNoReq || !date || amount <= 0 || !inv.account_code) return res.status(400).json({ error: 'Each invoice needs invoice_no, date, account_code and an amount above zero' });
      const period = String(inv.billingPeriod || inv.billing_period || date).slice(0, 7);
      const unit = String(inv.unit || '').trim();
      // The screens can send the heading account (41100). Rent posts to 41100001, or reports show it on its own line.
      const incomeCode = ROLLUP_TARGET[String(inv.account_code).trim()] ?? String(inv.account_code).trim();
      const outcome = await txn(async (tx) => {
        // An invoice belongs to one property + unit + customer + month. Unit names (Flat01...) repeat across
        // properties, so a duplicate needs the same property and the same customer as well.
        const propLower = String(inv.property || '').trim().toLowerCase();
        const custId = String(inv.customerId || inv.customer_id || '').trim();
        const tenantLower = String(inv.tenant || '').trim().toLowerCase();
        if (unit) {
          const same = await tx.$queryRaw<any[]>`SELECT invoice_no, customer_id, tenant FROM fin_ar_invoices WHERE LOWER(unit) = ${unit.toLowerCase()} AND LOWER(COALESCE(property, '')) = ${propLower} AND billing_period = ${period} FOR UPDATE`;
          const dup = same.find((r) => {
            if (custId && r.customer_id) return String(r.customer_id) === custId;
            const t = String(r.tenant || '').trim().toLowerCase();
            return !tenantLower || !t || t === tenantLower;
          });
          if (dup) return { skipReason: `Unit ${unit} (${inv.property || 'no property'}) is already invoiced (${dup.invoice_no}) for ${period}` };
        }
        // The number is unique across the books. If another property/unit already holds it, issue the next free one
        // instead of dropping this invoice.
        let invoiceNo = invoiceNoReq;
        for (let n = 2; n < 50; n++) {
          const exists = await tx.$queryRaw<any[]>`SELECT id FROM fin_ar_invoices WHERE invoice_no = ${invoiceNo} LIMIT 1 FOR UPDATE`;
          if (!exists.length) break;
          invoiceNo = `${invoiceNoReq}-${n}`;
        }
        // The invoice's dimensions come from the lease (or, failing that, the property and unit names), so the
        // revenue line belongs to a property, a unit and a tenant. Without them it showed in the company P&L but
        // in no property's P&L, and the property report kept calling the rent "unbilled".
        const dims = await resolveInvoiceDims(tx, inv);
        const posted = await postManualVoucher({
          voucher_date: date, voucher_type: 'Journal', reference_no: invoiceNo,
          idempotency_key: `AR_CREATE|${invoiceNo}`,
          description: `Rent invoice ${invoiceNo} — ${inv.tenant || ''} ${unit ? '(' + unit + ')' : ''}`.trim(),
          lines: [
            { account_code: AR_CONTROL_CODE, debit: amount, credit: 0 },
            { account_code: incomeCode, debit: 0, credit: amount },
          ],
          customer_id: dims.customer_id ?? (inv.customerId || inv.customer_id || null),
          property_id: dims.property_id, unit_id: dims.unit_id, lease_id: dims.lease_id,
          source_type: 'RENT_INVOICE', source_id: dims.lease_id,
          created_by: (req as any).user?.id ?? null,
        }, tx);
        const voucherNumber = posted?.[0]?.voucher_number ?? invoiceNo;
        await tx.$executeRaw`INSERT INTO fin_ar_invoices
          (id, invoice_no, tenant, property, unit, customer_id, lease_id, invoice_date, due_date, stream, account_code, amount, status, billing_period, notes, voucher_number)
          VALUES (${randomUUID()}, ${invoiceNo}, ${inv.tenant || null}, ${inv.property || null}, ${unit || null}, ${inv.customerId || inv.customer_id || null},
                  ${dims.lease_id || inv.leaseId || inv.lease_id || null}, ${date}, ${ymd(inv.due_date)}, ${inv.stream || null}, ${incomeCode}, ${amount}, 'Pending', ${period}, ${inv.notes || null}, ${voucherNumber})`;
        // Month-end matching: cheques are posted to the tenant's receivable when they are received, before this
        // invoice exists, so the tenant may already be in credit. Where that credit covers the invoice, settle it
        // now (fully or in part) instead of leaving it Pending next to a ledger balance of zero.
        const matchCustomer = dims.customer_id ?? (inv.customerId || inv.customer_id || null);
        if (matchCustomer) {
          const bal = await tx.$queryRaw<any[]>`SELECT COALESCE(SUM(l.debit_amount - l.credit_amount), 0) AS net
            FROM fin_voucher_lines l JOIN fin_vouchers v ON v.id = l.voucher_id
            WHERE l.customer_id = ${matchCustomer} AND l.account_code LIKE '12413%' AND v.status = 'Posted'`;
          const netAfter = money2(Number(bal[0]?.net) || 0); // includes this invoice's debit
          const covered = netAfter <= 0.005 ? amount : money2(amount - netAfter);
          if (covered > 0.005) {
            const status = covered >= amount - 0.005 ? 'Paid' : 'Partial';
            await tx.$executeRaw`UPDATE fin_ar_invoices SET status = ${status}, paid_amount = ${Math.min(covered, amount)} WHERE invoice_no = ${invoiceNo}`;
          }
        }
        return { createdNo: invoiceNo };
      });
      if ('skipReason' in outcome) skipped.push({ invoice_no: invoiceNoReq, reason: outcome.skipReason });
      else created.push(outcome.createdNo);
    }
    res.status(201).json({ created, skipped });
  } catch (e: any) {
    if (e?.status) return res.status(e.status).json({ error: e.message });
    console.error('[ar-invoices:create]', e?.message); res.status(500).json({ error: 'Failed to create the invoice' });
  }
});

// Collect an AR invoice (supports partial collection): post the receipt (Dr bank, Cr tenant receivable) and update paid_amount/status atomically.
router.post('/ar-invoices/:invoiceNo/collect', async (req: Request, res: Response) => {
  try {
    const role = (req as any).user?.role as string | undefined;
    if (!dbAllowed(role, 'fin_vouchers', 'write')) return res.status(403).json({ error: 'Not authorized to collect invoices' });
    const invoiceNo = String(req.params.invoiceNo);
    const date = ymd(req.body?.date) || new Date().toISOString().slice(0, 10);
    const bank = String(req.body?.bank_gl || DEFAULT_BANK_CODE);

    const result = await txn(async (tx) => {
      const rows = await tx.$queryRaw<any[]>`SELECT * FROM fin_ar_invoices WHERE invoice_no = ${invoiceNo} LIMIT 1 FOR UPDATE`;
      if (!rows.length) { const err: any = new Error('Invoice not found'); err.status = 404; throw err; }
      const inv = rows[0];
      if (inv.status === 'Paid') { const err: any = new Error('Invoice is already paid'); err.status = 409; throw err; }
      const totalAmount = money2(inv.amount);
      const currentPaid = money2(inv.paid_amount || 0);
      const remaining = money2(totalAmount - currentPaid);
      const amount = req.body?.amount !== undefined ? money2(req.body.amount) : remaining;
      if (amount <= 0) { const err: any = new Error('Collection amount must be above zero'); err.status = 400; throw err; }
      if (amount > remaining + 0.005) { const err: any = new Error(`Collection amount (${amount}) exceeds remaining balance (${remaining})`); err.status = 400; throw err; }
      const newPaid = money2(currentPaid + amount);
      const newStatus = newPaid >= totalAmount - 0.005 ? 'Paid' : 'Partial';
      const posted = await postManualVoucher({
        voucher_date: date, voucher_type: 'Receipt', reference_no: `RCV-${invoiceNo}`,
        idempotency_key: `AR_COLLECT|${invoiceNo}|${newPaid}`,
        description: `${inv.tenant || ''} — Receipt for Rent Invoice ${invoiceNo} ${inv.unit ? '(' + inv.unit + ')' : ''}`.trim(),
        lines: [{ account_code: bank, debit: amount, credit: 0 }, { account_code: AR_CONTROL_CODE, debit: 0, credit: amount }],
        customer_id: inv.customer_id, created_by: (req as any).user?.id ?? null,
      }, tx);
      await tx.$executeRaw`UPDATE fin_ar_invoices SET status = ${newStatus}, paid_amount = ${newPaid}, receipt_voucher_number = ${posted?.[0]?.voucher_number ?? null} WHERE invoice_no = ${invoiceNo}`;
      return { invoice_no: invoiceNo, status: newStatus, paid_amount: newPaid };
    });
    res.json({ data: result });
  } catch (e: any) {
    if (e?.status) return res.status(e.status).json({ error: e.message });
    console.error('[ar-invoices:collect]', e?.message); res.status(500).json({ error: 'Failed to collect the invoice' });
  }
});

router.get('/ap-invoices', async (req: Request, res: Response) => {
  try {
    const role = (req as any).user?.role as string | undefined;
    if (!dbAllowed(role, 'fin_vouchers', 'read')) return res.status(403).json({ error: 'Not authorized to view payable invoices' });
    // Paid so far also counts the supplier payments recorded against the invoice whose voucher is still in the ledger.
    const rows = await prisma.$queryRaw<any[]>`
      SELECT a.*, pay.receipts_paid, pay.last_payment_voucher
        FROM fin_ap_invoices a
        LEFT JOIN (SELECT r.tenant_id, r.invoice_number, LOWER(TRIM(r.vendor_name)) AS vendor_key,
                          SUM(r.amount_paid) AS receipts_paid, MAX(r.voucher_number) AS last_payment_voucher
                     FROM fin_payment_receipts r
                    WHERE EXISTS (SELECT 1 FROM fin_vouchers v WHERE v.voucher_number = r.voucher_number AND LOWER(v.status) = 'posted')
                    GROUP BY r.tenant_id, r.invoice_number, LOWER(TRIM(r.vendor_name))) pay
          ON pay.tenant_id = a.tenant_id AND pay.invoice_number = a.invoice_no AND pay.vendor_key = LOWER(TRIM(a.vendor))
       ORDER BY a.invoice_date DESC, a.created_at DESC LIMIT 5001`;
    const truncated = rows.length > 5000;
    const sliced = truncated ? rows.slice(0, 5000) : rows;
    res.json({ data: sliced.map(apRow), truncated, limit: 5000 });
  } catch (e: any) { console.error('[ap-invoices]', e?.message); res.status(500).json({ error: 'Failed to load payable invoices' }); }
});

// Create an AP invoice: Dr expense (one line, or each invoice line), Cr trade payables.
const createApInvoice = async (req: Request, res: Response) => {
  try {
    const role = (req as any).user?.role as string | undefined;
    if (!dbAllowed(role, 'fin_vouchers', 'write')) return res.status(403).json({ error: 'Not authorized to create invoices' });
    const b = req.body || {};
    const invoiceNo = String(b.invoice_no || '').trim();
    const date = ymd(b.voucher_date) || ymd(b.date);
    const amount = money2(b.amount);
    if (!invoiceNo || !date || amount <= 0) return res.status(400).json({ error: 'invoice_no, a date and an amount above zero are required' });
    const lines: any[] = Array.isArray(b.lines) && b.lines.length ? b.lines : [{ account_code: b.account_code, amount }];
    const debitLines = lines.filter((l) => l.account_code && Number(l.amount) > 0).map((l) => ({ account_code: String(l.account_code), debit: money2(l.amount), credit: 0, description: l.description || null,
      // The property picked on the line (a name or id). "Head Office" / "Corporate" resolve to no property, so the
      // expense lands under Corporate Office / Head Office in the property P&L instead of an arbitrary building.
      property_id: (l.property_id ?? l.property ?? b.property_id ?? null) ? String(l.property_id ?? l.property ?? b.property_id) : null,
      // Optional cost center (e.g. a company vehicle) per expense line, or one for the whole invoice.
      cost_center_id: (l.cost_center_id ?? b.cost_center_id) ? String(l.cost_center_id ?? b.cost_center_id) : null }));
    const total = money2(debitLines.reduce((a, l) => a + l.debit, 0));
    if (!debitLines.length) return res.status(400).json({ error: 'The invoice needs at least one expense line with an account and amount' });

    const voucherNumber = await txn(async (tx) => {
      const exists = await tx.$queryRaw<any[]>`SELECT id FROM fin_ap_invoices WHERE invoice_no = ${invoiceNo} LIMIT 1 FOR UPDATE`;
      if (exists.length) { const err: any = new Error(`Invoice ${invoiceNo} already exists`); err.status = 409; throw err; }
      // Credit the supplier's own ledger (21000xxx), so the supplier balance and its payments (which debit that
      // ledger) agree. Without a supplier name it falls back to the control account.
      const apLedger = String(b.vendor || '').trim() ? await ensureVendorLedgerTx(tx, { vendorName: String(b.vendor).trim() }) : null;
      const posted = await postManualVoucher({
        voucher_date: date, voucher_type: 'Journal',
        // The supplier's own invoice number is not a voucher number: suppliers reuse numbers and it hid the document number.
        number_series: 'PIV', source_type: 'AP_INVOICE',
        idempotency_key: `AP_CREATE|${invoiceNo}`,
        description: `Invoice ${invoiceNo} from ${b.vendor || ''}`.trim(),
        lines: [...debitLines, { account_code: apLedger?.code || AP_CONTROL_CODE, debit: 0, credit: total }],
        created_by: (req as any).user?.id ?? null,
      }, tx);
      await tx.$executeRaw`INSERT INTO fin_ap_invoices
        (id, invoice_no, vendor, property, invoice_date, voucher_date, due_date, account, account_code, stream, amount, status, lines_json, voucher_number)
        VALUES (${randomUUID()}, ${invoiceNo}, ${b.vendor || null}, ${fitNameList(b.property)}, ${ymd(b.date) || date}, ${ymd(b.voucher_date)}, ${ymd(b.due_date)},
                ${b.account || null}, ${String(b.account_code || debitLines[0].account_code)}, ${b.stream || null}, ${total}, 'Unpaid',
                ${Array.isArray(b.lines) && b.lines.length ? JSON.stringify(b.lines) : null}, ${posted?.[0]?.voucher_number ?? invoiceNo})`;
      // A new payable invoice starts as a DRAFT: it is in the ledger, and stays editable until it is posted (locked).
      if (posted?.[0]?.voucher_number) {
        await tx.$executeRaw`UPDATE fin_vouchers SET entry_state = 'DRAFT' WHERE voucher_number = ${posted[0].voucher_number}`;
        const comment = String(b.comment || '').trim().slice(0, 1000);
        if (comment) await tx.$executeRaw`UPDATE fin_vouchers SET voucher_comment = ${comment} WHERE voucher_number = ${posted[0].voucher_number}`;
      }
      return posted?.[0]?.voucher_number ?? null;
    });
    res.status(201).json({ data: { invoice_no: invoiceNo, voucher_number: voucherNumber } });
  } catch (e: any) {
    if (e?.status) return res.status(e.status).json({ error: e.message });
    console.error('[ap-invoices:create]', e?.message); res.status(500).json({ error: 'Failed to create the invoice' });
  }
};
router.post('/ap-invoices', heldRoute('SUPPLIER_INVOICE', 'invoice', createApInvoice,
  (b, date) => { b.voucher_date = date; },
  async (req) => {
    const b = req.body || {}, number = String(b.invoice_no || '').trim();
    return { docNumber: number, party: String(b.vendor || '').trim() || 'No supplier', uniqueKey: number, description: b.property ? `Property: ${b.property}` : undefined,
      date: ymd(b.voucher_date) || ymd(b.date) || new Date().toISOString().slice(0, 10) };
  }));

// Pay an AP invoice (supports partial payment): Dr trade payables, Cr bank.
const payApInvoice = async (req: Request, res: Response) => {
  try {
    const role = (req as any).user?.role as string | undefined;
    if (!dbAllowed(role, 'fin_vouchers', 'write')) return res.status(403).json({ error: 'Not authorized to pay invoices' });
    const invoiceNo = String(req.params.invoiceNo);
    const date = ymd(req.body?.date) || new Date().toISOString().slice(0, 10);
    const bank = String(req.body?.bank_gl || DEFAULT_BANK_CODE);

    const result = await txn(async (tx) => {
      const rows = await tx.$queryRaw<any[]>`SELECT * FROM fin_ap_invoices WHERE invoice_no = ${invoiceNo} LIMIT 1 FOR UPDATE`;
      if (!rows.length) { const err: any = new Error('Invoice not found'); err.status = 404; throw err; }
      const inv = rows[0];
      if (inv.status === 'Paid') { const err: any = new Error('Invoice is already paid'); err.status = 409; throw err; }
      const totalAmount = money2(inv.amount);
      const currentPaid = money2(inv.paid_amount || 0);
      const remaining = money2(totalAmount - currentPaid);
      const amount = req.body?.amount !== undefined ? money2(req.body.amount) : remaining;
      if (amount <= 0) { const err: any = new Error('Payment amount must be above zero'); err.status = 400; throw err; }
      if (amount > remaining + 0.005) { const err: any = new Error(`Payment amount (${amount}) exceeds remaining balance (${remaining})`); err.status = 400; throw err; }
      const newPaid = money2(currentPaid + amount);
      const newStatus = newPaid >= totalAmount - 0.005 ? 'Paid' : 'Partial';
      // Debit the ledger this invoice was credited to (the supplier's own), so it leaves the supplier's balance.
      const credited = await tx.$queryRaw<any[]>`
        SELECT l.account_code FROM fin_voucher_lines l JOIN fin_vouchers v ON v.id = l.voucher_id
         WHERE v.voucher_number = ${inv.voucher_number} AND l.credit_amount > 0 AND l.account_code LIKE '21000%' LIMIT 1`;
      const payableCode = credited[0]?.account_code ? String(credited[0].account_code)
        : String(inv.vendor || '').trim() ? (await ensureVendorLedgerTx(tx, { vendorName: String(inv.vendor).trim() })).code : AP_CONTROL_CODE;
      const posted = await postManualVoucher({
        voucher_date: date, voucher_type: 'Payment',
        idempotency_key: `AP_PAY|${invoiceNo}|${newPaid}`,
        description: `${inv.vendor || ''} — Settlement for Invoice ${invoiceNo}`.trim(),
        lines: [{ account_code: payableCode, debit: amount, credit: 0 }, { account_code: bank, debit: 0, credit: amount }],
        created_by: (req as any).user?.id ?? null,
      }, tx);
      await tx.$executeRaw`UPDATE fin_ap_invoices SET status = ${newStatus}, paid_amount = ${newPaid}, payment_voucher_number = ${posted?.[0]?.voucher_number ?? null} WHERE invoice_no = ${invoiceNo}`;
      return { invoice_no: invoiceNo, status: newStatus, paid_amount: newPaid };
    });
    res.json({ data: result });
  } catch (e: any) {
    if (e?.status) return res.status(e.status).json({ error: e.message });
    console.error('[ap-invoices:pay]', e?.message); res.status(500).json({ error: 'Failed to pay the invoice' });
  }
};
router.post('/ap-invoices/:invoiceNo/pay', heldRoute('SUPPLIER_PAYMENT', 'invoice-pay', payApInvoice,
  (b, date) => { b.date = date; },
  async (req) => {
    const number = String(req.params.invoiceNo);
    const inv = await prisma.fin_ap_invoices.findFirst({ where: { invoice_no: number }, select: { vendor: true } });
    return { docNumber: `Payment of ${number}`, party: inv?.vendor || 'No supplier', description: `Invoice ${number}`, date: ymd(req.body?.date) || new Date().toISOString().slice(0, 10) };
  }));

// ── Legal cases, payroll runs, bank clearances, reconciliations and statements ───────────────────────
const LEGAL_RECEIVABLE_CODE = '12411001';
const PAYROLL_DEFAULT_EXPENSE_CODE = '51101001';
const readGuard = (req: Request, res: Response, what: string) => {
  const role = (req as any).user?.role as string | undefined;
  if (!dbAllowed(role, 'fin_vouchers', 'read')) { res.status(403).json({ error: `Not authorized to view ${what}` }); return false; }
  return true;
};
const writeGuard = (req: Request, res: Response, what: string) => {
  const role = (req as any).user?.role as string | undefined;
  if (!dbAllowed(role, 'fin_vouchers', 'write')) { res.status(403).json({ error: `Not authorized to ${what}` }); return false; }
  return true;
};
const fail = (res: Response, tag: string, e: any, msg: string) => {
  if (e?.status) return res.status(e.status).json({ error: e.message });
  console.error(`[${tag}]`, e?.message); return res.status(500).json({ error: msg });
};

router.get('/legal-cases', async (req: Request, res: Response) => {
  try {
    if (!readGuard(req, res, 'legal cases')) return;
    const rows = await prisma.$queryRaw<any[]>`SELECT * FROM fin_legal_cases ORDER BY escalation_date DESC, created_at DESC`;
    res.json({ data: rows.map((r) => ({ id: String(r.id), legal_case_id: r.legal_case_id, tenant_name: r.tenant_name || '', property_name: r.property_name || '', unit_ref: r.unit_ref || '',
      original_amount: Number(r.original_amount) || 0, outstanding_balance: Number(r.outstanding_balance) || 0, escalation_date: dateOnly(r.escalation_date), reason: r.reason || '', status: r.status })) });
  } catch (e: any) { fail(res, 'legal-cases', e, 'Failed to load legal cases'); }
});

// Escalate to legal: reclassify the amount from tenant receivables to legal receivables.
router.post('/legal-cases', async (req: Request, res: Response) => {
  try {
    if (!writeGuard(req, res, 'escalate cases')) return;
    const b = req.body || {};
    const caseId = String(b.legal_case_id || '').trim(); const amount = money2(b.original_amount); const date = ymd(b.escalation_date);
    if (!caseId || amount <= 0 || !date) return res.status(400).json({ error: 'legal_case_id, escalation_date and an amount above zero are required' });
    await txn(async (tx) => {
      const dup = await tx.$queryRaw<any[]>`SELECT id FROM fin_legal_cases WHERE legal_case_id = ${caseId} LIMIT 1 FOR UPDATE`;
      if (dup.length) { const err: any = new Error(`Legal case ${caseId} already exists`); err.status = 409; throw err; }
      const posted = await postManualVoucher({
        voucher_date: date, voucher_type: 'Journal', reference_no: `LGL-${caseId}`,
        idempotency_key: `LEGAL_ESCALATE|${caseId}`,
        description: `Legal escalation — ${b.tenant_name || ''} (${b.unit_ref || ''}) [${caseId}]`,
        lines: [{ account_code: LEGAL_RECEIVABLE_CODE, debit: amount, credit: 0 }, { account_code: AR_CONTROL_CODE, debit: 0, credit: amount }],
        created_by: (req as any).user?.id ?? null,
      }, tx);
      await tx.$executeRaw`INSERT INTO fin_legal_cases (id, legal_case_id, tenant_name, property_name, unit_ref, original_amount, outstanding_balance, escalation_date, reason, status, voucher_number)
        VALUES (${randomUUID()}, ${caseId}, ${b.tenant_name || null}, ${b.property_name || null}, ${b.unit_ref || null}, ${amount}, ${money2(b.outstanding_balance ?? amount)}, ${date}, ${b.reason || null}, ${b.status || 'Legal Notice Sent'}, ${posted?.[0]?.voucher_number ?? null})`;
    });
    res.status(201).json({ data: { legal_case_id: caseId } });
  } catch (e: any) { fail(res, 'legal-cases:create', e, 'Failed to escalate the case'); }
});

// Record a recovery: receipt into cash / bank / PDC in hand against legal receivables, then reduce the case balance.
router.post('/legal-cases/:caseId/recover', async (req: Request, res: Response) => {
  try {
    if (!writeGuard(req, res, 'record recoveries')) return;
    const caseId = String(req.params.caseId);
    const b = req.body || {};
    const amount = money2(b.amount);
    if (amount <= 0) return res.status(400).json({ error: 'amount must be above zero' });
    const method = String(b.payment_method || 'Bank Transfer').toLowerCase();
    const debitCode = method.includes('cash') ? CASH_IN_HAND_CODE : method.includes('pdc') ? '12900001' : String(b.bank_gl || DEFAULT_BANK_CODE);
    const date = ymd(b.date) || new Date().toISOString().slice(0, 10);

    const result = await txn(async (tx) => {
      const rows = await tx.$queryRaw<any[]>`SELECT * FROM fin_legal_cases WHERE legal_case_id = ${caseId} OR id = ${caseId} LIMIT 1 FOR UPDATE`;
      if (!rows.length) { const err: any = new Error('Legal case not found'); err.status = 404; throw err; }
      const c = rows[0];
      if (amount > Number(c.outstanding_balance) + 0.001) {
        const err: any = new Error(`Recovery exceeds the outstanding balance of ${Number(c.outstanding_balance)}`);
        err.status = 400; throw err;
      }
      const newBal = Math.max(0, money2(Number(c.outstanding_balance) - amount));
      await postManualVoucher({
        voucher_date: date, voucher_type: 'Receipt', reference_no: b.reference ? `REC-${b.reference}` : undefined,
        idempotency_key: `LEGAL_RECOVER|${c.legal_case_id}|${newBal}`,
        description: `Legal Settlement Recovery — ${c.tenant_name || ''} (${c.unit_ref || ''}) [${c.legal_case_id}]${b.narration ? ' ' + b.narration : ''}`,
        lines: [{ account_code: debitCode, debit: amount, credit: 0 }, { account_code: LEGAL_RECEIVABLE_CODE, debit: 0, credit: amount }],
        created_by: (req as any).user?.id ?? null,
      }, tx);
      await tx.$executeRaw`UPDATE fin_legal_cases SET outstanding_balance = ${newBal}, status = ${newBal <= 0 ? 'Fully Recovered' : 'Partially Recovered'} WHERE id = ${c.id}`;
      return { legal_case_id: c.legal_case_id, outstanding_balance: newBal };
    });
    res.json({ data: result });
  } catch (e: any) { fail(res, 'legal-cases:recover', e, 'Failed to record the recovery'); }
});

router.get('/payroll-runs', async (req: Request, res: Response) => {
  try {
    if (!readGuard(req, res, 'payroll runs')) return;
    const rows = await prisma.$queryRaw<any[]>`SELECT * FROM fin_payroll_runs ORDER BY created_at DESC`;
    res.json({ data: rows.map((r) => ({ id: String(r.id), payroll_run_id: r.payroll_run_id, period: r.period || '', department: r.department || '', account_code: r.account_code || '',
      basic_salary: Number(r.basic_salary) || 0, allowances: Number(r.allowances) || 0, overtime: Number(r.overtime) || 0, deductions: Number(r.deductions) || 0,
      total_amount: Number(r.total_amount) || 0, bank_account: r.bank_account || '', status: r.status, error_details: r.error_details || undefined })) });
  } catch (e: any) { fail(res, 'payroll-runs', e, 'Failed to load payroll runs'); }
});

// Post a payroll run: Dr staff cost, Cr bank.
router.post('/payroll-runs', async (req: Request, res: Response) => {
  try {
    if (!writeGuard(req, res, 'post payroll')) return;
    const b = req.body || {};
    const runId = String(b.payroll_run_id || '').trim();
    const basic = money2(b.basic_salary);
    const allowances = money2(b.allowances);
    const overtime = money2(b.overtime);
    const deductions = money2(b.deductions);
    const hasComponents = basic > 0 || allowances > 0 || overtime > 0 || deductions > 0;
    const total = hasComponents ? money2(basic + allowances + overtime - deductions) : money2(b.total_amount);
    if (!runId || total <= 0) return res.status(400).json({ error: 'payroll_run_id and a positive net total are required' });
    const date = ymd(b.date) || new Date().toISOString().slice(0, 10);
    await assertModulePeriodOpen('HR', date);

    await txn(async (tx) => {
      const dup = await tx.$queryRaw<any[]>`SELECT id FROM fin_payroll_runs WHERE payroll_run_id = ${runId} LIMIT 1 FOR UPDATE`;
      if (dup.length) { const err: any = new Error(`Payroll run ${runId} is already posted`); err.status = 409; throw err; }
      const known = await tx.$queryRaw<any[]>`SELECT account_code FROM fin_coa_accounts WHERE account_code = ${String(b.account_code || '')} AND is_active = TRUE LIMIT 1`;
      const expense = known.length ? String(b.account_code) : PAYROLL_DEFAULT_EXPENSE_CODE;
      const posted = await postManualVoucher({
        voucher_date: date, voucher_type: 'Payment', reference_no: `PAY-${runId}`,
        idempotency_key: `PAYROLL_RUN|${runId}`,
        description: `Payroll Disbursement for Period ${b.period || ''} - ${b.department || ''}`.trim(),
        lines: [{ account_code: expense, debit: total, credit: 0 }, { account_code: String(b.bank_gl || DEFAULT_BANK_CODE), debit: 0, credit: total }],
        created_by: (req as any).user?.id ?? null,
      }, tx);
      await tx.$executeRaw`INSERT INTO fin_payroll_runs (id, payroll_run_id, period, department, account_code, basic_salary, allowances, overtime, deductions, total_amount, bank_account, status, error_details, voucher_number)
        VALUES (${randomUUID()}, ${runId}, ${b.period || null}, ${b.department || null}, ${expense}, ${basic}, ${allowances}, ${overtime}, ${deductions},
                ${total}, ${b.bank_account || null}, 'Posted', ${`Successfully mapped & posted net QR ${total.toLocaleString()} from ${b.bank_account || 'bank'}`}, ${posted?.[0]?.voucher_number ?? null})`;
    });
    res.status(201).json({ data: { payroll_run_id: runId } });
  } catch (e: any) { fail(res, 'payroll-runs:create', e, 'Failed to post the payroll run'); }
});

router.get('/bank-clearances', async (req: Request, res: Response) => {
  try {
    if (!readGuard(req, res, 'bank clearances')) return;
    const rows = await prisma.$queryRaw<any[]>`SELECT * FROM fin_bank_clearances ORDER BY clearance_date DESC, created_at DESC`;
    res.json({ data: rows.map((r) => ({ id: String(r.id), ref: r.ref, bank: r.bank || '', type: r.type || '', amount: Number(r.amount) || 0, date: dateOnly(r.clearance_date), status: r.status })) });
  } catch (e: any) { fail(res, 'bank-clearances', e, 'Failed to load bank clearances'); }
});
router.post('/bank-clearances', async (req: Request, res: Response) => {
  try {
    if (!writeGuard(req, res, 'record clearances')) return;
    const b = req.body || {}; const date = ymd(b.date);
    if (!b.ref || !date || money2(b.amount) <= 0) return res.status(400).json({ error: 'ref, date and an amount above zero are required' });
    await prisma.$executeRaw`INSERT INTO fin_bank_clearances (id, ref, bank, type, amount, clearance_date, status) VALUES (${randomUUID()}, ${String(b.ref)}, ${b.bank || null}, ${b.type || null}, ${money2(b.amount)}, ${date}, ${b.status || 'Pending Clearance'})`;
    res.status(201).json({ data: { ref: b.ref } });
  } catch (e: any) { fail(res, 'bank-clearances:create', e, 'Failed to record the clearance'); }
});

router.get('/bank-reconciliations', async (req: Request, res: Response) => {
  try {
    if (!readGuard(req, res, 'bank reconciliations')) return;
    const rows = await prisma.$queryRaw<any[]>`SELECT * FROM fin_bank_recon_records ORDER BY statement_date DESC, created_at DESC`;
    res.json({ data: rows.map((r) => ({ id: String(r.id), account_number: r.account_number, statement_date: dateOnly(r.statement_date), book_balance: Number(r.book_balance) || 0,
      statement_balance: Number(r.statement_balance) || 0, difference: Number(r.difference) || 0, status: r.status })) });
  } catch (e: any) { fail(res, 'bank-reconciliations', e, 'Failed to load reconciliations'); }
});
router.post('/bank-reconciliations', async (req: Request, res: Response) => {
  try {
    if (!writeGuard(req, res, 'record reconciliations')) return;
    const b = req.body || {}; const date = ymd(b.statement_date);
    if (!b.account_number || !date) return res.status(400).json({ error: 'account_number and statement_date are required' });
    const book = money2(b.book_balance); const stmt = money2(b.statement_balance);
    // The workbench sends the difference after uncleared items; otherwise it is statement minus book.
    const diff = b.difference !== undefined && b.difference !== null && Number.isFinite(Number(b.difference)) ? money2(Number(b.difference)) : money2(stmt - book);
    await prisma.$executeRaw`INSERT INTO fin_bank_recon_records (id, account_number, statement_date, book_balance, statement_balance, difference, status)
      VALUES (${randomUUID()}, ${String(b.account_number)}, ${date}, ${book}, ${stmt}, ${diff}, ${Math.abs(diff) < 0.01 ? 'Reconciled' : 'Discrepancy'})`;
    res.status(201).json({ data: { difference: diff } });
  } catch (e: any) { fail(res, 'bank-reconciliations:create', e, 'Failed to record the reconciliation'); }
});

router.get('/recon-statements', async (req: Request, res: Response) => {
  try {
    if (!readGuard(req, res, 'reconciliation statements')) return;
    const rows = await prisma.$queryRaw<any[]>`SELECT * FROM fin_recon_statements ORDER BY created_at DESC`;
    res.json({ data: rows.map((r) => ({ id: String(r.id), title: r.title, period: r.period || '', balance: r.balance || '', auditor: r.auditor || '' })) });
  } catch (e: any) { fail(res, 'recon-statements', e, 'Failed to load statements'); }
});
router.post('/recon-statements', async (req: Request, res: Response) => {
  try {
    if (!writeGuard(req, res, 'archive statements')) return;
    const b = req.body || {};
    if (!b.title) return res.status(400).json({ error: 'title is required' });
    await prisma.$executeRaw`INSERT INTO fin_recon_statements (id, title, period, balance, auditor) VALUES (${randomUUID()}, ${String(b.title)}, ${b.period || null}, ${b.balance || null}, ${b.auditor || null})`;
    res.status(201).json({ data: { title: b.title } });
  } catch (e: any) { fail(res, 'recon-statements:create', e, 'Failed to archive the statement'); }
});

// D8: SQL-backed AR/AP Ageing report built from the general ledger.
/**
 * AR ageing built from the tenant-receivable ledger (12413xxx), so it always equals the GL / Trial Balance.
 * Each unit's receipts (cleared PDCs, bank transfers, cash) pay off that unit's oldest invoices first;
 * what is left over is shown as an advance (negative). Receipts posted without a unit are matched by the
 * unit code in brackets at the end of their description, e.g. "... (BO61-42)".
 */
async function computeArAgeingFromGl(asOf: string) {
  const invoices = await prisma.$queryRaw<any[]>`
    SELECT i.id, i.invoice_no, COALESCE(i.tenant, 'Unknown Tenant') AS party, COALESCE(i.property, '') AS property,
           COALESCE(i.unit, '') AS unit, i.invoice_date, COALESCE(i.due_date, i.invoice_date) AS due_date,
           i.amount, i.paid_amount, i.status,
           (SELECT MAX(vl.unit_id) FROM fin_vouchers v JOIN fin_voucher_lines vl ON vl.voucher_id = v.id
             WHERE vl.account_code LIKE '12413%' AND vl.debit_amount > 0 AND LOWER(v.status) = 'posted'
               AND (v.voucher_number = i.voucher_number OR v.reference_no = i.invoice_no)) AS gl_unit_id,
           (SELECT SUM(vl.debit_amount) FROM fin_vouchers v JOIN fin_voucher_lines vl ON vl.voucher_id = v.id
             WHERE vl.account_code LIKE '12413%' AND vl.debit_amount > 0 AND LOWER(v.status) = 'posted'
               AND (v.voucher_number = i.voucher_number OR v.reference_no = i.invoice_no)) AS gl_amount
      FROM fin_ar_invoices i
     WHERE i.invoice_date <= ${asOf}`;
  const lines = await prisma.$queryRaw<any[]>`
    SELECT vl.unit_id, vl.debit_amount AS dr, vl.credit_amount AS cr, v.voucher_number, v.reference_no,
           v.description, v.voucher_date
      FROM fin_voucher_lines vl JOIN fin_vouchers v ON v.id = vl.voucher_id
     WHERE vl.account_code LIKE '12413%' AND LOWER(v.status) = 'posted' AND v.voucher_date <= ${asOf}`;

  const invNos = new Set<string>(invoices.map((i) => String(i.invoice_no)));
  const unitByCode = new Map<string, string>();
  const infoByUnit = new Map<string, { party: string; property: string; unit: string }>();
  for (const i of invoices) {
    if (!i.gl_unit_id) continue;
    if (i.unit) unitByCode.set(String(i.unit).trim().toUpperCase(), String(i.gl_unit_id));
    infoByUnit.set(String(i.gl_unit_id), { party: i.party, property: i.property, unit: i.unit });
  }
  const resolveUnit = (l: any): string => {
    if (l.unit_id) return String(l.unit_id);
    const m = String(l.description || '').match(/\(([^()]+)\)\s*$/);
    const code = m ? m[1].trim().toUpperCase() : '';
    return (code && unitByCode.get(code)) || '__unassigned__';
  };

  type Open = { id: string; invoiceNo: string; party: string; property: string; unit: string; invoiceDate: string; dueDate: string; amount: number; status: string; desc?: string };
  const openByUnit = new Map<string, Open[]>();
  const creditByUnit = new Map<string, number>();
  const push = (u: string, o: Open) => { const a = openByUnit.get(u) || []; a.push(o); openByUnit.set(u, a); };
  const ungl: any[] = [];

  for (const i of invoices) {
    if (!i.gl_unit_id) { ungl.push(i); continue; }
    push(String(i.gl_unit_id), {
      id: String(i.id), invoiceNo: i.invoice_no, party: i.party, property: i.property, unit: i.unit,
      invoiceDate: dateOnly(i.invoice_date), dueDate: dateOnly(i.due_date), amount: money2(i.gl_amount ?? i.amount), status: i.status,
    });
  }
  for (const l of lines) {
    const u = resolveUnit(l);
    const dr = Number(l.dr) || 0, cr = Number(l.cr) || 0;
    if (cr > 0) creditByUnit.set(u, money2((creditByUnit.get(u) || 0) + cr));
    // A debit that is not an invoice (e.g. a dishonoured cheque restored to the tenant) is its own open item.
    const isInvoice = invNos.has(String(l.voucher_number)) || invNos.has(String(l.reference_no));
    if (dr > 0 && !isInvoice) {
      const info = infoByUnit.get(u) || { party: 'Unknown Tenant', property: '', unit: '' };
      push(u, {
        id: `gl-${l.voucher_number}-${u}`, invoiceNo: String(l.voucher_number || l.reference_no || 'Journal'),
        party: info.party, property: info.property, unit: info.unit,
        invoiceDate: dateOnly(l.voucher_date), dueDate: dateOnly(l.voucher_date), amount: money2(dr), status: 'Posted',
        desc: l.description,
      });
    }
  }

  const items: any[] = [];
  const dayDiff = (d: string) => Math.max(0, Math.floor((Date.parse(asOf) - Date.parse(d)) / 86400000) || 0);
  for (const [u, list] of openByUnit) {
    list.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.invoiceDate.localeCompare(b.invoiceDate));
    let credit = creditByUnit.get(u) || 0;
    for (const o of list) {
      const applied = Math.min(credit, o.amount);
      credit = money2(credit - applied);
      const out = money2(o.amount - applied);
      if (out <= 0.005) continue;
      items.push({ ...o, paid: money2(applied), out, days: dayDiff(o.dueDate) });
    }
    creditByUnit.set(u, credit);
  }
  for (const [u, credit] of creditByUnit) {
    if (credit <= 0.005) continue;
    const info = infoByUnit.get(u) || { party: 'Unassigned receipts', property: '', unit: '' };
    items.push({ id: `advance-${u}`, invoiceNo: 'Advance received', party: info.party, property: info.property, unit: info.unit,
      invoiceDate: asOf, dueDate: asOf, amount: 0, paid: credit, out: -credit, days: 0, status: 'Advance' });
  }
  // Invoices never posted to the ledger keep their own paid amount.
  for (const i of ungl) {
    const out = money2(Number(i.amount) - Number(i.paid_amount));
    if (out <= 0.005 || String(i.status).toLowerCase() === 'paid') continue;
    items.push({ id: String(i.id), invoiceNo: i.invoice_no, party: i.party, property: i.property, unit: i.unit,
      invoiceDate: dateOnly(i.invoice_date), dueDate: dateOnly(i.due_date), amount: money2(i.amount), paid: money2(i.paid_amount), out,
      days: dayDiff(dateOnly(i.due_date)), status: i.status });
  }

  const byParty = new Map<string, any>();
  const totals = { current: 0, days1To30: 0, days31To60: 0, days61To90: 0, days90Plus: 0, totalOutstanding: 0 };
  for (const it of items) {
    const days = it.days, out = it.out;
    const bucket = days === 0 ? 'current' : days <= 30 ? '1_30' : days <= 60 ? '31_60' : days <= 90 ? '61_90' : '90_plus';
    const key = `${it.party}||${it.property}`;
    let p = byParty.get(key);
    if (!p) { p = { partyName: it.party, property: it.property, invoiceCount: 0, current: 0, days1To30: 0, days31To60: 0, days61To90: 0, days90Plus: 0, totalOutstanding: 0, items: [] as any[] }; byParty.set(key, p); }
    p.invoiceCount += 1;
    p.totalOutstanding = money2(p.totalOutstanding + out);
    totals.totalOutstanding = money2(totals.totalOutstanding + out);
    const f = bucket === 'current' ? 'current' : bucket === '1_30' ? 'days1To30' : bucket === '31_60' ? 'days31To60' : bucket === '61_90' ? 'days61To90' : 'days90Plus';
    p[f] = money2(p[f] + out); (totals as any)[f] = money2((totals as any)[f] + out);
    p.items.push({ id: it.id, invoiceNo: it.invoiceNo, partyName: it.party, property: it.property, unit: it.unit,
      invoiceDate: it.invoiceDate, dueDate: it.dueDate, daysOverdue: days, bucket, originalAmount: it.amount,
      paidAmount: it.paid, outstandingAmount: out, status: it.status, ...(it.desc ? { description: it.desc } : {}) });
  }
  return { data: Array.from(byParty.values()), totals };
}

/** AP ageing from the supplier ledgers; see lib/ap-ageing. */
async function computeApAgeingFromGl(asOf: string) {
  const [invoices, lines, receipts] = await Promise.all([
    prisma.$queryRaw<any[]>`
      SELECT id, invoice_no, COALESCE(vendor, 'Unknown Vendor') AS vendor, COALESCE(property, '') AS property, voucher_number,
             invoice_date, COALESCE(due_date, invoice_date) AS due_date, amount, paid_amount, status
        FROM fin_ap_invoices WHERE invoice_date <= ${asOf}`,
    prisma.$queryRaw<any[]>`
      SELECT l.account_code, a.account_name, v.voucher_number, v.reference_no, v.voucher_date,
             COALESCE(l.description, v.description) AS description, v.description AS narration,
             l.debit_amount AS dr, l.credit_amount AS cr, p.title AS property
        FROM fin_voucher_lines l JOIN fin_vouchers v ON v.id = l.voucher_id
        LEFT JOIN fin_coa_accounts a ON a.account_code = l.account_code
        LEFT JOIN properties p ON p.id = l.property_id
       WHERE l.account_code LIKE '21000%' AND LOWER(v.status) = 'posted' AND v.voucher_date <= ${asOf}`,
    prisma.$queryRaw<any[]>`SELECT voucher_number, invoice_number, grn_number, amount_paid FROM fin_payment_receipts`,
  ]);
  return buildApAgeingItems(
    lines.map((l) => ({
      accountCode: String(l.account_code), accountName: String(l.account_name || l.account_code), voucherNumber: String(l.voucher_number),
      referenceNo: l.reference_no, date: dateOnly(l.voucher_date), debit: Number(l.dr) || 0, credit: Number(l.cr) || 0,
      description: Number(l.dr) > 0 ? l.narration : l.description, property: l.property || '',
    })),
    invoices.map((i) => ({
      id: String(i.id), invoiceNo: String(i.invoice_no), vendor: String(i.vendor), property: String(i.property), voucherNumber: i.voucher_number,
      invoiceDate: dateOnly(i.invoice_date), dueDate: dateOnly(i.due_date), amount: money2(i.amount), paid: money2(i.paid_amount), status: String(i.status),
    })),
    receipts.map((r) => ({ voucherNumber: String(r.voucher_number), invoiceNumber: String(r.grn_number || r.invoice_number), amount: money2(r.amount_paid) })),
    asOf,
  );
}

router.get('/ageing', async (req: Request, res: Response) => {
  try {
    if (!readGuard(req, res, 'ageing report')) return;
    const type = String(req.query.type || 'ar').toLowerCase() === 'ap' ? 'ap' : 'ar';
    const asOf = isoDate(req.query.as_of) || new Date().toISOString().slice(0, 10);
    if (type === 'ar') {
      const { data, totals } = await computeArAgeingFromGl(asOf);
      return res.json({ data, totals, type, asOf });
    }

    const byParty = new Map<string, any>();
    const totals = { current: 0, days1To30: 0, days31To60: 0, days61To90: 0, days90Plus: 0, totalOutstanding: 0 };

    for (const r of await computeApAgeingFromGl(asOf)) {
      const days = Math.max(0, Math.floor((Date.parse(asOf) - Date.parse(r.dueDate)) / 86400000) || 0);
      const out = money2(r.out);
      const bucket = days === 0 ? 'current' : days <= 30 ? '1_30' : days <= 60 ? '31_60' : days <= 90 ? '61_90' : '90_plus';
      const partyKey = `${r.party}||${r.property}`;
      let p = byParty.get(partyKey);
      if (!p) {
        p = { partyName: r.party, property: r.property, invoiceCount: 0, current: 0, days1To30: 0, days31To60: 0, days61To90: 0, days90Plus: 0, totalOutstanding: 0, items: [] as any[] };
        byParty.set(partyKey, p);
      }
      p.invoiceCount += 1;
      p.totalOutstanding = money2(p.totalOutstanding + out);
      totals.totalOutstanding = money2(totals.totalOutstanding + out);
      if (bucket === 'current') { p.current = money2(p.current + out); totals.current = money2(totals.current + out); }
      else if (bucket === '1_30') { p.days1To30 = money2(p.days1To30 + out); totals.days1To30 = money2(totals.days1To30 + out); }
      else if (bucket === '31_60') { p.days31To60 = money2(p.days31To60 + out); totals.days31To60 = money2(totals.days31To60 + out); }
      else if (bucket === '61_90') { p.days61To90 = money2(p.days61To90 + out); totals.days61To90 = money2(totals.days61To90 + out); }
      else { p.days90Plus = money2(p.days90Plus + out); totals.days90Plus = money2(totals.days90Plus + out); }
      p.items.push({
        id: String(r.id), invoiceNo: r.invoiceNo, partyName: r.party, property: r.property, unit: r.unit,
        invoiceDate: r.invoiceDate, dueDate: r.dueDate, daysOverdue: days, bucket,
        originalAmount: money2(r.amount), paidAmount: money2(r.paid), outstandingAmount: out, status: r.status,
        canQuickSettle: r.canQuickSettle, ...(r.desc ? { description: r.desc } : {}),
      });
    }
    res.json({ data: Array.from(byParty.values()), totals, type, asOf });
  } catch (e: any) { fail(res, 'ageing', e, 'Failed to compute ageing report'); }
});

// D7: Single VAT rate source and GL accounts from fin_tax_configs
router.get('/vat-config', async (_req: Request, res: Response) => {
  try {
    const data = await prisma.fin_tax_configs.findMany({ where: { is_active: true }, orderBy: { rate: 'asc' } });
    res.json({ data });
  } catch (e: any) { fail(res, 'vat-config', e, 'Failed to load VAT configuration'); }
});

/** Marks an invoice settled by rent given back (credit note or early move-out), without a receipt. */
async function settleInvoiceByCredit(tx: any, invoiceNo: string, credit: number, voucherNumber: string | null) {
  const rows = await tx.$queryRaw<any[]>`SELECT id, amount, paid_amount, status FROM fin_ar_invoices WHERE invoice_no = ${invoiceNo} LIMIT 1 FOR UPDATE`;
  if (!rows.length || String(rows[0].status) === 'Paid') return;
  const total = money2(rows[0].amount);
  const paid = money2(rows[0].paid_amount || 0);
  const applied = Math.min(credit, Math.max(0, money2(total - paid)));
  if (applied <= 0.005) return;
  const newPaid = money2(paid + applied);
  await tx.$executeRaw`UPDATE fin_ar_invoices
    SET paid_amount = ${newPaid}, status = ${newPaid >= total - 0.005 ? 'Paid' : 'Partial'},
        receipt_voucher_number = COALESCE(receipt_voucher_number, ${voucherNumber}), updated_at = NOW(6)
    WHERE id = ${String(rows[0].id)}`;
}

/** Refuses a credit note for rent that an early move-out has already reversed. */
async function assertCreditStillOwed(tx: any, invoiceNo: string, amount: number, lock = false) {
  const invoice = await tx.$queryRaw<any[]>`SELECT id, total_debit FROM fin_accounting_events
    WHERE reference_number = ${invoiceNo} AND status = 'POSTED'`;
  if (!invoice.length) return;
  // While posting, a move-out and a credit note for the same invoice run one after the other. The entry is locked by its
  // id (reference_number has no index, so locking on it would hold up every posting), and the reversals are read with a
  // lock so one saved a moment ago is seen.
  const forUpdate = lock ? Prisma.sql`FOR UPDATE` : Prisma.empty;
  const reversals: any[] = [];
  for (const ev of invoice) {
    if (lock) await tx.$queryRaw<any[]>`SELECT id FROM fin_accounting_events WHERE id = ${ev.id} FOR UPDATE`;
    reversals.push(...await tx.$queryRaw<any[]>`SELECT reference_number, total_debit FROM fin_accounting_events
      WHERE source_type = 'EARLY_VACATE_REVERSAL' AND idempotency_key LIKE ${`EVACATE|%|${ev.id}`}
        AND status = 'POSTED' AND reversed_by_event_id IS NULL ${forUpdate}`);
  }
  if (!reversals.length) return;
  const notes = await tx.$queryRaw<any[]>`SELECT linked_invoice, amount FROM fin_credit_debit_notes
    WHERE note_type = 'CREDIT' AND status = 'POSTED' AND linked_invoice = ${invoiceNo}`;
  const sum = (rows: any[]) => rows.reduce((t, r) => t + (Number(r.total_debit) || 0), 0);
  const problem = creditNoteProblem({
    invoiceNo,
    invoiceAmount: sum(invoice),
    reversed: sum(reversals),
    credited: creditsByInvoice(notes).get(invoiceNo) || 0,
    amount,
    journals: reversals.map((r) => String(r.reference_number || '')).filter(Boolean),
  });
  if (problem) { const err: any = new Error(problem); err.status = 409; throw err; }
}

// E3 / D6: Credit & Debit Notes (table-backed, with atomic GL voucher posting)
router.get('/credit-debit-notes', async (req: Request, res: Response) => {
  try {
    if (!readGuard(req, res, 'credit and debit notes')) return;
    const noteType = req.query.note_type ? String(req.query.note_type).toUpperCase() : undefined;
    const data = await prisma.fin_credit_debit_notes.findMany({
      where: noteType ? { note_type: noteType } : undefined,
      orderBy: { created_at: 'desc' },
    });
    res.json({ data });
  } catch (e: any) { fail(res, 'credit-debit-notes:list', e, 'Failed to load credit/debit notes'); }
});

router.post('/credit-debit-notes', async (req: Request, res: Response) => {
  try {
    if (!writeGuard(req, res, 'create credit/debit notes')) return;
    const b = req.body || {};
    const noteType = String(b.note_type || '').toUpperCase() === 'CREDIT' ? 'CREDIT' : 'DEBIT';
    const amount = money2(b.amount);
    const date = ymd(b.note_date || b.date) || new Date().toISOString().slice(0, 10);
    const partyName = String(b.party_name || '').trim();
    const accountCode = String(b.account_code || '').trim();
    if (!partyName || amount <= 0 || !accountCode) {
      return res.status(400).json({ error: 'party_name, account_code, and an amount above zero are required' });
    }
    const noteNumber = String(b.note_number || '').trim() ||
      `${noteType === 'CREDIT' ? 'CN' : 'DN'}-${date.slice(0, 4)}-${String(Date.now()).slice(-6)}`;
    const partyType = String(b.party_type || (noteType === 'CREDIT' ? 'Tenant' : 'Vendor'));
    if (noteType === 'CREDIT' && partyType.toLowerCase() !== 'vendor' && b.linked_invoice) {
      await assertCreditStillOwed(prisma, String(b.linked_invoice), amount);
    }
    let partyId: string | null = b.party_id ? String(b.party_id) : null;
    if (!partyId && partyType.toLowerCase() !== 'vendor') {
      if (b.linked_invoice) {
        const invRows = await prisma.$queryRaw<any[]>`SELECT customer_id FROM fin_ar_invoices WHERE invoice_no = ${String(b.linked_invoice)} AND customer_id IS NOT NULL LIMIT 1`;
        partyId = invRows[0]?.customer_id ? String(invRows[0].customer_id) : null;
      }
      if (!partyId && b.linked_agreement) {
        const leaseRows = await prisma.$queryRaw<any[]>`SELECT customer_id FROM leases WHERE (lease_number = ${String(b.linked_agreement)} OR id = ${String(b.linked_agreement)}) AND customer_id IS NOT NULL LIMIT 1`;
        partyId = leaseRows[0]?.customer_id ? String(leaseRows[0].customer_id) : null;
      }
    }
    const created = await prisma.fin_credit_debit_notes.create({
      data: {
        note_number: noteNumber,
        note_type: noteType,
        party_type: partyType,
        party_id: partyId,
        party_name: partyName,
        linked_agreement: b.linked_agreement ? String(b.linked_agreement) : null,
        linked_invoice: b.linked_invoice ? String(b.linked_invoice) : null,
        amount,
        account_code: accountCode,
        reason: b.reason ? String(b.reason) : null,
        notes: b.notes ? String(b.notes) : null,
        note_date: new Date(`${date}T00:00:00.000Z`),
        status: 'DRAFT',
      },
    });
    res.status(201).json({ data: created });
  } catch (e: any) { fail(res, 'credit-debit-notes:create', e, 'Failed to create credit/debit note'); }
});

router.post('/credit-debit-notes/:id/action', async (req: Request, res: Response) => {
  try {
    if (!writeGuard(req, res, 'update credit/debit notes')) return;
    const id = String(req.params.id);
    const action = String(req.body?.action || '').toLowerCase();
    if (!['approve', 'post', 'cancel'].includes(action)) {
      return res.status(400).json({ error: 'action must be approve, post, or cancel' });
    }
    const updated = await txn(async (tx) => {
      const rows = await tx.$queryRaw<any[]>`SELECT * FROM fin_credit_debit_notes WHERE id = ${id} LIMIT 1 FOR UPDATE`;
      if (!rows.length) { const err: any = new Error('Note not found'); err.status = 404; throw err; }
      const note = rows[0];
      if (action === 'cancel') {
        if (note.status === 'POSTED') { const err: any = new Error('Posted notes cannot be cancelled'); err.status = 409; throw err; }
        await tx.$executeRaw`UPDATE fin_credit_debit_notes SET status = 'CANCELLED' WHERE id = ${id}`;
        return { ...note, status: 'CANCELLED' };
      }
      if (action === 'approve') {
        if (note.status !== 'DRAFT') { const err: any = new Error(`Note is already ${note.status}`); err.status = 409; throw err; }
        await tx.$executeRaw`UPDATE fin_credit_debit_notes SET status = 'APPROVED' WHERE id = ${id}`;
        return { ...note, status: 'APPROVED' };
      }
      if (note.status === 'POSTED') { const err: any = new Error('Note is already posted'); err.status = 409; throw err; }
      const amt = money2(note.amount);
      const isVendor = String(note.party_type).toLowerCase() === 'vendor';
      if (note.note_type === 'CREDIT' && !isVendor && note.linked_invoice) {
        await assertCreditStillOwed(tx, String(note.linked_invoice), amt, true);
      }
      // A vendor note moves the supplier's own ledger (21000xxx), the same one its invoices and payments use.
      const vendorName = String(note.party_name || '').trim();
      const controlCode = isVendor
        ? (vendorName ? (await ensureVendorLedgerTx(tx, { vendorName })).code : AP_CONTROL_CODE)
        : AR_CONTROL_CODE;
      // The note belongs to the property/unit/lease/customer of the invoice (or lease) it adjusts, so the Property P&L,
      // General Ledger, and Customer Statement all show it under the right dimensions.
      let propertyId: string | null = null;
      let unitId: string | null = null;
      let leaseId: string | null = null;
      let customerId: string | null = !isVendor && note.party_id ? String(note.party_id) : null;
      if (note.linked_invoice) {
        const r = await tx.$queryRaw<any[]>`SELECT vl.property_id, vl.unit_id, vl.lease_id, vl.customer_id
          FROM fin_voucher_lines vl JOIN fin_vouchers v ON v.id = vl.voucher_id
          WHERE (v.voucher_number = ${String(note.linked_invoice)} OR v.reference_no = ${String(note.linked_invoice)})
          ORDER BY (vl.property_id IS NOT NULL) DESC LIMIT 1`;
        if (r[0]) {
          propertyId = r[0].property_id ?? propertyId;
          unitId = r[0].unit_id ?? unitId;
          leaseId = r[0].lease_id ?? leaseId;
          if (!isVendor) customerId = r[0].customer_id ?? customerId;
        }
      }
      if ((!propertyId || !unitId || !leaseId || (!isVendor && !customerId)) && note.linked_agreement) {
        const r = await tx.$queryRaw<any[]>`SELECT id, property_id, unit_id, customer_id FROM leases
          WHERE lease_number = ${String(note.linked_agreement)} OR id = ${String(note.linked_agreement)} LIMIT 1`;
        if (r[0]) {
          propertyId = propertyId ?? r[0].property_id ?? null;
          unitId = unitId ?? r[0].unit_id ?? null;
          leaseId = leaseId ?? r[0].id ?? null;
          if (!isVendor) customerId = customerId ?? r[0].customer_id ?? null;
        }
      }
      const dims = propertyId ? { property_id: propertyId } : {};
      // Debit Note: Vendor -> Dr AP / Cr Expense; Customer -> Dr AR / Cr Revenue. Credit Note: reverse sides.
      const lines = note.note_type === 'DEBIT'
        ? [{ account_code: controlCode, debit: amt, credit: 0, ...dims }, { account_code: note.account_code, debit: 0, credit: amt, ...dims }]
        : [{ account_code: note.account_code, debit: amt, credit: 0, ...dims }, { account_code: controlCode, debit: 0, credit: amt, ...dims }];
      const posted = await postManualVoucher({
        voucher_date: dateOnly(note.note_date),
        voucher_type: 'Journal',
        reference_no: note.note_number,
        idempotency_key: `CDN_POST|${note.note_number}`,
        description: `${note.note_type === 'CREDIT' ? 'Credit' : 'Debit'} Note ${note.note_number} — ${note.party_name}`,
        lines,
        property_id: propertyId,
        unit_id: unitId,
        lease_id: leaseId,
        customer_id: customerId,
        created_by: (req as any).user?.id ?? null,
      }, tx);
      const voucherNumber = posted?.[0]?.voucher_number ?? null;
      await tx.$executeRaw`UPDATE fin_credit_debit_notes SET status = 'POSTED', voucher_number = ${voucherNumber}, party_id = COALESCE(party_id, ${customerId}) WHERE id = ${id}`;
      // A posted Tenant Credit Note linked to an AR invoice settles (or partially settles) that invoice so ageing and
      // receivable status reflect the credit immediately without needing a separate receipt.
      if (note.note_type === 'CREDIT' && !isVendor && note.linked_invoice) {
        await settleInvoiceByCredit(tx, String(note.linked_invoice), amt, voucherNumber);
      }
      return { ...note, status: 'POSTED', voucher_number: voucherNumber, party_id: note.party_id ?? customerId };
    });
    res.json({ data: updated });
  } catch (e: any) { fail(res, 'credit-debit-notes:action', e, 'Failed to process credit/debit note'); }
});

// E3: Budget heads backed by fin_budget_heads
router.get('/budget-heads', async (req: Request, res: Response) => {
  try {
    if (!readGuard(req, res, 'budget heads')) return;
    const data = await prisma.fin_budget_heads.findMany({ where: { is_active: true }, orderBy: { code: 'asc' } });
    res.json({ data });
  } catch (e: any) { fail(res, 'budget-heads:list', e, 'Failed to load budget heads'); }
});

router.post('/budget-heads', async (req: Request, res: Response) => {
  try {
    if (!writeGuard(req, res, 'manage budget heads')) return;
    const b = req.body || {};
    const code = String(b.code || '').trim();
    const name = String(b.name || '').trim();
    if (!code || !name) return res.status(400).json({ error: 'code and name are required' });
    const row = await prisma.fin_budget_heads.upsert({
      where: { code },
      update: { name, budget_type: b.budget_type || 'OPEX', annual_limit: money2(b.annual_limit), allocated_amount: money2(b.allocated_amount), account_code: b.account_code ? String(b.account_code).trim() : null },
      create: { code, name, account_code: b.account_code ? String(b.account_code).trim() : null, budget_type: b.budget_type || 'OPEX', annual_limit: money2(b.annual_limit), allocated_amount: money2(b.allocated_amount), fiscal_year: Number(b.fiscal_year) || new Date().getUTCFullYear() },
    });
    res.status(201).json({ data: row });
  } catch (e: any) { fail(res, 'budget-heads:save', e, 'Failed to save budget head'); }
});

// Goods received into the facility store: adds the accepted quantity to stock (inventory_parts, sku = item code)
// and keeps a weighted-average unit cost. Material issue later draws this stock down.
router.post('/stock-receipt', async (req: Request, res: Response) => {
  try {
    if (!writeGuard(req, res, 'receive stock')) return;
    const lines: any[] = Array.isArray(req.body?.lines) ? req.body.lines : [];
    const clean = lines
      .map((l) => ({ code: String(l.item_code || '').trim(), name: String(l.item_name || '').trim(), qty: Math.floor(Number(l.quantity) || 0), cost: money2(l.unit_cost) }))
      .filter((l) => l.code && l.qty > 0);
    if (!clean.length) return res.json({ data: { received: 0 } });
    await txn(async (tx) => {
      for (const l of clean) {
        const rows = await tx.$queryRaw<{ id: string; quantity_on_hand: number; unit_cost: unknown }[]>`
          SELECT id, quantity_on_hand, unit_cost FROM inventory_parts WHERE sku = ${l.code} FOR UPDATE`;
        if (!rows.length) {
          await tx.$executeRaw`INSERT INTO inventory_parts (id, name, sku, quantity_on_hand, unit_cost, tenant_id)
            VALUES (UUID(), ${l.name || l.code}, ${l.code}, ${l.qty}, ${l.cost}, ${(req as any).tenantId ?? 'a0000000-0000-0000-0000-000000000001'})`;
        } else {
          const oldQty = Math.max(0, Number(rows[0].quantity_on_hand) || 0);
          const oldCost = Number(rows[0].unit_cost) || 0;
          const avg = oldQty + l.qty > 0 ? (oldQty * oldCost + l.qty * l.cost) / (oldQty + l.qty) : l.cost;
          await tx.$executeRaw`UPDATE inventory_parts SET quantity_on_hand = quantity_on_hand + ${l.qty}, unit_cost = ${money2(avg)} WHERE id = ${rows[0].id}`;
        }
      }
    });
    res.json({ data: { received: clean.length } });
  } catch (e: any) { fail(res, 'stock-receipt', e, 'Failed to receive stock'); }
});

router.delete('/budget-heads/:id', async (req: Request, res: Response) => {
  try {
    if (!writeGuard(req, res, 'delete budget heads')) return;
    const id = String(req.params.id);
    await prisma.fin_budget_heads.updateMany({ where: { id }, data: { is_active: false } });
    res.json({ ok: true });
  } catch (e: any) { fail(res, 'budget-heads:delete', e, 'Failed to delete budget head'); }
});

// Posting Engine Compliance View
router.get('/compliance', async (_req: Request, res: Response) => {
  try {
    const data = await prisma.$queryRaw`SELECT * FROM v_posting_engine_compliance LIMIT 100`;
    res.json({ data });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// ── Vendor Ledgers (21000101+), Direct GRN GL Posting, and Multi-Invoice Supplier Payments ──

router.get('/vendors/ledgers', async (req: Request, res: Response) => {
  try {
    if (!readGuard(req, res, 'vendor ledgers')) return;
    const [vendors, slRows, balanceRows] = await Promise.all([
      prisma.fin_vendors.findMany({ orderBy: { id: 'asc' } }),
      prisma.fin_coa_accounts.findMany({
        where: { account_code: { startsWith: '21000', not: '21000' }, is_active: true },
        orderBy: { account_code: 'asc' },
      }),
      prisma.$queryRaw<Array<{ account_code: string; net_credit: any }>>`
        SELECT l.account_code, COALESCE(SUM(l.credit_amount - l.debit_amount), 0) AS net_credit
        FROM fin_voucher_lines l
        INNER JOIN fin_vouchers v ON v.id = l.voucher_id
        WHERE LOWER(v.status) = 'posted' AND l.account_code LIKE '21000%'
        GROUP BY l.account_code`,
    ]);
    const slByName = new Map(slRows.map((s) => [String(s.account_name || '').trim().toLowerCase(), s]));
    const balByCode = new Map(balanceRows.map((b) => [String(b.account_code), money2(b.net_credit)]));

    const data = vendors.map((v) => {
      const matched = slByName.get(String(v.name || '').trim().toLowerCase());
      const ledgerCode = matched?.account_code ?? null;
      return {
        vendor_id: v.id,
        vendor_code: v.code,
        vendor_name: v.name,
        ledger_code: ledgerCode,
        ledger_name: matched?.account_name ?? v.name,
        ledger_balance: ledgerCode ? (balByCode.get(ledgerCode) ?? 0) : 0,
      };
    });
    res.json({ data });
  } catch (e: any) { fail(res, 'vendors:ledgers', e, 'Failed to load vendor ledgers'); }
});

router.post('/vendors/ensure-ledger', async (req: Request, res: Response) => {
  try {
    if (!writeGuard(req, res, 'create vendor ledger')) return;
    const vendorId = req.body?.vendor_id ?? null;
    const vendorName = String(req.body?.vendor_name || '').trim();
    if (!vendorId && !vendorName) {
      return res.status(400).json({ error: 'vendor_id or vendor_name is required' });
    }
    const data = await txn((tx) => ensureVendorLedgerTx(tx, { vendorId, vendorName }));
    res.status(201).json({ data });
  } catch (e: any) { fail(res, 'vendors:ensure-ledger', e, 'Failed to assign vendor ledger code'); }
});

// Post GRN double entry immediately on completion:
// Dr 12800001 Inventory / Stock in Hand, Cr 21000xxx Supplier Payable Account.
router.post('/grn-post', async (req: Request, res: Response) => {
  try {
    if (!writeGuard(req, res, 'post goods receipt to ledger')) return;
    const b = req.body || {};
    const grnNumber = String(b.grn_number || '').trim();
    const grnId = b.grn_id ? String(b.grn_id).trim() : null;
    const totalAmount = money2(b.total_amount);
    const grnDate = ymd(b.grn_date || b.date) || new Date().toISOString().slice(0, 10);
    if (!grnNumber || totalAmount <= 0) {
      return res.status(400).json({ error: 'grn_number and total_amount above zero are required' });
    }
    // Services and labour on the GRN are an expense, not stock in hand.
    const nonStock = Math.min(totalAmount, Math.max(0, money2(b.non_stock_amount)));
    const stockValue = money2(totalAmount - nonStock);
    await assertModulePeriodOpen('PROCUREMENT', grnDate);

    const result = await txn(async (tx) => {
      const stockCode = await ensureStockInventoryAccountTx(tx);
      const vendorLedger = await ensureVendorLedgerTx(tx, {
        vendorId: b.vendor_id ?? null,
        vendorName: b.vendor_name ?? null,
      });
      const poRef = b.po_number ? ` (PO: ${b.po_number})` : '';
      const posted = await postManualVoucher({
        voucher_date: grnDate,
        voucher_type: 'Journal',
        reference_no: grnNumber,
        idempotency_key: `PROC:GRN:${grnId || grnNumber}`,
        source_type: 'PROC_GRN',
        source_id: grnId,
        property_id: b.property_name ? String(b.property_name) : null,
        description: `GRN ${grnNumber} — ${vendorLedger.name}${poRef}`,
        lines: [
          ...(stockValue > 0 ? [{
            account_code: stockCode,
            debit: stockValue,
            credit: 0,
            description: `Inventory / Stock in Hand — ${grnNumber}${poRef}`,
          }] : []),
          ...(nonStock > 0 ? [{
            account_code: '51004006',   // Cost of CMEP Materials, the same default as material issues
            debit: nonStock,
            credit: 0,
            description: `Services / non-stock items — ${grnNumber}${poRef}`,
          }] : []),
          {
            account_code: vendorLedger.code,
            debit: 0,
            credit: totalAmount,
            description: `Supplier Payable — ${vendorLedger.name} (${grnNumber})`,
          },
        ],
        created_by: (req as any).user?.id ?? null,
      }, tx);

      const postInfo = posted?.[0] || null;
      return {
        voucher_id: postInfo?.voucher_id ?? null,
        voucher_number: postInfo?.voucher_number ?? grnNumber,
        vendor_ledger_code: vendorLedger.code,
        vendor_ledger_name: vendorLedger.name,
        stock_account_code: stockCode,
      };
    });

    res.status(201).json({ data: result });
  } catch (e: any) { fail(res, 'grn:post', e, 'Failed to post GRN accounting entry'); }
});

// The fixed asset account of an asset category (created the first time the category is used).
router.post('/asset-account', async (req: Request, res: Response) => {
  try {
    if (!writeGuard(req, res, 'post asset entries')) return;
    res.json({ data: await txn((tx) => ensureFixedAssetLedgerTx(tx, req.body?.category)) });
  } catch (e: any) { fail(res, 'asset-account', e, 'Failed to find the asset account'); }
});

// Booking an asset: Dr the category's fixed asset account, Cr the supplier's own ledger.
router.post('/asset-booking', async (req: Request, res: Response) => {
  try {
    if (!writeGuard(req, res, 'post asset entries')) return;
    const b = req.body || {};
    const assetId = String(b.asset_id || '').trim();
    const amount = money2(b.amount);
    const date = ymd(b.date);
    if (!assetId || !date || amount <= 0) return res.status(400).json({ error: 'The asset, its date and an amount above zero are required' });
    const result = await txn(async (tx) => {
      const asset = await ensureFixedAssetLedgerTx(tx, b.category);
      const supplier = String(b.vendor_name || '').trim();
      const credit = supplier ? await ensureVendorLedgerTx(tx, { vendorName: supplier }) : { code: AP_CONTROL_CODE };
      const text = `Asset purchase: ${String(b.asset_name || '').trim()} (Tag: ${String(b.asset_code || '').trim()})`;
      const posted = await postManualVoucher({
        voucher_date: date, voucher_type: 'Journal', source_type: 'ASSET_PURCHASE', source_id: assetId,
        idempotency_key: `ASSET_PURCHASE|${assetId}`, description: text,
        property_id: b.property_id ? String(b.property_id) : null,
        lines: [
          { account_code: asset.code, debit: amount, credit: 0, description: text },
          { account_code: credit.code, debit: 0, credit: amount, description: text },
        ],
        created_by: (req as any).user?.id ?? null,
      }, tx);
      return { voucher_number: posted?.[0]?.voucher_number ?? null, account_code: asset.code, account_name: asset.name };
    });
    res.status(201).json({ data: result });
  } catch (e: any) { fail(res, 'asset-booking', e, 'Failed to post the asset to the ledger'); }
});

/** Invoices an earlier version generated from a GRN: the procurement copy and, with the same number, the finance one. */
async function grnInvoiceCopies(tx: any, grnNumber: string, vendorName: string) {
  const proc: any[] = await tx.$queryRaw`SELECT id, invoice_number, total_amount, amount, status FROM proc_ap_invoices WHERE grn_number = ${grnNumber}`;
  const numbers = proc.map((p) => String(p.invoice_number || '')).filter(Boolean);
  const fin: any[] = numbers.length ? await tx.$queryRaw`
    SELECT id, invoice_no, amount, paid_amount, status FROM fin_ap_invoices
     WHERE invoice_no IN (${Prisma.join(numbers)}) AND LOWER(TRIM(vendor)) = ${vendorName.trim().toLowerCase()}` : [];
  return [
    ...proc.map((p) => ({ source: 'proc' as const, id: String(p.id), total_amount: money2(p.total_amount ?? p.amount), paid_amount: 0, status: String(p.status || '') })),
    ...fin.map((f) => ({ source: 'fin' as const, id: String(f.id), total_amount: money2(f.amount), paid_amount: money2(f.paid_amount), status: String(f.status || '') })),
  ];
}

// List outstanding AP invoices / GRNs + current payable balance for a supplier.
router.get('/vendor-open-items', async (req: Request, res: Response) => {
  try {
    if (!readGuard(req, res, 'vendor open invoices')) return;
    const vendorIdParam = String(req.query.vendor_id || '').trim();
    const vendorNameParam = String(req.query.vendor_name || '').trim();
    if (!vendorIdParam && !vendorNameParam) {
      return res.status(400).json({ error: 'vendor_id or vendor_name is required' });
    }

    let vendor: any = null;
    if (vendorIdParam && /^\d+$/.test(vendorIdParam)) {
      vendor = await prisma.fin_vendors.findUnique({ where: { id: Number(vendorIdParam) } });
    }
    if (!vendor && vendorIdParam) {
      vendor = await prisma.fin_vendors.findFirst({ where: { code: vendorIdParam } });
    }
    if (!vendor && vendorNameParam) {
      vendor = await prisma.fin_vendors.findFirst({ where: { name: vendorNameParam } });
    }

    const vIdKeys = Array.from(new Set([
      vendor ? String(vendor.id) : '',
      vendor?.code || '',
      vendor?.name || '',
      vendorIdParam,
      vendorNameParam,
    ].filter(Boolean)));

    const vName = vendor?.name || vendorNameParam;
    const slRows = await prisma.fin_coa_accounts.findMany({
      where: { account_code: { startsWith: '21000', not: '21000' }, is_active: true },
      orderBy: { account_code: 'asc' },
    });
    const matchedSl = slRows.find(
      (s) => String(s.account_name || '').trim().toLowerCase() === String(vName || '').trim().toLowerCase(),
    );

    const ledgerCode = matchedSl?.account_code || '21000';
    const [grns, procInvoices, finInvoices, receipts, balRows] = await Promise.all([
      vendor ? prisma.proc_goods_receipts.findMany({
        where: { vendor_id: vendor.id, posting_status: 'POSTED', status: { in: ['APPROVED', 'CLOSED'] } },
        include: { proc_purchase_orders: { select: { doc_number: true } } },
        orderBy: [{ grn_date: 'asc' }, { created_at: 'asc' }],
      }) : Promise.resolve([] as any[]),
      prisma.proc_ap_invoices.findMany({
        where: { vendor_id: { in: vIdKeys } },
        orderBy: [{ invoice_date: 'asc' }, { created_at: 'asc' }],
      }),
      // Invoices entered directly in Finance > Payable Invoices.
      vName ? prisma.fin_ap_invoices.findMany({ where: { vendor: vName }, orderBy: [{ invoice_date: 'asc' }, { created_at: 'asc' }] }) : Promise.resolve([] as any[]),
      prisma.fin_payment_receipts.findMany({
        where: {
          OR: [
            { vendor_id: { in: vIdKeys } },
            ...(vName ? [{ vendor_name: vName }] : []),
          ],
        },
      }),
      prisma.$queryRaw<Array<{ net_credit: any }>>`
        SELECT COALESCE(SUM(l.credit_amount - l.debit_amount), 0) AS net_credit
        FROM fin_voucher_lines l
        INNER JOIN fin_vouchers v ON v.id = l.voucher_id
        WHERE LOWER(v.status) = 'posted' AND l.account_code = ${ledgerCode}`,
    ]);

    const paidByInvoice = new Map<string, number>();
    let unallocatedPaid = 0;
    for (const r of receipts) {
      if (String(r.invoice_number) === 'UNALLOCATED') {
        unallocatedPaid = money2(unallocatedPaid + Number(r.amount_paid || 0));
      } else {
        const key = String(r.invoice_number);
        paidByInvoice.set(key, money2((paidByInvoice.get(key) || 0) + Number(r.amount_paid || 0)));
      }
    }

    // Older invoices were saved twice (finance register + procurement copy). Show each once, from the finance register,
    // with the PO / GRN reference of the copy.
    const copyByNo = new Map(procInvoices.map((p) => [String(p.invoice_number || ''), p]));
    const finNos = new Set(finInvoices.map((f: any) => String(f.invoice_no)));
    const allInvoices: any[] = [
      ...finInvoices.map((f: any) => ({
        id: f.id, invoice_number: f.invoice_no, invoice_date: f.invoice_date, due_date: f.due_date, total_amount: f.amount,
        amount: f.amount, paid_amount: f.paid_amount, status: f.status,
        grn_number: copyByNo.get(String(f.invoice_no))?.grn_number, po_number: copyByNo.get(String(f.invoice_no))?.po_number,
      })),
      ...procInvoices.filter((p) => !finNos.has(String(p.invoice_number || ''))),
    ].sort((a, b) => new Date(a.invoice_date || 0).getTime() - new Date(b.invoice_date || 0).getTime());

    // Goods are paid against their GRN. Invoices once generated from a GRN are the same debt: they are not listed again,
    // and a payment made on one of them counts for the GRN.
    const grnNumbers = new Set(grns.map((g: any) => String(g.grn_number)));
    const invoices = allInvoices.filter((i) => !i.grn_number || !grnNumbers.has(String(i.grn_number)));
    const returned = await returnedByGrn(prisma, grns.map((g: any) => String(g.id)));
    const paidByGrn = new Map<string, number>();
    for (const r of receipts) {
      if (r.grn_number) paidByGrn.set(String(r.grn_number), money2((paidByGrn.get(String(r.grn_number)) || 0) + Number(r.amount_paid || 0)));
    }

    const grnItems = grns.map((g: any) => {
      // Goods sent back to the supplier are no longer owed.
      const totalAmt = Math.max(0, money2(Number(g.total_amount ?? 0) - (returned.get(String(g.id)) || 0)));
      const { paid: paidAmt, remaining: remainingAmt } = grnSettlement(totalAmt, g.status, paidByGrn.get(String(g.grn_number)),
        allInvoices.filter((i) => String(i.grn_number || '') === String(g.grn_number)));
      return {
        id: g.id,
        invoice_number: String(g.grn_number),
        grn_number: String(g.grn_number),
        po_number: g.proc_purchase_orders?.doc_number || null,
        invoice_date: g.grn_date ? dateOnly(g.grn_date) : null,
        due_date: null as string | null,
        total_amount: totalAmt,
        paid_amount: paidAmt,
        remaining_amount: remainingAmt,
        status: remainingAmt <= 0.005 ? 'PAID' : paidAmt > 0 ? 'PARTIAL' : 'OPEN',
      };
    });

    const invoiceItems = invoices.map((inv) => {
      const invNo = String(inv.invoice_number || inv.id);
      const totalAmt = money2(inv.total_amount ?? inv.amount ?? 0);
      const { paid: paidAmt, remaining: remainingAmt } = apSettlement({
        total: totalAmt, status: inv.status, paidAmount: inv.paid_amount, receiptsPaid: paidByInvoice.get(invNo),
      });
      return {
        id: inv.id,
        invoice_number: invNo,
        grn_number: inv.grn_number || null,
        po_number: inv.po_number || null,
        invoice_date: inv.invoice_date ? dateOnly(inv.invoice_date) : null,
        due_date: inv.due_date ? dateOnly(inv.due_date) : null,
        total_amount: totalAmt,
        paid_amount: paidAmt,
        remaining_amount: remainingAmt,
        status: remainingAmt <= 0.005 ? 'PAID' : paidAmt > 0 ? 'PARTIAL' : String(inv.status || 'OPEN'),
      };
    });

    const items = [...grnItems, ...invoiceItems].sort((a, b) => String(a.invoice_date || '').localeCompare(String(b.invoice_date || '')));

    const ledgerBalance = matchedSl ? money2(balRows[0]?.net_credit ?? 0) : money2(items.reduce((s, i) => s + i.remaining_amount, 0) - unallocatedPaid);

    res.json({
      data: {
        vendor_id: vendor?.id ?? null,
        vendor_name: vName,
        vendor_gl_code: matchedSl?.account_code ?? null,
        vendor_gl_name: matchedSl?.account_name ?? vName,
        ledger_balance: Math.max(0, ledgerBalance),
        unallocated_paid: unallocatedPaid,
        items,
      },
    });
  } catch (e: any) { fail(res, 'vendor-open-items', e, 'Failed to load supplier outstanding invoices'); }
});

// Multi-GRN / Multi-Invoice OR unallocated partial Supplier Payment Voucher.
const payVendor = async (req: Request, res: Response) => {
  try {
    if (!writeGuard(req, res, 'post supplier payment voucher')) return;
    const b = req.body || {};
    const vendorId = b.vendor_id ?? null;
    const vendorName = String(b.vendor_name || '').trim();
    const paymentDate = ymd(b.payment_date || b.date) || new Date().toISOString().slice(0, 10);
    const bankGlCode = String(b.bank_gl_code || DEFAULT_BANK_CODE).trim();
    const paymentMethod = String(b.payment_method || 'Bank Transfer').trim();
    // Every supplier payment is numbered PV-YYYY-NNNNNN, wherever it is made. Any other reference sent (a TXN- number,
    // for example) is kept as the bank's / cash slip's own reference, never as the voucher number.
    const { referenceNo, bankReference } = paymentReferences(b.reference_no, b.bank_reference);
    const propertyName = b.property_name ? String(b.property_name).trim() : null;
    const narration = b.narration ? String(b.narration).trim() : '';
    const rawAllocations: any[] = Array.isArray(b.allocations) ? b.allocations : [];
    const reqTotal = money2(b.total_amount ?? b.amount);

    if (!vendorId && !vendorName) {
      return res.status(400).json({ error: 'Supplier vendor_id or vendor_name is required' });
    }

    const result = await txn(async (tx) => {
      // Lock the GRNs being paid before any other read, so the amount already paid is current if two people pay at once.
      const allocIds = rawAllocations.map((a) => String(a?.invoice_id || '').trim()).filter(Boolean).sort();
      if (allocIds.length) await tx.$queryRaw`SELECT id FROM proc_goods_receipts WHERE id IN (${Prisma.join(allocIds)}) FOR UPDATE`;

      const vendorLedger = await ensureVendorLedgerTx(tx, { vendorId, vendorName });
      const vKeys = Array.from(new Set([
        vendorLedger.vendorId !== null ? String(vendorLedger.vendorId) : '',
        vendorId ? String(vendorId) : '',
        vendorLedger.name,
        vendorName,
      ].filter(Boolean)));

      // Load current invoice balances inside the locked transaction.
      // Goods are paid against their GRN (proc_goods_receipts); its invoice copies, if any, are kept in step.
      const grnIds = new Set<string>();
      // An invoice is either a procurement invoice (proc_ap_invoices) or a manual finance AP invoice (fin_ap_invoices).
      // Older finance invoices also have a procurement copy with the same number: the finance row is the one that counts,
      // and the copy is kept in step with it.
      const rowsById = new Map<string, { finId: string | null; procId: string | null; paid: number }>();
      const allocInputs = [];
      for (const raw of rawAllocations) {
        const payAmt = money2(raw?.amount);
        if (payAmt <= 0) continue;
        const invNo = String(raw?.invoice_number || '').trim();
        const invId = raw?.invoice_id ? String(raw.invoice_id).trim() : null;
        if (!invNo && !invId) continue;

        const grnRows = await tx.$queryRaw<any[]>`
          SELECT g.id, g.grn_number, g.vendor_id, g.total_amount, g.status, g.posting_status, p.doc_number AS po_number
          FROM proc_goods_receipts g LEFT JOIN proc_purchase_orders p ON p.id = g.purchase_order_id
          WHERE ${invId ? Prisma.sql`g.id = ${invId}` : Prisma.sql`g.grn_number = ${invNo}`}
          LIMIT 1 FOR UPDATE`;
        if (grnRows.length) {
          const g = grnRows[0];
          const grnNo = String(g.grn_number);
          if (vendorLedger.vendorId !== null && Number(g.vendor_id) !== Number(vendorLedger.vendorId)) {
            throw Object.assign(new Error(`${grnNo} belongs to a different supplier`), { status: 400 });
          }
          if (g.posting_status !== 'POSTED' || !['APPROVED', 'CLOSED'].includes(String(g.status))) {
            throw Object.assign(new Error(`${grnNo} is not a posted receipt, so it cannot be paid`), { status: 409 });
          }
          const paidRows = await tx.$queryRaw<Array<{ paid: any }>>`
            SELECT COALESCE(SUM(r.amount_paid), 0) AS paid FROM fin_payment_receipts r
             WHERE r.grn_number = ${grnNo}
               AND EXISTS (SELECT 1 FROM fin_vouchers v WHERE v.voucher_number = r.voucher_number AND LOWER(v.status) = 'posted')`;
          const back = (await returnedByGrn(tx, [String(g.id)])).get(String(g.id)) || 0;
          const grnTotal = Math.max(0, money2(Number(g.total_amount ?? 0) - back));
          const settled = grnSettlement(grnTotal, g.status, paidRows[0]?.paid, await grnInvoiceCopies(tx, grnNo, vendorLedger.name));
          grnIds.add(String(g.id));
          allocInputs.push({
            invoice_id: String(g.id),
            invoice_number: grnNo,
            grn_number: grnNo,
            po_number: g.po_number ? String(g.po_number) : null,
            remaining: settled.remaining,
            amount: payAmt,
          });
          continue;
        }

        const finBy = async (where: Prisma.Sql) => (await tx.$queryRaw<any[]>`
          SELECT id, invoice_no, vendor, amount, paid_amount, status FROM fin_ap_invoices WHERE ${where} LIMIT 1 FOR UPDATE`)[0];
        const procBy = async (where: Prisma.Sql) => (await tx.$queryRaw<any[]>`
          SELECT id, invoice_number, grn_number, po_number, total_amount, amount, status FROM proc_ap_invoices WHERE ${where} LIMIT 1 FOR UPDATE`)[0];
        const ofVendor = Prisma.sql`vendor_id IN (${Prisma.join(vKeys)})`;
        let fin: any = invId ? await finBy(Prisma.sql`id = ${invId}`) : undefined;
        let proc: any = invId && !fin ? await procBy(Prisma.sql`id = ${invId}`) : undefined;
        const number = String(fin?.invoice_no || proc?.invoice_number || invNo);
        if (!fin && number) {
          const byNumber = await finBy(Prisma.sql`invoice_no = ${number}`);
          // Two suppliers can use the same invoice number, so the finance row must be this supplier's.
          if (byNumber && String(byNumber.vendor || '').trim().toLowerCase() === vendorLedger.name.trim().toLowerCase()) fin = byNumber;
        }
        if (!proc && number) proc = await procBy(Prisma.sql`invoice_number = ${number} AND ${ofVendor}`);
        if (!fin && !proc) {
          throw Object.assign(new Error(`Invoice ${invNo || invId} not found for this supplier`), { status: 404 });
        }
        const inv = {
          id: String(fin?.id || proc?.id), invoice_number: number,
          grn_number: proc?.grn_number || null, po_number: proc?.po_number || null,
          total_amount: fin ? fin.amount : (proc.total_amount ?? proc.amount ?? 0),
        };
        const priorRows = await tx.$queryRaw<Array<{ paid: any }>>`
          SELECT COALESCE(SUM(r.amount_paid), 0) AS paid
            FROM fin_payment_receipts r
           WHERE r.invoice_number = ${number} AND (r.vendor_id IN (${Prisma.join(vKeys)}) OR r.vendor_name = ${vendorLedger.name})
             AND EXISTS (SELECT 1 FROM fin_vouchers v WHERE v.voucher_number = r.voucher_number AND LOWER(v.status) = 'posted')`;
        const { remaining, paid } = apSettlement({
          total: inv.total_amount, status: fin ? fin.status : proc.status, paidAmount: fin?.paid_amount, receiptsPaid: priorRows[0]?.paid,
        });
        rowsById.set(inv.id, { finId: fin ? String(fin.id) : null, procId: proc ? String(proc.id) : null, paid });
        allocInputs.push({
          invoice_id: String(inv.id),
          invoice_number: String(inv.invoice_number),
          grn_number: inv.grn_number ? String(inv.grn_number) : null,
          po_number: inv.po_number ? String(inv.po_number) : null,
          remaining,
          amount: payAmt,
        });
      }

      const plan = buildVendorAllocationPlan({
        totalAmount: reqTotal,
        allocations: allocInputs,
      });

      const refLabel = plan.allocations.length > 0
        ? plan.allocations.map((a) => a.grn_number || a.invoice_number).join(', ')
        : 'Partial / On-Account';
      const desc = (narration || `Supplier Payment — ${vendorLedger.name} (${refLabel})`) + (bankReference ? ` | Ref: ${bankReference}` : '');

      const posted = await postManualVoucher({
        voucher_date: paymentDate,
        voucher_type: 'Payment',
        reference_no: referenceNo,
        idempotency_key: b.idempotency_key ? String(b.idempotency_key)
          : !referenceNo && b.reference_no ? `VPAY|${String(b.reference_no).trim()}` : undefined,
        source_type: 'VENDOR_PAYMENT',
        property_id: propertyName || null,
        description: desc,
        lines: [
          {
            account_code: vendorLedger.code,
            debit: plan.totalAmount,
            credit: 0,
            description: `Supplier Payable Settlement — ${vendorLedger.name}`,
          },
          {
            account_code: bankGlCode,
            debit: 0,
            credit: plan.totalAmount,
            description: `${paymentMethod} Payment — ${vendorLedger.name}`,
          },
        ],
        created_by: (req as any).user?.id ?? null,
      }, tx);

      const postInfo = posted?.[0];
      const voucherNumber = postInfo?.voucher_number || referenceNo || `PV-${Date.now()}`;
      // The same request sent twice returns the voucher already posted; its invoices must not be settled a second time.
      const settledBefore = await tx.fin_payment_receipts.findFirst({ where: { voucher_number: voucherNumber } });
      if (settledBefore) {
        throw Object.assign(new Error(`Payment ${voucherNumber} was already recorded. Refresh the list to see it.`), { status: 409 });
      }
      const chequeNo = b.cheque_number ? String(b.cheque_number).trim().slice(0, 64) : '';
      if (chequeNo) {
        await tx.$executeRaw`UPDATE fin_vouchers SET cheque_number = ${chequeNo}, cheque_date = ${ymd(b.cheque_date) || paymentDate} WHERE voucher_number = ${voucherNumber}`;
      }

      const comment = String(b.comment || '').trim().slice(0, 1000);
      if (comment) await tx.$executeRaw`UPDATE fin_vouchers SET voucher_comment = ${comment} WHERE voucher_number = ${voucherNumber}`;

      if (plan.allocations.length > 0) {
        for (let idx = 0; idx < plan.allocations.length; idx++) {
          const alloc = plan.allocations[idx];
          const rcptNo = `VPR-${voucherNumber}-${idx + 1}`;
          await tx.fin_payment_receipts.create({
            data: {
              receipt_number: rcptNo,
              voucher_number: voucherNumber,
              invoice_number: alloc.invoice_number,
              po_number: alloc.po_number,
              grn_number: alloc.grn_number,
              vendor_id: vendorLedger.vendorId !== null ? String(vendorLedger.vendorId) : (vendorId ? String(vendorId) : null),
              vendor_name: vendorLedger.name,
              amount_paid: alloc.amount,
              payment_date: new Date(`${paymentDate}T00:00:00.000Z`),
              payment_method: paymentMethod,
              reference_no: bankReference || referenceNo,
              bank_account: bankGlCode,
              status: alloc.new_status === 'PAID' ? 'Settled' : 'Partial',
              remarks: desc,
            },
          });
          if (alloc.invoice_id) {
            if (grnIds.has(alloc.invoice_id)) {
              // A fully paid receipt is closed; invoices generated from it by an earlier version follow it.
              if (alloc.new_status === 'PAID') {
                await tx.proc_goods_receipts.update({ where: { id: alloc.invoice_id }, data: { status: 'CLOSED' } });
              }
              for (const copy of await grnInvoiceCopies(tx, String(alloc.grn_number), vendorLedger.name)) {
                if (copy.source === 'proc') {
                  await tx.proc_ap_invoices.update({ where: { id: copy.id }, data: { status: alloc.new_status } });
                } else {
                  const paidNow = alloc.new_status === 'PAID' ? copy.total_amount : money2(Math.min(copy.total_amount, copy.paid_amount + alloc.amount));
                  await tx.$executeRaw`UPDATE fin_ap_invoices SET paid_amount = ${paidNow}, status = ${alloc.new_status === 'PAID' ? 'Paid' : 'Partial'},
                    payment_voucher_number = ${voucherNumber} WHERE id = ${copy.id}`;
                }
              }
              continue;
            }
            const row = rowsById.get(alloc.invoice_id);
            if (row?.finId) {
              await tx.$executeRaw`UPDATE fin_ap_invoices
                SET paid_amount = ${money2(row.paid + alloc.amount)},
                    status = ${alloc.new_status === 'PAID' ? 'Paid' : 'Partial'}, payment_voucher_number = ${voucherNumber}
                WHERE id = ${row.finId}`;
            }
            if (row?.procId) {
              await tx.proc_ap_invoices.update({ where: { id: row.procId }, data: { status: alloc.new_status } });
            }
          }
        }
      } else {
        await tx.fin_payment_receipts.create({
          data: {
            receipt_number: `VPR-${voucherNumber}`,
            voucher_number: voucherNumber,
            invoice_number: 'UNALLOCATED',
            po_number: null,
            grn_number: null,
            vendor_id: vendorLedger.vendorId !== null ? String(vendorLedger.vendorId) : (vendorId ? String(vendorId) : null),
            vendor_name: vendorLedger.name,
            amount_paid: plan.totalAmount,
            payment_date: new Date(`${paymentDate}T00:00:00.000Z`),
            payment_method: paymentMethod,
            reference_no: bankReference || referenceNo,
            bank_account: bankGlCode,
            status: 'Partial',
            remarks: desc,
          },
        });
      }

      // If supplier's net payable balance is now settled to 0 (or below 0.01), close all open invoices/GRNs for this supplier.
      const balRows = await tx.$queryRaw<Array<{ net_credit: any }>>`
        SELECT COALESCE(SUM(l.credit_amount - l.debit_amount), 0) AS net_credit
        FROM fin_voucher_lines l
        INNER JOIN fin_vouchers v ON v.id = l.voucher_id
        WHERE LOWER(v.status) = 'posted' AND l.account_code = ${vendorLedger.code}`;
      const remainingLedgerBalance = money2(balRows[0]?.net_credit ?? 0);
      let closedAll = false;
      if (remainingLedgerBalance <= 0.01 && vKeys.length > 0) {
        await tx.proc_ap_invoices.updateMany({
          where: {
            vendor_id: { in: vKeys },
            status: { not: 'PAID' },
          },
          data: { status: 'PAID' },
        });
        if (vendorLedger.vendorId !== null) {
          await tx.proc_goods_receipts.updateMany({
            where: { vendor_id: Number(vendorLedger.vendorId), posting_status: 'POSTED', status: 'APPROVED' },
            data: { status: 'CLOSED' },
          });
        }
        // Same for invoices in the finance register, but only those credited to this supplier's ledger.
        await tx.$executeRaw`UPDATE fin_ap_invoices a SET a.status = 'Paid', a.paid_amount = a.amount
          WHERE a.status <> 'Paid' AND EXISTS (
            SELECT 1 FROM fin_vouchers v JOIN fin_voucher_lines l ON l.voucher_id = v.id
             WHERE v.voucher_number = a.voucher_number AND LOWER(v.status) = 'posted' AND l.account_code = ${vendorLedger.code} AND l.credit_amount > 0)`;
        closedAll = true;
      }

      return {
        voucher_id: postInfo?.voucher_id ?? null,
        voucher_number: voucherNumber,
        vendor_gl_code: vendorLedger.code,
        vendor_gl_name: vendorLedger.name,
        total_amount: plan.totalAmount,
        remaining_ledger_balance: Math.max(0, remainingLedgerBalance),
        closed_all: closedAll,
        allocations: plan.allocations,
      };
    });

    res.status(201).json({ data: result });
  } catch (e: any) { fail(res, 'vendor-payment', e, 'Failed to post supplier payment voucher'); }
};
router.post('/vendor-payment', heldRoute('SUPPLIER_PAYMENT', 'vendor-payment', payVendor,
  (b, date) => { b.payment_date = date; },
  async (req) => {
    const b = req.body || {}, paid = (Array.isArray(b.allocations) ? b.allocations : []).map((a: any) => a?.grn_number || a?.invoice_number).filter(Boolean);
    return { docNumber: paid.length ? `Payment of ${paid.slice(0, 3).join(', ')}${paid.length > 3 ? ` +${paid.length - 3} more` : ''}` : 'Payment on account',
      party: String(b.vendor_name || b.vendor_id || '').trim(), date: ymd(b.payment_date || b.date) || new Date().toISOString().slice(0, 10),
      description: [b.payment_method, b.cheque_number && `cheque ${b.cheque_number}`, paid.length > 3 && paid.join(', '), b.narration].filter(Boolean).join('; ') };
  }));

// Sync missing GL recognition vouchers (Dr 12900001 PDC In Hand / Cr 21400xxx Customer PDC Liability)
// for In Hand PDC register entries (and reversed entries lacking an initial receipt) without an active GL posting.
export async function runSyncMissingPdcVouchers(opts: { dryRun?: boolean; userId?: string | null } = {}) {
  const dryRun = Boolean(opts.dryRun);
  const userId = opts.userId ?? null;
  const pdcRows = await prisma.$queryRaw<any[]>`
      SELECT id, cheque_number, amount, status, lease_id, unit_id, property_id, customer_id,
             DATE_FORMAT(created_at, '%Y-%m-%d') AS entry_ymd
        FROM fin_pdc_register
       WHERE LOWER(TRIM(COALESCE(status, ''))) IN ('in hand', 'cancelled', 'cleared', 'returned')
       ORDER BY id ASC`;

    const [leaseRows, unitRows, postedVouchers, reversalVouchers, openPeriods] = await Promise.all([
      prisma.$queryRaw<any[]>`SELECT id, lease_number, unit_id, property_id, customer_id FROM leases`,
      prisma.$queryRaw<any[]>`SELECT id, unit_ref, property_id FROM units`,
      prisma.$queryRaw<any[]>`
        SELECT description, reference_no
          FROM fin_vouchers
         WHERE LOWER(status) = 'posted' AND description LIKE 'PDC Received%'`,
      prisma.$queryRaw<any[]>`
        SELECT reference_no, total_amount
          FROM fin_vouchers
         WHERE LOWER(status) = 'posted'
           AND (description LIKE 'PDC Cancelled%' OR description LIKE 'PDC Cleared%' OR description LIKE 'PDC Returned%')`,
      prisma.$queryRaw<any[]>`
        SELECT year, month
          FROM fin_posting_periods
         WHERE LOWER(COALESCE(status, '')) = 'open'
         ORDER BY CAST(year AS UNSIGNED) ASC, month ASC`,
    ]);

    const leaseByKey = new Map<string, any>();
    for (const l of leaseRows) {
      if (l.id) leaseByKey.set(String(l.id), l);
      if (l.lease_number) leaseByKey.set(String(l.lease_number), l);
    }
    const unitById = new Map<string, any>(unitRows.map((u) => [String(u.id), u]));

    const postedKeyCounts = new Map<string, number>();
    for (const v of postedVouchers) {
      const m = /^PDC Received\s*[–-]\s*(.+?)\s*[–-]\s*(.+?)\s*$/i.exec(String(v.description || ''));
      if (m) {
        const key = `${m[1].trim()}|${m[2].trim().toLowerCase()}`;
        postedKeyCounts.set(key, (postedKeyCounts.get(key) || 0) + 1);
      }
    }
    // Track cheques that already posted a lifecycle reversal (Cancelled/Cleared/Returned) so a missing initial receipt is backfilled.
    const reversalKeys = new Set<string>(
      reversalVouchers.map((v) => `${String(v.reference_no || '').trim()}|${money2(v.total_amount)}`)
    );

    const openPeriodMonths = openPeriods
      .map((p) => {
        const y = String(p.year || '').trim();
        const m = Number(p.month);
        return y && Number.isFinite(m) && m >= 1 && m <= 12
          ? `${y.padStart(4, '0')}-${String(m).padStart(2, '0')}`
          : '';
      })
      .filter(Boolean);
    const openPeriodMonthSet = new Set(openPeriodMonths);
    const todayYmd = new Date().toISOString().slice(0, 10);
    const isOpenDate = (d: string) => openPeriodMonthSet.has(d.slice(0, 7));
    const latestOpenYm = openPeriodMonths[openPeriodMonths.length - 1];
    const fallbackOpenDate = isOpenDate(todayYmd)
      ? todayYmd
      : (latestOpenYm ? `${latestOpenYm}-01` : todayYmd);

    const missing: Array<{
      id: number;
      chequeNumber: string;
      amount: number;
      leaseId: string | null;
      unitId: string;
      propertyId: string;
      customerId: string | null;
      unitRef: string;
      postDate: string;
    }> = [];

    for (const r of pdcRows) {
      const chequeNumber = String(r.cheque_number || '').trim();
      const amount = money2(r.amount);
      if (!chequeNumber || amount <= 0) continue;

      const statusNorm = String(r.status || '').trim().toLowerCase();
      if (statusNorm !== 'in hand' && !reversalKeys.has(`${chequeNumber}|${amount}`)) continue;

      const lease = r.lease_id ? leaseByKey.get(String(r.lease_id)) : undefined;
      const unitId = String(lease?.unit_id || r.unit_id || '').trim();
      const unit = unitId ? unitById.get(unitId) : undefined;
      const unitRef = String(unit?.unit_ref || '').trim();
      const propertyId = String(lease?.property_id || unit?.property_id || r.property_id || '').trim();
      const customerId = lease?.customer_id || r.customer_id ? String(lease?.customer_id || r.customer_id) : null;
      const leaseId = lease?.id ? String(lease.id) : (r.lease_id ? String(r.lease_id) : null);
      if (!unitId || !unitRef || !propertyId) continue;

      const key = `${chequeNumber}|${unitRef.toLowerCase()}`;
      const existingCount = postedKeyCounts.get(key) || 0;
      if (existingCount > 0) {
        postedKeyCounts.set(key, existingCount - 1);
        continue;
      }

      const candidateDate = /^\d{4}-\d{2}-\d{2}$/.test(String(r.entry_ymd || '')) ? String(r.entry_ymd) : fallbackOpenDate;
      const postDate = isOpenDate(candidateDate) ? candidateDate : fallbackOpenDate;
      missing.push({
        id: Number(r.id),
        chequeNumber,
        amount,
        leaseId,
        unitId,
        propertyId,
        customerId,
        unitRef,
        postDate,
      });
    }

  if (dryRun) {
    const totalMissingAmount = money2(missing.reduce((s, m) => s + m.amount, 0));
    return { missingCount: missing.length, totalMissingAmount, postedCount: 0, failedCount: 0, errors: [] as string[] };
  }

  const slCache = new Map<string, string>();
    let postedCount = 0;
    const errors: string[] = [];

    for (const item of missing) {
      try {
        const slKey = `${item.unitId}|${item.propertyId}`;
        let liabilityCode = slCache.get(slKey);
        if (!liabilityCode) {
          const [sl] = await resolveUnitSl(item.unitId, item.propertyId, '21400', item.unitRef);
          liabilityCode = sl?.sl_code || '21400';
          slCache.set(slKey, liabilityCode);
        }

        // Remove any stale DRAFT/FAILED event left behind from prior partial runs for the exact cheque/unit
        await prisma.$executeRaw`
          DELETE l FROM fin_accounting_event_lines l
          JOIN fin_accounting_events e ON e.id = l.event_id
          WHERE e.status <> 'POSTED'
            AND e.reference_number = ${item.chequeNumber}
            AND e.description = ${`PDC Received – ${item.chequeNumber} – ${item.unitRef}`}`;
        await prisma.$executeRaw`
          DELETE FROM fin_accounting_events
          WHERE status <> 'POSTED'
            AND reference_number = ${item.chequeNumber}
            AND description = ${`PDC Received – ${item.chequeNumber} – ${item.unitRef}`}`;

        await postManualVoucher({
          voucher_date: item.postDate,
          voucher_type: 'Receipt',
          reference_no: item.chequeNumber,
          description: `PDC Received – ${item.chequeNumber} – ${item.unitRef}`,
          property_id: item.propertyId,
          unit_id: item.unitId,
          customer_id: item.customerId,
          lease_id: item.leaseId,
          source_type: 'PDC_EVENT',
          source_id: item.leaseId || String(item.id),
          created_by: userId,
          idempotency_key: `SYNC-PDC-RCV|${item.id}|${item.unitId}|${item.chequeNumber}`,
          lines: [
            {
              account_code: '12900001',
              debit: item.amount,
              credit: 0,
              description: `PDC In Hand – ${item.chequeNumber} – ${item.unitRef}`,
              property_id: item.propertyId,
            },
            {
              account_code: liabilityCode,
              debit: 0,
              credit: item.amount,
              description: `Customer PDC Liability – ${item.unitRef}`,
              property_id: item.propertyId,
            },
          ],
        });
        postedCount += 1;
      } catch (e: any) {
        errors.push(`${item.chequeNumber} (${item.unitRef}): ${e?.message || 'Failed'}`);
      }
    }

  const totalMissingAmount = money2(missing.reduce((s, m) => s + m.amount, 0));
  return {
    missingCount: missing.length,
    totalMissingAmount,
    postedCount,
    failedCount: errors.length,
    errors: errors.slice(0, 15),
  };
}

router.post('/sync-missing-pdc-vouchers', async (req: Request, res: Response) => {
  try {
    const role = (req as any).user?.role as string | undefined;
    if (!dbAllowed(role, 'fin_vouchers', 'write')) {
      return res.status(403).json({ error: 'Not authorized to post PDC vouchers' });
    }
    const result = await runSyncMissingPdcVouchers({
      dryRun: Boolean(req.body?.dryRun),
      userId: (req as any).user?.id ?? null,
    });
    res.json({ data: result });
  } catch (e: any) {
    fail(res, 'sync-missing-pdc-vouchers', e, 'Failed to sync missing PDC ledger entries');
  }
});

/** Keep the posted PDC Received voucher, voucher lines, and accounting event in sync when an In Hand PDC is edited. */
export async function syncEditedPdcVoucher(opts: {
  originalChequeNumber?: string;
  chequeNumber: string;
  unitRef: string;
  amount: number;
}) {
  const newChq = String(opts.chequeNumber || '').trim();
  const origChq = String(opts.originalChequeNumber || newChq).trim();
  const unitRef = String(opts.unitRef || '').trim();
  const amount = money2(opts.amount);
  if (!newChq || !unitRef || amount <= 0) {
    return { updated: 0 };
  }

  const oldDescEn = `PDC Received – ${origChq} – ${unitRef}`;
  const oldDescAscii = `PDC Received - ${origChq} - ${unitRef}`;
  const newDesc = `PDC Received – ${newChq} – ${unitRef}`;
  const newDebitDesc = `PDC In Hand – ${newChq} – ${unitRef}`;

  return prisma.$transaction(async (tx) => {
    const vouchers = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id
        FROM fin_vouchers
       WHERE LOWER(status) = 'posted'
         AND (description = ${oldDescEn} OR description = ${oldDescAscii})`;

    if (vouchers.length === 0) return { updated: 0 };

    for (const v of vouchers) {
      await tx.$executeRaw`
        UPDATE fin_vouchers
           SET total_amount = ${amount},
               reference_no = ${newChq},
               description = ${newDesc}
         WHERE id = ${v.id}`;

      await tx.$executeRaw`
        UPDATE fin_voucher_lines
           SET debit_amount = CASE WHEN debit_amount > 0 THEN ${amount} ELSE 0 END,
               credit_amount = CASE WHEN credit_amount > 0 THEN ${amount} ELSE 0 END,
               description = CASE WHEN debit_amount > 0 THEN ${newDebitDesc} ELSE description END
         WHERE voucher_id = ${v.id}`;

      const events = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM fin_accounting_events WHERE voucher_id = ${v.id}`;
      for (const ev of events) {
        await tx.$executeRaw`
          UPDATE fin_accounting_events
             SET reference_number = ${newChq},
                 description = ${newDesc}
           WHERE id = ${ev.id}`;
        await tx.$executeRaw`
          UPDATE fin_accounting_event_lines
             SET debit = CASE WHEN debit > 0 THEN ${amount} ELSE 0 END,
                 credit = CASE WHEN credit > 0 THEN ${amount} ELSE 0 END,
                 description = CASE WHEN debit > 0 THEN ${newDebitDesc} ELSE description END
           WHERE event_id = ${ev.id}`;
      }
    }

    return { updated: vouchers.length, amount };
  });
}

router.post('/sync-pdc-edit', async (req: Request, res: Response) => {
  try {
    const role = (req as any).user?.role as string | undefined;
    if (!dbAllowed(role, 'fin_pdc_register', 'write') && !dbAllowed(role, 'fin_vouchers', 'write')) {
      return res.status(403).json({ error: 'Not authorized to update PDC ledger entries' });
    }
    const result = await syncEditedPdcVoucher({
      originalChequeNumber: req.body?.originalChequeNumber,
      chequeNumber: req.body?.chequeNumber,
      unitRef: req.body?.unitRef,
      amount: Number(req.body?.amount),
    });
    res.json({ data: result });
  } catch (e: any) {
    fail(res, 'sync-pdc-edit', e, 'Failed to sync edited PDC ledger entry');
  }
});

export default router;
