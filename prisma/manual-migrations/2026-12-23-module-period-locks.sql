-- Department-wise period closing. A month with no row is open, so applying this closes nothing.
CREATE TABLE IF NOT EXISTS module_period_locks (
  id                  VARCHAR(36)  NOT NULL DEFAULT (uuid()),
  module              VARCHAR(30)  NOT NULL,
  year                INT          NOT NULL,
  month               INT          NOT NULL,
  status              VARCHAR(20)  NOT NULL DEFAULT 'Closed',
  closed_by           VARCHAR(255) NULL,
  closed_at           DATETIME(6)  NULL,
  reopen_requested_by VARCHAR(255) NULL,
  reopen_requested_at DATETIME(6)  NULL,
  reopen_reason       VARCHAR(500) NULL,
  reopened_by         VARCHAR(255) NULL,
  reopened_at         DATETIME(6)  NULL,
  tenant_id           VARCHAR(36)  NOT NULL DEFAULT 'a0000000-0000-0000-0000-000000000001',
  PRIMARY KEY (id),
  UNIQUE KEY uq_module_period_locks (tenant_id, module, year, month)
);

-- The user (by sign-in email) who may close and reopen a department's months, besides super admins.
CREATE TABLE IF NOT EXISTS module_period_heads (
  id         VARCHAR(36)  NOT NULL DEFAULT (uuid()),
  module     VARCHAR(30)  NOT NULL,
  head_email VARCHAR(255) NOT NULL DEFAULT '',
  tenant_id  VARCHAR(36)  NOT NULL DEFAULT 'a0000000-0000-0000-0000-000000000001',
  PRIMARY KEY (id),
  UNIQUE KEY uq_module_period_heads (tenant_id, module)
);
