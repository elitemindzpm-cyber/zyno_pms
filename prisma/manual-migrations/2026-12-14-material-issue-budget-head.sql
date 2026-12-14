-- Budget head -> expense ledger account, and the work context of each material issue.
ALTER TABLE fin_budget_heads ADD COLUMN IF NOT EXISTS account_code VARCHAR(20) NULL;
ALTER TABLE material_usage ADD COLUMN IF NOT EXISTS item_code VARCHAR(100) NULL;
ALTER TABLE material_usage ADD COLUMN IF NOT EXISTS work_order_ref VARCHAR(64) NULL;
ALTER TABLE material_usage ADD COLUMN IF NOT EXISTS budget_head_code VARCHAR(64) NULL;
ALTER TABLE material_usage ADD COLUMN IF NOT EXISTS property VARCHAR(255) NULL;
ALTER TABLE material_usage ADD COLUMN IF NOT EXISTS unit_ref VARCHAR(100) NULL;
ALTER TABLE material_usage ADD COLUMN IF NOT EXISTS issued_to VARCHAR(255) NULL;
ALTER TABLE material_usage ADD COLUMN IF NOT EXISTS remarks VARCHAR(500) NULL;
ALTER TABLE material_usage ADD COLUMN IF NOT EXISTS voucher_ref VARCHAR(64) NULL;
ALTER TABLE maintenance_work_orders ADD COLUMN IF NOT EXISTS budget_head_code VARCHAR(64) NULL;
