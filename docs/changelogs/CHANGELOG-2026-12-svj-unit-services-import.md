# 📝 CHANGELOG – Prosinec 2026: SVJ import do služeb jednotek + formuláře katalogu

**Datum:** 22. 12. 2026  
**Oblast:** Modul 040 Nemovitost (služby), datové importy SVJ, katalog služeb

---

## 1️⃣ Přehled změn

- SVJ předpisy 12/2026 a 01/2027 byly přesměrovány do `unit_services` (náklady pronajímatele), ne do evidenčních listů smluv.
- Import nyní páruje služby na `service_catalog` přes `service_id`, včetně ochrany proti duplicitám.
- Doplněna periodicita pro importované služby: **Měsíčně** + **Ročně (vyúčtování)**.
- Opraveno párování jednotky `Byt 20` na reálnou jednotku `ČSA 514/20`.
- Ve formulářích služeb je stabilní zobrazení názvu katalogové služby i po uložení/editaci.

---

## 2️⃣ Databázové změny (SQL skripty)

### Nové/aktualizované skripty v `data/`

- `contract_services_import_svj_2026_2027.sql`
  - importuje SVJ data do `public.unit_services`
  - řeší mapování služeb na katalog (`canonical_code` → `service_id`)
  - řeší alias jednotky `Byt 20` → `ČSA 514/20`
  - při opakovaném běhu maže předchozí odpovídající landlord řádky pro stejné období/jednotku/službu
  - nastavuje `periodicity_id` (měsíčně) a `billing_periodicity_id` (ročně)
  - obsahuje backfill periodicit i pro dříve importované záznamy

- `fix_service_catalog_duplicates_fond_rezijni.sql`
  - sloučení duplicit `Fond oprav` / `Režijní náklady`
  - přepojení referencí v `unit_services`
  - archivace duplicit v `service_catalog` místo tvrdého mazání

- `cleanup_contract_svj_import_2026_2027.sql`
  - cleanup dříve špatně vložených SVJ dat v evidenčních listech smluv

---

## 3️⃣ UI změny

- `app/modules/040-nemovitost/components/UnitServicesTab.tsx`
  - katalogová služba se zobrazuje i mimo create režim
  - fallback option pro již vybraný `serviceId`, když není v aktuálním filtrovaném seznamu
  - pole `Název služby` je při katalogové službě read-only

- `app/modules/040-nemovitost/components/PropertyServicesTab.tsx`
  - sjednocené chování s tabem jednotek (stejné body jako výše)

---

## 4️⃣ Bug fixy

- Oprava SQL agregace UUID (`MAX(uuid)` → bezpečný výběr přes `ARRAY_AGG(...)[1]`).
- Oprava idempotence importu (mazání odpovídajících původních řádků, nejen těch s import poznámkou).
- Oprava duplicity katalogových služeb při importu.

---

## 5️⃣ Testing checklist

- ✅ Opakovaný běh importu nevytváří duplicity služeb za stejné období.
- ✅ `Byt 20` je po alias mapování naplněn službami.
- ✅ U služeb je vyplněno: periodicita = měsíčně, periodicita vyúčtování = ročně.
- ✅ V detailu služby je po uložení viditelný název vybrané katalogové služby.

---

## 6️⃣ Poznámky k provozu

- Nepouštět starý generátor SQL, který přepisuje import zpět na variantu pro `contract_evidence_sheets`.
- Při práci se službami preferovat archivaci katalogových položek před fyzickým mazáním (kvůli FK vazbám).
