-- Run through the trusted WorkBuddy production database connection.
-- Outputs schema, access rules and aggregate counts without member or allergy text.
BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '15s';

SELECT current_database() AS database_name, current_user AS checked_as,
       current_setting('transaction_read_only') AS read_only;

SELECT table_name, column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN ('households', 'members', 'items', 'batches', 'locations',
                     'records', 'allergies', 'drug_allergy_links', 'medication_plans',
                     'medication_doses', 'medication_plan_requests', 'stock_intake_requests')
ORDER BY table_name, ordinal_position;

SELECT conname, convalidated, pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE conrelid = to_regclass('public.allergies')
ORDER BY conname;

-- Row JSON keeps the query usable before SQL 12 adds category.
SELECT count(*) AS total,
       count(*) FILTER (WHERE to_jsonb(a)->>'category' IS NULL) AS unclassified,
       count(*) FILTER (WHERE to_jsonb(a)->>'category' IN ('drug', 'food', 'other')) AS classified,
       count(*) FILTER (WHERE to_jsonb(a)->>'category' NOT IN ('drug', 'food', 'other')) AS unexpected
FROM public.allergies a;

SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity,
       has_table_privilege('anon', c.oid, 'SELECT') AS anon_select,
       has_table_privilege('authenticated', c.oid, 'SELECT') AS authenticated_select,
       has_any_column_privilege('authenticated', c.oid, 'INSERT') AS authenticated_insert,
       has_any_column_privilege('authenticated', c.oid, 'UPDATE') AS authenticated_update,
       has_table_privilege('authenticated', c.oid, 'DELETE') AS authenticated_delete
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
  AND c.relname IN ('households', 'members', 'items', 'batches', 'locations', 'records',
                    'allergies', 'drug_allergy_links', 'medication_plans', 'medication_doses',
                    'medication_plan_requests', 'stock_intake_requests')
ORDER BY c.relname;

SELECT tablename, policyname, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN ('households', 'members', 'items', 'batches', 'locations', 'records',
                    'allergies', 'drug_allergy_links', 'medication_plans', 'medication_doses')
ORDER BY tablename, policyname;

SELECT p.oid::regprocedure AS signature, p.prosecdef AS security_definer,
       has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_execute,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_execute,
       pg_get_functiondef(p.oid) AS definition
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.prokind = 'f'
  AND p.proname IN ('my_household_ids', 'create_household', 'join_household',
                    'leave_household', 'remove_member', 'has_registered_medication_block',
                    'save_med_plan_atomic', 'transition_dose', 'cancel_plan_atomic',
                    'create_stock_atomic', 'set_stock_deleted', 'purge_stock_deleted')
ORDER BY p.proname, p.oid;

ROLLBACK;
