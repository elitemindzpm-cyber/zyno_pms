-- Cheque number / date on payment (and receipt) vouchers, used by Bank Reconciliation.
ALTER TABLE fin_vouchers ADD COLUMN cheque_number VARCHAR(64) NULL, ADD COLUMN cheque_date DATE NULL;
-- Bank lines ticked as cleared (presented on the bank statement) in a reconciliation.
CREATE TABLE IF NOT EXISTS fin_bank_rec_clearances (
  voucher_line_id VARCHAR(36) NOT NULL PRIMARY KEY,
  bank_code VARCHAR(32) NOT NULL,
  cleared_date DATE NOT NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  KEY idx_bank_rec_bank (bank_code)
);
