// server/lib/financial-statements.ts
// Layout of the Trial Balance and the Balance Sheet: headings and ledgers in chart-of-accounts order. Pure, no database.

export interface StatementAccount {
  code: string;
  name: string;
  /** Assets | Liabilities | Capital | Revenue | Expenses */
  type: string;
  /** Chart of accounts heading, e.g. "Current Assets". */
  group: string;
  /** Five-digit GL head the ledger belongs to, e.g. 12800 Inventory. */
  headCode: string;
  headName: string;
  debit: number;
  credit: number;
}

export interface StatementHead { code: string; name: string; total: number; ledgers: Array<{ code: string; name: string; amount: number }> }
export interface StatementGroup { name: string; total: number; heads: StatementHead[] }

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

const DEFAULT_GROUP: Record<string, string> = {
  Assets: 'Current Assets', Liabilities: 'Current Liabilities', Capital: 'Capital', Revenue: 'Revenue', Expenses: 'Expenditure',
};

type CoaRow = { account_code: unknown; account_name: unknown; group_name?: unknown };

/** Adds the chart-of-accounts name, heading and GL head to per-account totals. */
export function describeAccounts<T extends { code: string; type: string; debit: number; credit: number; name?: string }>(rows: T[], coa: CoaRow[]): Array<T & StatementAccount> {
  const byCode = new Map(coa.map((r) => [String(r.account_code), r]));
  return rows.map((r) => {
    const own = byCode.get(r.code);
    const headCode = r.code.slice(0, 5);
    const head = byCode.get(headCode);
    return {
      ...r,
      name: String(own?.account_name || r.name || r.code),
      group: String(own?.group_name || head?.group_name || DEFAULT_GROUP[r.type] || r.type).trim(),
      headCode,
      headName: String(head?.account_name || own?.account_name || r.name || headCode),
    };
  });
}

/** An asset ledger with a credit balance is owed by the company, so it is listed under liabilities with its own label. */
function creditBalanceLabel(a: StatementAccount): string {
  if (a.headCode === '12000') return 'Bank Overdraft';
  if (a.headCode === '12413') return 'Customer Advances (tenant overpayments)';
  return `${a.headName} (credit balance)`;
}

function group(entries: Array<{ account: StatementAccount; group: string; headCode: string; headName: string; amount: number }>): StatementGroup[] {
  const groups = new Map<string, { name: string; heads: Map<string, StatementHead> }>();
  for (const e of entries) {
    const g = groups.get(e.group) ?? { name: e.group, heads: new Map<string, StatementHead>() };
    groups.set(e.group, g);
    const h = g.heads.get(e.headCode) ?? { code: e.headCode, name: e.headName, total: 0, ledgers: [] };
    g.heads.set(e.headCode, h);
    h.ledgers.push({ code: e.account.code, name: e.account.name, amount: round2(e.amount) });
    h.total = round2(h.total + e.amount);
  }
  return Array.from(groups.values()).map((g) => {
    const heads = Array.from(g.heads.values());
    return { name: g.name, heads, total: round2(heads.reduce((s, h) => s + h.total, 0)) };
  });
}

export function buildBalanceSheet(accounts: StatementAccount[], netProfit: number) {
  const inOrder = [...accounts].sort((a, b) => a.code.localeCompare(b.code));
  const assets: Parameters<typeof group>[0] = [];
  const liabilities: Parameters<typeof group>[0] = [];
  const reclassified: Parameters<typeof group>[0] = [];
  const equity: Parameters<typeof group>[0] = [];
  for (const a of inOrder) {
    const net = a.debit - a.credit;
    if (Math.abs(net) < 0.005) continue;
    const base = { account: a, group: a.group, headCode: a.headCode, headName: a.headName };
    if (a.type === 'Assets' && net > 0) assets.push({ ...base, amount: net });
    else if (a.type === 'Assets') reclassified.push({ ...base, group: 'Current Liabilities', headName: creditBalanceLabel(a), amount: -net });
    else if (a.type === 'Liabilities') liabilities.push({ ...base, amount: -net });
    else if (a.type === 'Capital') equity.push({ ...base, amount: -net });
  }
  const sum = (groups: StatementGroup[]) => round2(groups.reduce((s, g) => s + g.total, 0));
  const sections = { assets: group(assets), liabilities: group([...liabilities, ...reclassified]), equity: group(equity) };
  const totalAssets = sum(sections.assets);
  const totalLiabilities = sum(sections.liabilities);
  const profit = round2(netProfit);
  const totalEquity = round2(sum(sections.equity) + profit);
  const totalLiabilitiesAndEquity = round2(totalLiabilities + totalEquity);
  return {
    ...sections, netProfit: profit, totalAssets, totalLiabilities, totalEquity, totalLiabilitiesAndEquity,
    isBalanced: Math.abs(totalAssets - totalLiabilitiesAndEquity) < 0.01,
  };
}
