/**
 * Split payments on a purchase order: each line is a share of the order with its own stage, payment terms and mode
 * (50% advance by bank transfer, 25% on dispatch, 25% on delivery by cheque ...).
 * The schedule is saved as readable text in the order's payment terms, so it prints and shows everywhere those do.
 */
export interface PaymentSplit {
  id: string;
  stage: string;
  percent: number;
  terms: string;
  mode: string;
}

export const PAYMENT_STAGES = ["Full payment", "Advance", "On dispatch", "On delivery", "On installation", "After acceptance", "Balance"];
export const PAYMENT_TERMS = ["Immediate", "Net 7 Days", "Net 14 Days", "Net 30 Days", "Net 45 Days", "Net 60 Days", "Net 90 Days"];
export const PAYMENT_MODES = ["Bank Transfer", "Cheque", "Cash", "Credit Card", "Direct Debit / Online Portal"];

let seq = 0;
export function newSplit(p: Partial<PaymentSplit> = {}): PaymentSplit {
  return { id: `split-${++seq}`, stage: "Balance", percent: 0, terms: "Immediate", mode: "Bank Transfer", ...p };
}

export function defaultSchedule(terms = "Net 30 Days", mode = "Bank Transfer"): PaymentSplit[] {
  return [newSplit({ stage: "Full payment", percent: 100, terms, mode })];
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export const totalPercent = (lines: PaymentSplit[]) => round2(lines.reduce((s, l) => s + (Number(l.percent) || 0), 0));

/** Why the schedule cannot be used, or null when it is fine. */
export function scheduleError(lines: PaymentSplit[]): string | null {
  if (!lines.length) return "Add at least one payment line.";
  if (lines.some((l) => !(Number(l.percent) > 0))) return "Every payment line needs a percentage above zero.";
  if (lines.some((l) => !l.stage || !l.terms || !l.mode)) return "Every payment line needs a stage, terms and a mode.";
  const total = totalPercent(lines);
  return total === 100 ? null : `The payment lines add up to ${total}%. They must add up to 100%.`;
}

/** Amount of each line; the last one takes the rounding, so the lines always add up to the order total. */
export function scheduleAmounts(lines: PaymentSplit[], total: number): number[] {
  const out = lines.map((l) => round2((total * (Number(l.percent) || 0)) / 100));
  if (out.length && totalPercent(lines) === 100) out[out.length - 1] = round2(total - out.slice(0, -1).reduce((s, n) => s + n, 0));
  return out;
}

export function describeSchedule(lines: PaymentSplit[]): string {
  return lines.map((l) => `${round2(Number(l.percent) || 0)}% ${l.stage} (${l.terms}, ${l.mode})`).join("; ");
}
