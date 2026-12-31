-- Supplier invoices, supplier payments and leases waiting for approval. New table only; no existing data changes.
-- pending_key stops the same request from waiting twice; it is emptied when the request is decided.
CREATE TABLE IF NOT EXISTS `approval_held` (
  `id` VARCHAR(36) NOT NULL DEFAULT (uuid()),
  `document_type` VARCHAR(40) NOT NULL,
  `doc_number` VARCHAR(255) NOT NULL,
  `party` VARCHAR(255) NOT NULL,
  `description` TEXT NULL,
  `amount` DECIMAL(18, 4) NOT NULL,
  `entry_date` VARCHAR(10) NOT NULL,
  `payload` LONGTEXT NOT NULL,
  `status` VARCHAR(20) NOT NULL DEFAULT 'PENDING',
  `pending_key` VARCHAR(255) NULL,
  `result_ref` VARCHAR(255) NULL,
  `created_by` VARCHAR(36) NOT NULL,
  `created_by_name` VARCHAR(255) NOT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `tenant_id` VARCHAR(36) NOT NULL DEFAULT 'a0000000-0000-0000-0000-000000000001',
  PRIMARY KEY (`id`),
  UNIQUE KEY `approval_held_pending_key` (`tenant_id`, `pending_key`),
  KEY `idx_approval_held_status` (`tenant_id`, `document_type`, `status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
