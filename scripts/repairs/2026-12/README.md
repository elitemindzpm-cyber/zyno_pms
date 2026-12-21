# Data repairs, December 2026

One-off scripts that were run once against the live `pms_db`. Kept as a record of what was changed and why;
do not run them again.

| Script | Run on | What it changed |
|---|---|---|
| `stuck-leases.ts` | 2026-12-13 | Closed 26 leases left ACTIVE after check-out had released their unit; cancelled their 24 In Hand cheques (QAR 134,700) with the usual Dr 21400001 / Cr 12900001 entry. |
| `1000023.ts` | 2026-12-14 | Posted the missing bank-deposit leg of cheque 1000023 (OS41-24, QAR 3,692) to CBQ 12000002 on 2026-11-01 (voucher 1000023-23). |
| `csh-rec-1000069.ts` | 2026-12-14 | Moved the cash line of CSH-REC-1000069 (QAR 4,900) from "Cash - OS40-44" (121002713) to Cash In Hand (12100001). |
| `csh-rec-1000069-collector.ts` | 2026-12-14 | Tagged CSH-REC-1000069 as collected by Admin (alameenadmin@yopmail.com). |
| `receipt-voucher-dimensions.ts` | 2026-12-20 | Stamped unit, customer, lease and property on the ledger lines of 43 Receipt Vouchers (RV-2026-000019 to 000074) that had none, so they reach the customer statement and receivables ageing. |
| `merge-qatar-cool-ledger.ts` | 2026-12-21 | Moved the one posting (PV-2026-000024, debit 26,895) from the duplicate supplier ledger 21000113 to 21000011 Qatar Cool, and deactivated 21000113. |
| `receipt-voucher-dimensions.ts` (second run) | 2026-12-21 | Stamped unit, customer, lease and property on RV-2026-000075 to 000085 (11 receipts posted before the fix was live). |
| `close-oa25-13-old-lease.ts` | 2026-12-21 | Closed lease LS-2026-226 (QATAR KENTZ, OA25-13) with move-out date 30-09-2026. |
| `renumber-vendor-codes.ts` | 2026-12-21 | Renumbered the 17 vendors VND-0001 to VND-0017 in creation order. |
| `unit-status-from-leases.ts` | 2026-12-21 | Set OS41-09, NA71-21, PQ50-303 and OA25-13 to Occupied with their current lease and tenant (they were Available while leased). |
| `pq50-502-cheque-credits.ts` | 2026-12-21 | Stamped the two PQ50-502 cheque credits (1000011-37, 1000012-42; 7,108 each) with lease LS-2026-329 (Charly Joseph Wehbe). |
