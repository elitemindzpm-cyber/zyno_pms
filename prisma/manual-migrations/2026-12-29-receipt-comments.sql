-- Comments on receipts that have no voucher record (cheque, deposit and guarantee rows built on screen).
CREATE TABLE IF NOT EXISTS fin_receipt_comments (
  receipt_key VARCHAR(191) NOT NULL PRIMARY KEY,
  comment     VARCHAR(1000) NOT NULL,
  updated_by  VARCHAR(64) NULL,
  updated_at  DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  tenant_id   VARCHAR(36) NOT NULL DEFAULT 'a0000000-0000-0000-0000-000000000001',
  INDEX idx_fin_receipt_comments_tenant (tenant_id)
);
