-- The employee who collected the cash on a receipt (e.g. cash taken in place of a PDC), for the
-- Employee Cash Collection Statement.
ALTER TABLE fin_vouchers ADD COLUMN IF NOT EXISTS collected_by_employee_id VARCHAR(64) NULL;
ALTER TABLE fin_vouchers MODIFY COLUMN collected_by_employee_id VARCHAR(64) NULL; -- holds an employee id, or user:<id> for an admin
ALTER TABLE fin_vouchers ADD COLUMN IF NOT EXISTS collected_by_name VARCHAR(255) NULL;
CREATE INDEX IF NOT EXISTS idx_fin_vouchers_collector ON fin_vouchers (collected_by_employee_id);
