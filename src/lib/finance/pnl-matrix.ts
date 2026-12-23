export type PnlMatrixRow = { code: string; name: string; amounts: number[]; total: number };

type Ledger = { code: string; name: string; section: "Revenue" | "Expenses"; amount: number };

/** Turns each property's ledger list into rows of ledgers with one amount per property, in the given order. */
export function buildPnlMatrix(properties: Array<{ ledgers: Ledger[] }>) {
  const section = (which: Ledger["section"]): PnlMatrixRow[] => {
    const rows = new Map<string, PnlMatrixRow>();
    properties.forEach((p, i) => p.ledgers.filter((l) => l.section === which).forEach((l) => {
      const row = rows.get(l.code) || { code: l.code, name: l.name, amounts: properties.map(() => 0), total: 0 };
      row.amounts[i] += l.amount;
      row.total += l.amount;
      rows.set(l.code, row);
    }));
    return [...rows.values()].sort((a, b) => a.code.localeCompare(b.code));
  };
  const sum = (name: string, rows: PnlMatrixRow[]): PnlMatrixRow => ({
    code: "",
    name,
    amounts: properties.map((_, i) => rows.reduce((s, r) => s + r.amounts[i], 0)),
    total: rows.reduce((s, r) => s + r.total, 0),
  });
  const income = section("Revenue");
  const expenses = section("Expenses");
  const totalIncome = sum("Total Income (A)", income);
  const totalExpenses = sum("Total Expenses (B)", expenses);
  const net: PnlMatrixRow = {
    code: "",
    name: "Net Profit / Loss (A - B)",
    amounts: totalIncome.amounts.map((n, i) => n - totalExpenses.amounts[i]),
    total: totalIncome.total - totalExpenses.total,
  };
  return { income, expenses, totalIncome, totalExpenses, net };
}
