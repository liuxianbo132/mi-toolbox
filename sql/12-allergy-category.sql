-- Legacy rows remain unclassified. Medication checks continue to match allergen text.
ALTER TABLE public.allergies
  ADD COLUMN IF NOT EXISTS category text
  CHECK (category IN ('drug', 'food', 'other'));
