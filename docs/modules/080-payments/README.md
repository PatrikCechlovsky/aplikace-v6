# Modul 080 – Platby (náklady pronajímatele)

[Stav aplikace, EL, plateb a kontrola rozhraní k 29. 12. 2026](../../changelogs/2026-12-29-EL-platby.md)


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

## Předpisy a QR platby od migrace 121

Spusťte v Supabase SQL Editoru celý soubor `supabase/migrations/121_rent_schedule.sql`. Historické návrhy z Excelu se importují soukromým skriptem až po migraci. Import předpisu nedokládá přijetí peněz. Před potvrzením zkontrolujte splatnost a částku, zejména u neúplných měsíců. Nové návrhy vznikají při aktivaci EL. Skupina měsíčních služeb může připravit až 12 výdajů najednou.

Zaúčtujte jednotlivé úhrady se skutečným datem. QR platba pracuje se zbývající částkou v Kč. Po částečné úhradě sdílejte nový kód, již stažený obrázek se nezmění. U smlouvy ověřte účet pronajímatele, variabilní symbol a kontakt. Nové funkce předpisů jsou dostupné přímo vlastníkovi. Zástupci, účetní ani administrátoři nezískávají další práva. Historii otevřete v příslušné záložce Vazeb jednotky.

### Měsíční rozesílka

První den v měsíci v 07 UTC volá Vercel Cron GET `/api/rent-reminders` s Bearer tokenem. Například 1. ledna se vybírá potvrzený únorový předpis před splatností s kladným zůstatkem.

Od migrace 142 volí přihlášený pronajímatel v úpravě smlouvy na záložce Účty režim zasílání. Platí pro všechny EL dané smlouvy. Zástupce s oprávněním k vypořádání smí ručně odeslat povolený předpis. Nemění nastavení rozesílky.

- **Ručně** je výchozí režim pro nové smlouvy. E-mail odejde po výslovném odeslání.
- **Automaticky každý měsíc** používá ověřený e-mail nájemníka a stejný PDF dokument jako ruční odeslání. Historie opoždění se nehodnotí. Při změně adresy znovu ověřte kontakt. Bez platebních údajů lze zaslat PDF bez platebního QR. Předpisy s přijatým, nejasným nebo rozpracovaným odesláním se přeskočí.
- **Nezasílat** blokuje měsíční předpis také při ručním odeslání. Potvrzení úhrad a roční vyúčtování jsou samostatné dokumenty.

Dříve aktivovaná rozesílka zůstává do výslovné změny ve starém režimu se dvěma opožděnými úhradami ze tří. Starší nastavení zahrnuje i WhatsApp. Při přechodu na nový automatický režim zkontrolujte e-mail a souhlas.

Pro produkci nastavte ve Vercelu následující proměnné a znovu nasaďte aplikaci. Tajné hodnoty patří pouze na server.

- `CRON_SECRET`, `SUPABASE_SECRET_KEY` (nebo starší `SUPABASE_SERVICE_ROLE_KEY`) a `SUPABASE_PRODUCTION_ORIGIN` přesně shodný s veřejnou adresou `NEXT_PUBLIC_SUPABASE_URL`.
- Pro e-mail přes Resend nastavte `RESEND_API_KEY` a ověřeného odesílatele `RENT_FROM`.
- Pro WhatsApp Cloud nastavte `WA_TOKEN`, `WA_VERSION` ve tvaru vXX.X, `WA_PHONE_ID` a `WA_TEMPLATE`. Schválená česká šablona cs musí mít obrázek v záhlaví a pět textových parametrů v pořadí měsíc, částka, splatnost, IBAN a VS. Příklad znění je „Za období {{1}} zbývá uhradit {{2}} Kč do {{3}} na účet {{4}} s variabilním symbolem {{5}}. Přikládáme QR platbu.“
- Až po kontrole údajů zapněte `RENT_SEND_ENABLED=true`. Jinak zůstane odesílání vypnuté.

Stav sent znamená přijetí poskytovatelem, doručení ověřte u něj. U failed nebo nedokončeného claimed ověřte výsledek ručně, systém pokus automaticky neopakuje. Skipped označuje přeskočený předpis. Po 40 sekundách se přestanou vybírat další zprávy. U velké dávky zkontrolujte zbývající předpisy a případně opakujte autorizované volání stejný den.

## Úpravy předpisů a úhrad od migrace 124

V Supabase SQL Editoru spusťte po migracích 121 a 122 celý soubor `supabase/migrations/124_payment_review.sql`. Zachová stávající předpisy i úhrady. U dřívějších plateb bez známého způsobu úhrady uvidíte „Způsob neuveden“. Bez migrace 124 jsou nové ovládací prvky pro zápis nedostupné.

V Platbách otevřete Předpisy nájemníků. Kliknutí na řádek jej vybere, dvojklik nebo klepnutí na název jednotky otevře detail. Ve Vazbách jednotky je detail jen ke čtení.

- Období odpovídá měsíci předpisu. Splatnost může být v předchozím měsíci. Stav smlouvy se posuzuje k dnešnímu dni. Výchozí seznam zahrnuje i ukončené smlouvy a smlouvy ve vypořádání. Archivované smlouvy lze přidat ke čtení přes Zobrazit archivní.
- Návrhy mají vlastní filtr. Mezi neuhrazené patří potvrzené platné předpisy bez přijaté částky. Částečně uhrazený předpis se může současně zobrazit mezi předpisy po splatnosti.
- Přidat předpis vytvoří návrh pro jednu smlouvu a měsíc podle EL. Po vytvoření lze upravit splatnost a částky. Uložit návrh ho ponechá rozpracovaný. Potvrdit předpis umožní zapisovat úhrady. U neúplného období ověřte částku a zadejte důvod.
- Zapsat úhradu přidá datum, částku, způsob a volitelnou poznámku. Každou část platby zadejte zvlášť. Při opravě vyberte v detailu konkrétní úhradu. Historie uchovává hodnoty před a po opravě, čas, účet a důvod. Dříve sdílený QR obrázek se po změně zůstatku sám neaktualizuje.
- Zápis zůstává omezený na oprávněného vlastníka. Přehledy archivovaných smluv vyžadují nearchivovanou jednotku a nájemníka.

## Platební plán od migrace 125

Po migraci 124 spusťte v Supabase SQL Editoru celý soubor `supabase/migrations/125_sheet_plan.sql`. Migrace sama nevytvoří ani neschválí žádné předpisy.

1. Ve Smlouvách otevřete smlouvu v režimu úprav, potom Evidenční listy a příslušný EL. Změny konceptu nejdřív uložte.
2. V Platebním plánu zkontrolujte předpisy. Při aktivaci konceptu lze doplnit chybějící návrhy do konce platnosti, u neomezené platnosti na prvních 12 měsíců. Nové návrhy mají splatnost v předchozím měsíci, nejpozději poslední den tohoto měsíce.
3. Ikona plus u platného EL připraví celou platnost, až 12 měsíců od aktuálního nebo prvního budoucího měsíce, období do konce roku nebo vlastní rozsah. Existující předpisy zůstanou zachované.
4. Vyberte jednotlivé návrhy nebo všechny viditelné. Fajfka otevře kontrolu výběru, druhé potvrzení jej schválí. Neúplný měsíc upravte samostatně včetně důvodu a potvrďte zvlášť. Zrušit lze pouze platné návrhy bez úhrad a rozesílky. Zrušení zůstane v historii.
5. Při změně přes nový EL zkontrolujte nahrazované částky a zůstatky. Potvrzení ponechá existující úhrady, splatnost a stav schválení. Ručně změněné částky, neúplné měsíce a konflikty platnosti mohou aktivaci zastavit. Pokud někdo mezitím plán změnil, obnovte jej.
6. V záložce plánu se do 60 dnů před prvním nepokrytým měsícem objeví upozornění se zvýrazněním od 30 a 7 dnů. Upozornění se nikam neodesílá. Nastavení QR a rozesílky je u účtů smlouvy.

Všechny platby spojují přístupné předpisy a náklady bez archivu. Filtry umožňují vybrat více stavů, částky od a do, směr a období. Ve Vazbách se zobrazují údaje příslušného záznamu. Finance čtou stejná data po měsících předpisu a měnách. Vynechávají návrhy, neplatné předpisy, zrušené náklady a záznamy bez měsíce. Skutečné datum platby zjistíte v detailu úhrady.

### Ovládání EL a plánu

V záhlaví aktivního EL založí plus koncept bez převzetí služeb a uživatelů. Kopírovat EL přenese do konceptu nájemné, období, uživatele a služby z vybraného listu. Před aktivací kopie změňte začátek platnosti a ověřte částky. Pokud koncept již existuje, v detailu se otevře tento koncept.

V Platebním plánu vyberete všechny viditelné návrhy zaškrtávacím políčkem v záhlaví prvního sloupce. Kliknutím na měsíc otevřete rozpis a vazby konkrétního předpisu. Upozornění na chybějící schválení kontroluje aktuální a následující měsíce.

### Schválení a vazby od migrace 126

Po migraci 125 spusťte v Supabase SQL Editoru celý soubor `supabase/migrations/126_bill_links.sql`. Čas schválení se ukládá u předpisu při jednotlivém i hromadném schválení. U dřívějších schválení se doplní z doložené události pro tentýž předpis a pronajímatele. Při změně EL zůstává čas původního schválení. Historie změn zůstává v databázi.

Sloupec Schváleno ukazuje datum a čas v pražském pásmu. Pomlčka označuje návrh nebo výdaj bez schválení nájemního předpisu. Nezjištěno znamená potvrzený předpis bez doloženého času. Sloupce vpravo zobrazují smlouvu, EL, nájemníka, jednotku, nemovitost a pronajímatele podle kontextu přehledu. Vazby používají identifikátory záznamů, takže shodné názvy nebo čísla EL u různých smluv nepropojí nesouvisející předpisy.

### Detail a oprava předpisu od migrace 127

V EL → Platební plán otevřete měsíc klepnutím na období, dvojklikem nebo ikonou oka. Formulář má základní údaje, rozpis podle EL, úhrady, přílohy, vazby a systém. Při ruční opravě výše služeb se může částka předpisu lišit od rozpisu zdrojového EL.

U aktivního EL lze schválený platný předpis bez úhrady a bez záznamu o rozesílce vrátit mezi návrhy ikonou Odschválit. Po úpravě ho znovu schvalte. Pro hromadnou změnu vyberte stav Schválené a zaškrtněte řádky v záhlaví. Ve výchozím zobrazení hromadný výběr označuje návrhy.

Zrušení a odschválení vyžadují důvod a kontrolu výběru. Pokud jeden řádek nevyhovuje, neprovede se žádná změna. Zrušený předpis se uvolní pro nové vystavení a zůstane ve filtru Zrušené s původní částkou, datem a důvodem. Zrušené záznamy se do součtů nezahrnují. Přijatou úhradu opravujte v Platbách.

### Podklady pro vyúčtování

V ročním přehledu se před měsíční tabulkou zobrazují součty po smlouvách podle aktuálních filtrů. Rok určuje období předpisu, takže lednová úhrada přijatá v prosinci předchozího roku patří k lednu. Částky zahrnují jen platné schválené předpisy. Přeplatky a nedoplatky se neslučují. Poslední sloupec zahrnuje jen zálohy z plně pokrytých předpisů. U částečných úhrad je před konečným vyúčtováním nutné určit rozdělení mezi nájemné a jednotlivé služby. Skutečné náklady se v tomto přehledu zatím neodečítají.

### Detail a oprava úhrady • 28. 12. 2026

V Předpisech nájemníků otevřít předpis, přepnout na Úhrady a vybrat řádek. Oko zobrazí detail, tužka umožní opravit datum, částku, způsob a poznámku. Historie změn je v záložce Systém. V režimu úprav aktivního EL lze u platného předpisu s úhradou otevřít stejnou opravu i z platebního plánu. Jediná úhrada se vybere automaticky. Při více úhradách vybrat konkrétní řádek. Po návratu se plán znovu načte.

Migrace 129 upravuje funkci rent_write. Při opravě bez vlastního důvodu se do historie automaticky uloží „Oprava úhrady“. Neznámý způsob platby zůstane prázdný. Před nasazením SQL původní databázová kontrola prázdné hodnoty odmítne. Důvody změn předpisů a jejich rušení mají samostatná pravidla. Migrace nemění uložené částky ani znovu nespouští import.

Nastavení sloupců a součtů pro běžný seznam a platební plán se v produkci ukládá v prohlížeči podle účtu, kontextu a velikosti obrazovky. Součty v Platbách zahrnují platné schválené předpisy v aktuálním filtru. Zůstatek je čistý rozdíl předpisů a úhrad. Roční přehled vykazuje přeplatky a nedoplatky odděleně.

### Potvrzení o přijetí platby • migrace 130

1. V Platbách otevřít předpis, záložku Úhrady a vybrat konkrétní přijatou platbu. Stejné ovládání je u uhrazených předpisů při úpravě aktivního EL. Ikona souboru otevře náhled. Vystavit lze jen pro platný schválený předpis dostupný vlastníkovi.
2. Zkontrolovat částku, datum, způsob úhrady, období a obě strany. Předpokládá se, že plátce je nájemník a příjemce pronajímatel. Při platbě třetí osobou nevystavovat potvrzení s nesprávným plátcem. Příjemce platby zkontrolovat zvlášť u firem. Způsob bez doložené hodnoty se zobrazuje jako Neuvedeno.
3. Vystavit a uložit PDF vytvoří číslo s rokem vystavení a jedinečným kódem. Název souboru začíná obdobím předpisu a obsahuje jednotku, příjmení a číslo potvrzení. Dokument neuvádí číslo smlouvy, EL, rodné číslo ani občanský průkaz. Náhled není vydaný doklad.
4. Jedna kopie PDF je uložena v soukromé tabulce hb_rent.receipt_docs. V přílohách předpisu, EL, smlouvy, jednotky a nájemníka se načte jako odkaz jen oprávněnému vlastníkovi. Metadata lze vyhledat. Oprava částky, data, způsobu nebo poznámky zneplatní původní PDF. V historii zůstane dostupné a nové vydání na něj naváže. Již stažené kopie nelze změnit.
5. Odeslání je výhradně ruční. Zkontrolovat adresáta, předmět, text i náhled. Do textu lze doplnit zůstatek, opoždění a ručně ověřený bonus. Bonus v e-mailu nemění účetnictví. QR lze připojit pro kladný zůstatek s ověřeným účtem a VS. PDF je vždy přiložené. Poslední potvrzení vyžaduje kontrolu adresy.
6. Opakované odeslání používá stejné PDF. Počítadlo zahrnuje jen zprávy přijaté službou Resend. Skutečné doručení do schránky se zatím nepotvrzuje. Historie uchovává čas, účet, adresáta, předmět a text. Při nejasném výsledku zkontrolovat poskytovatele před dalším pokusem. Aplikace sama odeslání neopakuje.

#### Nasazení

- Po migracích 127 a 129 spustit celý soubor 130_receipt_documents.sql. Import 128 neopakovat. Migrace nemění přijaté částky. Při prvním testu zvolit vlastní kontrolní adresu, ověřit náhled, uložení a odeslání samostatně.
- API /api/receipt-document ověří přihlášení a vlastnictví úhrady. Pro čtení historie a vystavení potřebuje na serveru SUPABASE_SECRET_KEY (případně starší SUPABASE_SERVICE_ROLE_KEY) a SUPABASE_PRODUCTION_ORIGIN přesně shodné s NEXT_PUBLIC_SUPABASE_URL. Klíč nepoužívat v klientu, chatu ani v Gitu. Pro ruční e-mail na produkci nastavit RESEND_API_KEY a RENT_FROM pro ověřeného odesílatele. Po změně konfigurace provést nové nasazení.
- RENT_SEND_ENABLED patří samostatné měsíční rozesílce. Pro ruční potvrzení ho nezapínat. Postup vystavení nevolá žádnou naplánovanou rozesílku.

### Kontakt pro ruční potvrzení úhrady

Po migraci 130 spusťte 131_payment_contacts.sql. Všechny tři kontroly mají vrátit true.
V detailu pronajímatele dole vlastník vybere sebe nebo svého zástupce. E-mail a telefon
lze přepsat pouze pro komunikaci k platbám a uložit hlavní disketou v záhlaví editace pronajímatele. Prázdné pole přebírá
údaj z karty osoby. Před prvním odesláním zkontrolujte, zda se smí oba údaje sdílet s nájemníky.

Odesílací adresa zůstává RENT_FROM. Náhled ukazuje jméno pronajímatele, adresu odesílatele,
adresu pro odpovědi a celý podpis. Bez kontaktní adresy se zobrazí výzva neodpovídat.
Odebraného zástupce nahradí pronajímatel. Při změně údajů obnovte náhled.
Nové pokusy o odeslání uchovávají tehdejší kontakt, odesílatele a text. Převzetí zprávy
poštovní službou ještě nepotvrzuje doručení. Starší historii nedoplňujeme zpětně.
Výběr kontaktu neuděluje oprávnění k účtům ani platbám a nezapíná automatickou rozesílku.

Do budoucna zvážit výjimky pro nemovitost, jednotku a smlouvu a samostatná oprávnění správce.

### Ověření pravosti potvrzení

Po 131 spusťte 132_receipt_verification.sql. Ověření a omezení na server musí vrátit true.
Nové doklady mají klikací QR na https://aplikace-v6.vercel.app/overeni s náhodným kódem za #.
Tuto adresu zachovejte i po změně domény. Odkaz sdílejte pouze s příjemcem. Kdo ho má,
vidí číslo, stav, datum vystavení a úhrady, období, druh úhrady a částku.

Při porovnání původního PDF (i staršího bez QR) prohlížeč posílá jen SHA-256 souboru.
Platnost odkazu sama nedokládá shodu PDF. Po přepsání nebo opětovném tisku do PDF se otisk změní.
Zrušený doklad může být přesnou kopií původního PDF a přesto již neplatit. Oprava úhrady
zneplatní doklad, další vystavení jej označí jako nahrazený. Ověření nenahrazuje elektronický podpis.
Limit je 30 dotazů za kalendářní minutu na adresu. Kód není číslo dokladu.

### 133 – bonusy, předpisy a vyúčtování

Spustit po migraci 132 včetně. Kontroly bonus, dokumenty a pouze_server mají vrátit true.
První spuštění nemění žádné částky, existující smlouvy, EL ani úhrady. Nové smlouvy nabízejí
25. den předchozího měsíce. Platné smlouvy používají uloženou splatnost.

1. V EL otevřete Detail → Finance, zapněte tužku a zaškrtněte Poskytovat bonus. Zadejte pevnou částku,
   den v předchozím měsíci (výchozí 17. včetně) a požadavek bezdlužnosti. Uložení aktualizuje
   návrhy a nově vytvořené měsíce. Zkontrolujte i starší návrhy před schválením.
   Schválené měsíce zůstávají beze změny. Při kopírování zkontrolujte i převzatý bonus.
   U aktivního EL zaškrtněte ve Financích Při uložení vytvořit chybějící předpisy.
   Zkontrolujte první a poslední měsíc a den splatnosti. Uložte hlavní disketou.
   Záložka Platební plán slouží ke kontrole a samostatnému schválení. Prázdný plán
   aktivního EL nabídne vytvoření návrhů, u konceptu nejprve zkontrolujte aktivaci.
   V existujícím plánu doplní plus chybějící měsíce. Zaškrtněte návrhy, ověřte částky
   a schvalte výběr. Obálka u schváleného řádku otevře přípravu e-mailu i bez úhrady.
2. V Platby → Předpisy nájemníků otevřete schválený měsíc a obálku v detailu.
   Bonus se počítá z úhrad s datem přijetí nejpozději v den bonusu. Při požadavku bezdlužnosti
   se vyhodnotí dřívější platné schválené předpisy stejného pronajímatele a nájemníka splatné
   do kontrolního dne. Záložka Bonus dovolí nárok pozastavit nebo doplnit jiný dluh a datum jeho
   doplacení pouze pro tento měsíc. Tato podmínka nevytváří další pohledávku.
3. Pro platební PDF nastavte ověřený IBAN a VS ve smlouvě. Před termínem se nabídnou QR
   pro kladné zbývající částky. Jiný dluh se hradí samostatně. Automatická připomínka přes
   starší rozesílku vynechává předpisy s bonusem. Před odesláním zkontrolujte náhled a adresáta.
   Vystavení a odeslání vždy ukládá vlastní PDF do historie, včetně původních částek.
   Přijetí poskytovatelem nedokládá doručení. Nejasný výsledek ověřte před opakováním u Resend.
4. Vyúčtování spojuje evidované měsíce kalendářního roku podle pronajímatele, jednotky a nájemníka
   napříč smlouvami. Ověřte úplnost měsíců. Vyberte služby podle názvu, doplňte spotřebu a cenu
   nebo zadejte skutečné náklady přímo. Shodné názvy se sčítají. Ruční náklad má přednost.
   Uložte disketou. Doklad vyžaduje soulad rozpisu služeb, schválené platné řádky a náklady.
5. Výsledek = přijaté platby minus předpisy po bonusu plus předepsané vyúčtovatelné zálohy
   minus skutečné náklady. Kladné saldo je přeplatek. Částečné platby bez rozpisu zůstávají
   nerozdělené. Neprobíhá automatická vratka ani převod kreditu na další měsíc.
   Veřejné ověření dokládá podobu dokumentu při vystavení. Aktuální zůstatek kontrolujte v aplikaci.

### 134 – přístup zástupce ke konkrétnímu platebnímu plánu

Samotná migrace nepřiřazuje žádného uživatele. Rozsah vyžaduje současně účet, subjekt zástupce,
původní záznam zastoupení, pronajímatele a nemovitost. Při zrušení zastoupení nebo změně účtu
přestane fungovat. Přístup zahrnuje evidenční přehled, nastavení bonusu a práci s návrhy a schvalováním
v aktivním EL. Nepřidává přístup k bankovním účtům, zápisu úhrad, vystavování dokladů,
rozesílce ani aktivaci konceptů. Pro práci s předpisy použijte záložku Platební plán příslušného EL.
