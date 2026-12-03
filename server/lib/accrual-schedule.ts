// server/lib/accrual-schedule.ts
// Pure schedule generator for recurring expense accruals (30-day month basis, month-end posting dates,
// rounding remainder absorbed on the final installment).

import { money } from './money';

export type AccrualFrequency = 'Monthly' | 'Quarterly' | 'Yearly';

export interface AccrualScheduleInput {
  frequency: AccrualFrequency | string;
  period_from: string;
  period_to: string;
  total_amount: number;
  description: string;
}

export interface AccrualScheduleLinePreview {
  line_number: number;
  posting_date: string;
  period_label: string;
  days_count: number;
  amount: number;
  description: string;
}

const MONTH_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

const FREQ_CHUNK_MONTHS: Record<AccrualFrequency, number> = {
  Monthly: 1,
  Quarterly: 3,
  Yearly: 12,
};

/** Parse and strictly validate a YYYY-MM-DD calendar date. */
export function parseIsoDateParts(raw: string): { year: number; month: number; day: number; iso: string } {
  const s = String(raw || '').trim().slice(0, 10);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) throw new Error(`Invalid date "${raw}" (expected YYYY-MM-DD)`);
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12) throw new Error(`Invalid month in date "${s}"`);
  const maxDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day < 1 || day > maxDay) throw new Error(`Invalid day in date "${s}"`);
  return { year, month, day, iso: s };
}

export function normalizeFrequency(raw: string): AccrualFrequency {
  const norm = String(raw || '').trim().toLowerCase();
  if (norm === 'monthly') return 'Monthly';
  if (norm === 'quarterly') return 'Quarterly';
  if (norm === 'yearly' || norm === 'annual' || norm === 'annually') return 'Yearly';
  throw new Error(`Invalid frequency "${raw}". Must be Monthly, Quarterly, or Yearly.`);
}

interface MonthSlice {
  year: number;
  month: number;
  days30: number;
  monthEndDate: string;
}

function buildMonthSlices(
  from: { year: number; month: number; day: number },
  to: { year: number; month: number; day: number },
): MonthSlice[] {
  const slices: MonthSlice[] = [];
  let y = from.year;
  let m = from.month;

  while (y < to.year || (y === to.year && m <= to.month)) {
    const actualDaysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const sliceStart = y === from.year && m === from.month ? from.day : 1;
    const sliceEnd = y === to.year && m === to.month ? to.day : actualDaysInMonth;

    // 30-day convention per month: full calendar month = 30 days; partial month pro-rated on 30-day scale.
    const effStart = sliceStart === 1 ? 1 : Math.min(sliceStart, 30);
    const effEnd = sliceEnd === actualDaysInMonth ? 30 : Math.min(sliceEnd, 30);
    const days30 = Math.max(1, effEnd - effStart + 1);

    const monthEndDate = `${y}-${String(m).padStart(2, '0')}-${String(actualDaysInMonth).padStart(2, '0')}`;
    slices.push({ year: y, month: m, days30, monthEndDate });

    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return slices;
}

function formatPeriodLabel(first: MonthSlice, last: MonthSlice): string {
  const firstAbbr = MONTH_ABBR[first.month - 1];
  const lastAbbr = MONTH_ABBR[last.month - 1];
  if (first.year === last.year && first.month === last.month) {
    return `${firstAbbr} ${first.year}`;
  }
  if (first.year === last.year) {
    return `${firstAbbr}–${lastAbbr} ${last.year}`;
  }
  return `${firstAbbr} ${first.year}–${lastAbbr} ${last.year}`;
}

/**
 * Generates the accrual installment schedule from setup parameters.
 * - Month-end posting date on every installment
 * - 30-day month basis for partial start/end months
 * - Rounding difference absorbed on the final installment
 * - Period label appended to description (e.g. "Monthly Rent for OA20 – Jan 2027")
 */
export function buildAccrualSchedule(input: AccrualScheduleInput): {
  frequency: AccrualFrequency;
  period_from: string;
  period_to: string;
  total_amount: number;
  total_days: number;
  lines: AccrualScheduleLinePreview[];
} {
  const frequency = normalizeFrequency(input.frequency);
  const from = parseIsoDateParts(input.period_from);
  const to = parseIsoDateParts(input.period_to);
  if (from.iso > to.iso) {
    throw new Error('Period To must be on or after Period From.');
  }

  const totalAmount = money(input.total_amount);
  if (!(totalAmount > 0)) {
    throw new Error('Amount must be greater than zero.');
  }

  const baseDesc = String(input.description || '').trim();
  if (!baseDesc) {
    throw new Error('Description is required.');
  }

  const slices = buildMonthSlices(from, to);
  const chunkSize = FREQ_CHUNK_MONTHS[frequency];
  const chunks: Array<{ slices: MonthSlice[]; days: number; postingDate: string; periodLabel: string }> = [];

  for (let i = 0; i < slices.length; i += chunkSize) {
    const group = slices.slice(i, i + chunkSize);
    const first = group[0];
    const last = group[group.length - 1];
    const days = group.reduce((s, x) => s + x.days30, 0);
    chunks.push({
      slices: group,
      days,
      postingDate: last.monthEndDate,
      periodLabel: formatPeriodLabel(first, last),
    });
  }

  const totalDays = chunks.reduce((s, c) => s + c.days, 0);
  const lines: AccrualScheduleLinePreview[] = [];
  let allocated = 0;

  for (let idx = 0; idx < chunks.length; idx += 1) {
    const chunk = chunks[idx];
    const isLast = idx === chunks.length - 1;
    const amount = isLast
      ? money(totalAmount - allocated)
      : money((totalAmount * chunk.days) / totalDays);
    allocated = money(allocated + amount);

    lines.push({
      line_number: idx + 1,
      posting_date: chunk.postingDate,
      period_label: chunk.periodLabel,
      days_count: chunk.days,
      amount,
      description: `${baseDesc} – ${chunk.periodLabel}`,
    });
  }

  return {
    frequency,
    period_from: from.iso,
    period_to: to.iso,
    total_amount: totalAmount,
    total_days: totalDays,
    lines,
  };
}
