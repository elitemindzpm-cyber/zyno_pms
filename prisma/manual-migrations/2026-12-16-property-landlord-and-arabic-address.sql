-- Per-property owner (landlord) and Arabic zone / street, printed on the lease contract.
ALTER TABLE properties ADD COLUMN IF NOT EXISTS landlord_name VARCHAR(255) NULL;
ALTER TABLE properties ADD COLUMN IF NOT EXISTS landlord_name_ar VARCHAR(255) NULL;
ALTER TABLE properties ADD COLUMN IF NOT EXISTS landlord_po_box VARCHAR(50) NULL;
ALTER TABLE properties ADD COLUMN IF NOT EXISTS area_zone_ar TEXT NULL;
ALTER TABLE properties ADD COLUMN IF NOT EXISTS street_building_name_ar TEXT NULL;
