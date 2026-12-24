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
