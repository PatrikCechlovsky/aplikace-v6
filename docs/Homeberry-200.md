# Převody mezi smlouvami

V Supabase spusťte po migraci 147 celou migraci 148_contract_handover.sql. Instalace nevytváří úhrady ani nemění zůstatky.

V Předpisech nájemníků vyberte původní nevyrovnaný předpis. Otevřete peněženku Saldo a započtení a potom ikonu řetězu Převody mezi smlouvami. Vyberte měsíc na navazující smlouvě a částku. Uložení vytvoří interní návrh. Objeví se v přehledu převodů u obou smluv. Původní dluh zůstane otevřený. Nevystavuje se druhý předpis ani zpráva nájemníkovi.

- U původního přeplatku zvolte předpis další smlouvy, na který se mají peníze použít.
- U původního nedoplatku zvolte předpis navazující smlouvy, na němž bude skutečná úhrada s volným přeplatkem. Do té doby zůstane návrh bez dopadu na saldo. Když je následný nájem zaplacen jen částečně, není z něj co převádět.
- Pro započtení vyberte návrh a konkrétní přijatou platbu. U různých nájemníků ověřte souhlas a uveďte číslo nebo odkaz na podklad. Aplikace uchovává tento údaj a prohlášení obsluhy. Obsah dohody sama nekontroluje.
- Křížek zavírá detail. Ikona historie ruší návrh nebo vrací započtení. Storno zachová auditní stopu.

Obě smlouvy musejí být na stejnou jednotku u stejného pronajímatele a druhá musí začít den po konci první. Vyžaduje se oprávnění k oběma smlouvám. Aktivní návrh nerezervuje peníze. Databáze při zápisu znovu kontroluje platnost, dostupné prostředky, uzavření EL a vyúčtování. Každý návrh je na jednu dvojici předpisů a čerpá z jedné úhrady. Pro částečné doplacení zvolte nižší částku, případně původní návrh zrušte a založte nový.

Při opravě chybně evidované hotovosti zachovejte skutečnou částku a datum. Případné snížení pohledávky evidujte samostatně. Převod se používá jen pro skutečné peníze.

## Zrušená započtení a převody

V přehledu Saldo a započtení a v tabulce Převody mezi smlouvami jsou standardně vidět platné záznamy včetně rozpracovaných návrhů. Pokud existují storna, přepínač Zobrazit zrušené s jejich počtem zpřístupní historii. Zrušený záznam už nelze znovu stornovat. Přepínač nemění výpočet salda ani historii úhrad.

## Kontrola nedoplatků a přeplatků

Jedním kliknutím vyberte řádek. Oko v liště otevře úhrady, peněženka otevře saldo a započtení. Dvojklik otevře úhrady přímo. Vyhledávání a sloupcové filtry omezují výběr, ale nemění výpočet salda.

Původní nedoplatek a Původní přeplatek porovnávají aktuální předpis po slevách s penězi přijatými přímo na tento předpis před započtením. Sloupec Započtení ukazuje období a částku každého aktivního přesunu. Doplatit a Volný přeplatek ukazují, co zbývá po přesunech. Při zapnutí Zobrazit i započtené se zobrazí také plně vyrovnané řádky s nulovými zůstatky.

### Příjem platby na PC a zastupované smlouvy (208)

V nabídce Platby → Předpisy nájemníků otevře ikona karty „Přijmout platbu“ bez výběru řádku vyhledávání schválených předpisů podle nájemníka, jednotky nebo smlouvy. Nejstarší splatnosti jsou první. S vybraným předpisem dostupným pro úhradu otevře přímo formulář. V kontrole nedoplatků je karta dostupná po výběru řádku s kladným zůstatkem. Úhrada patří jednomu předpisu.

Plus zakládá měsíční návrh podle EL. Výběr zahrnuje i nearchivované smlouvy v rozsahu oprávnění zástupce. Při shodě smlouvy a měsíce lze otevřít existující předpis. Migrace 149 vyžaduje instalovanou verzi rent_write s podporou další úhrady. Spusťte celý soubor a ověřte oba výsledky true. Migrace nepřiděluje oprávnění ani nemění záznamy plateb.

### Čtení předpisů v zastoupení (210)

Migrace 150 odděluje čtení od správy úhrad. Samotné zastoupení nestačí. Správce povoluje čtení v hb_rent.bill_read_grants pro konkrétní nemovitost, vlastníka, zástupce, účet a aktuální vazbu. Po zrušení vazby se při dalším načtení přístup ztratí. Přehled vrací částky a zůstatky bez detailů jednotlivých úhrad, kontaktů a bankovních údajů. Při další úpravě rent_board zachovejte čtecí větev a původní oprávnění v hb_rent.writable_board.

## 211 · Finanční role, výdaje a vyúčtování

V detailu pronajímatele na záložce Zástupci vyberte existujícího zástupce s přihlášením a nemovitost. V režimu úprav vlastník nebo administrátor vybírá předvolbu a může změnit jednotlivá práva. Disketa v části Finanční oprávnění ukládá jen vybranou nemovitost. Změny před přepnutím uložte. Vlastní role se odvozuje ze skutečné kombinace práv.

| Finanční předvolba | Předpisy | Plány EL a slevy | Opravy textů EL | Úhrady, doklady, vyúčtování | Výdaje |
|---|---|---|---|---|---|
| Bez finančních práv | — | — | — | — | — |
| Makléř – náhled | čtení | — | — | — | — |
| Kontrolor | čtení | — | — | — | čtení |
| Účetní | správa | ano | — | ano | zápis |
| Zástupce | správa | ano | ano | ano | zápis |

Rozsah je finanční. Ostatní oprávnění k nemovitostem, smlouvám, subjektům a přílohám dál řídí jejich původní pravidla. Práva vlastníka a administrátora existují nezávisle na těchto předvolbách. Správa úhrad zahrnuje i opravy předpisů bez úhrad a dokumentů, zápočty, zasílání a schválení vyúčtování. Plán zahrnuje i přístup k finančním údajům EL. Opravy textu vyžadují plán. Kontrola vazby probíhá při každém novém přístupu. Odebráním a opětovným přidáním zástupce vzniká nová vazba bez automatického přenosu práv. Uložení detailu subjektu ponechá existující vazby beze změny.

Migrace 151 vyžaduje předchozí migrace včetně 118, 142, 149 a 150. Obecná migrace žádnou nemovitost nepřiděluje. Privátní instalační soubor 211 navíc jednorázově nastavuje tři ověřené vazby. Obsahuje identifikátory a nepatří do repozitáře. Změny eviduje hb_rent.access_events. Nastavení příjemce QR a VS zůstává uzamčeno pro zástupce. Přímý zápis bankovních účtů pod přihlášenou rolí vyžaduje vlastní přihlašovací účet subjektu nebo již oprávněného administrátora. Měsíční rozesílka ověřuje trvající zastoupení odesílatele. Po jeho zániku je třeba nastavení zasílání znovu uložit oprávněným účtem.

V přehledu plateb pronajímatele vyberte existující koncept a schvalte výdaj. U kladného zůstatku lze kartou zaznamenat částečnou nebo úplnou skutečnou platbu. Tato akce neposílá bankovní příkaz. Částka nesmí převýšit zůstatek. Server kontroluje součet úhrad, stav konceptu, datum a VS. Pokud součet starších úhrad nesouhlasí s evidovaným součtem skupiny, nejprve ověřte zdrojová data.

Vyúčtování zobrazuje správci směr platby, splatnost, datum úhrady a zbývající částku za služby. Nulový schválený rozdíl je vypořádaný. Nedoplatky nájemného zůstávají na předpisech. Platba rozdílu služeb se nadále zaznamenává v plné výši. Pro skutečné uzavření jsou potřeba odečty a náklady SVJ.

### Kontrola po instalaci

- Ověřit tři řádky instalace a částky v přehledech po novém přihlášení.
- Z účtu zástupce zkontrolovat zpřístupněné nemovitosti a čtení při odebrání správy na testovací vazbě.
- Ověřit nastavení účtů subjektů bez vlastního přihlášení před změnou bankovních údajů.
- Doplnit skutečné odečty, podklady SVJ a provést kontrolu rozdílů před schválením.

## 212 · Ruční odeslání více předpisů

Po instalaci migrace 152 otevřete Platby → Předpisy nájemníků → Hromadné odeslání předpisů (obálka). Na telefonu je akce v nabídce plateb. Samostatný přehled má vlastní výběr měsíce, výchozí je následující kalendářní měsíc v Praze. Zahrnuje všechny přístupné nearchivované předpisy za tento měsíc bez ohledu na filtry hlavní tabulky.

Zaškrtněte adresáty nebo Vybrat připravené. Oko otevře náhled bez zápisu do historie. Před potvrzením zkontrolujte kontakty, zůstatky, slevy a případné označení bez QR. Režim Nezasílat, nedostupná adresa, neplatné, neschválené, uzavřené nebo uhrazené předpisy a záznamy pouze ke čtení nejsou k výběru. Připravené mohou být i smlouvy se zapnutou automatikou.

Po potvrzení zůstane přehled otevřený až do dokončení. Prohlížeč předává vybrané předpisy postupně. Server před každým odesláním znovu ověří práva a podklady. Pro každého adresáta vytvoří samostatné PDF, uloží ho k předpisu a zapíše výsledek do historie. Při zavření stránky zbylé položky neodcházejí. Po výpadku nejprve obnovte stav. Přijaté, probíhající a nejisté odeslání blokuje opakování v dávce. Ověřenou chybu lze po kontrole řešit individuálně. Ostrý test na skutečného nájemníka se počítá jako odeslání. Test sobě se do něj nezapočítá.

Ikona Obnovit se dotáže Resendu na poslední událost. Přijetí službou ještě nepotvrzuje doručení. Bez přístupu ke čtení zpráv ověřte doručení v Resendu. Doručení nepotvrzuje přečtení. Rozesílka nemění režim smlouvy. Před automatickou rozesílkou zkontrolujte souhlas, kontakt, schválené předpisy a plánovač.

## 213 · Adresa nájemníka a vypnutí zasílání

Předpis, vyúčtování i potvrzení úhrady se odesílají na aktuální e-mail z karty nájemníka. Adresa je při odesílání pouze pro čtení. Po úpravě karty obnovte rozesílku. Pro zkoušku použijte u předpisu Odeslat test sobě. Původní příjemce zůstává v historii. Pokud byla zpráva přijata službou na starou adresu, řádek po změně kontaktu vyberte jednotlivě. Hromadný výběr ho vynechá.

V hromadném přehledu má řádek sloupec Zasílání smlouvy. Volba Nezasílat nebo Ručně po potvrzení změní režim pro celou smlouvu. Pro jednorázové vynechání pouze zrušte zaškrtnutí. Režim Nezasílat se vztahuje na předpisy. Ruční potvrzení úhrady zůstává dostupné. Automatické zasílání nastavte úpravou smlouvy na kartě Detail v části Zasílání předpisů. Po změně e-mailu znovu ověřte kontakt a potvrďte souhlas před uložením automatiky.

## 214 – Zasílání předpisů v detailu smlouvy

U uložené smlouvy vyberte Upravit → Detail → Zasílání předpisů. Režim platí pro všechny EL smlouvy. Použijte hlavní disketu smlouvy. E-mail opravujte na kartě nájemníka. Zástupce s oprávněním může změnit režim, IBAN a VS upravuje pronajímatel. Nezasílat nevypíná potvrzení úhrad. Pro automatiku ověřte kontakt a potvrďte souhlas. Aktivní služba připravuje první den v měsíci schválené předpisy na následující měsíc.

## 215 – Potvrzení po přijetí platby

Po SQL 213 spusťte Homeberry-215-potvrzeni.sql (migrace 154). V Detailu smlouvy se blok nově jmenuje Zasílání platebních dokumentů. Zasílání potvrzení o úhradě je nezávislé na zasílání předpisů. Výchozí volba Zeptat se ukáže částku a adresu po zápisu úhrady. Nezasílat vynechá dotaz a ponechá ruční vystavení. Automaticky vyžaduje ověřený kontakt a souhlas. Při změně adresy se pro novou adresu uplatní Zeptat se.

Používá se pro nový příjem v aplikaci včetně částečné platby. Oprava, import a interní zápočet potvrzení nespouštějí. Počkejte na výsledek ve formuláři. Zápis peněz a požadavek na vystavení PDF s odesláním jsou dva samostatné kroky. Při přerušení nebo chybě znovu nezapisujte platbu. Otevřete potvrzení u konkrétní úhrady, zkontrolujte historii a případně odešlete ručně. Přijetí službou samo nepotvrzuje doručení do schránky.
