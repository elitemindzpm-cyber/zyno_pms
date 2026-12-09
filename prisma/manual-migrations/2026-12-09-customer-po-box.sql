-- Tenant's P.O. Box, printed on the lease contract next to the ID and mobile number.
ALTER TABLE customers ADD COLUMN IF NOT EXISTS po_box VARCHAR(50) NULL;
