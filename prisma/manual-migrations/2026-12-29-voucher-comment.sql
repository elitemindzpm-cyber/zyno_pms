-- Comment typed on a Payment / Receipt / Journal Voucher, printed on the voucher under the letterhead.
ALTER TABLE fin_vouchers
  ADD COLUMN IF NOT EXISTS voucher_comment VARCHAR(1000) NULL;
