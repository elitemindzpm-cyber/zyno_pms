/**
 * Store movements and stock on a date, worked out from the goods receipts and material issues.
 * The quantity held today is the fixed point: the balance on an earlier date is today's quantity with every
 * later movement taken back out.
 */
export interface StockMovement {
  code: string;
  date: string; // YYYY-MM-DD
  quantity: number; // positive received, negative issued
  type: "receipt" | "issue" | "return"; // return: sent back to the supplier
  ref: string;
  detail: string;
}

export interface ReceivedLine {
  code?: string | null;
  quantity?: unknown;
  date?: unknown;
  grnNumber?: string | null;
  supplier?: string | null;
}

export interface IssuedLine {
  code?: string | null;
  quantity?: unknown;
  date?: unknown;
  workOrder?: string | null;
  place?: string | null;
  issuedTo?: string | null;
}

const day = (v: unknown) => String(v ?? "").slice(0, 10);
const round = (n: number) => Math.round(n * 10000) / 10000;

/** Pass only lines that went into the store: not fixed assets, not services. A return is a line with a negative quantity. */
export function stockMovements(received: ReceivedLine[], issued: IssuedLine[]): StockMovement[] {
  const inward: StockMovement[] = received.map((r) => ({
    code: String(r.code || ""),
    date: day(r.date),
    // The store counts whole units, the same as the receipt does.
    quantity: Math.floor(Number(r.quantity) || 0),
    type: Number(r.quantity) < 0 ? ("return" as const) : ("receipt" as const),
    ref: r.grnNumber || "Goods receipt",
    detail: Number(r.quantity) < 0
      ? (r.supplier ? `Returned to ${r.supplier}` : "Returned to supplier")
      : r.supplier ? `Received from ${r.supplier}` : "Goods received",
  }));
  const outward: StockMovement[] = issued.map((i) => ({
    code: String(i.code || ""),
    date: day(i.date),
    quantity: -(Number(i.quantity) || 0),
    type: "issue" as const,
    ref: i.workOrder || "Material issue",
    detail: [i.place, i.issuedTo].filter(Boolean).join(" · ") || "Issued from store",
  }));
  return [...inward, ...outward]
    .filter((m) => m.code && m.quantity !== 0)
    .sort((a, b) => a.date.localeCompare(b.date) || b.quantity - a.quantity);
}

export interface StockPosition {
  /** Held at the end of the chosen date. */
  onHand: number;
  received: number;
  issued: number;
  /** Stock that no receipt or issue accounts for (entered directly). */
  opening: number;
  movements: StockMovement[];
}

export function stockPosition(code: string, onHandToday: number, all: StockMovement[], asOf?: string): StockPosition {
  const mine = all.filter((m) => m.code === code);
  const upTo = asOf ? mine.filter((m) => m.date <= asOf) : mine;
  const sum = (rows: StockMovement[]) => round(rows.reduce((s, m) => s + m.quantity, 0));
  const opening = round(onHandToday - sum(mine));
  return {
    onHand: round(opening + sum(upTo)),
    received: sum(upTo.filter((m) => m.type !== "issue")), // net of what was sent back
    issued: -sum(upTo.filter((m) => m.type === "issue")) || 0,
    opening,
    movements: upTo,
  };
}
