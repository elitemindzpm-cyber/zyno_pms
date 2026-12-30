-- Comments on account lines of the property-wise trial balance: one per property and account.
CREATE TABLE IF NOT EXISTS fin_tb_notes (
  property     VARCHAR(191) NOT NULL,
  account_code VARCHAR(50)  NOT NULL,
  note         VARCHAR(1000) NOT NULL,
  updated_by   VARCHAR(64) NULL,
  updated_at   DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  tenant_id    VARCHAR(36) NOT NULL DEFAULT 'a0000000-0000-0000-0000-000000000001',
  PRIMARY KEY (tenant_id, property, account_code)
);
