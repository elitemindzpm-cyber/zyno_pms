-- Draft / Posted workflow for manual Journal Vouchers and Payable Invoices.
-- DRAFT  = recorded in the ledger (reflected in the financials) and editable.
-- POSTED = locked; must be returned to DRAFT before it can be edited.
-- NULL   = legacy / system voucher, treated as POSTED.
ALTER TABLE fin_vouchers ADD COLUMN entry_state VARCHAR(10) NULL;
