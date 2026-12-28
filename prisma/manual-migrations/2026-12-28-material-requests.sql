-- Materials asked for on a work order: requested, approved by an admin, then released from the store.
CREATE TABLE IF NOT EXISTS maintenance_material_requests (
  id             VARCHAR(36)   NOT NULL DEFAULT (uuid()),
  request_no     VARCHAR(64)   NOT NULL,
  work_order_ref VARCHAR(64)   NOT NULL,
  item_code      VARCHAR(100)  NOT NULL,
  item_name      VARCHAR(255)  NOT NULL,
  quantity       INT           NOT NULL,
  status         VARCHAR(20)   NOT NULL DEFAULT 'REQUESTED',
  remarks        VARCHAR(500)  NULL,
  requested_by   VARCHAR(255)  NULL,
  requested_at   DATETIME(6)   NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  decided_by     VARCHAR(255)  NULL,
  decided_at     DATETIME(6)   NULL,
  released_by    VARCHAR(255)  NULL,
  released_at    DATETIME(6)   NULL,
  usage_id       VARCHAR(36)   NULL,
  tenant_id      VARCHAR(36)   NOT NULL DEFAULT 'a0000000-0000-0000-0000-000000000001',
  PRIMARY KEY (id),
  KEY idx_mmr_work_order (tenant_id, work_order_ref),
  KEY idx_mmr_status (tenant_id, status)
);
