-- Item master: stockable items can only be issued from stock; non-stockable ones (installation, labour) need none.
-- Apply BEFORE deploying the code that reads this column.
ALTER TABLE procurement_items ADD COLUMN IF NOT EXISTS is_stockable BOOLEAN NOT NULL DEFAULT TRUE;
UPDATE procurement_items SET is_stockable = FALSE WHERE item_type = 'service';
