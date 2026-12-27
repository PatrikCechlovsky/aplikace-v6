# Modul 080 – Platby (náklady pronajímatele)

[27. 12. 2026 • Vazby, číslování smluv, EL, platby a oprávnění](../VAZBY-A-PLATBY.md)

## Účel modulu
Modul **080 – Platby** eviduje skutečné odchozí náklady pronajímatele (SVJ, ČEZ, pojištění, daň) a jejich vazbu na služby, nemovitosti a jednotky.

## Princip (MVP)
- **1 nákladová skupina = 1 logický balík** (např. „SVJ 01/2027“)
- **Nákladová skupina obsahuje více položek** (služby + částky)
- **1 skutečná platba** je navázána na nákladovou skupinu

To umožní:
- seskupení jako v Excelu,
- mezisoučty za skupiny,
- roční součty,
- přípravu podkladu pro vyúčtování nájemníkům.

## Datové tabulky (118)
- `landlord_cost_groups`
- `landlord_cost_group_items`
- `landlord_cost_payments`

## Důležité byznys pravidla
1. `split_to_units` dává smysl jen u položek z `property_services`.
2. U položek z `unit_services` je `split_to_units` zakázáno.
3. Podpora period:
   - vznik nákladu: `monthly | quarterly | yearly | one_time`
   - periodicita vyúčtování: `monthly | quarterly | yearly | one_time`
4. Roční přehled pracuje s `period_year` a volitelně `period_month`.

## Stavy skupiny
- `draft`
- `k_uhrade`
- `castecne_uhrazeno`
- `uhrazeno`
- `po_splatnosti`
- `zruseno`

## Service layer
MVP service:
- `app/lib/services/landlordCostPayments.ts`

Obsahuje:
- list/save pro skupiny,
- list/save pro položky,
- list/save pro skutečné platby,
- roční souhrn (`plannedTotal`, `paidTotal`, `difference`).

## UI (MVP)
- Tile: `Přehled plateb pronajímatele` v modulu 080
- Umí zobrazit:
   - seznam nákladových skupin,
   - položky vybrané skupiny,
   - skutečné platby vybrané skupiny,
   - souhrn položek vs. plateb.

## Další krok
Navázat UI tile v modulu 080:
1. Seznam skupin (filtr rok/nemovitost/jednotka)
2. Detail skupiny (položky + mezisoučet)
3. Záložka plateb (reálné platby)
4. Roční souhrn a export

## Detailní návrh
- Viz [PAYMENT-FLOW-MVP.md](PAYMENT-FLOW-MVP.md)

## Skupiny služeb u nemovitostí a jednotek

V záložce **Služby** má skupina jeden řádek se součtem. Šipka zobrazí nebo skryje položky, název otevře formulář. Každé otevření seznamu začíná se sbalenými skupinami. Ve výchozím stavu vidíš všechny nearchivované služby včetně rozpracovaných, budoucích a ukončených. Volba **Zobrazit archivní** přidá archivované. Stav a archivace jsou samostatné údaje. Vyhledávat lze také podle názvu položky.

### Vytvoření a úpravy

1. Přepni objekt do úprav. Vyber **Nová skupina**, případně otevři detail uložené samostatné služby a zvol **Přidat do skupiny**.
2. Vyplň dodavatele, den splatnosti, platnost, periodicitu plateb a vyúčtování. V kartě **Položky** můžeš vybrat existující službu, přidat službu z katalogu nebo vytvořit vlastní. U každé položky zvol částku a přefakturaci. U nemovitosti lze také zvolit rozúčtování na jednotky.
3. Před sjednocením různých období porovnej původní data u položek. Potvrzením se u vybraných služeb změní platnost i periodicita podle skupiny. Odebraná služba zůstane samostatná.
4. V kartě **Platební údaje** vyplň účet dodavatele, způsob úhrady a symboly. Účet je textový údaj. Ověř jej podle dokladu. Po uložení jsou v detailu dostupné **Přílohy**.

Položky skupiny mají barevně odlišené jednořádkové zobrazení a stejné štítky jako samostatné služby. Detail položky uvádí název skupiny.

V kartě **Přílohy** uložené skupiny se zobrazí společně její soubory i soubory členů se zdrojem. Sponka spravuje soubory otevřeného záznamu. Pro přidání ke službě otevři položku a použij její sponku. Soubor zůstane u služby. Tlačítko **Všechny přílohy skupiny** vrátí společný přehled.

### Pokračování a historie

Před kopírováním vyplň datum konce. **Kopírovat** otevře novou verzi se stejným názvem, částkami, položkami a platebními údaji. Začíná následující kalendářní den. Datum začátku je pevné. Ceny a složení můžeš změnit před uložením. Přílohy, předpisy a úhrady zůstávají u původní verze. Po uložení je starší verze uzamčená pro běžné úpravy.

**Archivovat** a **Obnovit** mění stav skupiny i všech členů. **Rozpustit** u samostatné skupiny uvolní její služby. Navazující verze nelze rozpustit.

### Přehled plateb

V uložené skupině otevři **Platební údaje**, vyber měsíc a zvol **Připravit návrh platby**. Lze přidat slučitelné skupiny stejného objektu. Za započatý měsíc se používá celá částka bez krácení. Den splatnosti se zkrátí na poslední den krátkého měsíce.

V **Platby → Přehled plateb pronajímatele** lze sloučit neuhrazené návrhy se stejnými platebními údaji. Původní návrhy zůstanou v archivu. Aplikace peníze neodesílá. Dřívější koncepty bez uložených platebních údajů nelze spojit s novými.

### Databáze

Po [119](../../../supabase/migrations/119_service_groups.sql) následuje [120](../../../supabase/migrations/120_service_group_versions.sql). Před aplikováním ověř zálohu a cílový projekt. Celý soubor 120 je jedna transakce. Převod nemění původní data služeb ani historické návrhy. Skupiny s nejednotnými údaji jsou označeny ke kontrole. Bez 120 funguje seznam a původní správa členství. Pro plnou verzi po aplikaci migrace obnov stránku.

Kontrola bez čtení osobních údajů v SQL Editoru

```sql
select count(*) as skupiny,
       count(*) filter (where needs_review) as ke_kontrole,
       to_regprocedure('public.write_service_group(jsonb,jsonb,text)') is not null as zapis_pripraven
from public.service_groups;
```
