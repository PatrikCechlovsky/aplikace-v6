# Modul 080 – Platby (náklady pronajímatele)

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

## Skupiny služeb u objektu a společný koncept (119)

V detailu nemovitosti nebo jednotky otevři **Služby → Skupiny služeb**. Pro zápis přepni detail do úprav. Změny v dialogu se ukládají samostatně. Skupina platí jen pro daný objekt. Jednotka může mít jiného pronajímatele než dům.

1. Zvol **Nová skupina**, vyplň název, příjemce a den splatnosti. Vyber jednu nebo více aktivních služeb. Každá může být v jedné výdajové skupině. Rozpuštění skupiny služby uvolní.
2. Vyber skupinu a období. **Připravit návrh** uloží jednorázový koncept v Kč. Více zaškrtnutých skupin vytvoří jeden koncept. Splatnost přesahující délku měsíce připadne na poslední den.
3. Již připravené návrhy spojíš v **Platby → Přehled plateb pronajímatele**. Vyber řádek a rozbal **Sloučit s dalším konceptem**. Po potvrzení vznikne nový koncept a původní zůstanou v archivu. Návrh s evidovanou úhradou sloučit nelze.

Při spojení musí souhlasit objekt, vlastník, příjemce, období, periodicita a splatnost. Příjemce je textový údaj. Shodu čísla účtu a symbolů ověř před skutečnou platbou zvlášť. Aplikace zde neposílá peníze ani nevytváří záznam úhrady.

Částka se bere ze služby, případně z katalogu. Zahrne se celá cena i při platnosti jen po část měsíce. Návrhy vznikají ručně. Změna šablony nemění uložené částky ani evidenční listy. Kontrola duplicit se týká konceptů vytvořených z těchto služeb v daném měsíci. Staré ruční položky vyžadují kontrolu zvlášť.

### Kontrola před nasazením

- V oddělené DEV databázi ověřit skutečné schéma služeb, sloupce platnosti z 106, vlastníka jednotky z 070 a nákladové tabulky z 118. Po kontrole zálohy aplikovat [migraci 119](../../../supabase/migrations/119_service_groups.sql) před vydáním rozhraní.
- Ověřit profil vlastníka a jiného přihlášeného uživatele přes skutečné API. Operace běží s právy volajícího. Nové skupiny se řídí vazbou vlastníka na účet. Samostatná oprávnění zástupců a správců pro tyto šablony zatím nejsou přidělena.
- Na testovacích službách porovnat částku dodavatele a zálohu nájemce. Ověřit částky i u služeb placených nájemcem, jelikož dialog umožňuje ruční výběr všech aktivních služeb objektu.
- Vytvořit dvě skupiny se shodným příjemcem a splatností. Vyzkoušet společný koncept i samostatné koncepty v jiném měsíci. Po sloučení ověřit archiv a součet. Zopakovat s cizím účtem, změněnou částkou a částečnou úhradou.
