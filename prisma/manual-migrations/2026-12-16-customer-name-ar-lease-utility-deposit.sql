-- Tenant's name in Arabic, printed on the Arabic side of the lease contract.
ALTER TABLE customers ADD COLUMN IF NOT EXISTS full_name_ar TEXT NULL;

-- Electricity / water deposit agreed on the lease, printed in clause 4 of the lease contract.
ALTER TABLE leases ADD COLUMN IF NOT EXISTS utility_deposit DECIMAL(18,4) NULL DEFAULT 0.0000;
