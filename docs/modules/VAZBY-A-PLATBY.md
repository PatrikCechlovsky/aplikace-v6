# Homeberry • Vazby, smlouvy a platby

Rozhodnutí z 27. 12. 2026 pro moduly 040, 050, 060, 070, 080 a 090. [Pořadí práce](../TODO_MASTER.md) · [Interaktivní ukázka](vazby-platby.html) · [Návod ke skupinám](080-payments/README.md)

## Co je dnes v aplikaci

- Skupiny služeb u nemovitostí i jednotek mají společný formulář a navazující verze (119 a 120, commit beb2688). Sjednocení ikon a barev následovalo v 2a1f98e, jednořádkový seznam a detail položky v 48271a7, filtr archivu a společný přehled příloh v 395bc48.
- Modul 080 umí připravit výdajový návrh ze skupiny a sloučit slučitelné neuhrazené návrhy. Automatické předpisy z EL jsou součástí níže popsaného návrhu.
- Ve Vazbách jednotky má UnitRelationsHub záložky Smlouvy a Platby s pevnou nulou. Nová historie a filtry jsou zatím v ukázce.
- Číslo smlouvy se zadává ručně a databáze vyžaduje jedinečnost. EL má vlastní pořadí v rámci smlouvy. Při aktivaci dalšího EL se předchozí verze označuje jako historická. Při zpětném výpočtu je rozhodující účinnost v daném období.

## Dohodnuté chování Vazeb

Zachovat stávající pohled **Vazby**. Na jednotce vede cesta nahoru k nemovitosti a pronajímateli, dolů k nájemníkům, smlouvám, EL a platbám. U nájemníka má být dostupná i opačná cesta přes jeho smlouvy k jednotkám. Historie patří pouze do příslušné záložky Vazeb. Detail jednotky tím nezíská žádné nové záložky.

Při otevření jsou vidět současné vztahy. **Zobrazit historii** rozšíří pouze otevřenou záložku. Při přechodu na jiný objekt začíná historie vypnutá. Návrat z detailu zachová výběr, filtr a pozici. Historie ukáže období, stav, předchozí a navazující smlouvu a typ návaznosti. Ukončená smlouva může mít otevřený zůstatek. Ve finančním přehledu musí zůstat dohledatelný.

## Smlouvy a EL

Navržený formát je **RAD-588/32-2026-12-08**. Zkratka nemovitosti bez diakritiky, číslo domu, lomítko, číslo jednotky, datum podpisu. Bez označení importu a iniciál pronajímatele. Číslo navrhnout po zadání podpisu, umožnit opravu před uložením a po podpisu zachovat. Chybějící podpis nedoplňovat datem importu. Při kolizi nabídnout rozlišení, např. -02. Přesnou příponu i tvary pro jednotky bez čísla ještě potvrdit. Číslo nesmí prozradit cizí záznam při kolizi.

Každá smlouva začíná EL1, pak EL2 atd. V souhrnu či tisku uvádět i číslo smlouvy. Vazby ukládat přes ID. Před přečíslováním vyžádat kontrolní přehled původních a nových čísel, zkontrolovat jedinečnost, dokumenty a dotazy závislé na starém čísle. Uchovat mapování a již vydané dokumenty.

Oddělit podpis, smluvní platnost, převzetí, předání a finanční vypořádání. Při souběhu smluv na jednotce ukázat ve formuláři počet dnů, vyžádat důvod a výslovné potvrzení, uložit autora a čas. Údaje o druhé smlouvě jen s oprávněním. U dvou účinných EL téže smlouvy překryv zakázat i při souběžném zápisu. Nová verze uzavře předchozí k předešlému dni.

## Oprávnění platí i pro historii

Každý přechod ve Vazbách vyžaduje vlastní oprávnění k cílovému objektu, akci a rozsahu dat. Oprávnění k jednotce nesmí rozšířit přístup na ostatní majetek vlastníka. Základ je přístup zamítnout, pokud chybí pověření. Správce systému nemá automatický přístup k finančním a osobním údajům.

| Kdo | Modelová přejímka |
| --- | --- |
| Pronajímatel | Vlastní objekty a explicitně udělené přístupy |
| Zástupce | Jen svěřené objekty, povolené úkony a období. Po odvolání pověření přístup zanikne |
| Účetní | Jen svěřená ekonomika, bez změn smluv či osobních dokladů, pokud nebyly výslovně povoleny |
| Nájemník | Jen jeho smlouvy, EL, úhrady a vyúčtování. Žádné informace o předchůdcích či výdajích vlastníka |

Čtení, historie, založení, úprava, archivace, schválení, export, finance a citlivé údaje posuzovat zvlášť. Vynutit na serveru a v databázi včetně RLS, funkcí, úložiště příloh a plánovaných úloh. Filtrovat před součty, počty, stránkováním a nabídkou filtrů. Totéž pro URL, vyhledávání, našeptávače, tisk, exporty, grafy a upozornění. Po změně účtu či práv vyčistit dříve načtené údaje. Nepovolená data nesmějí přijít do prohlížeče. Ukázka používá jen vymyšlené údaje a neověřuje zabezpečení.

## Platby a automatizace

1. **Předpis** určuje protistranu, směr, zdroj, období, splatnost, částku a rozpis. Měsíc nájmu, datum splatnosti a den skutečné úhrady jsou samostatné údaje.
2. **Úhrada** je skutečný pohyb peněz. **Přiřazení** propojí jednu nebo více úhrad s jedním nebo více předpisy. Zůstatek se počítá z platných přiřazení a oprav. Při 21 000 Kč a úhradě 15 000 Kč zbývá 6 000 Kč. Výzva i QR použijí zůstatek. Druhá úhrada 6 000 Kč původní předpis uzavře.
3. Přebytek lze nechat nepřiřazený, přiřadit k jinému předpisu nebo připravit vrácení. Uchovat historii změn. Částečná úhrada může být současně po splatnosti.
4. Koncept EL nic negeneruje. Aktivace EL připraví příjmové předpisy. Aktivace samostatné služby nebo skupiny připraví výdajové návrhy. Za skupinu jeden návrh s položkami, bez druhého předpisu za členy. Přenášet tehdy platný rozpis, údaje dodavatele a rozlišení nákladů k přeúčtování.
5. Respektovat periodicitu a hranice účinnosti. U doby určité plánovat do konce EL či smlouvy podle dřívějšího data. U neurčité navrhujeme průběžných 12 měsíců. První a poslední měsíc mohou mít celou sazbu, podíl podle dnů, zlomek či individuální částku. Uložit původní hodnoty, rozdělení a důvod.
6. Zajistit jedinečnost zdroje, cíle, směru a období i při opakovaném nebo souběžném běhu a změně verze. Aktualizovat jen budoucí nedotčené návrhy. Vystavené či částečně uhrazené vyžadují kontrolu, uhrazené opravný záznam. Uzavřené vyúčtování zachovat. Odeslání peněz vyžaduje samostatné potvrzení.

## Přehled 080

Souhrny Přijato, Po splatnosti, K zaplacení a Nepřiřazeno otevřou odpovídající výběr. Režimy Seznam, Roční přehled a Kalendář. Rychlé filtry Dnes, Tento měsíc, Po splatnosti, Částečně uhrazené, Neuhrazené a Uhrazené. Další filtry podle druhu data, období, pronajímatele, objektu, nájemníka, dodavatele, směru, druhu a stavu.

Rozbalitelný řádek ukáže položky, detail zpřístupní údaje, úhrady, platební údaje, přílohy a historii. V roční mřížce jednotka × měsíc lze zobrazit předpis, úhradu, zůstatek, nájem, zálohy nebo slevu. Při více smlouvách v jedné buňce zobrazit rozpad. Stav vždy také textem. Další části modulu pokryjí přijaté a odeslané úhrady, nepřiřazené platby, kauce, upomínky a bankovní import.

## Vyúčtování a vypořádání

Nemovitost určí období, měsíc přípravy, obvyklý konec smlouvy, datum nového předpisu, připomínku a automatickou přípravu. Jednotka může přepsat zděděné nastavení. Pro současný provoz je zúčtovací období leden až prosinec, příprava v Hněvicích v lednu a u ostatních bytů v dubnu, obnova obvykle od 1. června po konci smlouvy 31. května. Sledovat i doručení, splatnost a skutečné vypořádání.

Vyúčtování porovná náklady se zálohami. Lze spojit navazující smlouvy stejné osoby a jednotky se zachováním rozpisu. Změnu osoby řešit samostatně. Při souběhu použít předání a odečty, spotřebu nezapočítat dvakrát. Schválení vytvoří jednou pohledávku nebo závazek. Vypořádání zahrne i ostatní dluhy, přeplatky a kauci.

Slevu definuje smlouva částkou nebo procentem, rozhodným datem, tolerancí a způsobem uplatnění. Sčítat dílčí úhrady do rozhodného dne. Vést zvlášť nárok za měsíc a skutečné uplatnění, aby se sleva neodečetla opakovaně.

### Krok 1 – číslování smluv (migrace 123)

V detailu nemovitosti se zadává samostatná zkratka o 2 až 8 písmenech bez diakritiky. Interní kód se nemění. Ve smlouvě lze převzít návrh podle zkratky, čísla domu, čísla dveří a data podpisu. Příkladem je RAD-588/32-2026-12-08. HNE používá jen číslo apartmánu, MAN při chybějících dveřích jen číslo domu. Bez podpisu se návrh nevytváří. Změna zkratky sama nepřepisuje smlouvy.

Historie čísel je dostupná v detailu smlouvy podle oprávnění ke smlouvě. Identifikátory smlouvy, předpisů a EL zůstávají stejné. Soukromý skript 07 obsahuje migraci, doplnění prázdných zkratek a náhled. Skript 08 znovu vypočítá návrhy z aktuálních dat a změní pouze připravené nearchivované smlouvy. Při změně podkladů zopakujte náhled. Dřívější importy vyhledávající smlouvy podle původních čísel po přečíslování nespouštějte.
