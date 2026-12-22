-- Pouze katalogy PostgreSQL v odděleném testovacím projektu.
-- Bez hodnot sloupců, definic funkcí, výrazů politik a výchozích hodnot.
BEGIN TRANSACTION READ ONLY;

WITH required(name) AS (
  SELECT unnest(ARRAY['subjects','subject_invites','subject_permissions','subject_roles',
    'subject_types','permission_types','role_types','property_types','unit_types',
    'payment_types','app_admins','documents','document_versions','v_document_latest_version',
    'user_theme_settings','attachments','equipment','subject_delegates','subject_duplicate_access',
    'properties','units','bank_accounts','contracts','contract_users','tenant_users',
    'contract_evidence_sheets','contract_evidence_sheet_services','contract_evidence_sheet_users'])
)
SELECT name, to_regclass(format('public.%I',name)) IS NOT NULL AS existuje
FROM required ORDER BY name;

SELECT c.relname, c.relkind, c.relrowsecurity, c.relforcerowsecurity,
       coalesce('security_invoker=true'=ANY(c.reloptions),false) AS invoker_option
FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m') ORDER BY 1;

SELECT table_name,column_name,udt_name,is_nullable,is_identity
FROM information_schema.columns WHERE table_schema='public' ORDER BY table_name,ordinal_position;

SELECT conrelid::regclass AS zdroj, conname, contype, convalidated,
       CASE WHEN contype='f' THEN confrelid::regclass END AS cil,
       conkey AS zdrojova_cisla_sloupcu, confkey AS cilova_cisla_sloupcu, confdeltype
FROM pg_catalog.pg_constraint WHERE connamespace='public'::regnamespace ORDER BY 1,2;

SELECT schemaname,tablename,policyname,permissive,cmd,
  'anon'=ANY(roles) AS anon, 'authenticated'=ANY(roles) AS authenticated,
  'public'=ANY(roles) AS vsechny_role, qual IS NOT NULL AS ma_using,
  with_check IS NOT NULL AS ma_check
FROM pg_catalog.pg_policies WHERE schemaname IN ('public','storage') ORDER BY 1,2,3;

SELECT table_name,grantee,privilege_type FROM information_schema.table_privileges
WHERE table_schema='public' AND grantee IN ('PUBLIC','anon','authenticated') ORDER BY 1,2,3;

SELECT p.oid::regprocedure AS funkce,p.prosecdef AS definer,
  has_function_privilege('anon',p.oid,'execute') AS anon,
  has_function_privilege('authenticated',p.oid,'execute') AS authenticated
FROM pg_catalog.pg_proc p WHERE pronamespace='public'::regnamespace ORDER BY 1;

SELECT event_object_table,trigger_name,event_manipulation,action_timing
FROM information_schema.triggers WHERE trigger_schema='public' ORDER BY 1,2,3;
ROLLBACK;
