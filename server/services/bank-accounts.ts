// server/services/bank-accounts.ts
// Keeps company bank accounts (fin_bank_accounts) and their GL 12000 sub-ledgers
// synchronized across coa_sl, fin_coa_accounts, and erp_chart_of_accounts.
import prisma, { txn } from '../lib/prisma';

export const BANK_GL_PARENT = '12000';
export const BANK_GL_FIRST = 12000001;

function httpError(status: number, message: string) {
  return Object.assign(new Error(message), { status });
}

type TxClient = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

async function nextAvailableBankGlCode(tx: TxClient): Promise<string> {
  const [usedAccounts, usedSl, usedFin, usedErp] = await Promise.all([
    tx.fin_bank_accounts.findMany({ where: { gl_code: { not: null } }, select: { gl_code: true } }),
    tx.coa_sl.findMany({ where: { gl_code: BANK_GL_PARENT }, select: { code: true } }),
    tx.fin_coa_accounts.findMany({ where: { account_code: { startsWith: BANK_GL_PARENT } }, select: { account_code: true } }),
    tx.erp_chart_of_accounts.findMany({ where: { gl_code: BANK_GL_PARENT }, select: { code: true } }),
  ]);
  const allCodes = [
    ...usedAccounts.map((r) => Number(r.gl_code)),
    ...usedSl.map((r) => Number(r.code)),
    ...usedFin.map((r) => Number(r.account_code)),
    ...usedErp.map((r) => Number(r.code)),
  ].filter((n) => Number.isFinite(n));
  const highest = allCodes.reduce((m, n) => Math.max(m, n), BANK_GL_FIRST - 1);
  return String(highest + 1);
}

/**
 * Synchronizes bank accounts onto coa_sl, fin_coa_accounts, and erp_chart_of_accounts
 * using `<bank.name> - <account_title>`. Safe to call inside an existing transaction.
 */
export async function syncBankAccountsToCoa(
  tx: TxClient,
  filter?: { accountIds?: number[]; bankIds?: number[] },
): Promise<{ synced: Array<{ accountId: number; glCode: string; coaName: string }> }> {
  const where: any = {};
  if (filter?.accountIds?.length) where.id = { in: filter.accountIds };
  if (filter?.bankIds?.length) where.bank_id = { in: filter.bankIds };

  const accounts = await tx.fin_bank_accounts.findMany({
    where,
    include: { fin_banks: true },
    orderBy: { id: 'asc' },
  });
  if (!accounts.length) return { synced: [] };

  const [parentGl, parentFin] = await Promise.all([
    tx.coa_gl.findUnique({
      where: { code: BANK_GL_PARENT },
      include: { coa_classes: true, coa_groups: true, coa_types: true },
    }),
    tx.fin_coa_accounts.findUnique({ where: { account_code: BANK_GL_PARENT } }),
  ]);
  if (!parentGl) throw httpError(422, `GL ${BANK_GL_PARENT} (Bank) is not in the Chart of Accounts.`);
  if (!parentFin) throw httpError(422, `GL ${BANK_GL_PARENT} (Bank) is missing from the posting chart.`);

  const typeName = parentGl.coa_types?.name || parentFin.account_type || 'Assets';
  const groupName = parentGl.coa_groups?.name || parentFin.group_name || 'Current Assets';
  const className = parentGl.coa_classes?.name || parentFin.class_name || 'Bank';

  // Ensure the parent GL row exists in erp_chart_of_accounts for FK erp_coa_gl_code_fk.
  const existingErpGl = await tx.erp_chart_of_accounts.findUnique({ where: { code: BANK_GL_PARENT } });
  if (!existingErpGl) {
    await tx.erp_chart_of_accounts.create({
      data: {
        code: BANK_GL_PARENT,
        name: parentGl.name,
        type: typeName,
        type_code: parentGl.type_code,
        type_name: typeName,
        group_code: parentGl.group_code,
        group_name: groupName,
        class_code: parentGl.class_code,
        class_name: className,
        gl_code: null,
        gl_name: parentGl.name,
        sl_code: null,
        sl_name: null,
      },
    });
  }

  const synced: Array<{ accountId: number; glCode: string; coaName: string }> = [];

  for (const acc of accounts) {
    const bankName = acc.fin_banks?.name?.trim();
    const title = String(acc.account_title || '').trim();
    if (!bankName || !title) continue;

    let glCode = String(acc.gl_code || '').trim();
    if (!glCode) {
      glCode = await nextAvailableBankGlCode(tx);
      await tx.fin_bank_accounts.update({
        where: { id: acc.id },
        data: { gl_code: glCode },
      });
    }

    const coaName = `${bankName} - ${title}`;

    const existingSl = await tx.coa_sl.findUnique({ where: { code: glCode } });
    if (existingSl) {
      await tx.coa_sl.update({
        where: { code: glCode },
        data: { name: coaName, updated_at: new Date() },
      });
    } else {
      await tx.coa_sl.create({
        data: {
          gl_id: parentGl.id,
          class_id: parentGl.class_id,
          group_id: parentGl.group_id,
          type_id: parentGl.type_id,
          gl_code: parentGl.code,
          class_code: parentGl.class_code,
          group_code: parentGl.group_code,
          type_code: parentGl.type_code,
          code: glCode,
          name: coaName,
          normal_balance: parentGl.normal_balance,
          is_active: true,
        },
      });
    }

    const existingFin = await tx.fin_coa_accounts.findUnique({ where: { account_code: glCode } });
    if (existingFin) {
      await tx.fin_coa_accounts.update({
        where: { account_code: glCode },
        data: { account_name: coaName, updated_at: new Date() },
      });
    } else {
      await tx.fin_coa_accounts.create({
        data: {
          account_code: glCode,
          account_name: coaName,
          account_type: parentFin.account_type,
          parent_id: parentFin.id,
          parent_account_id: parentFin.id,
          group_name: parentFin.group_name,
          class_name: parentFin.class_name,
          account_level: 'SL',
          is_active: true,
        },
      });
    }

    const existingErp = await tx.erp_chart_of_accounts.findUnique({ where: { code: glCode } });
    if (existingErp) {
      await tx.erp_chart_of_accounts.update({
        where: { code: glCode },
        data: {
          name: coaName,
          gl_code: BANK_GL_PARENT,
          gl_name: parentGl.name,
          sl_code: glCode,
          sl_name: coaName,
        },
      });
    } else {
      await tx.erp_chart_of_accounts.create({
        data: {
          code: glCode,
          name: coaName,
          type: typeName,
          type_code: parentGl.type_code,
          type_name: typeName,
          group_code: parentGl.group_code,
          group_name: groupName,
          class_code: parentGl.class_code,
          class_name: className,
          gl_code: BANK_GL_PARENT,
          gl_name: parentGl.name,
          sl_code: glCode,
          sl_name: coaName,
        },
      });
    }

    synced.push({ accountId: acc.id, glCode, coaName });
  }

  return { synced };
}

export async function createBankAccountWithCoa(input: {
  bank_id: number;
  account_number: string;
  account_title: string;
  currency?: string;
}) {
  const bankId = Number(input.bank_id);
  const accountNumber = String(input.account_number ?? '').trim();
  const accountTitle = String(input.account_title ?? '').trim();
  const currency = String(input.currency ?? 'QAR').trim().toUpperCase() || 'QAR';

  if (!Number.isInteger(bankId) || bankId <= 0) throw httpError(400, 'bank_id is required');
  if (!accountNumber || !accountTitle) throw httpError(400, 'Account number and account title are required');
  if (currency !== 'QAR') throw httpError(400, 'Only QAR bank accounts are supported');

  return txn(async (tx) => {
    const bank = await tx.fin_banks.findUnique({ where: { id: bankId } });
    if (!bank) throw httpError(404, 'Bank not found');

    const duplicate = await tx.fin_bank_accounts.findUnique({ where: { account_number: accountNumber } });
    if (duplicate) throw httpError(409, `Account number ${accountNumber} already exists`);

    const glCode = await nextAvailableBankGlCode(tx);

    const account = await tx.fin_bank_accounts.create({
      data: {
        bank_id: bankId,
        account_number: accountNumber,
        account_title: accountTitle,
        currency,
        opening_balance: 0,
        gl_code: glCode,
      },
    });

    await syncBankAccountsToCoa(tx, { accountIds: [account.id] });

    const [coaSl, finSl] = await Promise.all([
      tx.coa_sl.findUnique({ where: { code: glCode } }),
      tx.fin_coa_accounts.findUnique({ where: { account_code: glCode } }),
    ]);

    return {
      account,
      glCode,
      bankName: bank.name,
      coaSlId: coaSl?.id ?? null,
      finAccountId: finSl?.id ?? null,
    };
  });
}

export async function updateBankAccountWithCoa(
  id: number,
  input: {
    bank_id?: number | string;
    account_number?: string;
    account_title?: string;
    currency?: string;
    opening_balance?: number | string;
    status?: string;
  },
) {
  if (!Number.isInteger(id) || id <= 0) throw httpError(400, 'Valid bank account id is required');

  return txn(async (tx) => {
    const existing = await tx.fin_bank_accounts.findUnique({ where: { id } });
    if (!existing) throw httpError(404, `Bank account ${id} not found`);

    const data: Record<string, any> = {};
    if (input.bank_id !== undefined && input.bank_id !== null && String(input.bank_id).trim() !== '') {
      const bankId = Number(input.bank_id);
      if (!Number.isInteger(bankId) || bankId <= 0) throw httpError(400, 'Valid bank_id is required');
      const bank = await tx.fin_banks.findUnique({ where: { id: bankId } });
      if (!bank) throw httpError(404, 'Selected bank was not found');
      data.bank_id = bankId;
    }
    if (input.account_number !== undefined) {
      const numStr = String(input.account_number).trim();
      if (!numStr) throw httpError(400, 'Account number cannot be empty');
      data.account_number = numStr;
    }
    if (input.account_title !== undefined) {
      const titleStr = String(input.account_title).trim();
      if (!titleStr) throw httpError(400, 'Account title cannot be empty');
      data.account_title = titleStr;
    }
    if (input.currency !== undefined) {
      data.currency = String(input.currency).trim().toUpperCase() || 'QAR';
    }
    if (input.opening_balance !== undefined) {
      data.opening_balance = Number(input.opening_balance) || 0;
    }
    if (input.status !== undefined) {
      data.status = String(input.status).trim() || 'Active';
    }

    const updated = await tx.fin_bank_accounts.update({
      where: { id },
      data,
    });

    const { synced } = await syncBankAccountsToCoa(tx, { accountIds: [id] });
    return {
      account: updated,
      coa: synced[0] ?? null,
    };
  });
}
