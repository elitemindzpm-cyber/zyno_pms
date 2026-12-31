-- User-based menu access and approval workflows. New tables only; no existing data changes.
-- A user without a row in user_access_rights keeps everything their role allows.
CREATE TABLE IF NOT EXISTS `user_access_rights` (
  `id` VARCHAR(36) NOT NULL DEFAULT (uuid()),
  `user_id` VARCHAR(36) NOT NULL,
  `allowed_keys` LONGTEXT NOT NULL,
  `updated_by` VARCHAR(36) NULL,
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `tenant_id` VARCHAR(36) NOT NULL DEFAULT 'a0000000-0000-0000-0000-000000000001',
  PRIMARY KEY (`id`),
  UNIQUE KEY `user_access_rights_user_key` (`user_id`),
  KEY `idx_user_access_rights_tenant` (`tenant_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS `approval_workflows` (
  `id` VARCHAR(36) NOT NULL DEFAULT (uuid()),
  `name` VARCHAR(255) NOT NULL,
  `document_type` VARCHAR(40) NOT NULL,
  `is_active` BOOLEAN NOT NULL DEFAULT FALSE,
  `steps` LONGTEXT NOT NULL,
  `updated_by` VARCHAR(36) NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `tenant_id` VARCHAR(36) NOT NULL DEFAULT 'a0000000-0000-0000-0000-000000000001',
  PRIMARY KEY (`id`),
  KEY `idx_approval_workflows_type` (`tenant_id`, `document_type`, `is_active`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- One row per decision, in order. Never edited, so it is also the approval history.
CREATE TABLE IF NOT EXISTS `approval_decisions` (
  `seq` INT NOT NULL AUTO_INCREMENT,
  `workflow_id` VARCHAR(36) NOT NULL,
  `document_type` VARCHAR(40) NOT NULL,
  `document_id` VARCHAR(36) NOT NULL,
  `step_id` VARCHAR(36) NOT NULL,
  `step_name` VARCHAR(255) NOT NULL,
  `decision` VARCHAR(20) NOT NULL,
  `amount` DECIMAL(18, 4) NOT NULL,
  `decided_by` VARCHAR(36) NOT NULL,
  `decided_by_name` VARCHAR(255) NOT NULL,
  `comment` TEXT NULL,
  `decided_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `tenant_id` VARCHAR(36) NOT NULL DEFAULT 'a0000000-0000-0000-0000-000000000001',
  PRIMARY KEY (`seq`),
  KEY `idx_approval_decisions_document` (`tenant_id`, `document_type`, `document_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
