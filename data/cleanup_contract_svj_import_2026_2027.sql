-- FILE: data/cleanup_contract_svj_import_2026_2027.sql
-- PURPOSE: Odstranit omylem importované SVJ záznamy ze smluvních evidenčních listů
-- NOTES:
-- - Použij pouze pokud už byl spuštěn starší import do contract_evidence_sheets.
-- - Maže jen záznamy s description začínajícím "Import SVJ 2026/12-2027/01".

BEGIN;

WITH target_sheets AS (
  SELECT id
  FROM public.contract_evidence_sheets
  WHERE description LIKE 'Import SVJ 2026/12-2027/01%'
),
deleted_services AS (
  DELETE FROM public.contract_evidence_sheet_services s
  USING target_sheets ts
  WHERE s.sheet_id = ts.id
  RETURNING s.id
),
deleted_sheets AS (
  DELETE FROM public.contract_evidence_sheets s
  USING target_sheets ts
  WHERE s.id = ts.id
  RETURNING s.id
)
SELECT 'EVIDENCE_SERVICES_DELETED' AS status, COUNT(*)::text AS count_or_name, NULL::text AS detail
FROM deleted_services
UNION ALL
SELECT 'EVIDENCE_SHEETS_DELETED', COUNT(*)::text, NULL::text
FROM deleted_sheets;

COMMIT;
