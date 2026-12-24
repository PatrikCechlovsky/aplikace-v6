# Modul 080 – Payment Flow MVP (seskupení služeb → 1 platba)

## Cíl
Zavést jednotný provozní model:
- služby na nemovitosti/jednotce lze seskupit,
- ze skupiny vzniká jedna reálná platba,
- nájemník má měsíčně jeden předpis (nájem + služby) a mimořádné jednorázové položky.

## 1) Pronajímatel – odchozí náklady

### 1.1 Seskupení služeb
- Zdrojové služby:
  - `property_services` (nemovitost)
  - `unit_services` (jednotka)
- Seskupení do `landlord_cost_groups`:
  - např. „SVJ 01/2027“, „ČEZ 02/2027“, „Pojištění 2027“
- Položky skupiny (`landlord_cost_group_items`) tvoří mezisoučet.

### 1.2 Jedna platba
- Každá skupina má 0..N záznamů v `landlord_cost_payments`.
- V MVP je doporučený provozní režim 1 skupina = 1 platba za období.

## 2) Nájemník – příchozí platby

### 2.1 Měsíční předpis
- Předpis měsíce =
  - `najem_vyse` ze smlouvy
  - + služby z aktivního evidenčního listu podle data.
- Výsledek je jedna měsíční částka k úhradě.

### 2.2 Mimořádné položky
- Kromě měsíční částky lze evidovat jednorázové položky:
  - kauce,
  - nedoplatek,
  - roční vyúčtování.

## 3) Pravidlo aktivního evidenčního listu
- Aktivní list k datu D:
  - `valid_from <= D`
  - a (`valid_to` je NULL nebo `valid_to >= D`)
- Při více kandidátech má prioritu nejvyšší verze (nejnovější list).

## 4) UI cílový stav

### 4.1 Modul 080
- Seznam skupin (rok, scope, stav).
- Detail skupiny:
  - položky (služby),
  - součet položek,
  - platby,
  - součet plateb,
  - rozdíl.

### 4.2 Modul 060 (detail smlouvy)
- Zachovat pole `Výše nájmu`.
- Přidat readonly pole `Měsíční předpis celkem`:
  - nájem + služby z aktivního evidenčního listu.

## 5) Validační pravidla
- `split_to_units` pouze pro položky navázané na `property_services`.
- U `unit_services` se `split_to_units` nepovolí.
- Kombinace period (`periodicity`, `billing_periodicity`) se validuje v service vrstvě.

## 6) Akceptační kritéria MVP
- Uživatel vytvoří skupinu, přiřadí více služeb a vidí součet jako 1 logický řádek.
- U skupiny zapíše 1 reálnou platbu a vidí rozdíl vůči součtu položek.
- V detailu smlouvy je vidět měsíční předpis celkem podle aktivního evidenčního listu.
- Roční přehled obsahuje plán, zaplaceno, rozdíl.
