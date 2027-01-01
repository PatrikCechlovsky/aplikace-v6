# Společný vzhled a Vazby

## Vzor pro další vývoj

- Od 1. 1. 2027 používat [filtry společné tabulky](changelogs/2027-01-01-prehled.md). Ikony vybírat z ikons.md. Zvětšení detailu ve Vazbách patří vpravo vedle posuvných záložek. Detail vždy zůstává dostupný.

- Stránku stavět pomocí TileLayout nebo stejné struktury s tile-layout__header, tile-layout__title, volitelným tile-layout__description a tile-layout__content. WorkspaceHeading zobrazuje název v liště akcí a nápovědu po najetí, zaměření klávesnicí i klepnutí. Dlouhé názvy se zkrátí. Pro obrazovky bez standardního záhlaví používá název z navigace.
- Akce stránky a vybraného řádku hlavního seznamu patří vedle nadpisu do CommonActions. Vzor je Přehled nemovitostí. V liště ListView je vlevo hledání, export, nastavení sloupců a případné součty. Vpravo jsou přepínače rozsahu, například archiv. Vnořené tabulky ve formulářích a Vazbách mají vlastní akce u tabulky, aby zachovaly lištu rodiče. Ikony mají přístupný název a popisek. Zobrazení popisku nesmí měnit rozměry tlačítka. Filtry patří k seznamu.
- Formuláře využívají detail-form__grid a detail-form__field. Základ jsou dva sloupce, na úzkém displeji jeden. Hustota určuje velikost řádků a písma. Okraje stránky jsou 8 a 12 px. Pro záložky používat DetailTabs a uvádět počty u seznamů. Na úzké obrazovce se záložky posouvají vodorovně.
- Vazby používají hb-relations, tabulku nahoře a čitelný detail vybraného záznamu pod ní. Automaticky vybrat první dostupný záznam. Seznam využije prostor podle obsahu přibližně do pěti řádků. Detail lze zvětšit a obnovit druhým stisknutím nebo Escape. Přednost mají formuláře používané v samostatných modulech v režimu čtení.
- Oprávnění vyhodnocuje databáze pod přihlášeným uživatelem. Na klientovi navíc filtrovat podle právě otevřené entity. Nedostupný zdroj v přehledu plateb označit jako neúplný. Nikdy nedopočítávat chybějící údaje nulou.

## Změny 31. 12. 2026

Na počítači tlačítko ☰ u cesty postupně přepíná postranní menu mezi plnou šířkou, ikonami a skrytím. Nastavení se ukládá pro daného uživatele a prohlížeč. Při najetí na úzký panel se dočasně rozbalí nad obsahem. Horní nabídka a rychlá mobilní navigace zůstávají samostatné.

Vazby z jednotky, nemovitosti, pronajímatele a nájemníka sdílejí rozložení. Ze smlouvy se otevírají Vazby příslušné jednotky. Prázdná záložka Energie byla odebrána. U nemovitosti a pronajímatele se přímé vazby na nájemníky doplňují podle aktivních smluv. Smlouvy jednotky a nemovitosti mají přepínač historie. EL a nájemní předpisy zobrazují původní formulář pro čtení. U výdajů a položek vyúčtování je dvousloupcový souhrn. Počet plateb vychází z načtených položek před filtrem budoucí splatnosti. Zobrazit budoucí doplní i dosud neuhrazené předpisy před splatností.

Kontrola před vydáním zahrnuje sestavení, typy, lint a testy včetně tests/quality/workspace.spec.cjs. V přihlášeném prostředí ověřit na skutečných datech počty, úplnost příjmů a výdajů, dostupnost formulářů a čitelnost na telefonu. Úprava nevyžaduje novou migraci.

## Lišta předpisů a filtry od 1. 1. 2027

V hlavním seznamu předpisů je kontrola nedoplatků a přeplatků dostupná bez výběru řádku. Sponka otevře přímo záložku Přílohy vybraného předpisu. Peněženka otevře saldo nájemníka. Kalendář přepne na roční přehled. Křížek zavírá aktuální úroveň. Z ročního přehledu vede do seznamu, z celé tabulky na telefonu do rychlých plateb a z hlavního seznamu na počítači domů.

Pro hodnoty zobrazené v tabulce patří filtry do záhlaví. Samostatné panely byly odebrány u předpisů a všech plateb. Typ nájemníka, nemovitost ve vyúčtování a stav plánu EL se filtrují ve sloupci. Ponechat volby měnící rozsah načtených dat a výpočet, například historii, archiv, budoucí platby a rok vyúčtování. V plánu EL přepínač Pouze zrušené zpřístupní záznamy z historie. Hromadný výběr se týká viditelných návrhů, při zobrazení výhradně schválených řádků vybírá schválené položky bez úhrad splňující podmínky akce.

## Společné akce hlavních seznamů

AppShell předává ListActions hlavním přehledům v Platbách a přehledu evidenčních listů. Nabídka se mění podle výběru řádku a oprávnění. Ve Všech platbách vybere řádek jedno kliknutí, detail otevře oko, dvojklik nebo odkaz na období. V ročním přehledu předpisů vrací křížek do seznamu.

## Obnova seznamů po návratu

V hlavním přehledu předpisů načíst po zápisu aktuální data. Při návratu z detailu zachovat hledání, řazení, sloupcové filtry a pozici tabulky v rámci otevřené aplikace. Když uhrazený řádek přestane vyhovovat filtru, vybrat další viditelný podle původního pořadí, na konci předchozí. V prázdném výběru žádný řádek neoznačovat. Po chybě načtení umožnit zopakovat čtení bez opakování zápisu.

ListView přijímá onReturn pro opětovné načtení po návratu do aplikace. Používají ho hlavní seznamy pronajímatelů, nemovitostí, jednotek, nájemníků, smluv, EL a plateb. Rychlé platby a roční přehled předpisů sledují návrat samostatně. Při editaci úhrady formulář zachovat. Ve stále otevřeném okně se změny z jiných zařízení průběžně nepřenášejí.
