-- Authenticated clients can append activity, never rewrite another actor's history.
REVOKE INSERT, UPDATE, DELETE ON public.records FROM authenticated;
GRANT INSERT (household_id,batch_id,action,quantity,note,owner_id,owner_name) ON public.records TO authenticated;
CREATE POLICY record_author ON public.records AS RESTRICTIVE FOR INSERT TO authenticated
WITH CHECK (owner_id = auth.uid() AND
  (batch_id IS NULL OR EXISTS (SELECT FROM public.batches b WHERE b.id = records.batch_id AND b.household_id = records.household_id)));
REVOKE INSERT, UPDATE ON public.locations FROM authenticated;
GRANT INSERT (name,household_id,kind), UPDATE (name,kind) ON public.locations TO authenticated;
REVOKE INSERT, UPDATE ON public.allergies FROM authenticated;
GRANT INSERT (member_id,household_id,allergen,category), UPDATE (allergen,category) ON public.allergies TO authenticated;
REVOKE INSERT, UPDATE ON public.drug_allergy_links FROM authenticated;
GRANT INSERT (household_id,item_id,allergen,kind), UPDATE (allergen,kind) ON public.drug_allergy_links TO authenticated;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
