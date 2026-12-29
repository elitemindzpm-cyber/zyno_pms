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
| `apply-confirmed-move-outs.ts` | 2026-12-21 | Closed 10 leases with their end date as move-out date (OA24-03, BO61-47, MS80-26, BO61-39, PQ50-405, MN30-02, PQ50-504, MN31-301, MN31-403, PQ50-305; PQ50-205 left open) and set OS41-17, PQ50-306, OA24-05, OA25-04, PQ50-205, PQ50-305 to Available with tenant fields cleared. |
| `release-vacated-units.ts` | 2026-12-21 | Set BO61-39, MN31-301 and MN31-403 to Available (leases closed with a move-out date, unit still Occupied). |
| `receivable-journal-dimensions.ts` | 2026-12-21 | Stamped customer and lease (from unit + voucher date) on the Tenant Receivables lines of 554 cheque-clearing / bank-transfer Journal vouchers that had a unit but no customer or lease. Left 63-8 (no lease on that date), 1000035-22 and 150504-3 (two overlapping leases). |
| `pq50-502-cheque-credits.ts` | 2026-12-21 | Stamped the two PQ50-502 cheque credits (1000011-37, 1000012-42; 7,108 each) with lease LS-2026-329 (Charly Joseph Wehbe). |
| `delete-test-procurement.ts` | 2026-12-28 | Deleted test documents PR-2026-000002/000003, PO-2026-000003/004/009/012/013 and 8 GRNs with their 12 vouchers, 4 unpaid supplier invoices and stock item ITEM-0005 (net QAR 11,075 off stock and supplier payables). The backup is kept outside the repo. |
| `repair-asset-masters.ts` | 2026-12-29 | Re-saved the master lists and mandatory flags, which were encoded twice, and added the 6 asset categories and 31 subcategories already used on assets to the masters. Backup: `Documents/asset-masters-backup-2026-12-29.json`. |
| `correct-bk96-11-pq50-401.ts` | 2026-12-29 | On client confirmation: reopened SLT-BK96-11-R2 (ACTIVE, move-out cleared, BK96-11 Occupied) and changed the move-out date of LS-2026-320 (PQ50-401) from 2026-12-12 to 2026-11-30. Backup kept outside the repo. |
| `restore-pq50-303-cheques-extend-mn31.ts` | 2026-12-29 | On client confirmation: restored the 13 PQ50-303 cheques (150561-150573, QAR 88,400) to In Hand, reversing JV-2026-000081 with JV-2026-000194; reopened LS-2026-114 (MN31-301) and LS-2026-119 (MN31-403), extended to 2027-01-14 at QAR 5,800 a month (total 75,400), units Occupied. Backup: `Documents/pq50-303-mn31-backup-2026-12-29.json`. |
