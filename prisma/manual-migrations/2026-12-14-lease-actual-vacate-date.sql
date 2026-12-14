-- The day the tenant actually moved out. A lease closed mid-month is billed up to this date for that month.
ALTER TABLE leases ADD COLUMN IF NOT EXISTS actual_vacate_date DATE NULL;
