-- FILE: data/fix_service_catalog_duplicates_fond_rezijni.sql
-- PURPOSE: Sloučí duplicitní katalogové služby Fond oprav / Režijní náklady a přesměruje na ně reference z unit_services
-- NOTES:
-- - Fyzické mazání service_catalog často nejde kvůli FK vazbám.
-- - Tento skript proto reference přepojí na kanonický záznam a duplicity pouze archivuje.

BEGIN;

WITH canonical_fond AS (
  SELECT sc.id
  FROM public.service_catalog sc
  WHERE COALESCE(sc.is_archived, FALSE) = FALSE
    AND TRIM(COALESCE(sc.name, '')) = 'Fond oprav'
  ORDER BY (CASE WHEN sc.code = 'fond_oprav' THEN 0 ELSE 1 END), sc.created_at ASC, sc.id ASC
  LIMIT 1
),
dup_fond AS (
  SELECT sc.id
  FROM public.service_catalog sc
  JOIN canonical_fond cf ON TRUE
  WHERE COALESCE(sc.is_archived, FALSE) = FALSE
    AND TRIM(COALESCE(sc.name, '')) = 'Fond oprav'
    AND sc.id <> cf.id
),
canonical_rezijni AS (
  SELECT sc.id
  FROM public.service_catalog sc
  WHERE COALESCE(sc.is_archived, FALSE) = FALSE
    AND TRIM(COALESCE(sc.name, '')) IN ('Režijní náklady', 'Rezijni naklady')
  ORDER BY (CASE WHEN sc.code = 'rezijni_naklady' THEN 0 ELSE 1 END), sc.created_at ASC, sc.id ASC
  LIMIT 1
),
dup_rezijni AS (
  SELECT sc.id
  FROM public.service_catalog sc
  JOIN canonical_rezijni cr ON TRUE
  WHERE COALESCE(sc.is_archived, FALSE) = FALSE
    AND TRIM(COALESCE(sc.name, '')) IN ('Režijní náklady', 'Rezijni naklady')
    AND sc.id <> cr.id
),
updated_fond_refs AS (
  UPDATE public.unit_services us
  SET service_id = cf.id,
      updated_at = NOW()
  FROM canonical_fond cf
  WHERE us.service_id IN (SELECT id FROM dup_fond)
  RETURNING us.id
),
updated_rezijni_refs AS (
  UPDATE public.unit_services us
  SET service_id = cr.id,
      updated_at = NOW()
  FROM canonical_rezijni cr
  WHERE us.service_id IN (SELECT id FROM dup_rezijni)
  RETURNING us.id
),
archived_fond AS (
  UPDATE public.service_catalog sc
  SET
    active = FALSE,
    is_archived = TRUE,
    note = CONCAT_WS(' | ', sc.note, 'Auto-archivace duplicity: sloučeno skriptem fix_service_catalog_duplicates_fond_rezijni.sql'),
    updated_at = NOW()
  WHERE sc.id IN (SELECT id FROM dup_fond)
  RETURNING sc.id
),
archived_rezijni AS (
  UPDATE public.service_catalog sc
  SET
    active = FALSE,
    is_archived = TRUE,
    note = CONCAT_WS(' | ', sc.note, 'Auto-archivace duplicity: sloučeno skriptem fix_service_catalog_duplicates_fond_rezijni.sql'),
    updated_at = NOW()
  WHERE sc.id IN (SELECT id FROM dup_rezijni)
  RETURNING sc.id
)
SELECT 'UPDATED_UNIT_SERVICES_FOND' AS status, COUNT(*)::text AS count_or_name, NULL::text AS detail
FROM updated_fond_refs
UNION ALL
SELECT 'UPDATED_UNIT_SERVICES_REZIJNI', COUNT(*)::text, NULL::text
FROM updated_rezijni_refs
UNION ALL
SELECT 'ARCHIVED_DUP_CATALOG_FOND', COUNT(*)::text, NULL::text
FROM archived_fond
UNION ALL
SELECT 'ARCHIVED_DUP_CATALOG_REZIJNI', COUNT(*)::text, NULL::text
FROM archived_rezijni;

COMMIT;
