-- Bed form ticks may be left blank.
BEGIN;
ALTER TABLE public.bed_order_forms
  DROP CONSTRAINT IF EXISTS bed_order_forms_bed_size_check,
  DROP CONSTRAINT IF EXISTS bed_order_forms_bedhead_mode_check,
  DROP CONSTRAINT IF EXISTS bed_order_forms_slat_mode_check,
  DROP CONSTRAINT IF EXISTS bed_order_forms_bed_storage_check,
  ADD CONSTRAINT bed_order_forms_bed_size_check CHECK (bed_size IN ('KING (7/6 ft)', 'QUEEN (7/5 ft)', 'DOUBLE', 'CUSTOMISED', '')),
  ADD CONSTRAINT bed_order_forms_bedhead_mode_check CHECK (bedhead_mode IN ('STANDARD', 'CUSTOMISED', '')),
  ADD CONSTRAINT bed_order_forms_slat_mode_check CHECK (slat_mode IN ('STANDARD', 'CUSTOMISED', '')),
  ADD CONSTRAINT bed_order_forms_bed_storage_check CHECK (bed_storage IN ('YES', 'NO', ''));
COMMIT;
