-- Goods returns (GRR) against posted receipts. New tables only; no existing data changes.
CREATE TABLE IF NOT EXISTS `proc_goods_returns` (
  `id` VARCHAR(36) NOT NULL DEFAULT (uuid()),
  `grr_number` VARCHAR(100) NOT NULL,
  `goods_receipt_id` VARCHAR(36) NOT NULL,
  `purchase_order_id` VARCHAR(36) NOT NULL,
  `vendor_id` INT NOT NULL,
  `return_date` DATE NOT NULL,
  `settlement` VARCHAR(20) NOT NULL,
  `reason` TEXT NOT NULL,
  `total_amount` DECIMAL(18, 4) NOT NULL,
  `voucher_number` VARCHAR(100) NULL,
  `supplier_account_code` VARCHAR(50) NULL,
  `stock_account_code` VARCHAR(50) NULL,
  `created_by` VARCHAR(36) NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `tenant_id` VARCHAR(36) NOT NULL DEFAULT 'a0000000-0000-0000-0000-000000000001',
  PRIMARY KEY (`id`),
  UNIQUE KEY `proc_goods_returns_grr_number_key` (`grr_number`),
  KEY `idx_proc_grr_grn` (`goods_receipt_id`),
  KEY `idx_proc_goods_returns_tenant` (`tenant_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS `proc_grr_lines` (
  `id` VARCHAR(36) NOT NULL DEFAULT (uuid()),
  `goods_return_id` VARCHAR(36) NOT NULL,
  `grn_line_id` VARCHAR(36) NOT NULL,
  `purchase_order_line_id` VARCHAR(36) NOT NULL,
  `line_no` INT NOT NULL,
  `item_code` TEXT NULL,
  `item_name` TEXT NOT NULL,
  `uom` TEXT NULL,
  `quantity` DECIMAL(18, 4) NOT NULL,
  `unit_rate` DECIMAL(18, 4) NOT NULL,
  `amount` DECIMAL(18, 4) NOT NULL,
  `tenant_id` VARCHAR(36) NOT NULL DEFAULT 'a0000000-0000-0000-0000-000000000001',
  PRIMARY KEY (`id`),
  KEY `idx_proc_grr_lines_grr` (`goods_return_id`),
  KEY `idx_proc_grr_lines_grn_line` (`grn_line_id`),
  KEY `idx_proc_grr_lines_tenant` (`tenant_id`),
  CONSTRAINT `proc_grr_line_grr_fk` FOREIGN KEY (`goods_return_id`) REFERENCES `proc_goods_returns` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
