# TODO MASTER – Aplikace Pronajímatel v6

Tento dokument je jediný konsolidovaný seznam úkolů v projektu.

Pravidla:
- Nové úkoly se přidávají výhradně sem.
- Duplicitní TODO soubory se po sloučení smažou.
- V TODO dokumentech nepoužívat fenced code blocky (TS/JS). TODO = plán práce.

---

## 1. 1. 2027 • seznamy a platby

[Souhrn změn od 27. 12. 2026 a návod k filtrům](changelogs/2027-01-01-prehled.md)

- [x] Výška hlavních seznamů plateb a EL, ikona detailu u záložek Vazeb, počet předpisů v plánu EL.
- [x] Aktivní filtry včetně skrytých sloupců a volitelné zapamatování.
- [x] Jedna šipka pro řazení a filtr. Návrat z ročního přehledu křížkem.
- [x] Kontrola splatných částečných a neuhrazených předpisů i přeplatků na telefonu a počítači. Odkaz na původní období, rozlišení skutečného příjmu a započtení, datum doplacení a včasnost.
- [x] Porovnání dostupných exportů 14 a 17 za rok 2026 a návrh rozdělení pozdějších přeplatků mimo repozitář.
- [ ] Porovnat návrhy s aktuálními úhradami, potvrdit jednotlivá započtení a zkontrolovat zůstatky. Oddělit osoby i při změně nájemníka ve stejné jednotce.
- [x] Volba mezi ponecháním přeplatku a započtením na starší splatný nebo příští schválený předpis. Rozlišení volné a použité částky v PDF a e-mailu.
- [ ] Potvrdit instalaci SQL 197 (migrace 147) v produkci. Ověřit náhled předpisu po částečném započtení a zbývající částku QR.
- [ ] Vyúčtování odloženo nejméně do 15. 1. 2027, podle dostupnosti odečtů a podkladů SVJ.
- [ ] Pojmenované pohledy pro opakované kombinace filtrů.
- [ ] Ověřit na produkčních účtech přehled smlouvy a roční porovnání výdajů s podklady.

## 29. 12. 2026 • aktuální stav a další kontrola

[Stav aplikace, EL, plateb a kontrola rozhraní k 29. 12. 2026](changelogs/2026-12-29-EL-platby.md)

- [x] SQL 129 a 130 potvrzené. Ruční e-mail s PDF, historie, kontakty pro odpověď a veřejná kontrola dokumentu vyzkoušené. SQL 133 potvrzené.
- [x] Pravidlo slevy na EL, generování návrhů bez předchozí úhrady, cílený přístup zástupce ke správě plánů Hněvic.
- [x] Připravené změny 135 a 136 pro osoby, platby a periodicitu vyúčtování. Dvousloupcové finance, výběr osob a sloupců, odstraněné duplicitní ikony hlavního EL.
- [x] Inventura 52 míst se společnou tabulkou. U všech 47 datových seznamů je zapojené nastavení sloupců. Lokální kontrola prošla ve 108 automatických a 16 prohlížečových testech.
- [ ] Po SQL 134 ověřit v produkci 135 a 136. Vyzkoušet A2, jména pěti osob, 5 × 140 Kč, kopii, platnost, období služeb, součet a zachování potvrzených plateb. Ověřit i účet bez pověření.
- [ ] Porovnat podklady 133 předpisů s aktuální databází, doplnit data úhrad Radouňské a doložit zbývající úhrady. Prověřit dva plátce A4, bonusy a nevkládat duplicitně již přijaté platby.
- [ ] Zkontrolovat mapování povolených polí detailu na sloupce každého modulu podle role. Projít osm samostatných tabulek plateb, pět nehotových vazeb a dynamické ikony. Ověřit na telefonu i počítači ve všech hustotách a obou stylech. Zbývá i ruční průchod všech akcí a překryvů na reálných datech.
- [ ] Ověřit při ročním vyúčtování skutečné náklady a období. U jiných než měsíčních plateb a ročního vyúčtování doplnit pravidla pro automatické výpočty.

## 28. 12. 2026 • předchozí plán a výsledky

Starší plán doplňuje aktuální kontrolu z 29. 12. 2026. Při rozporu má přednost novější zápis.

### Kontrola EL v Hněvicích • apartmán 6

- [x] Připravena oprava existující služby aktivního EL s kontrolou oprávnění a ochranou schválených předpisů, úhrad a dokladů. Vyžaduje SQL 137.
- [x] Sjednocena platnost služby podle EL v seznamu a detailu.
- [x] Popisek ikony při najetí nemění velikost lišty. Doplněna kontrola v prohlížeči.
- [ ] Po nasazení SQL ověřit na A6 obě cesty do EL, kopii a ovládání klávesnicí.
- [x] Export Supabase (4) obsahuje 133 různých předpisů bez rozdílu v nájmu a službách. 23 úhrad souhlasí, 107 čeká na ověření a dvě v Radouňské na datum.
- [ ] ČSA 05/2026 má v exportu přijato 20 900 Kč a zůstatek 0 Kč. Podklady uvádějí 20 370 Kč. Ověřit v historii rozdíl 530 Kč před dalším importem. Z exportu nelze určit, zda proběhl doplatek.

### Ověřený výchozí stav

- [x] Nasazené pokračování smluv, přehled EL, změny schválení a roční podklady po smlouvách (5bbd395, ef70ba3). Viz [smlouvy](modules/060-contracts/README.md) a [platby](modules/080-payments/README.md).
- [x] Uživatel potvrdil SQL 127. Před importem úhrad bylo v roce 2026 celkem 133 předpisů, 12 schválených a 0 neplatných. Přečíslování ani import neopakovat kvůli starším úkolům.
- [x] Výsledek importu 128 v2 potvrzen uživatelem. Dvě jednotky, 24 měsíců dohromady, 23 plných úhrad a jedna částečná. Způsob úhrady neuveden. Výsledky nelze zobecnit na další nemovitosti.
- [ ] Při kontrole porovnat přes dvě navazující smlouvy na každé jednotce součty v EL, Platbách a ročním přehledu. Zařadit i prosincovou úhradu za leden podle období předpisu. Zkontrolovat proti hodnotám níže.

| Kontrolní vzorek 2026 | Nájemné | Zálohy | Předepsáno | Uhrazeno | Zbývá |
|---|---:|---:|---:|---:|---:|
| ČSA | 187 260 | 61 420 | 248 680 | 248 150 | 530 |
| Mánesovka | 138 000 | 30 000 | 168 000 | 168 000 | 0 |
| Celkem v Kč | 325 260 | 91 420 | 416 680 | 416 150 | 530 |

### Potvrzení o úhradě • 130

- [x] Uživatel potvrdil SQL 129. Implementováno vystavení PDF, jednotlivé a opakované ruční odeslání, historie, odkaz v přílohách a zneplatnění po opravě. [Postup a nastavení](modules/080-payments/README.md).
- [ ] Ověřit více dílčích úhrad. Automatické odesílání potvrzení zůstává vypnuté.
- [ ] Doplnit skutečného plátce u plateb třetí osobou, další účely plateb, stav doručení a společný přehled komunikace. Zvážit samostatné šablony pronajímatelů.
- [ ] U předpisů vyjasnit různé termíny ve smlouvách a přílohách, podmínky bonusů a pravidla pro dva QR kódy. Otestovat předpisy ručně před automatizací. Připravit číslované smlouvy a šablonu EL pro budoucí přílohu.

### Stav práce 28. 12. 2026 • společné formuláře

- [x] Společný detail předpisu, tabulka úhrad, formulář opravy v Platbách, volitelné bankovní účty smlouvy, výběr sloupců a součtů v plánu EL a předpisech. Místní testy 101/101 a 12/12.
- [ ] Ověřit v produkci změnu bez způsobu a důvodu. Ověřit i návrat do dlouhého seznamu, ovládání sloupců na telefonu a oprávnění příloh. Navázat na otevřené body níže včetně pokročilých filtrů, připnutí sloupců a návazností plateb.

### 1. Nyní – předpis a úhrada

- [ ] Použít jeden formulář předpisu pro Platby, EL, smlouvu i Vazby. Oko otevře detail, tužka úpravu, zavření vrátí původní filtr, řádek a pozici. Ověřit i přidání a kopírování EL.
- [ ] Použít standardní záhlaví, pole a akce formuláře. Ikony bez textu na obvyklých místech s nápovědou a přístupným názvem. Odstranit duplicitní lišty, šipky, křížky a volné texty nad i pod formulářem.
- [ ] Záložky Detail, Služby, Úhrady, Přílohy, Vazby a Systém. V detailu oddělit stav předpisu od stavu úhrady. Úhrady jako tabulka s datem, částkou, způsobem a poznámkou. Identifikátory a historii přesunout do Systému, import označit čitelně.
- [ ] Nová úhrada a oprava v samostatném formuláři. Upravovat pouze datum, částku, způsob a poznámku. Důvod opravy dobrovolný. Zachovat původní i nové hodnoty, čas a autora automaticky. Ověřit opravu importované úhrady bez známého způsobu.
- [ ] Prověřit povinná pole ve formulářích, API a databázi. Umožnit uložit změnu nájemníka bez účtu. Účet vyžádat při vrácení přeplatku převodem, účet příjemce pro QR, kontakt při odesílání. U úhrady vyžadovat datum a částku. Pravidla odschválení a zrušení posoudit samostatně.
- [ ] Platební plán přímo jako seznam. Filtr, výběr všech viditelných návrhů a akce uvnitř tabulky nahoře. Sloupce pro schválení, úhradu, zůstatek, datum a autora schválení. Chybějící měsíc označit ikonou s dostupným vysvětlením. Hromadné potvrzení ukázat v tabulce.

### 2. Nyní – společné tabulky nejprve v platbách a EL

- [ ] Navázat na ListView, ColumnPicker a CommonActions. Nabídnout dostupná pole detailu, vazeb i vypočtené hodnoty podle oprávnění. Volit viditelnost, pořadí, šířku, připnutí a obnovu výchozího nastavení.
- [x] Filtry ve sloupcích jako v Google Sheets. Výběr více hodnot, prázdné a vyplněné hodnoty, datum a částka od–do, vymazání filtrů.
- [ ] Ověřit návrh Σ nad hlavičkami uvnitř tabulky. Souhrn zůstane vidět při rolování, zarovnaný se sloupci. Volit sčítané sloupce a režim vypnuto, filtrované, pouze označené nebo automaticky. Vždy ukázat rozsah a počet, při filtrování vyloučit skrytý výběr.
- [ ] Otestovat více stran, prázdný výběr, dlouhé seznamy a odlišné jednotky. Nesčítat nesrovnatelné hodnoty. Výchozí součty ověřit u plateb, plánů, služeb a vyúčtování, v běžných evidencích ponechat vypnuté.
- [ ] Ukládat preference zvlášť podle uživatele, místa otevření a mobilu či počítače. V EL skrýt opakující se údaje, ve všech platbách nabídnout celý řetězec vazeb. Po odebrání oprávnění znovu ověřit dostupnost sloupců.

### 3. Dokončit platby a návaznosti

- [ ] Prověřit pokračování smlouvy s konceptem EL1, službami a volitelnými odkazy na přílohy. Bez přenosu úhrad a souhlasů. Zkontrolovat zkratku nemovitosti, čísla, podpisy, varování při překryvu, předání, obsazenou jednotku bez smlouvy a nevypořádané smlouvy.
- [ ] Ve stávajících Vazbách ověřit oběma směry pronajímatele, nemovitost, jednotku, službu, nájemníka, smlouvu, EL, předpis a úhrady. Historii přepínat v konkrétní záložce. Ověřit přístup k přílohám položek i skupin.
- [ ] Prověřit plán na 12 měsíců nebo platnost EL, hromadné i jednotlivé schválení, změnu EL s kontrolou dopadů, první a poslední neúplný měsíc. Chránit zaplacené řádky, zabránit duplicitám a ztrátě historie.
- [ ] Ověřit všechny platby, příjmy i výdaje podle nemovitosti, jednotky a nájemníka. Filtrovat historické, aktivní, budoucí, archivní a stav úhrady. Doplnit mimořádný předpis, více úhrad a doplatek pouze na zůstatek.
- [ ] Ověřit výdajové plány pronajímatele ze služeb a skupin, dodavatele, období, doklady, ceny a sloučení bez dvojího započítání.
- [ ] Ověřit QR na zbývající částku, potvrzení i dílčí úhrady a jeho webové ověření včetně opravy. Rozesílku testovat bez ostrého odesílání. První den připomenout následující měsíc všem se zapnutou volbou Automaticky a ověřeným kontaktem. Ověřit režimy Ručně a Nezasílat.

### 4. Vyúčtování 2026 a následné vypořádání

- [ ] Před rozdělením částečné úhrady potvrdit s vlastníkem, kam přiřadit chybějících 530 Kč za květen u ČSA. Předepsáno 20 900 Kč, přijato 20 370 Kč. Do rozhodnutí ponechat rozdíl otevřený.
- [ ] Rozpad podle služeb a platnosti EL. Zobrazit předepsané a skutečně přiřazené zálohy, doložené náklady, pravidlo rozúčtování a rozdíl. Oddělit nájemné a náklady vlastníka. Zkontrolovat měsíční částky proti EL a dokladům, nespoléhat na roční vzorce v CSV.
- [ ] Začít dvěma ověřenými jednotkami. Pro další jednotky zvlášť ověřit skutečné úhrady, změny nájemníků, příspěvky zaměstnavatele, slevy za včasné placení, kauce a neúplné měsíce. U apartmánu 2 vynechat úklid.
- [ ] Oddělit konec smlouvy, předání a termín vypořádání. Počítat s lednem pro Hněvice a dubnem pro ostatní byty. Připravit kontrolu, schválení, výstup pro nájemníka a jediný navazující doplatek nebo vratku.
- [ ] Finance stavět jako přehledy a grafy nad stejnými záznamy. Poté banka, párování a další automatizace.

### 5. Průběžná kontrola a další moduly

- [ ] U každé etapy rozlišit stav kódu, testů, nasazení aplikace a skutečně provedeného SQL. Zkontrolovat oprávnění dvou vlastníků, omezeného i odvolaného zástupce a později účetní, administrátora a nájemníka. Ověřit také export, přílohy a součty.
- [ ] Prověřit mobilní ovládání, klávesnici, návrat z detailu, souběžnou úpravu a opakovaný import. Zapsat pravidla do dokumentace, vytvořit commit, ověřit produkční verzi a zaznamenat zbývající kroky.
- [ ] Při úpravách dalších modulů postupně sjednotit seznamy, formuláře a povinná pole. Navázat na níže uvedené kontroly zabezpečení, DEV a archivace. Soukromé soubory ponechat mimo Git.

### Historie z 27. 12. 2026

[Pravidla, role a příklady](modules/VAZBY-A-PLATBY.md) · [Ukázka pro společnou kontrolu](modules/vazby-platby.html)

- [x] 040/080 Skupiny, verze, jednořádkové položky, filtr archivu a společný přehled příloh. Podrobnosti v [návodu 080](modules/080-payments/README.md).
- [x] 060 Uživatel ohlásil úspěšné spuštění zkoušky i zápisu HB26 v2. Import řešil smlouvy a EL. Předpisy a úhrady nevytvářel.

## Pronajímatel v6 / Homeberry – hlavní přehled k 22. 12. 2026

Přehled patří výhradně aplikaci a její produktové prezentaci. Samostatný realitní web je mimo rozsah. Historické záznamy níže zůstávají zachovány. Při rozdílu má přednost novější ověřený stav. [Report etapy 3](../SAMOSTATNA-PRACE-ETAPA-03.md) obsahuje výsledky a omezení.

**Lokální stav** – v obou kopiích 70/70 testů Node, 10/10 testů exportu a 4/4 Playwright. TypeScript a build prošly. Po přechodu na main eviduje ESLint 0 chyb a 59 varování. Dřívější audit 5 → 0 platí jen pro izolovanou aktualizaci. Produkční opravy nenasazeny, tři blokace Vercelu ponechat. Podle vlastníka existuje aplikace-v6-dev v eu-west-1 s localhost:3000 bez dalších přesměrování. Připojení ani obnova neověřeny.

### Bezpečnost a prostředí – aktualizace původních položek P1

| ID | Aktuální stav |
|---|---|
| SEC-01 | Na main lokálně vyřazen .env.local v commitu 993be26, soubor zůstal na disku. Historie a starší větve mohou obsahovat původní hodnoty. Potvrdit rotaci a prověřit nasazení před publikací. |
| SEC-02, SEC-03, SEC-06 | Adresy, duplicity a ARES lokálně otestovány včetně anonymního POST. Ověření přihlášeného uživatele v DEV a centrálních limitů zbývá. |
| SEC-04, SEC-10 | Node 24, Next 16 a React 19 ověřeny v oddělené kopii. Převzetí do hlavních zdrojů čeká. |
| SEC-05, SEC-08 | pg_dump 18.4 připraven. Chybí CA, potvrzení verze, schválený export, revize schématu, izolovaná obnova, DEV a Preview. |
| SEC-07 | Historie účtů oddělena lokálně, střídání reálných relací v DEV čeká. |
| SEC-09 | Před zveřejněním prověřit i novější importy smluv a SVJ. Žádné skutečné údaje nepoužívat v testech ani v prezentaci. |
| SEC-11 | Bankovní účty lokálně opraveny návrhem 115, ověřeny v paměti. Zbývá kontrola oprávnění zástupců a test v DEV. |
| SEC-11.1 | Nové Publishable klíče lokálně podporovány. Přechod DEV, Preview a produkce neproveden. |

- [ ] **SEC-12 (P1) – nemovitosti a jednotky při shodě e-mailu.** Zjištěno v simulaci politiky 100. Návrh 116 prošel lokálními testy. Ověřit odlišného pronajímatele jednotky podle 070, přístupy správce, zástupců a archivaci před schválením.
- [ ] **P1 – automatické kontroly.** Lokální návrh GitHub Actions připraven. Po SEC-01 a schválení zveřejnění ověřit první běh na GitHubu včetně Linux Chromium. Zachovat oddělení od nasazení.
- [ ] **P2 – ESLint.** Opraveno 25 chyb včetně podmíněného volání Hooks, finally v 010, duplicitních větví v 040 a přiřazení v generátoru ikon. Přísná kontrola bez výjimek. Zbývá prověřit 59 varování závislostí Hooks a chování přihlášených formulářů v DEV.

### Moduly podle inventury zdrojů

| Stav implementace | Oblasti |
|---|---|
| Implementované funkce, zbývá uživatelské ověření | 010 Správa uživatelů, 020 Můj účet, 030 Pronajímatelé, 040 Nemovitosti, 050 Nájemníci |
| Rozpracováno | Dashboard, 060 Smlouvy, 070 Služby, 900 Nastavení |
| Částečné funkce | 120 Dokumenty přes sdílené přílohy, 800 Subjekty |
| Pouze základ konfigurace | 080 Platby, 090 Finance, 130 Komunikace |

### Provozní data – návrh označení podle zadání vlastníka

Stavy převzaty ze souhrnu vlastníka. Nejsou ověřením zápisů do DB. Podrobnosti skutečných osob, smluv a účtů zůstávají mimo tento dokument. DATA-04 navazuje na existující audit smluv v dodatku k platbám.

| ID | Priorita | Oblast | Stav |
|---|---|---|---|
| DATA-01 | P1 | Kontrola všech evidovaných jednotek | Rozpracováno |
| DATA-02 | P1 | Nový nájemník v první určené jednotce | Čeká na ověření zápisu |
| DATA-03 | P1 | Nový nájemník v Apartmánu 1 | Rozpracováno |
| DATA-04 | P1 | Aktualizace smluv | Rozpracováno |
| DATA-05 | P1 | Aktualizace evidenčních listů | Rozpracováno |
| DATA-06 | P1 | Účet pro příjem plateb | Čeká na doplnění |
| DATA-07 | P2 | Kontrola variabilních symbolů | Čeká |
| DATA-08 | P2 | Historie nájemníků a plateb | Čeká |

### Homeberry.cz – návrh produktové prezentace

- [ ] P1 – připravit prezentaci a ukázky modulů s výhradně smyšlenými údaji. Funkční testovací verze navazuje na SEC-08.
- [ ] P2 – po bezpečnostním ověření připravit oddělené online demo a registraci zájemců o testování.
- [ ] P2 – posoudit rozšíření aplikace o realitní CRM.

### Nejbližší pořadí práce

Převzít výsledky etapy 3 → schválit a zkontrolovat export struktury → obnovit a otestovat DEV → ověřit přihlášenou aktualizovanou aplikaci → po vyřešení SEC-01 ověřit CI → ověřit provozní údaje výhradně v oprávněném prostředí. Prezentaci lze chystat souběžně. Veřejné demo až po izolaci dat.

---

## 0) TODO CLEANUP – sjednocení na 1 master

### 0.1 Kde jsme našli duplicitní TODO listy
Tyto soubory jsou duplicity a po sloučení do tohoto masteru je možné je smazat:
- `docs/todo_list.md`  → SLOUČENO
- `docs/03-ui/todolist.md` → SLOUČENO

### 0.2 Kde je ještě slovo TODO mimo todo listy (informativně)
Tyto soubory nejsou “TODO list”, ale obsahují TODO poznámky / pravidla / šablony:
- `docs/09-project-rules.md`
- `docs/08-plan-vyvoje.md`
- `docs/00-core/POSTUP.md` (šablona)
- `app/modules/postup.md` (šablona, obsahuje konkrétní TODO body)
- `app/modules/010-sprava-uzivatelu/MODULE-TODO.md` (implementační plán modulu 010)
- `app/modules/020-muj-ucet/MODULE-TODO.md` (implementační plán modulu 020)

Poznámka:
- Pokud chceme „jen jeden TODO“, doporučeno přejmenovat `MODULE-TODO.md` na `MODULE-PLAN.md` (nebo přesunout do docs).

---

## 1) Kritické problémy / stabilita

- [x] Opravit blikání UI / request stormy (useSearchParams → stabilní klíč přes toString)
- [x] Menu accordion behavior - pouze jeden modul/sekce otevřený najednou (20.1.2026)
- [x] Unifikovat kliknutí v menu - šipka = label (navigate + toggle) (20.1.2026)
- [x] Auto-expand menu pokud má další úroveň (20.1.2026)
- [ ] Zamezit opakovaným fetchům v dalších modulech (anti-storm pattern jako standard)
- [ ] Zkontrolovat, že nikde nevzniká loop přes router/query state

---

## 2) Menu & Navigace

- [ ] **Module Overview Pages** - dlaždice při kliknutí na modul (např. "Přehled nemovitostí (12)", "Přidat nemovitost")
  - Zatím modul naviguje rovnou na první tile
  - TODO: Vytvořit TileLayout komponenty pro overview každého modulu
  - Vzor: Home page dlaždice (Welcome, Rychlé akce, atd.)
  - Priority: Střední (UX improvement)
  
---

## 3) CommonActions (globální akce)

- [ ] Dokončit jednotná pravidla viditelnosti (mode/selection/permission)
- [ ] Zamezit ztrátě neuložených dat při navigaci (confirm)
- [ ] Reset CommonActions při přepnutí tile
- [ ] Otestovat CommonActions ve všech modulech

---

## 3) UI systém – List / Detail / Manager

- [ ] Sjednotit životní cyklus formulářů (read/edit/create)
- [ ] Jednotné “dirty” chování (nastavení, reset, confirm při close)
- [ ] Jednotný vzor pro manager screen (není tab v detailu, je samostatný tile)

---

## 4) Přílohy / Dokumenty (globální pravidlo)

### 4.1 Detail entity – záložka Přílohy (READ-ONLY)
- [ ] Zajistit, že v detailu entity nelze nic měnit (UI i guardy)
- [ ] Filtrace + přepínač archivovaných
- [ ] Otevření souboru (signed URL)

### 4.2 📎 CommonActions – Správa příloh (MANAGER TILE)
- [ ] Přidat přílohu (document + v001 + upload)
- [ ] Nová verze (upload další verze)
- [ ] Edit metadat (název, popis)
- [ ] Historie verzí
- [ ] Zavřít a vrátit se do detailu entity na záložku Přílohy

### 4.3 Edge-cases (povinné)
- [ ] Archivovaná entita → manager otevřít, ale read-only + důvod
- [ ] Read-only role → manager otevřít, ale read-only + důvod
- [ ] RLS/401/403 → srozumitelná hláška, žádné request stormy

---

## 5) Modul 010 – Správa uživatelů

- [ ] UX doladění detailu (šířky, texty, pořadí sekcí)
- [ ] Pozvánky – doladit chování po odeslání (zůstat / zavřít)
- [ ] Zabránit opakovanému posílání pozvánky po first_login_at
- [ ] Systémová sekce – sjednocený formát datum/čas (bez ISO “T”, bez mikrosekund)
- [ ] Přílohy u uživatele: read-only tab v detailu + manager tile přes 📎

---

## 6) Modul 040 – Nemovitosti

### ✅ HOTOVO (1.2.2026)
- [x] **Equipment Catalog - CRUD Implementation**
  - EquipmentCatalogTile s full CRUD (list, view, edit, create)
  - EquipmentCatalogDetailFormComponent (4 sekce, archive pattern, no delete)
  - Equipment services (getById, create, update, delete=archive)
  - ListView s 6 sloupci, Common Actions integrace
  - Dynamic detail title: "Katalog vybavení - {název}"
  - No required fields (validace až při vazbě na jednotku/nemovitost)

- [x] **Equipment Catalog - Tile Architecture**
  - CreateEquipmentTile s type selection cards (16 typů)
  - EquipmentTypeTile factory pro filtrované pohledy
  - Module config: parent + 16 child filters (kuchyne, koupelna, vytapeni...)
  - Icons/colors from generic_types
  - Pattern matches CreateUnitTile/UnitTypeTile

- [x] **Equipment Types - Icon Assignment**
  - Migration 081: přiřazení ikon 9 typům (spotrebice, nabytek, koupelna, kuchyne, vytapeni, technika, osvetleni, zahrada, jine)
  - Všechny typy mají nyní proper ikony (ne ❓)

- [x] **Build Error Fixes**
  - Type mismatch v EquipmentTypeTile (onRegisterCommonActionHandler)
  - Fix: Support null handler for cleanup pattern

### 🔧 TODO - Equipment Linkage
- [ ] **Unit Equipment** - vazba vybavení na jednotky
  - Tabulka unit_equipment s required fields při vazbě
  - UI pro přidání vybavení k jednotce
  - Required validation na unit level (ne v katalogu)
  - Attachments na linkage (ne na katalog)

- [ ] **Property Equipment** - vazba vybavení na nemovitosti
  - Tabulka property_equipment s required fields při vazbě
  - UI pro přidání vybavení k nemovitosti
  - Required validation na property level
  - Attachments na linkage

- [ ] **Equipment Maintenance**
  - Revize scheduling podle lifecycle fields
  - Historie výměn a oprav
  - Notifikace pro upcoming revisions

---

## 10) Vazby – Průvodce a stavové checklisty

- [ ] **Průvodce vazbami s částečným save**
  - 1 řádkový model: Pronajímatel → Nemovitost → Jednotka → Nájemník → Smlouva → Finance
  - částečné ukládání po krocích (rozpracováno / kompletní / nekompletní)
- [ ] **Můj účet: seznam mých vazeb**
  - číslování vazeb (např. R-YYYY-XXXX)
  - filtr aktivní / částečné / nedokončené
- [ ] **Checklisty a barvy záložek**
  - zelená = vyplněno, žlutá = chybí vazba, červená = chybí data
  - zahrnout předávací protokoly a stavy měřidel

### 📋 Dokumentace
- [x] CHANGELOG-EQUIPMENT-CATALOG-CRUD-TILES.md vytvořen
- [x] docs/modules/040-equipment-system-detailed.md aktualizován

---

## 7) Reorder / přečíslování typů (role, permission, …)

- [ ] Opravit bug s duplicitním pořadím při přesunu (2× stejné číslo)
- [ ] Zajistit atomický reorder (bez duplicit)
- [ ] Otestovat na role_types / permission_types a dalších typech

---

## 7) ListView – “druhé kolo” TODO (z app/modules/postup.md)

- [ ] Automatické filtry podle vlastníka (owner-based filtering)
- [ ] Přidat logiku pro “archivované” v seznamu (jednotný pattern)
- [ ] Vymyslet zobrazení ikon stavů v seznamu (status icons)
- [ ] Performance optimalizace (po dokončení základního UX)

### 7.1 ColumnPicker / Sloupce – sjednocení napříč aplikací

- [ ] Projít všechny tabulky v aplikaci, které mají tlačítko výběru sloupců.
- [ ] U každé tabulky sjednotit nabídku sloupců s poli z příslušného formuláře (detailu).
- [ ] Přidat i důležité vypočítávané sloupce (např. součty, stavy, rozdíly, po termínu, uhrazeno/zbývá).
- [ ] Nastavit povinné sloupce (nelze skrýt) a výchozí pořadí/sloupcovou sadu.
- [ ] Doplnit kontrolní checklist: „nové pole ve formuláři => zvážit nový sloupec v seznamu“.
- [ ] Zapsat jednotná pravidla do dokumentace UI systému (ColumnPicker pattern).

---

## 8) Dokumentace

- [ ] Udržovat jen 1 TODO dokument (tento)
- [ ] Po sloučení smazat:
  - `docs/todo_list.md`
  - `docs/03-ui/todolist.md`
- [ ] Rozhodnout, zda `MODULE-TODO.md` přejmenovat/přesunout (aby neexistovalo více “TODO” názvů)

---

## 9) Test checklist (minimální)

- [ ] Build na Vercel bez TS chyb
- [ ] Modul 010: list → detail → attachments manager → zpět
- [ ] Přílohy: read-only tab v detailu (bez write možností)
- [ ] Přílohy: manager umí add/edit/version/history
- [ ] Žádné request stormy při přepínání režimů


# TODO – Globální audit log (celá aplikace)

## Cíl
Zavést jednotný **audit log** pro celou aplikaci (business události), aby bylo dohledatelné:
- kdo provedl změnu
- kdy
- na jaké entitě
- co se změnilo (whitelist diff)
- odkud změna přišla (modul / tile / akce)

Audit log je oddělený od:
- verzování souborů (document_versions)
- technických logů (console, server errors)

---

## 1) DB – tabulka public.audit_log

### Účel
Jedna centrální tabulka pro audit celé aplikace  
(logují se pouze smysluplné business události)

### Struktura sloupců

### Core
- id uuid (PK)
- created_at timestamptz DEFAULT now()

### Actor (kdo)
- actor_user_id uuid NULL (auth.users.id)
- actor_subject_id uuid NULL (subjects.id)
- actor_name text NULL (denormalizace pro čitelnost)
- actor_email text NULL (denormalizace)

### Context (odkud)
- origin_module text NULL (např. 010)
- origin_tile text NULL (např. UsersTile)
- origin_action text NULL (např. attachmentsSave, saveUser)
- request_id text NULL (pro spojení více logů jedné akce)
- ip inet NULL
- user_agent text NULL

### Target (co)
- entity_type text NOT NULL (subjects, documents, contracts…)
- entity_id uuid NULL
- entity_label text NULL (denormalizace – jméno / název)

### Event
- action text NOT NULL
- severity text NOT NULL DEFAULT info (info | warning | error)
- success boolean NOT NULL DEFAULT true
- message text NULL (krátké lidské shrnutí)

### Data
- diff jsonb NULL (whitelist změn / event payload)
- meta jsonb NULL (technický kontext)

### Indexy
- created_at DESC
- entity_type + entity_id + created_at DESC
- actor_subject_id + created_at DESC
- origin_module + created_at DESC

---

## 2) RLS a práva

### MVP nastavení
- INSERT: pouze server / service role
- SELECT: pouze admin

Později rozšířit podle oprávnění k entitám.

---

## 3) Konvence – action slovník

Používat stabilní stringy (ne UI názvy).

### Základní
- create
- update
- archive
- restore
- delete

### Aplikační
- invite_create
- invite_send
- doc_create
- doc_meta_change
- doc_new_version
- role_change
- permission_change

---

## 4) Pravidla pro diff (whitelist)

### Ukládat
- title
- description
- tags
- is_archived
- role / permission kódy
- document: version_number, file_name, mime, size

### Neukládat
- hesla
- tokeny
- invite tokeny
- secrets
- velké payloady
- citlivé PII

### Formáty diff

Změny polí:
- type: fields
- fields: { field: { from, to } }

Event:
- type: event
- event: { version_number, file_name, size }

Bulk:
- type: bulk
- bulk: { count, ids_sample }

---

## 5) Aplikační vrstva – helper logAuditEvent

### Umístění
- společná service vrstva (např. app/lib/services/audit.ts)

### Vstupy
- actor (user / subject + jméno + email)
- entity (type / id / label)
- action
- message
- diff
- meta
- origin_module
- origin_tile
- origin_action
- request_id (volitelné)

### Pravidla
- logovat pouze v services
- nikdy v UI
- nikdy v CommonActions

---

## 6) MVP scope – co logovat jako první

### Priorita 1
- Users / Subjects: create, update, archive, restore
- Invites: invite_create, invite_send
- Documents / Attachments:
  - doc_create
  - doc_meta_change
  - doc_new_version

### Priorita 2 (později)
- import / export
- finance / platby
- globální admin timeline
- retention / export / GDPR

---

## 7) UI (později)
- Detail dokumentu / příloh: Historie
  - Verze souborů (document_versions)
  - Změny metadat + audit (audit_log)
- Admin část:
  - globální filtr auditů podle entity / modulu / aktéra

---

## DOPLNĚNÍ (2026-12-22) – zabezpečení adresních služeb

Větev `security/sec-01-02`. Doklad o lokální implementaci a testech je v `SEC-01-02-REALIZACE.md`. Původní číslování a priority zůstávají. Úkoly zůstávají otevřené do provozního ověření.

- [ ] **SEC-01 (P1) – konfigurace a výměna klíčů.** Lokálně vyřazen .env.local z indexu, odstraněn původní Google klíč, oddělena serverová konfigurace. Kontrola klientského sestavení s testovacími hodnotami prošla. Zbývá potvrdit zneplatnění obou historických klíčů Google, stav RÚIAN, bezpečné nastavení prostředí a publikaci změny po schválení.
- [ ] **SEC-02 (P1) – bezpečnost adresních API a diagnostiky.** Lokálně zaveden ověřený POST, limit požadavků, omezení logování a ruční režim bez ukázkových adres. Lokální automatické testy prošly. Zbývá ověřit limity napříč instancemi, logy, ruční uložení adres v 020/030/040/050 a případně obě operace Google v odděleném prostředí. Trasy zůstávají blokované do samostatného schválení.

SEC-03 zůstává samostatný P1. Omezení chybových výpisů není opravou autorizace kontroly duplicit.

## DOPLNĚNÍ (2026-12-22) – SEC-03 a zbývající provozní kontroly

Stav na větvi `security/sec-01-02`. Výsledky a návrh izolovaného ověření jsou v `SEC-03-REALIZACE.md`. Tento dodatek upřesňuje stávající položky SEC-01 a SEC-02 bez jejich přečíslování.

- [ ] **SEC-03 (P1) – kontrola duplicit subjektů.** Lokální endpoint a SQL 113 otestovány izolovaně. Zbývá potvrdit správu oprávnění a explicitní rozsah subjektů, ověřit migraci a RLS v oddělené Supabase včetně přímého přístupu k tabulkám, ověřit kontrakt POST v chráněném Preview. Bez ověření nepovolovat produkční trasu. Firewall zůstává.
- **SEC-01 (P1), otevřeno** – u obou historických klíčů Google ověřit zneplatnění a využití, u historického údaje RÚIAN potvrdit vydavatele a odvolání nebo doložit neaktivní či veřejný údaj. Evidovat jen výsledek a datum. Žádné hodnoty ani kopie logů.
- **SEC-02 (P1), otevřeno** – v chráněném Preview ověřit centrální limit obou adresních tras, odpovědi 429, ruční režim v 020/030/040/050 a bezpečné logování. O produkčním odblokování rozhodnout odděleně.

## Doplnění 22. 12. 2026 – izolované ověření a další nálezy

Podrobnosti a reprodukce jsou v [reportu samostatné práce](../SAMOSTATNA-PRACE-2026-12-22.md). Původní úkoly a historie zůstávají platné. Lokálně prošlo 37 testů, TypeScript a produkční sestavení.

SEC-01 až SEC-03 zůstávají P1 otevřené podle předchozích položek. U SEC-03 doplněna kontrola vstupů přímého RPC a limit 15/min na účet v instanci. Do společného ověření SEC-02 a SEC-03 zahrnout výpadek centrálního čítače a přímé RPC mimo Next.js.

### P1 – kritické a nezbytné

- [ ] **SEC-04** – převzato z inventury. Opravit kritický nález Next.js 14.2.33 a přejít na podporovanou řadu. Ověřit Auth, cache a sestavení na podporovaném Node LTS.
- [ ] **SEC-05** – převzato z inventury. Ověřit granty a RLS subjects, app_admins, účtů, nemovitostí, jednotek, smluv a příloh. Ověřit návrh SQL 114 proti 007 a 099/100, vazby podle e-mailu a odebrání delegace. Zahrnout přímý přístup z 010 a 040 a oddělení účtů v 020, 030, 050 a 800.
- [ ] **SEC-06** – ARES lokálně převeden na ověřený POST. Ověřit v Preview obě volající místa 030/050, nepřítomnost sdílené cache, limit a minimální odpověď.
- [ ] **SEC-07** – historie polí lokálně omezena na aktivní účet. V prohlížeči ověřit přepnutí během načítání, návrat zpět, počty, preference a postup pro stará data bez automatického mazání.
- [ ] **SEC-08** – kontrola prostředí lokálně implementována. Doložit odlišné projekty DEV, Preview a Production, izolaci proměnných, chráněné Preview a zkoušku obnovy DB i Storage s měřením RPO/RTO.
- [ ] **SEC-09** – potvrdit původ a oprávnění k verzovaným podkladům importů a vzorků podle oddílu 1 reportu. Případnou nápravu řešit samostatně podle klasifikace.
- [ ] **SEC-10** – vyřešit vysoké nálezy ws, postcss, nanoid a source-map-js. Po SEC-04 znovu zkontrolovat strom a audit.
- [ ] **060 a 800 – integrita zápisů** – navrhnout transakční výměnu řádků listu, aktivaci verze a ukládání delegací. Testovat souběh i selhání mezi zápisy, původní platný stav musí zůstat zachován.

### P2 – důležité

- [ ] U 010 doplnit k existující kontrole uživatele celý tok obnovy hesla a ověření dostupnosti MFA. U 020 ověřit dokončení bloků účtů a systému.
- [ ] U 030/050 potvrdit pravidla archivace a mazání při aktivních vazbách a opravit nesprávný odkaz na pronajímatele u nájemníků.
- [ ] U 040 ověřit počet uživatelů jednotky proti aktivním vazbám. U 070 potvrdit jednotky a přesnost plochy.
- U stávajících částí 4 a 7 zahrnout souběžné verzování příloh a opětovné načtení pořadí typů 900.

### P3 – další rozvoj

- [ ] V původním plánu upřesnit návaznost předpisů 060/070 na 080 a 090, využití příloh v 120 a kontrolu příjemce 130. Předávací protokoly ověřit od schématu až po formulář.

### P4 – volitelná vylepšení

- [ ] Po stabilizaci přístupů posoudit hledání a notifikace Dashboardu podle existující poznámky HomeActions.

## Etapa 2 – aktualizace stavu existujících úkolů

[Report a výsledky](../SAMOSTATNA-PRACE-ETAPA-02.md) · [Testovací projekt](etapa02/supabase-test.md) · [Návaznosti SQL](etapa02/migrace.md)

- **SEC-04 a SEC-10 (P1)** – izolovaná kopie s Node 24.24.0, Next 16.5.3, React 19.3.1 a ws 8.23.4 prošla čistou instalací, auditem bez nálezů, 61 testy, TypeScriptem a buildem Webpack. Původní projekt neaktualizován. Otevřené převzetí po kontrole UI, Auth, lintování a schválení.
- **SEC-09 (P1)** – u osmi verzovaných podkladů nelze doložit čistě syntetický původ. Postup vyřazení připraven. Potvrdit původ a schválit další zacházení. Soubory a historie zachovány.
- **SEC-05 a SEC-08 (P1)** – izolované testy dvou skupin a odebrání delegace prošly. Návrh 114 nově vyžaduje roli authenticated. Inventura 77 SQL a kontrola katalogů připraveny. Zbývá získat chybějící definice, sjednotit pořadí v samostatném plánu a ověřit kompletní RLS, vlastní role, zálohu a obnovu v odděleném projektu.
- [ ] **SEC-11 (P1) – rozsah oprávnění k bankovním účtům v 099.** Ověřit vazbu oprávnění na aktuálního uživatele při neprázdné subject_permissions, přímém přístupu a změně delegace. Doložit zamítnutí čtení i zápisu cizí skupiny. Stav produkce neověřen.
- **060 a 800 – integrita zápisů (P1)** – návrh a 14 míst simulovaného selhání ověřeny na modelu. Zbývá potvrdit pravidla aktivace a prázdných vazeb, implementovat po schválení a ověřit souběh skutečných relací. Aplikační zápisy zatím nezměněny.

### SEC-11 (P1) – přechod na nové Supabase API klíče

Identifikátor SEC-11 již používá výše uvedená kontrola bankovních účtů. Pro jednoznačné sledování má přechod vlastní podčíslo SEC-11.1. Obě práce zůstávají otevřené a nezávislé.

- [ ] **SEC-11.1 (P1)** – přejít z Legacy anon na NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY před ukončováním podpory na začátku 2027. Lokální klienti, API, kontrola prostředí, .env.example a testy připraveny s dočasnou zálohou ANON_KEY. Zbývá ověřit skutečné DEV a Preview, prověřit administrativní skripty a další odběratele service_role, odděleně schválit změnu produkce a odstranění starých klíčů po kontrole provozu a návratu.
- **SEC-08 – postup**. Vlastník potvrdil založení aplikace-v6-dev v eu-west-1. [Lokální připojení](etapa02/supabase-test.md) připraveno bez hodnot. Připojení, schéma, migrace a Preview neověřeny.

### SEC-05 a SEC-08 (P1) – získání výchozího schématu

K existujícím úkolům je připraven [postup vlastníka](etapa02/export-schema.md), lokální scripts/export-schema.py a izolované kontroly tests/test_export_schema.py. Stav zůstává otevřený. Chybí souhlas se čtením produkce, skutečný schema-only export, kontrola obsahu, oddělení spravovaných objektů a úspěšná obnova revidovaného DDL v izolaci. DEV zatím nemigrovat.

## DOPLNĚNÍ (2026-12-22) – Smlouvy, platby, dluh a potvrzení s QR ověřením

Navázat na datový model plateb a návrh potvrzení. Cíl: mít průchod „kontrola smlouvy → evidence přijaté platby → výpočet dluhu → vystavení potvrzení → veřejné online ověření přes QR“.

### P1 – analýza a kontrola dat (MVP vstup)

- [ ] **Audit smluv (060)** – ověřit, že aktivní smlouvy mají vazby na pronajímatele, nájemníka, jednotku, periodicitu a den platby. Vypsat nekonzistence a opravit data/mapping.
- [ ] **Kontrola číselníků a DB nastavení** – doplnit chybějící generic types pro stavy smluv/plateb a stavy potvrzení. Připravit migraci a seed bez destruktivních zásahů.
- [ ] **Audit příloh k entitám** – zkontrolovat mapování entity_type pro smlouvy a platby, dohledat „sirotky“ (attachment bez validní vazby), doplnit metadata a archivaci místo mazání.

### P1 – evidence přijaté platby a dluh

- [ ] **Akce „Přijata platba“ v modulu 080** – přidat workflow pro zápis přijaté platby: datum, částka, měna, VS/poznámka, zdroj platby.
- [x] **Automatický výpočet zbývajícího dluhu** – po uložení platby přepočítat stav smlouvy: předepsáno, uhrazeno, zbývá doplatit. Zahrnout i částečné úhrady.
- [x] **Kontrolní přehled dluhu** – přidat list/indikátor na úrovni smlouvy: „aktuální dluh“, „po splatnosti“, „přeplatek“.

### P1 – seskupení služeb a 1 platba (MVP provoz)

- [ ] **080 / skupiny nákladů** – doplnit CRUD workflow pro `landlord_cost_groups` (název, scope, období, stav, splatnost).
- [ ] **080 / položky skupiny** – doplnit výběr více služeb z `property_services`/`unit_services` a mezisoučet skupiny.
- [ ] **080 / skutečná platba** – doplnit akci zápisu platby ke skupině (datum, částka, VS, poznámka).
- [x] **080 / roční přehled** – doplnit agregaci plán vs zaplaceno vs rozdíl po rocích.
- [x] **060 / měsíční předpis celkem** – v detailu smlouvy zobrazit readonly součet `najem_vyse + služby aktivního evidenčního listu` podle data.
- [ ] **Validace period a split pravidel** – sjednotit pravidla `periodicity`, `billing_periodicity`, `split_to_units` napříč service vrstvou.

### P1 – potvrzení o platbě

- [ ] **Vystavení potvrzení k platbě** – generovat potvrzení s částkou, datem, vazbou na smlouvu a větou „zbývá doplatit: X CZK“.
- [ ] **Verzované uložení potvrzení do příloh** – potvrzení ukládat jako dokument (PDF) přes existující attachment pattern, bez fyzického mazání.
- [ ] **Jedinečné číslování potvrzení** – zavést čítač a transakční přidělení čísla potvrzení.

### P1 – veřejné QR ověření (bez přihlášení)

- [ ] **QR token a veřejná URL** – ke každému potvrzení vytvořit podepsaný token s expirací/revokací.
- [ ] **Veřejná ověřovací stránka** – bez loginu zobrazit minimální data: číslo potvrzení, částka, datum, stav a kontrola integrity dokumentu.
- [ ] **Bezpečnost ověření** – omezit rozsah dat (žádné citlivé údaje navíc), přidat rate limit a audit událostí ověření.

### P2 – workflow a notifikace

- [x] **Volitelné odeslání potvrzení e-mailem** – po vystavení nabídnout odeslání nájemníkovi.
- [ ] **Napojení na modul 130** – zapsat událost odeslání a stav doručení.

### Akceptační kritéria MVP

- [x] U aktivní smlouvy lze zapsat přijatou platbu a okamžitě vidět „kolik zbývá doplatit“.
- [ ] U každé platby lze vystavit potvrzení s unikátním číslem a částkou zbývající k doplacení.
- [x] Potvrzení má QR, které otevře veřejné ověření bez přihlášení a vrátí validní stav.
- [ ] Přílohy potvrzení jsou verzované a auditovatelné.
- [ ] Všechny zápisy jdou přes service vrstvu a respektují RLS.

### 24. 12. 2026 – SEC-05 / SEC-08 (P1), kontrola exportu public

[Mapa vztahů a RLS](etapa02/02-mapa-vazeb.md). U 10 ze 40 tabulek je vypnuté RLS včetně app_admins, audit_log, role_permissions a user_theme_settings. Nález sám nedokládá veřejnou dostupnost. Před obnovou prověřit [efektivní oprávnění rolí API](etapa02/03-prava-public.sql), vystavení schématu a definice pravidel. Podmínky politik, obsah funkcí a definice pohledů v exportu chybí.

### 24. 12. 2026 – SEC-05 (P1), kontrola oprávnění public

Export 03 odpovídá 106 ze 106 očekávaných dvojic objekt a role z exportu 02. Obě role anon a authenticated mají USAGE schématu a u všech 40 tabulek práva SELECT, INSERT a UPDATE alespoň na některý sloupec pro každou operaci, dále DELETE a TRUNCATE. Žádná z rolí nemá příznak BYPASSRLS. RLS je vypnuté u app_admins, audit_log, meta_field_catalog, meta_field_values, payment_types, property_types, property_unit_counters, role_permissions, unit_types a user_theme_settings. Všech 13 pohledů má čtecí oprávnění obou rolí a nemá zapnuté security_invoker.

Nejdříve ověřit v Supabase Data API aktivaci a vystavení public, případná další omezení a přístupové logy. Stav není důkazem úniku. Nepoužívat produkční data pro testy. Prioritně připravit omezení práv anon, oddělit správu rolí a auditu, prověřit vlastníky a závislosti pohledů, v DEV otestovat minimální práva a návrat změn. TRUNCATE není řízené RLS a jeho grant neprokazuje dostupnost přes REST. Před změnami v produkci vyžádat samostatné schválení.

**SEC-05 – potvrzení nastavení Data API vlastníkem 24. 12. 2026.** Produkční snímek ukazuje vystavení 2/2 schémat a 53/53 objektů. Ve spojení s exporty 02 a 03 řešit jako naléhavou expozici. Přednostně zachovat dostupné API a databázové logy, prověřit změny správců a oprávnění proti důvěryhodnému stavu a po schválení cíleně odebrat nepotřebná oprávnění. Samostatně prověřit přihlášené uživatele, pohledy a funkce. Skutečné čtení či změna cizí osobou nepotvrzeny. Žádné zásahy v produkci.

**SEC-05 (P1), 24. 12. 2026 – příprava omezení a přístupu vývojáře.** [Lokální návrhy a postup](sec05/README.md) pro omezení anon, ochranu správců, exportů, auditu, rolí, pohledů a vlastního nastavení. Návrhy nejsou nasazeny. Testy v paměti prošly, hlavní sada 76/76 Node, 10/10 Python, ESLint bez chyb. Před změnami ověřit existující správce, zachovat logy, získat metadata RPC a připravit návrat. Vývoj bez trvalého přístupu do produkce. SEC-09 – přidána pravidla pro nové CSV a importy, dříve sledované soubory zůstávají otevřeným rizikem.

**SEC-05 (P1) – 24. 12. 2026, funkce.** 33/33 řádků exportu 04, 26 triggerových funkcí a 7 ostatních. Obě API role mají EXECUTE. [Návrh 03](sec05/03-omezit-funkce.sql) prošel izolovaným testem, bez nasazení. Prioritně prověřit vystavení funkcí pro vzorkování dat, kontrolu oprávnění a search_path u add_document_version, závislosti rolí a druhé vystavené schéma. Celá sada Node 77/77. Stav produkce nezměněn.

**SEC-05 (P1) – potvrzeno snímkem Data API.** 33/33 funkcí v Exposed functions včetně get_all_sample_values. Rozbalená nabídka zakrývá stav automatického vystavování nových tabulek. Přednostně omezit tři pomocné funkce pro vzorkování a přímý přístup k citlivým tabulkám, uchovat logy a prověřit nezbytné integrace. Nejde o důkaz volatelnosti všech triggerů přes RPC ani úniku dat.

**SEC-05 (P1) – produkční nastavení Data API podle posledního snímku.** Automatically expose new tables zapnuto, Extra search path public a extensions, Max rows 1000, pool automatický. Názvy obou vystavených schémat ze snímku nelze určit. Doporučeno vypnout automatické granty pro nové tabulky a před jejich zpřístupněním ověřit RLS a minimální práva. Stávající oprávnění řešit zvlášť jako naléhavou expozici. Změna nastavení dosud nepotvrzena.

**SEC-05 – aktualizace vlastníka 24. 12. 2026.** Vypnutí Automatically expose new tables v produkci potvrzeno vlastníkem. Původní granty zůstávají otevřeným P1. U tří pomocných tabulek a tří funkcí pro export nebyl nalezen přímý odkaz v app, scripts ani supabase/migrations. Nepřímé vazby a externí klienti neověřeni. [Kontrola efektivních oprávnění](sec05/05-overit-exporty.sql) otestována v paměti před i po odebrání testovacích práv.

**SEC-05 – omezení exportů podle vlastníka.** Vlastník potvrdil uložení změn pro tři pomocné tabulky a tři funkce v Data API. Ověření efektivních oprávnění rolí anon a authenticated dotazem 05 dosud čeká na výsledek. Změna sama neuzavírá SEC-05.

**SEC-05 – výsledek 05 od vlastníka.** Všech šest kontrolovaných kombinací tabulek a rolí je bez sledovaných práv. U všech šesti kombinací exportních funkcí a rolí přetrvává EXECUTE. Prověřit zdroj pomocí docs/sec05/06-zdroj-prav.sql. Cílená zkouška 07 s ROLLBACK pouze v paměti, před nasazením ověřit dopad na ostatní role a integrace. Node 78/78. Produkční oprava funkcí neprovedena.

**SEC-05 – kontrola 06.** Všech šest kombinací tří exportních funkcí a dvou API rolí má EXECUTE pouze přes PUBLIC. Cílená oprava docs/sec05/08-odebrat-public-exportum.sql je připravena pro konkrétní OID z exportu. Ověřen návrat při chybě a explicitní rollback v paměti, nikoli nasazení. Node 79/79. Po schválení vlastníkem zkontrolovat 05 a funkčnost aplikace. Ostatní oprávnění zůstávají samostatně otevřená.

**SEC-05 – produkční kontrola po 08, 24. 12. 2026.** Vlastník potvrdil úspěšné provedení 08. Následný výsledek 05 obsahuje všech 12 očekávaných kombinací s hodnotou false. Pro anon a authenticated je ověřeno odebrání kontrolovaných přímých i zděděných práv u tří exportních tabulek a tří funkcí. Tato dílčí kontrola je splněna. SEC-05 jako celek zůstává P1. Neověřeny nepřímé přístupy, integrace a provoz aplikace po změně. Prioritně prověřit app_admins, role_permissions a audit_log.

**SEC-05 – kontrola aplikace po 08.** Vlastník potvrdil přihlášení, zobrazení nemovitostí a nájemníků i otevření detailu smlouvy. Zápisy a oddělení účtů tím ověřeny nebyly. V rámci kontroly oprávnění 010 ověřit, že přidělení role a oprávnění vynucuje databáze a uživatel si sám nezvýší práva. Technický přístup k DEV držet odděleně od produkčních aplikačních rolí.

**SEC-05 / 010 – technické přístupy.** [Návrh oddělení rolí](sec05/10-technicke-role.md) a [kontrola sloupcových oprávnění](sec05/09-kontrola-roli.sql) připraveny. Na syntetickém schématu ověřen zákaz vložení, úpravy a odebrání rolí běžným účtem podle návrhu 02. Node 81/81. Produkční ochrana přidělování práv, vazby identity a pozvánek zůstává otevřená. Technické účty nevytvořeny.

**SEC-05 / 020 – vazba identity.** Lokální návrh 11 otestován na syntetických účtech. Celá sada Node 82/82, ESLint 0 chyb, 59 varování. Před případným nasazením vyřešit zejména první propojení již existujícího subjektu přes pozvánku a ochranu ostatních polí. Výsledek 09 zatím nedoložen. Žádné změny ve vzdálené DB.

**SEC-05 P1 – výsledek 09, query (1).** 18/18 řádků. Obě role mají všech pět kontrolovaných grantů, tři tabulky bez RLS včetně app_admins, role_permissions a audit_log. Připraven [dotaz 13 pouze pro čtení](sec05/13-pred-kontrolou-grantu.sql) a [návrh 12 s trvalým účinkem](sec05/12-omezit-kriticke-granty.sql). Před použitím ověřit správce, granty, závislosti a externí zápisy do auditu. Návrh ponechává přihlášeným původní čtení správců a mapy oprávnění. Přetrvávají nepřímé přístupy a potřeba RLS. Produkční změna neprovedena.

**SEC-05 P1 – 24. 12. 2026, navazuje na 09.** Výsledek 13 potvrzuje osm přímých práv včetně MAINTAIN ve všech šesti kombinacích. [Skript 12](sec05/12-omezit-kriticke-granty.sql) doplněn o MAINTAIN a závěrečnou kontrolu. Lokálně prošlo 83/83 testů včetně opakovaného použití a návratu při přetrvávajících právech přes PUBLIC. ESLint hlásí 0 chyb a 59 varování. Produkční zásah neproveden. Zbývá ověřit správce a externí zápisy, provést [postup vlastníka](sec05/README.md), potvrdit kontrolu 6/6 a funkčnost aplikace. Omezení čtení přihlášených a RLS zůstávají otevřené.

**SEC-05 P1 – 24. 12. 2026, aktualizace po kroku 12.** Vlastník hlásí `SEC-05 OK 6/6`. Kontrola grantů pro tři tabulky a dvě role splněna. Funkčnost přihlášení, správy a auditu po zásahu zatím nepotvrzena. [Návrh 14 pouze pro DEV](sec05/14-spravci-dev.sql) omezuje čtení app_admins na vlastní členství. Prošlo 84/84 lokálních testů včetně dvou správců, běžného účtu, chybějící identity, anonymní role a navazující politiky. Před nasazením ověřit rekurzi stávajících politik a funkčnost na odpovídajícím schématu DEV. Čtení role_permissions a celkové oddělení dat zůstávají otevřené.

**SEC-05 P1 – potvrzení po kroku 12.** Vlastník potvrdil přihlášení a zobrazení Správy uživatelů, Nemovitostí i Nájemníků. Zápis auditu nebyl součástí ověření. [Kontrola 15 pouze pro čtení](sec05/15-kontrola-rls.sql) před návrhem 14 zjišťuje možné přímé sebeodkazy a kolize názvů politik. Nepokrývá nepřímé vazby přes funkce a pohledy. Lokálně prošlo 84/84 testů včetně simulace sebeodkazu. Výsledek 15 z produkce zatím chybí.

**SEC-05 P1 – výsledek 15.** Podle vlastníka je RLS na app_admins vypnuté, bez vynucení. Jedna politika, bez kolize názvů, restriktivního čtení či zjevného sebeodkazu. Textový průzkum našel 29 navazujících politik. Prošlo 85/85 testů včetně syntetického modelu 29 politik stejného typu pro dva správce a běžný účet. Skutečné definice se mohou lišit. [Kontrola 16](sec05/16-vazby-spravcu.sql) porovná přímé katalogové vazby s textem a upozorní na odlišný zápis podmínky. Neověřuje význam celých výrazů ani vnitřek funkcí. Návrh 14 zůstává pouze pro DEV.

**SEC-05 P1 – výsledek 16.** Jedna vlastní politika má další závislost. Přímých navazujících politik je 29, z nich 11 bez očekávaného textového vzoru, pouze textových shod 0. Počet odlišných zápisů neurčuje počet chyb. [Kontrola 17](sec05/17-rozliseni-vazeb.sql) rozlišuje závislosti a možnou zpětnou vazbu mezi politikami čtení. Neanalyzuje těla funkcí ani pohledy. Lokálně prošlo 85/85 testů včetně modelu zpětné vazby a různých zápisů. RLS v produkci zatím nezapínat.

**SEC-05 P1 – výsledek 17.** Bez další přímé relace a bez zjištěné zpětné cesty mezi politikami čtení. Jedna funkce SECURITY DEFINER. Všech 11 odlišných zápisů obsahuje auth.uid() i user_id, žádný neodpovídá kontrolovanému poddotazu. Význam podmínek nepotvrzen. Lokální export neobsahuje vazbu politiky na konkrétní funkci. [Kontrola 18](sec05/18-funkce-spravcu.sql) slučuje ověření funkce a dalších variant zápisu. Po doplnění chybějící role anon v testovacím modelu prošlo 85/85 testů. Produkční RLS zatím neměnit.

**SEC-05 P1 – výsledek 18.** public.is_admin_user() běží s právy vlastníka s výjimkou z RLS. EXECUTE mají anon i authenticated. Nastavení search_path existuje, obsah neověřen. Textová kontrola nenalezla app_admins ani EXECUTE. Všech 11 odlišných politik obsahuje zápis user_id = auth.uid() s jiným či chybějícím prefixem. Význam celých podmínek zůstává neověřen. V app, lib a supabase nenalezen přímý textový odkaz na funkci. [Návrh 19 pouze pro DEV](sec05/19-is-admin-user-dev.sql) zužuje záběr návrhu 03 na tuto funkci. Prošlo 86/86 lokálních testů se syntetickou náhradou funkce. Před nasazením ověřit v důvěryhodném prostředí skutečné tělo a search_path, dopad odebrání PUBLIC na další role, pozvánky, přihlášení a návazné politiky v DEV. Produkce nezměněna.

**SEC-05 / SEC-08 P1 – příprava DEV.** Vlastník spustil 19 v produkci s koncovým ROLLBACK, bez trvalé opravy. V DEV hlásí information_schema pro public 0 viditelných tabulek a 0 pohledů. Lokální kontrola bez připojení ověřila pg_dump 18.4 a čitelnost CA. V soukromé složce není SQL export. Zbývá [export schématu vlastníkem](etapa02/export-schema.md), kontrola a zkouška obnovy před naplněním DEV.

**SEC-08 / SEC-05 P1 – první export přes Session pooler.** Připojení ověřeno vlastníkem. Kontrola zachytila 80 definic tabulek a 160 politik, žádná sledovaná základní tabulka nechyběla. Pět kategorií shod zablokovalo uložení SQL. Původ shod nepotvrzen. Doplněn samostatný export public a souhrn kontextů bez hodnot. Testy exportu 16/16. Zbývá opakování vlastníkem, kontrola závislostí mimo public a izolované ověření obnovy. DEV nenaplněn.

**SEC-08 – první export public.** Kontrola napočítala 40 definic tabulek, 13 pohledů, 33 funkcí, 157 politik, 27 triggerů a 103 indexů. SQL nebylo uloženo. Jedna shoda TRUNCATE v rutině a nejméně 20 dlouhých hodnot ve dvojitých uvozovkách. Zpřesněno rozlišení identifikátorů a těla rutiny, samostatný TRUNCATE zůstává blokující. 17/17 lokálních testů. Zbývá opakování exportu a ruční revize, rozsah public nepokrývá celé schéma.

**SEC-08 – druhý export public.** Kontrola přesunula 48 výskytů dlouhých názvů a jeden TRUNCATE v rutině k revizi. Pět řádků s dlouhými shodami v dvojitých uvozovkách zablokovalo uložení SQL. Původ shod není znám. Doplněna kontrola přesné shody názvu v hlavičce pg_dump s již rozpoznaným identifikátorem a anonymní diagnostika druhu příkazu. Lokálně 18/18 testů. Opakování vlastníkem je nutné, protože předchozí SQL nebylo uchováno.

**SEC-05 / SEC-08 – export public a [izolovaná zkouška](etapa02/export-schema.md).** Statická kontrola a shoda otisku potvrzeny. 18/18 testů exportu. Po lokální úpravě kompatibility v paměti obnoveno 40 prázdných tabulek, 13 pohledů, 33 funkcí, 157 politik a 27 triggerů. Kontrola 12 splněna, kombinace 19 a 14 vyzkoušena se třemi syntetickými identitami. Ruční revize není úplná. Zbývá [ověřit DEV pouze pro čtení](sec05/20-dev-pred-obnovou.sql), připravit import pro skutečné prostředí a ověřit oddělení dat. DEV ani produkce nezměněny.

**SEC-08 – kontrola 20, import pozastaven.** Vlastník hlásí PostgreSQL 17, 55 objektů, 33 rutin a 6 aktivních event triggerů. Počty objektů a rutin odpovídají exportu public (40 tabulek, 13 pohledů a 2 sekvence). Projekt nelze z počtů určit. Předchozí výsledek 0/0 používal jiný rozsah a kontrolu viditelnosti. Ověřit název projektu v SQL Editoru, nic nepřepisovat. Rozšířený dotaz 20 ověřen lokálně na prázdném, částečném i obnoveném schématu. Žádný vzdálený zápis.

**SEC-08 – opakování 20 v DEV.** PostgreSQL 17, public bez sledovaných relací a politik, jedna rutina, sedm aktivních událostních triggerů v celé databázi, 5/5 rolí a požadované objekty Auth dostupné. Import pozastaven. [Kontrola 21](sec05/21-dev-rutina.sql) pouze čte katalogy, porovnává název se 33 funkcemi exportu a ověřuje vazbu na vytvoření tabulky. Textové příznaky neprokazují skutečné chování funkce. Lokálně ověřeno na prázdném schématu, simulované událostní funkci a obnoveném exportu. Rutinu nemazat ani nevypínat.

**SEC-08 – kontrola 21 a zkouška 22.** V DEV je rls_auto_enable bez kolize jména, napojená na vytvoření tabulky. Ponechat aktivní. Místní model ověřil 40 prázdných tabulek s RLS, ochranu proti neprázdnému cíli i chybějícímu triggeru a návrat změn. Soukromý skript 22-dev-zkouska.sql je vedle exportu mimo Git. Zkouška v reálném DEV dosud neprovedena, trvalý import neschválen. Před ním ověřit dopad RLS na 10 dalších tabulek a připravit minimální práva pro aplikaci.

**SEC-08 – zkouška 22 v DEV prošla.** Vlastník potvrdil 40 prázdných tabulek s RLS během transakce ukončené ROLLBACK. Soukromý návrh 23 je připraven mimo Git. Místní test prokázal návrat při zděděném grantu, úspěšné uložení v paměti a odmítnutí druhého importu. Trvalý import v Supabase čeká na schválení. Aplikační oprávnění a syntetická data zatím nejsou připravena k nasazení.

### SQL 138 • Historie a úplnost
- [x] Oddělit opravu textu služeb od přepočtu. Zobrazit historii v záložce Systém.
- [x] Povolit dodatečné doplnění kontaktu. Vykřičník v seznamech subjektů, pronajímatelů, nájemníků, nemovitostí, jednotek, smluv, EL, služeb EL, katalogu služeb a nájemních předpisů.
- [ ] Ověřit ruční opravu textu ukončeného EL v produkci.
- [ ] U dalších seznamů stanovit konkrétní chybějící údaje podle účelu. Zvážit filtr neúplných záznamů.

### SQL 139 • Dokončení EL
- [x] SQL 138 potvrzeno v produkci. Hněvice mají jedno pověření. Databáze umožňuje prázdný e-mail.
- [x] Připravit opravu popisu, kontrolovanou změnu nájemného a služeb, úhrady a uzavření ukončeného EL. Otestovat opravu, doplatek, odebrání práv a znovuotevření.
- [ ] Potvrdit nasazení SQL 139 a ověřit na A6 zobrazení obou smluv a tří EL. Skutečné úhrady doplnit až podle dokladů.
- [ ] Před uzavřením FISH-COM ověřit dostupnost účtu pronajímatele pro případné znovuotevření.
