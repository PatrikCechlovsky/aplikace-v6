# Modul 060 – Smlouvy

[Stav aplikace, EL, plateb a kontrola rozhraní k 29. 12. 2026](../../changelogs/2026-12-29-EL-platby.md)


[27. 12. 2026 • Vazby, číslování smluv, EL, platby a oprávnění](../VAZBY-A-PLATBY.md)

## Účel modulu
Modul **060 – Smlouvy** slouží pro evidenci nájemních smluv a jejich vazeb na **jednotky, nemovitosti, pronajímatele a nájemníky**. Je to základ pro návazné **platby** a **předávací protokoly**.

## Hlavní entity

### 1) `contracts`
Smlouva navázaná na jednotku, nájemníka a pronajímatele.

**Klíčová pole:**

- `cislo_smlouvy` – číslo smlouvy
- `stav` – stav smlouvy
- `property_id`, `unit_id`, `landlord_id`, `tenant_id`
- `datum_zacatek`, `datum_konec`, `doba_neurcita`
- `periodicita_najmu`, `den_platby`
- `najem_vyse`

## ✅ Co umí modul
- seznam smluv
- detail a editace smlouvy
- přílohy smlouvy (read-only tab + manager přes 📎)
- záložka **Zástupci** – výběr zástupců nájemníka a pronajímatele
- záložka **Účty** – výběr účtu nájemníka a pronajímatele
- záložka **Evidenční listy** – verzované přílohy ke smlouvě (osoby + služby)

### 2) `handover_protocols`
- `contract_id` – vazba na smlouvu
- `typ_protokolu`, `stav_protokolu`

## Vazby
- **Smlouva** → **Jednotka** → **Nemovitost**
- **Smlouva** → **Pronajímatel** a **Nájemník** (subjekty)
- **Smlouva** → **Předávací protokoly** (1:N)

## Číselníky (generic_types)
Modul používá číselníky spravované v Nastavení:
- `contract_types`
- `contract_statuses`
- `handover_protocol_types`
- `handover_protocol_statuses`

Poznámka: Periodicita nájmu používá `service_periodicities` (shodné s periodicitou služeb).

## UI
- **Seznam smluv** (ListView) s filtrem a archivací
- **Detail smlouvy** (DetailView):
  - Základní údaje
  - Vazby
  - Evidenční listy (detail listu: osoby, služby, přílohy)
  - Finance
  - Poznámky
  - Stavy (jeden výběr stavu smlouvy; volba „Archivovaná“ automaticky archivuje záznam)
  - Přílohy
  - Systémová metadata

## Poznámky
- Volba **jednotky** automaticky doplní vazby na **nemovitost a pronajímatele**. Nájemník se vybírá ručně.
- Počet osob a služby se spravují v evidenčních listech, ne v detailu smlouvy.
- Účty jsou povinné pro aktivaci smlouvy.
- Zástupce je povinný pro firmu/spolek při aktivaci smlouvy.
- Evidenční listy se číslují od 1 výše a vždy mohou nahradit předchozí list.
- Změny osob/služeb se provádí vždy vytvořením nového evidenčního listu (předchozí se ukončí).
- **Konec smlouvy** je skrytý, pokud je nastavena **doba neurčitá**.
- V seznamu smluv se automaticky rozlišují stavy po termínu (bez archivace):
  - **Po termínu: smlouva**
  - **Po termínu: evidenční list**
  - **Po termínu: smlouva + EL**
  Řádek je pro každý typ barevně zvýrazněn.
- Nový stav **K vypořádání** je určený pro přechodné období po ukončení nájmu (kauce, doúčtování služeb/SVJ). Tento ruční stav má v seznamu prioritu před automatickým „Po termínu“.
- V detailu smlouvy jsou readonly pole **Celkem za služby (Kč)** a **Měsíční předpis celkem (Kč)**. Hodnoty se načítají z aktivního evidenčního listu podle aktuálního data; pokud není aktivní, použije se poslední publikovaný list (fallback na výši nájmu).
- V seznamu evidenčních listů lze ve výběru sloupců nově zapnout i položky z formuláře: **Nájemné (Kč), Popis, Poznámka**.
- Výpočty plateb a stavů budou napojeny na modul Plateb.

## Pokračování smlouvy a přehled EL od migrace 127

Po migraci 126 spusťte v Supabase SQL Editoru celý soubor `supabase/migrations/127_contract_continuation.sql`. Migrace nepřevádí existující smlouvy do řetězců podle shody jmen či čísel. Novou vazbu vytvoří uživatel při kopírování.

### Kopírování

1. V Přehledu smluv vyberte smlouvu a použijte Duplikovat. Ověřte jednotku, smluvní strany, platební údaje, zdrojový EL, uživatele a služby. Odkazy na přílohy jsou volitelné. Čtení odkazů vyžaduje přístup i k původním dokumentům.
2. Pokud ponecháte stejnou jednotku a smluvní strany, vznikne pokračování. Vypnutím převzetí místa nebo stran připravíte samostatnou smlouvu bez přenosu EL a dokumentů. Pro předchozí smlouvu s koncem se nabídne následující den.
3. Ve formuláři doplňte datum podpisu, nové číslo, stav a konec nebo dobu neurčitou. Zkontrolujte účty, splatnost a kauci. Případný souběh vyžaduje zdůvodnění.
4. Uložení pokračování a zvolených položek EL probíhá v jedné transakci. Pokud zdroj nesouhlasí s posledním vydaným listem pro nové období, vraťte se k výběru. Nový EL1 je koncept. Zkontrolujte osoby, ceny a množství zejména při změně počtu osob. Rozesílka je vypnutá. Ověřte převzatý IBAN a variabilní symbol. Aktivace a schválení plánu jsou samostatné kroky.
5. Ve Vazbách smlouvy jsou odkazy na předchozí a následující smlouvy. Původní úhrady, stav kauce, vyúčtování ani historie schvalování se nepřenášejí.

### Evidence

Smlouvy → Přehled evidenčních listů zobrazuje listy vlastníka. Ve Vazbách nemovitosti, jednotky, pronajímatele nebo nájemníka je stejný seznam omezený na zvolený záznam a slouží ke čtení. U smlouvy se zobrazují i ukončené a nahrazené EL. Přepínač Zobrazit archivní zahrne i skutečně archivované záznamy.

Plán zobrazuje počet platných schválených měsíců vůči měsícům společné platnosti EL a smlouvy. Volba roku omezí obě hodnoty na daný rok. Koncept nemá plán ke schválení. U neurčitého konce vyberte rok pro kontrolu úplnosti.

### Smlouva a platební plán • 28. 12. 2026

Při uložení smlouvy mohou zůstat oba bankovní účty nevyplněné. Zadané účty lze nadále upravovat v záložce Účty. Platební QR nadále vyžaduje údaje příjemce.

V plánu EL otevře měsíc stejný formulář předpisu jako v Platbách. Akce závisí na místě otevření a oprávnění. Stav schválení je samostatný vedle stavu úhrady. Upozornění na první mezeru v plánu se zobrazuje v liště tabulky. Ozubené kolo upravuje sloupce, Σ nabízí součty viditelných částek a režim výběru. V automatickém režimu mají označené řádky přednost před celým filtrem. Zrušené předpisy do součtů nevstupují.
