-- FILE: data/contract_services_import_svj_2026_2027.sql
-- PURPOSE: Import SVJ předpisů 12/2026 a 01/2027 do služeb jednotek (unit_services)
-- NOTES:
-- - Zdroj: data/svj_services_payments_2026_2027.csv (OCR z docs/smlouvy/platby za byty.pdf)
-- - Jedná se o náklady pronajímatele (payer_side=landlord), ne o platby nájemníků.
-- - Nájemné se do unit_services neimportuje.
-- - Skript je idempotentní: před vložením smaže stejné importní řádky pro stejné období/jednotku/službu.

BEGIN;

WITH src AS (
  SELECT *
  FROM (
    VALUES
      ('IMP-CSA-514-B20-NEZADANO', 202612, DATE '2026-12-01', DATE '2026-12-31', 'Patrik Čechlovský', 'Byt 20', 'Fond oprav', 1736::numeric, 'CZK', 1, 1736::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 08.12.2026) | confidence=HIGH'),
      ('IMP-CSA-514-B20-NEZADANO', 202612, DATE '2026-12-01', DATE '2026-12-31', 'Patrik Čechlovský', 'Byt 20', 'Nájemné', 0::numeric, 'CZK', 1, 0::numeric, 'SVJ položky bez nájemného | nájemné=0 pro kompatibilitu importu'),
      ('IMP-CSA-514-B20-NEZADANO', 202612, DATE '2026-12-01', DATE '2026-12-31', 'Patrik Čechlovský', 'Byt 20', 'Osvětlení', 5::numeric, 'CZK', 1, 5::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 08.12.2026) | confidence=HIGH'),
      ('IMP-CSA-514-B20-NEZADANO', 202612, DATE '2026-12-01', DATE '2026-12-31', 'Patrik Čechlovský', 'Byt 20', 'Pojištění', 0::numeric, 'CZK', 0, 0::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 08.12.2026) | confidence=HIGH'),
      ('IMP-CSA-514-B20-NEZADANO', 202612, DATE '2026-12-01', DATE '2026-12-31', 'Patrik Čechlovský', 'Byt 20', 'Režijní náklady', 0::numeric, 'CZK', 0, 0::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 08.12.2026) | confidence=HIGH'),
      ('IMP-CSA-514-B20-NEZADANO', 202612, DATE '2026-12-01', DATE '2026-12-31', 'Patrik Čechlovský', 'Byt 20', 'Správa', 169::numeric, 'CZK', 1, 169::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 08.12.2026) | confidence=HIGH'),
      ('IMP-CSA-514-B20-NEZADANO', 202612, DATE '2026-12-01', DATE '2026-12-31', 'Patrik Čechlovský', 'Byt 20', 'Stočné', 0::numeric, 'CZK', 0, 0::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 08.12.2026) | confidence=HIGH'),
      ('IMP-CSA-514-B20-NEZADANO', 202612, DATE '2026-12-01', DATE '2026-12-31', 'Patrik Čechlovský', 'Byt 20', 'Studená voda', 929::numeric, 'CZK', 1, 929::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 08.12.2026) | confidence=HIGH'),
      ('IMP-CSA-514-B20-NEZADANO', 202612, DATE '2026-12-01', DATE '2026-12-31', 'Patrik Čechlovský', 'Byt 20', 'Teplo', 951::numeric, 'CZK', 1, 951::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 08.12.2026) | confidence=HIGH'),
      ('IMP-CSA-514-B20-NEZADANO', 202612, DATE '2026-12-01', DATE '2026-12-31', 'Patrik Čechlovský', 'Byt 20', 'Teplá užitková voda', 890::numeric, 'CZK', 1, 890::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 08.12.2026) | confidence=HIGH'),
      ('IMP-CSA-514-B20-NEZADANO', 202612, DATE '2026-12-01', DATE '2026-12-31', 'Patrik Čechlovský', 'Byt 20', 'Voda pro TUV', 600::numeric, 'CZK', 1, 600::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 08.12.2026) | confidence=HIGH'),
      ('IMP-CSA-514-B20-NEZADANO', 202612, DATE '2026-12-01', DATE '2026-12-31', 'Patrik Čechlovský', 'Byt 20', 'Výtah', 20::numeric, 'CZK', 1, 20::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 08.12.2026) | confidence=HIGH'),
      ('IMP-CSA-514-B20-NEZADANO', 202612, DATE '2026-12-01', DATE '2026-12-31', 'Patrik Čechlovský', 'Byt 20', 'Úklid', 200::numeric, 'CZK', 1, 200::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 08.12.2026) | confidence=HIGH'),
      ('IMP-CSA-514-B20-NEZADANO', 202701, DATE '2027-01-01', DATE '2027-01-31', 'Patrik Čechlovský', 'Byt 20', 'Fond oprav', 1736::numeric, 'CZK', 1, 1736::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 08.12.2026) | confidence=HIGH'),
      ('IMP-CSA-514-B20-NEZADANO', 202701, DATE '2027-01-01', DATE '2027-01-31', 'Patrik Čechlovský', 'Byt 20', 'Nájemné', 0::numeric, 'CZK', 1, 0::numeric, 'SVJ položky bez nájemného | nájemné=0 pro kompatibilitu importu'),
      ('IMP-CSA-514-B20-NEZADANO', 202701, DATE '2027-01-01', DATE '2027-01-31', 'Patrik Čechlovský', 'Byt 20', 'Osvětlení', 5::numeric, 'CZK', 1, 5::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 08.12.2026) | confidence=HIGH'),
      ('IMP-CSA-514-B20-NEZADANO', 202701, DATE '2027-01-01', DATE '2027-01-31', 'Patrik Čechlovský', 'Byt 20', 'Pojištění', 0::numeric, 'CZK', 0, 0::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 08.12.2026) | confidence=HIGH'),
      ('IMP-CSA-514-B20-NEZADANO', 202701, DATE '2027-01-01', DATE '2027-01-31', 'Patrik Čechlovský', 'Byt 20', 'Režijní náklady', 0::numeric, 'CZK', 0, 0::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 08.12.2026) | confidence=HIGH'),
      ('IMP-CSA-514-B20-NEZADANO', 202701, DATE '2027-01-01', DATE '2027-01-31', 'Patrik Čechlovský', 'Byt 20', 'Správa', 177::numeric, 'CZK', 1, 177::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 08.12.2026) | confidence=HIGH'),
      ('IMP-CSA-514-B20-NEZADANO', 202701, DATE '2027-01-01', DATE '2027-01-31', 'Patrik Čechlovský', 'Byt 20', 'Stočné', 0::numeric, 'CZK', 0, 0::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 08.12.2026) | confidence=HIGH'),
      ('IMP-CSA-514-B20-NEZADANO', 202701, DATE '2027-01-01', DATE '2027-01-31', 'Patrik Čechlovský', 'Byt 20', 'Studená voda', 929::numeric, 'CZK', 1, 929::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 08.12.2026) | confidence=HIGH'),
      ('IMP-CSA-514-B20-NEZADANO', 202701, DATE '2027-01-01', DATE '2027-01-31', 'Patrik Čechlovský', 'Byt 20', 'Teplo', 943::numeric, 'CZK', 1, 943::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 08.12.2026) | confidence=HIGH'),
      ('IMP-CSA-514-B20-NEZADANO', 202701, DATE '2027-01-01', DATE '2027-01-31', 'Patrik Čechlovský', 'Byt 20', 'Teplá užitková voda', 890::numeric, 'CZK', 1, 890::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 08.12.2026) | confidence=HIGH'),
      ('IMP-CSA-514-B20-NEZADANO', 202701, DATE '2027-01-01', DATE '2027-01-31', 'Patrik Čechlovský', 'Byt 20', 'Voda pro TUV', 600::numeric, 'CZK', 1, 600::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 08.12.2026) | confidence=HIGH'),
      ('IMP-CSA-514-B20-NEZADANO', 202701, DATE '2027-01-01', DATE '2027-01-31', 'Patrik Čechlovský', 'Byt 20', 'Výtah', 20::numeric, 'CZK', 1, 20::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 08.12.2026) | confidence=HIGH'),
      ('IMP-CSA-514-B20-NEZADANO', 202701, DATE '2027-01-01', DATE '2027-01-31', 'Patrik Čechlovský', 'Byt 20', 'Úklid', 200::numeric, 'CZK', 1, 200::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 08.12.2026) | confidence=HIGH'),
      ('IMP-MAN-2025-05-31', 202612, DATE '2026-12-01', DATE '2026-12-31', 'Patrik Čechlovský', 'Byt 7', 'Fond oprav', 995::numeric, 'CZK', 1, 995::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 09.12.2026) | confidence=HIGH'),
      ('IMP-MAN-2025-05-31', 202612, DATE '2026-12-01', DATE '2026-12-31', 'Patrik Čechlovský', 'Byt 7', 'Nájemné', 0::numeric, 'CZK', 1, 0::numeric, 'SVJ položky bez nájemného | nájemné=0 pro kompatibilitu importu'),
      ('IMP-MAN-2025-05-31', 202612, DATE '2026-12-01', DATE '2026-12-31', 'Patrik Čechlovský', 'Byt 7', 'Osvětlení', 5::numeric, 'CZK', 1, 5::numeric, 'SVJ předpis 12/2026→01/2027 | 2027/01 OCR ukázal 5,60, ale celkový součet sedí na 5,00 | confidence=NEJISTE'),
      ('IMP-MAN-2025-05-31', 202612, DATE '2026-12-01', DATE '2026-12-31', 'Patrik Čechlovský', 'Byt 7', 'Režijní náklady', 90::numeric, 'CZK', 1, 90::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 09.12.2026) | confidence=HIGH'),
      ('IMP-MAN-2025-05-31', 202612, DATE '2026-12-01', DATE '2026-12-31', 'Patrik Čechlovský', 'Byt 7', 'Správa', 96::numeric, 'CZK', 1, 96::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 09.12.2026) | confidence=HIGH'),
      ('IMP-MAN-2025-05-31', 202612, DATE '2026-12-01', DATE '2026-12-31', 'Patrik Čechlovský', 'Byt 7', 'Studená voda', 500::numeric, 'CZK', 1, 500::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 09.12.2026) | confidence=HIGH'),
      ('IMP-MAN-2025-05-31', 202612, DATE '2026-12-01', DATE '2026-12-31', 'Patrik Čechlovský', 'Byt 7', 'Teplo', 411::numeric, 'CZK', 1, 411::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 09.12.2026) | confidence=HIGH'),
      ('IMP-MAN-2025-05-31', 202612, DATE '2026-12-01', DATE '2026-12-31', 'Patrik Čechlovský', 'Byt 7', 'Teplá užitková voda', 500::numeric, 'CZK', 1, 500::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 09.12.2026) | confidence=HIGH'),
      ('IMP-MAN-2025-05-31', 202612, DATE '2026-12-01', DATE '2026-12-31', 'Patrik Čechlovský', 'Byt 7', 'Voda pro TUV', 600::numeric, 'CZK', 1, 600::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 09.12.2026) | confidence=HIGH'),
      ('IMP-MAN-2025-05-31', 202612, DATE '2026-12-01', DATE '2026-12-31', 'Patrik Čechlovský', 'Byt 7', 'Výtah', 20::numeric, 'CZK', 1, 20::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 09.12.2026) | confidence=HIGH'),
      ('IMP-MAN-2025-05-31', 202612, DATE '2026-12-01', DATE '2026-12-31', 'Patrik Čechlovský', 'Byt 7', 'Úklid', 120::numeric, 'CZK', 1, 120::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 09.12.2026) | confidence=HIGH'),
      ('IMP-MAN-2025-05-31', 202701, DATE '2027-01-01', DATE '2027-01-31', 'Patrik Čechlovský', 'Byt 7', 'Fond oprav', 995::numeric, 'CZK', 1, 995::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 09.12.2026) | confidence=HIGH'),
      ('IMP-MAN-2025-05-31', 202701, DATE '2027-01-01', DATE '2027-01-31', 'Patrik Čechlovský', 'Byt 7', 'Nájemné', 0::numeric, 'CZK', 1, 0::numeric, 'SVJ položky bez nájemného | nájemné=0 pro kompatibilitu importu'),
      ('IMP-MAN-2025-05-31', 202701, DATE '2027-01-01', DATE '2027-01-31', 'Patrik Čechlovský', 'Byt 7', 'Osvětlení', 5::numeric, 'CZK', 1, 5::numeric, 'SVJ předpis 12/2026→01/2027 | 2027/01 OCR ukázal 5,60, ale celkový součet sedí na 5,00 | confidence=NEJISTE'),
      ('IMP-MAN-2025-05-31', 202701, DATE '2027-01-01', DATE '2027-01-31', 'Patrik Čechlovský', 'Byt 7', 'Režijní náklady', 90::numeric, 'CZK', 1, 90::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 09.12.2026) | confidence=HIGH'),
      ('IMP-MAN-2025-05-31', 202701, DATE '2027-01-01', DATE '2027-01-31', 'Patrik Čechlovský', 'Byt 7', 'Správa', 105::numeric, 'CZK', 1, 105::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 09.12.2026) | confidence=HIGH'),
      ('IMP-MAN-2025-05-31', 202701, DATE '2027-01-01', DATE '2027-01-31', 'Patrik Čechlovský', 'Byt 7', 'Studená voda', 500::numeric, 'CZK', 1, 500::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 09.12.2026) | confidence=HIGH'),
      ('IMP-MAN-2025-05-31', 202701, DATE '2027-01-01', DATE '2027-01-31', 'Patrik Čechlovský', 'Byt 7', 'Teplo', 402::numeric, 'CZK', 1, 402::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 09.12.2026) | confidence=HIGH'),
      ('IMP-MAN-2025-05-31', 202701, DATE '2027-01-01', DATE '2027-01-31', 'Patrik Čechlovský', 'Byt 7', 'Teplá užitková voda', 500::numeric, 'CZK', 1, 500::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 09.12.2026) | confidence=HIGH'),
      ('IMP-MAN-2025-05-31', 202701, DATE '2027-01-01', DATE '2027-01-31', 'Patrik Čechlovský', 'Byt 7', 'Voda pro TUV', 600::numeric, 'CZK', 1, 600::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 09.12.2026) | confidence=HIGH'),
      ('IMP-MAN-2025-05-31', 202701, DATE '2027-01-01', DATE '2027-01-31', 'Patrik Čechlovský', 'Byt 7', 'Výtah', 20::numeric, 'CZK', 1, 20::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 09.12.2026) | confidence=HIGH'),
      ('IMP-MAN-2025-05-31', 202701, DATE '2027-01-01', DATE '2027-01-31', 'Patrik Čechlovský', 'Byt 7', 'Úklid', 120::numeric, 'CZK', 1, 120::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 09.12.2026) | confidence=HIGH'),
      ('IMP-OST-47719-2025-12-20', 202612, DATE '2026-12-01', DATE '2026-12-31', 'Veronika Čechlovská', 'Byt 19', 'Fond oprav', 2285::numeric, 'CZK', 1, 2285::numeric, 'SVJ předpis 12/2026→01/2027 | 2027/01 dopočteno z celku 6000 Kč (OCR nečitelný řádek) | confidence=NEJISTE'),
      ('IMP-OST-47719-2025-12-20', 202612, DATE '2026-12-01', DATE '2026-12-31', 'Veronika Čechlovská', 'Byt 19', 'Nájemné', 0::numeric, 'CZK', 1, 0::numeric, 'SVJ položky bez nájemného | nájemné=0 pro kompatibilitu importu'),
      ('IMP-OST-47719-2025-12-20', 202612, DATE '2026-12-01', DATE '2026-12-31', 'Veronika Čechlovská', 'Byt 19', 'Osvětlení', 40::numeric, 'CZK', 1, 40::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 07.12.2026) | confidence=HIGH'),
      ('IMP-OST-47719-2025-12-20', 202612, DATE '2026-12-01', DATE '2026-12-31', 'Veronika Čechlovská', 'Byt 19', 'Pojištění', 0::numeric, 'CZK', 0, 0::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 07.12.2026) | confidence=HIGH'),
      ('IMP-OST-47719-2025-12-20', 202612, DATE '2026-12-01', DATE '2026-12-31', 'Veronika Čechlovská', 'Byt 19', 'Režijní náklady', 0::numeric, 'CZK', 0, 0::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 07.12.2026) | confidence=HIGH'),
      ('IMP-OST-47719-2025-12-20', 202612, DATE '2026-12-01', DATE '2026-12-31', 'Veronika Čechlovská', 'Byt 19', 'Správa', 169::numeric, 'CZK', 1, 169::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 07.12.2026) | confidence=HIGH'),
      ('IMP-OST-47719-2025-12-20', 202612, DATE '2026-12-01', DATE '2026-12-31', 'Veronika Čechlovská', 'Byt 19', 'Stočné', 0::numeric, 'CZK', 0, 0::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 07.12.2026) | confidence=HIGH'),
      ('IMP-OST-47719-2025-12-20', 202612, DATE '2026-12-01', DATE '2026-12-31', 'Veronika Čechlovská', 'Byt 19', 'Studená voda', 800::numeric, 'CZK', 1, 800::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 07.12.2026) | confidence=HIGH'),
      ('IMP-OST-47719-2025-12-20', 202612, DATE '2026-12-01', DATE '2026-12-31', 'Veronika Čechlovská', 'Byt 19', 'Teplo', 1406::numeric, 'CZK', 1, 1406::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 07.12.2026) | confidence=HIGH'),
      ('IMP-OST-47719-2025-12-20', 202612, DATE '2026-12-01', DATE '2026-12-31', 'Veronika Čechlovská', 'Byt 19', 'Teplá užitková voda', 800::numeric, 'CZK', 1, 800::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 07.12.2026) | confidence=HIGH'),
      ('IMP-OST-47719-2025-12-20', 202612, DATE '2026-12-01', DATE '2026-12-31', 'Veronika Čechlovská', 'Byt 19', 'Voda pro TUV', 400::numeric, 'CZK', 1, 400::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 07.12.2026) | confidence=HIGH'),
      ('IMP-OST-47719-2025-12-20', 202612, DATE '2026-12-01', DATE '2026-12-31', 'Veronika Čechlovská', 'Byt 19', 'Výtah', 0::numeric, 'CZK', 0, 0::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 07.12.2026) | confidence=HIGH'),
      ('IMP-OST-47719-2025-12-20', 202612, DATE '2026-12-01', DATE '2026-12-31', 'Veronika Čechlovská', 'Byt 19', 'Úklid', 100::numeric, 'CZK', 1, 100::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 07.12.2026) | confidence=HIGH'),
      ('IMP-OST-47719-2025-12-20', 202701, DATE '2027-01-01', DATE '2027-01-31', 'Veronika Čechlovská', 'Byt 19', 'Fond oprav', 2195::numeric, 'CZK', 1, 2195::numeric, 'SVJ předpis 12/2026→01/2027 | 2027/01 dopočteno z celku 6000 Kč (OCR nečitelný řádek) | confidence=NEJISTE'),
      ('IMP-OST-47719-2025-12-20', 202701, DATE '2027-01-01', DATE '2027-01-31', 'Veronika Čechlovská', 'Byt 19', 'Nájemné', 0::numeric, 'CZK', 1, 0::numeric, 'SVJ položky bez nájemného | nájemné=0 pro kompatibilitu importu'),
      ('IMP-OST-47719-2025-12-20', 202701, DATE '2027-01-01', DATE '2027-01-31', 'Veronika Čechlovská', 'Byt 19', 'Osvětlení', 40::numeric, 'CZK', 1, 40::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 07.12.2026) | confidence=HIGH'),
      ('IMP-OST-47719-2025-12-20', 202701, DATE '2027-01-01', DATE '2027-01-31', 'Veronika Čechlovská', 'Byt 19', 'Pojištění', 0::numeric, 'CZK', 0, 0::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 07.12.2026) | confidence=HIGH'),
      ('IMP-OST-47719-2025-12-20', 202701, DATE '2027-01-01', DATE '2027-01-31', 'Veronika Čechlovská', 'Byt 19', 'Režijní náklady', 0::numeric, 'CZK', 0, 0::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 07.12.2026) | confidence=HIGH'),
      ('IMP-OST-47719-2025-12-20', 202701, DATE '2027-01-01', DATE '2027-01-31', 'Veronika Čechlovská', 'Byt 19', 'Správa', 177::numeric, 'CZK', 1, 177::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 07.12.2026) | confidence=HIGH'),
      ('IMP-OST-47719-2025-12-20', 202701, DATE '2027-01-01', DATE '2027-01-31', 'Veronika Čechlovská', 'Byt 19', 'Stočné', 0::numeric, 'CZK', 0, 0::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 07.12.2026) | confidence=HIGH'),
      ('IMP-OST-47719-2025-12-20', 202701, DATE '2027-01-01', DATE '2027-01-31', 'Veronika Čechlovská', 'Byt 19', 'Studená voda', 890::numeric, 'CZK', 1, 890::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 07.12.2026) | confidence=HIGH'),
      ('IMP-OST-47719-2025-12-20', 202701, DATE '2027-01-01', DATE '2027-01-31', 'Veronika Čechlovská', 'Byt 19', 'Teplo', 1398::numeric, 'CZK', 1, 1398::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 07.12.2026) | confidence=HIGH'),
      ('IMP-OST-47719-2025-12-20', 202701, DATE '2027-01-01', DATE '2027-01-31', 'Veronika Čechlovská', 'Byt 19', 'Teplá užitková voda', 800::numeric, 'CZK', 1, 800::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 07.12.2026) | confidence=HIGH'),
      ('IMP-OST-47719-2025-12-20', 202701, DATE '2027-01-01', DATE '2027-01-31', 'Veronika Čechlovská', 'Byt 19', 'Voda pro TUV', 400::numeric, 'CZK', 1, 400::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 07.12.2026) | confidence=HIGH'),
      ('IMP-OST-47719-2025-12-20', 202701, DATE '2027-01-01', DATE '2027-01-31', 'Veronika Čechlovská', 'Byt 19', 'Výtah', 0::numeric, 'CZK', 0, 0::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 07.12.2026) | confidence=HIGH'),
      ('IMP-OST-47719-2025-12-20', 202701, DATE '2027-01-01', DATE '2027-01-31', 'Veronika Čechlovská', 'Byt 19', 'Úklid', 100::numeric, 'CZK', 1, 100::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 07.12.2026) | confidence=HIGH'),
      ('IMP-RAD-58832-2026-12-08', 202612, DATE '2026-12-01', DATE '2026-12-31', 'Veronika Čechlovská', 'Byt 6', 'Fond oprav', 1487::numeric, 'CZK', 1, 1487::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 09.12.2026) | confidence=HIGH'),
      ('IMP-RAD-58832-2026-12-08', 202612, DATE '2026-12-01', DATE '2026-12-31', 'Veronika Čechlovská', 'Byt 6', 'Nájemné', 0::numeric, 'CZK', 1, 0::numeric, 'SVJ položky bez nájemného | nájemné=0 pro kompatibilitu importu'),
      ('IMP-RAD-58832-2026-12-08', 202612, DATE '2026-12-01', DATE '2026-12-31', 'Veronika Čechlovská', 'Byt 6', 'Osvětlení', 5::numeric, 'CZK', 1, 5::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 09.12.2026) | confidence=HIGH'),
      ('IMP-RAD-58832-2026-12-08', 202612, DATE '2026-12-01', DATE '2026-12-31', 'Veronika Čechlovská', 'Byt 6', 'Pojištění', 0::numeric, 'CZK', 0, 0::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 09.12.2026) | confidence=HIGH'),
      ('IMP-RAD-58832-2026-12-08', 202612, DATE '2026-12-01', DATE '2026-12-31', 'Veronika Čechlovská', 'Byt 6', 'Režijní náklady', 0::numeric, 'CZK', 0, 0::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 09.12.2026) | confidence=HIGH'),
      ('IMP-RAD-58832-2026-12-08', 202612, DATE '2026-12-01', DATE '2026-12-31', 'Veronika Čechlovská', 'Byt 6', 'Správa', 169::numeric, 'CZK', 1, 169::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 09.12.2026) | confidence=HIGH'),
      ('IMP-RAD-58832-2026-12-08', 202612, DATE '2026-12-01', DATE '2026-12-31', 'Veronika Čechlovská', 'Byt 6', 'Stočné', 0::numeric, 'CZK', 0, 0::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 09.12.2026) | confidence=HIGH'),
      ('IMP-RAD-58832-2026-12-08', 202612, DATE '2026-12-01', DATE '2026-12-31', 'Veronika Čechlovská', 'Byt 6', 'Studená voda', 550::numeric, 'CZK', 1, 550::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 09.12.2026) | confidence=HIGH'),
      ('IMP-RAD-58832-2026-12-08', 202612, DATE '2026-12-01', DATE '2026-12-31', 'Veronika Čechlovská', 'Byt 6', 'Teplo', 780::numeric, 'CZK', 1, 780::numeric, 'SVJ předpis 12/2026→01/2027 | 2027/01 dopočteno z celku 4143 Kč (OCR nečitelný řádek) | confidence=NEJISTE'),
      ('IMP-RAD-58832-2026-12-08', 202612, DATE '2026-12-01', DATE '2026-12-31', 'Veronika Čechlovská', 'Byt 6', 'Teplá užitková voda', 600::numeric, 'CZK', 1, 600::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 09.12.2026) | confidence=HIGH'),
      ('IMP-RAD-58832-2026-12-08', 202612, DATE '2026-12-01', DATE '2026-12-31', 'Veronika Čechlovská', 'Byt 6', 'Voda pro TUV', 550::numeric, 'CZK', 1, 550::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 09.12.2026) | confidence=HIGH'),
      ('IMP-RAD-58832-2026-12-08', 202612, DATE '2026-12-01', DATE '2026-12-31', 'Veronika Čechlovská', 'Byt 6', 'Výtah', 0::numeric, 'CZK', 0, 0::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 09.12.2026) | confidence=HIGH'),
      ('IMP-RAD-58832-2026-12-08', 202612, DATE '2026-12-01', DATE '2026-12-31', 'Veronika Čechlovská', 'Byt 6', 'Úklid', 2::numeric, 'CZK', 1, 2::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 09.12.2026) | confidence=HIGH'),
      ('IMP-RAD-58832-2026-12-08', 202701, DATE '2027-01-01', DATE '2027-01-31', 'Veronika Čechlovská', 'Byt 6', 'Fond oprav', 1487::numeric, 'CZK', 1, 1487::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 09.12.2026) | confidence=HIGH'),
      ('IMP-RAD-58832-2026-12-08', 202701, DATE '2027-01-01', DATE '2027-01-31', 'Veronika Čechlovská', 'Byt 6', 'Nájemné', 0::numeric, 'CZK', 1, 0::numeric, 'SVJ položky bez nájemného | nájemné=0 pro kompatibilitu importu'),
      ('IMP-RAD-58832-2026-12-08', 202701, DATE '2027-01-01', DATE '2027-01-31', 'Veronika Čechlovská', 'Byt 6', 'Osvětlení', 5::numeric, 'CZK', 1, 5::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 09.12.2026) | confidence=HIGH'),
      ('IMP-RAD-58832-2026-12-08', 202701, DATE '2027-01-01', DATE '2027-01-31', 'Veronika Čechlovská', 'Byt 6', 'Pojištění', 0::numeric, 'CZK', 0, 0::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 09.12.2026) | confidence=HIGH'),
      ('IMP-RAD-58832-2026-12-08', 202701, DATE '2027-01-01', DATE '2027-01-31', 'Veronika Čechlovská', 'Byt 6', 'Režijní náklady', 0::numeric, 'CZK', 0, 0::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 09.12.2026) | confidence=HIGH'),
      ('IMP-RAD-58832-2026-12-08', 202701, DATE '2027-01-01', DATE '2027-01-31', 'Veronika Čechlovská', 'Byt 6', 'Správa', 177::numeric, 'CZK', 1, 177::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 09.12.2026) | confidence=HIGH'),
      ('IMP-RAD-58832-2026-12-08', 202701, DATE '2027-01-01', DATE '2027-01-31', 'Veronika Čechlovská', 'Byt 6', 'Stočné', 0::numeric, 'CZK', 0, 0::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 09.12.2026) | confidence=HIGH'),
      ('IMP-RAD-58832-2026-12-08', 202701, DATE '2027-01-01', DATE '2027-01-31', 'Veronika Čechlovská', 'Byt 6', 'Studená voda', 550::numeric, 'CZK', 1, 550::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 09.12.2026) | confidence=HIGH'),
      ('IMP-RAD-58832-2026-12-08', 202701, DATE '2027-01-01', DATE '2027-01-31', 'Veronika Čechlovská', 'Byt 6', 'Teplo', 772::numeric, 'CZK', 1, 772::numeric, 'SVJ předpis 12/2026→01/2027 | 2027/01 dopočteno z celku 4143 Kč (OCR nečitelný řádek) | confidence=NEJISTE'),
      ('IMP-RAD-58832-2026-12-08', 202701, DATE '2027-01-01', DATE '2027-01-31', 'Veronika Čechlovská', 'Byt 6', 'Teplá užitková voda', 600::numeric, 'CZK', 1, 600::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 09.12.2026) | confidence=HIGH'),
      ('IMP-RAD-58832-2026-12-08', 202701, DATE '2027-01-01', DATE '2027-01-31', 'Veronika Čechlovská', 'Byt 6', 'Voda pro TUV', 550::numeric, 'CZK', 1, 550::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 09.12.2026) | confidence=HIGH'),
      ('IMP-RAD-58832-2026-12-08', 202701, DATE '2027-01-01', DATE '2027-01-31', 'Veronika Čechlovská', 'Byt 6', 'Výtah', 0::numeric, 'CZK', 0, 0::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 09.12.2026) | confidence=HIGH'),
      ('IMP-RAD-58832-2026-12-08', 202701, DATE '2027-01-01', DATE '2027-01-31', 'Veronika Čechlovská', 'Byt 6', 'Úklid', 2::numeric, 'CZK', 1, 2::numeric, 'SVJ předpis 12/2026→01/2027 | Zdroj: PDF "platby za byty" (oznámení 09.12.2026) | confidence=HIGH')
  ) AS t(
    contract_ref,
    sheet_number,
    valid_from,
    valid_to,
    tenant_name,
    unit_name,
    service_name,
    monthly_amount,
    currency,
    units_count,
    unit_price,
    note
  )
),
unit_by_name AS (
  SELECT
    uref.unit_name,
    (ARRAY_AGG(u.id ORDER BY u.id))[1] AS unit_id,
    COUNT(DISTINCT u.id) AS unit_match_count
  FROM (SELECT DISTINCT unit_name FROM src) uref
  LEFT JOIN public.units u
    ON u.display_name = uref.unit_name
   AND COALESCE(u.is_archived, FALSE) = FALSE
  GROUP BY uref.unit_name
),
  unit_alias_map AS (
    SELECT *
    FROM (
      VALUES
        ('Byt 20', 'ČSA 514/20')
    ) AS t(src_unit_name, target_display_name)
  ),
  unit_by_alias AS (
    SELECT
      uam.src_unit_name AS unit_name,
      (ARRAY_AGG(u.id ORDER BY u.id))[1] AS unit_id,
      COUNT(DISTINCT u.id) AS unit_match_count
    FROM unit_alias_map uam
    LEFT JOIN public.units u
      ON u.display_name = uam.target_display_name
     AND COALESCE(u.is_archived, FALSE) = FALSE
    GROUP BY uam.src_unit_name
  ),
units_resolved AS (
  SELECT
    s.*,
    c.id AS contract_id,
    c.unit_id AS contract_unit_id,
    ubn.unit_id AS fallback_unit_id,
      uba.unit_id AS alias_unit_id,
    ubn.unit_match_count,
      COALESCE(
        c.unit_id,
        uba.unit_id,
        CASE WHEN ubn.unit_match_count = 1 THEN ubn.unit_id END
      ) AS resolved_unit_id
  FROM src s
  LEFT JOIN public.contracts c
    ON c.cislo_smlouvy = s.contract_ref
  LEFT JOIN unit_by_name ubn
    ON ubn.unit_name = s.unit_name
    LEFT JOIN unit_by_alias uba
      ON uba.unit_name = s.unit_name
),
services_prepared AS (
  SELECT
    ur.resolved_unit_id AS unit_id,
    ur.valid_from,
    ur.valid_to,
    ur.service_name,
    CASE
      WHEN ur.service_name = 'Fond oprav' THEN 'fond_oprav'
      WHEN ur.service_name = 'Osvětlení' THEN 'osvetleni'
      WHEN ur.service_name = 'Režijní náklady' THEN 'rezijni_naklady'
      WHEN ur.service_name = 'Výtah' THEN 'vytah'
      WHEN ur.service_name = 'Správa' THEN 'sprava_domu'
      WHEN ur.service_name = 'Studená voda' THEN 'voda_studena'
      WHEN ur.service_name = 'Teplo' THEN 'teplo'
      WHEN ur.service_name = 'Teplá užitková voda' THEN 'voda_tepla'
      WHEN ur.service_name = 'Voda pro TUV' THEN 'voda_studena'
      WHEN ur.service_name = 'Stočné' THEN 'stocne'
      WHEN ur.service_name = 'Pojištění' THEN 'pojisteni'
      WHEN ur.service_name = 'Úklid' THEN 'uklid'
      WHEN ur.service_name = 'Nájemné' THEN 'najemne'
      ELSE NULL
    END AS canonical_code,
    ur.monthly_amount AS amount,
    CONCAT('Import SVJ 2026/12-2027/01 | ', ur.note) AS note,
    ROW_NUMBER() OVER (
      PARTITION BY ur.resolved_unit_id, ur.valid_from, ur.valid_to
      ORDER BY
        CASE ur.service_name
          WHEN 'Osvětlení' THEN 10
          WHEN 'Užívání společných prostor' THEN 20
          WHEN 'Televize, internet' THEN 30
          WHEN 'Úklid' THEN 40
          WHEN 'Teplo' THEN 50
          WHEN 'Vodné a stočné' THEN 60
          WHEN 'Teplá voda' THEN 70
          WHEN 'Teplá užitková voda' THEN 71
          WHEN 'Voda pro TUV' THEN 72
          WHEN 'Čerpadlo užitkové vody' THEN 80
          WHEN 'Elektrická energie' THEN 90
          WHEN 'Administrativní poplatky' THEN 100
          WHEN 'Správa' THEN 110
          WHEN 'Fond oprav' THEN 120
          WHEN 'Pojištění' THEN 130
          WHEN 'Stočné' THEN 140
          WHEN 'Režijní náklady' THEN 150
          WHEN 'Výtah' THEN 160
          ELSE 999
        END,
        ur.service_name
    ) AS order_index
  FROM units_resolved ur
  WHERE ur.resolved_unit_id IS NOT NULL
    AND ur.service_name <> 'Nájemné'
),
catalog_seed AS (
  SELECT *
  FROM (
    VALUES
      ('fond_oprav', 'Fond oprav', 'jine_sluzby', 'pevna_sazba', 'czk_mesic', 'vat_0', 'Auto-seed při SVJ importu'),
      ('osvetleni', 'Osvětlení', 'doplnkove_sluzby', 'pevna_sazba', 'czk_mesic', 'vat_21', 'Auto-seed při SVJ importu'),
      ('rezijni_naklady', 'Režijní náklady', 'spravni_poplatky', 'pevna_sazba', 'czk_mesic', 'vat_21', 'Auto-seed při SVJ importu'),
      ('vytah', 'Výtah', 'jine_sluzby', 'pevna_sazba', 'czk_mesic', 'vat_21', 'Auto-seed při SVJ importu')
  ) AS t(code, name, category_code, billing_code, unit_code, vat_code, note)
),
catalog_upsert AS (
  INSERT INTO public.service_catalog (
    code,
    name,
    category_id,
    billing_type_id,
    unit_id,
    vat_rate_id,
    active,
    is_archived,
    note
  )
  SELECT
    cs.code,
    cs.name,
    cat.id,
    bill.id,
    su.id,
    vat.id,
    TRUE,
    FALSE,
    cs.note
  FROM catalog_seed cs
  JOIN public.generic_types cat ON cat.category = 'service_types' AND cat.code = cs.category_code
  JOIN public.generic_types bill ON bill.category = 'service_billing_types' AND bill.code = cs.billing_code
  JOIN public.generic_types su ON su.category = 'service_units' AND su.code = cs.unit_code
  JOIN public.generic_types vat ON vat.category = 'vat_rates' AND vat.code = cs.vat_code
  WHERE NOT EXISTS (
    SELECT 1
    FROM public.service_catalog existing
    WHERE COALESCE(existing.is_archived, FALSE) = FALSE
      AND (
        (cs.code = 'fond_oprav' AND existing.code <> cs.code AND TRIM(COALESCE(existing.name, '')) = 'Fond oprav')
        OR (cs.code = 'rezijni_naklady' AND existing.code <> cs.code AND TRIM(COALESCE(existing.name, '')) IN ('Režijní náklady', 'Rezijni naklady'))
      )
  )
  ON CONFLICT (code) DO UPDATE
  SET
    name = EXCLUDED.name,
    category_id = EXCLUDED.category_id,
    billing_type_id = EXCLUDED.billing_type_id,
    unit_id = EXCLUDED.unit_id,
    vat_rate_id = EXCLUDED.vat_rate_id,
    active = TRUE,
    is_archived = FALSE,
    note = EXCLUDED.note,
    updated_at = NOW()
  RETURNING id
),
periodicity_defaults AS (
  SELECT
    (ARRAY_AGG(gt.id ORDER BY gt.order_index, gt.id)
      FILTER (WHERE gt.name IN ('Měsíčně', 'Mesicne')))[1] AS monthly_id,
    (ARRAY_AGG(gt.id ORDER BY gt.order_index, gt.id)
      FILTER (WHERE gt.name IN ('Ročně', 'Rocne', 'Roční', 'Rocni')))[1] AS yearly_id
  FROM public.generic_types gt
  WHERE gt.category = 'service_periodicities'
    AND COALESCE(gt.active, TRUE) = TRUE
),
backfilled_existing_services AS (
  UPDATE public.unit_services us
  SET
    service_id = sc.id,
    periodicity_id = COALESCE(us.periodicity_id, pd.monthly_id),
    billing_periodicity_id = COALESCE(us.billing_periodicity_id, pd.yearly_id),
    updated_at = NOW()
  FROM public.service_catalog sc
  CROSS JOIN periodicity_defaults pd
  WHERE us.service_id IS NULL
    AND COALESCE(us.is_archived, FALSE) = FALSE
    AND COALESCE(sc.is_archived, FALSE) = FALSE
    AND COALESCE(sc.active, TRUE) = TRUE
    AND (
      (TRIM(COALESCE(us.name, '')) = 'Fond oprav' AND sc.code = 'fond_oprav')
      OR (TRIM(COALESCE(us.name, '')) IN ('Režijní náklady', 'Rezijni naklady') AND sc.code = 'rezijni_naklady')
    )
  RETURNING us.id
),
backfilled_import_periodicities AS (
  UPDATE public.unit_services us
  SET
    periodicity_id = COALESCE(us.periodicity_id, pd.monthly_id),
    billing_periodicity_id = COALESCE(us.billing_periodicity_id, pd.yearly_id),
    updated_at = NOW()
  FROM periodicity_defaults pd
  WHERE COALESCE(us.is_archived, FALSE) = FALSE
    AND COALESCE(us.note, '') LIKE 'Import SVJ 2026/12-2027/01%'
    AND (us.periodicity_id IS NULL OR us.billing_periodicity_id IS NULL)
    AND pd.monthly_id IS NOT NULL
    AND pd.yearly_id IS NOT NULL
  RETURNING us.id
),
services_mapped AS (
  SELECT
    sp.*,
    COALESCE(sc.id, sc_by_name.id) AS service_id,
    COALESCE(sc.code, sc_by_name.code) AS service_code
  FROM services_prepared sp
  LEFT JOIN public.service_catalog sc
    ON sc.code = sp.canonical_code
   AND COALESCE(sc.is_archived, FALSE) = FALSE
   AND COALESCE(sc.active, TRUE) = TRUE
  LEFT JOIN LATERAL (
    SELECT
      sx.id,
      sx.code
    FROM public.service_catalog sx
    WHERE COALESCE(sx.is_archived, FALSE) = FALSE
      AND COALESCE(sx.active, TRUE) = TRUE
      AND (
        (sp.canonical_code = 'fond_oprav' AND TRIM(COALESCE(sx.name, '')) = 'Fond oprav')
        OR (sp.canonical_code = 'rezijni_naklady' AND TRIM(COALESCE(sx.name, '')) IN ('Režijní náklady', 'Rezijni naklady'))
      )
    ORDER BY sx.created_at ASC, sx.id ASC
    LIMIT 1
  ) sc_by_name ON TRUE
  WHERE (SELECT COUNT(*) FROM catalog_upsert) >= 0
    AND (SELECT COUNT(*) FROM backfilled_existing_services) >= 0
    AND (SELECT COUNT(*) FROM backfilled_import_periodicities) >= 0
),
deleted_existing AS (
  DELETE FROM public.unit_services us
  USING services_mapped sp
  WHERE us.unit_id = sp.unit_id
    AND us.payer_side = 'landlord'
    AND us.valid_from = sp.valid_from
    AND us.valid_to = sp.valid_to
    AND (
      (sp.service_id IS NOT NULL AND us.service_id = sp.service_id)
      OR COALESCE(us.name, '') = sp.service_name
    )
  RETURNING us.id
),
inserted_unit_services AS (
  INSERT INTO public.unit_services (
    unit_id,
    service_id,
    name,
    amount,
    payer_side,
    is_rebillable,
    split_to_units,
    split_basis,
    periodicity_id,
    billing_periodicity_id,
    note,
    is_archived,
    valid_from,
    valid_to
  )
  SELECT
    sp.unit_id,
    sp.service_id,
    sp.service_name,
    sp.amount,
    'landlord',
    FALSE,
    FALSE,
    NULL,
    pd.monthly_id,
    pd.yearly_id,
    sp.note,
    FALSE,
    sp.valid_from,
    sp.valid_to
  FROM services_mapped sp
  CROSS JOIN periodicity_defaults pd
  WHERE (SELECT COUNT(*) FROM deleted_existing) >= 0
  RETURNING id
)
SELECT 'UNIT_SERVICES_DELETED' AS status, COUNT(*)::text AS count_or_name, NULL::text AS detail
FROM deleted_existing
UNION ALL
SELECT 'UNIT_SERVICES_INSERTED', COUNT(*)::text, NULL::text
FROM inserted_unit_services
UNION ALL
SELECT 'UNIT_SERVICES_CATALOG_BACKFILLED', COUNT(*)::text, NULL::text
FROM backfilled_existing_services
UNION ALL
SELECT 'UNIT_SERVICES_PERIODICITY_BACKFILLED', COUNT(*)::text, NULL::text
FROM backfilled_import_periodicities
UNION ALL
SELECT
  'UNRESOLVED_SERVICE_CATALOG',
  sm.service_name,
  CONCAT_WS(' | ', 'služba není spárovaná na service_catalog', MAX(sm.unit_id::text), MAX(sm.canonical_code))
FROM services_mapped sm
WHERE sm.service_id IS NULL
GROUP BY sm.service_name
UNION ALL
SELECT
  'UNRESOLVED_UNIT',
  ur.unit_name,
  CONCAT_WS(
    ' | ',
    'jednotka nenalezena nebo nejednoznačná',
    MAX(ur.contract_ref),
    MAX(ur.tenant_name),
    CASE
      WHEN MAX(COALESCE(ur.unit_match_count, 0)) > 1 THEN CONCAT('shod dle názvu: ', MAX(ur.unit_match_count)::text)
      ELSE NULL
    END
  )
FROM units_resolved ur
WHERE ur.resolved_unit_id IS NULL
GROUP BY ur.unit_name;

COMMIT;
