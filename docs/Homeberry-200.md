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
