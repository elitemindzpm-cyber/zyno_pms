/** Months covered by one cheque for each payment frequency. */
const MONTHS_PER_CHEQUE: Record<string, number> = {
  monthly: 1,
  quarterly: 3,
  'semi-annually': 6,
  'semi annually': 6,
  semiannually: 6,
  'semi_annually': 6,
  annually: 12,
  annual: 12,
  yearly: 12,
};

/**
 * Default number of PDCs for a lease: lease period divided by the months each cheque covers.
 * 6 months Monthly = 6, 12 months Quarterly = 4, 6 months Semi-Annually = 1.
 */
export function defaultPdcCount(periodMonths: unknown, frequency: unknown): number {
  const months = Math.max(1, Math.round(Number(periodMonths) || 0) || 12);
  const step = MONTHS_PER_CHEQUE[String(frequency ?? 'monthly').trim().toLowerCase()] ?? 1;
  return Math.max(1, Math.ceil(months / step));
}
