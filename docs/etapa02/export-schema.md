# aplikace-v6 → výchozí schéma pro aplikace-v6-dev

**Stav přípravy** – skript a izolované testy jsou hotové. Produkce nebyla kontaktována. Export ani ověřený základ pro DEV dosud neexistuje. Níže uvedený přepínač --export je určen pouze pro vlastníka po rozhodnutí spustit čtení produkce.

## Nejkratší postup pro vlastníka na tomto Macu

1. Na tomto Macu je pg_dump 18.4 z Homebrew připravený. V Dashboardu ověřte, že verze PostgreSQL produkce není vyšší než 18. Klient odmítne novější server. Soukromá složka již existuje.

2. V Supabase Dashboard zvolte **aplikace-v6**. V Database → Settings → SSL Configuration stáhněte veřejný CA certifikát databáze. Uložte jej jako `~/.pronajimatel-v6-schema/prod-ca.crt`. V dialogu Finderu lze složku otevřít přes ⌘⇧G. V Project Settings → General ověřte název a Reference ID. Připravte si stávající heslo databáze z bezpečného správce hesel. Heslo neresetujte. Nepoužívejte API klíč ani připojovací řetězec.

   Bez připojení můžete ověřit čitelnost certifikátu příkazem `python3 -B scripts/export-schema.py`. Kontrolu důvěryhodnosti konkrétního hostitele provede až TLS při exportu.

3. **Až budete chtít skutečně provést export**, spusťte následující příkaz z kořene projektu v interaktivním terminálu. Neodesílejte heslo ani soubor do chatu.

   ```sh
   python3 -B scripts/export-schema.py --export
   ```

   Zadejte Reference ID z Dashboardu, potvrďte přesný název aplikace-v6 a teprve při skryté výzvě Password samotného pg_dump zadejte heslo. První dvě výzvy jsou viditelné. Skript zná pouze přímý hostitel odvozený z ID, port 5432, databázi postgres a roli postgres. Není potřeba ručně upravovat žádnou proměnnou ani spojovací URL.

4. Stačí sdělit stav kontroly a místní název složky revize. **SQL nespouštějte ani neposílejte.** Při zamítnutí lze předat pouze kategorii kontroly. Kontrola obsahuje maximálně 20 čísel řádků na kategorii bez výpisu jejich obsahu.

## Co skript chrání

- Ověří přesný veřejný origin projektu proti původnímu .env.local a případnému kontrolnímu originu produkce v .env.development.local. Při shodě s vyplněným DEV či Preview cílem v tomto souboru se zastaví. Serverový název projektu tím není ověřen samostatně, název a ID musí vlastník potvrdit podle Dashboardu. Při rozporu neupravovat kontrolní hodnoty jen kvůli průchodu kontroly.
- Spouští [pg_dump --schema-only](https://www.postgresql.org/docs/18/app-pgdump.html) v čistém prostředí s ověřením certifikátu a názvu hostitele přes [verify-full](https://supabase.com/docs/guides/platform/ssl-enforcement). Heslo přijímá přímo klient. Není součástí argumentů, souboru, proměnných ani protokolu. Skript nepředává prostředí aplikace nebo shellu. Nepoužívá API klíče.
- Použije pouze čtení a omezenou dobu čekání na zámek 5 s, dotaz 60 s a proces 180 s včetně zadání hesla. Čtení metadat využívá sdílené zámky, proto export nekombinujte se změnami schématu. Nepouští migrace ani import a nepřipojuje se do DEV.
- Zahrne dostupné definice všech nesystémových schémat bez omezení jen na public. Zachová například tabulky, typy, FK, indexy, funkce, pohledy, triggery, RLS a oprávnění. PostgreSQL může členy rozšíření reprezentovat pouze pomocí CREATE EXTENSION. Neexportuje řádky, obsah objektů Storage, hodnoty sekvencí ani statistiky. Záměrně vynechá příkazy změny vlastníků, tablespaces, komentáře, bezpečnostní štítky a konfiguraci publikací a odběrů. Role clusteru, jejich hesla, nastavení Auth, obsah bucketů a nastavení služeb nejsou součástí aplikačního DDL. Není to úplná provozní záloha.
- Výstup se kontroluje v paměti. Při selhání klienta se SQL neukládá. Diagnostika, podezřelé hodnoty, externí objekty, samostatné zápisy, chybějící základní tabulky či neúplný konec export zablokují. Při úspěchu vznikne mimo Git soukromá složka `~/.pronajimatel-v6-schema/revize-…` s kontrola.json, SHA-256 a schema.k-revizi.sql. Složka má práva 700 a nově vytvářené soubory 600. Uchovávat lokálně na šifrovaném disku bez sdílení.
- Statická kontrola je heuristická. SQL může skrývat citlivé údaje v definicích funkcí, výchozích hodnotách, názvech, dynamickém SQL nebo politikách. Hrozí také falešné nálezy. Žádné automatické schválení, odeslání ani obnovení.

## Pokud export selže

- Při neshodě cíle zastavit a zkontrolovat mapu projektů. Při chybě certifikátu znovu ověřit správný certifikát. Nevypínat kontrolu TLS.
- Přímé připojení obvykle vyžaduje [IPv6 nebo IPv4 doplněk](https://supabase.com/docs/guides/database/connecting-to-postgres). Skript nepřepíná automaticky na pooler. Pokud síť přímý host nepodporuje, použít dostupnou důvěryhodnou síť s IPv6. Nepovolovat změny firewallu.
- Klient musí být aktualizovaný a alespoň stejné hlavní verze jako zdrojový server. Při hlášení blokace ponechat kontrolu zapnutou. Další krok je lokální posouzení kategorie bez zveřejňování SQL.

## Kdy lze výsledek označit za ověřené výchozí schéma

Tuto část připraví vývojář po získání exportu a souhlasu s další prací. Vlastník nemusí ručně kopírovat definice.

1. Porovnat hash souboru s kontrola.json. Zkontrolovat definice funkcí, literály, pohledy, politiky, oprávnění, vlastníky SECURITY DEFINER a search_path. Vyloučit odkazy na produkci, webhooky, síťová volání, přístupové údaje a automatické akce. Automatický skener nezaručuje úplnost ani anonymitu.
2. Vytvořit samostatné přenositelné aplikační DDL. Nepřepisovat spravované objekty Supabase auth, storage, realtime, extensions ani interní historii migrací. Zachovat schválené aplikační vazby, vlastní triggery a politiky nad těmito schématy samostatně. Předem ověřit požadované role a verze rozšíření. Vyřešit případné závislosti na číselnících bez kopírování produkčních dat.
3. Porovnat s [mapou 77 migrací](migrace.md) a seznamem chybějících definic. Nepoužívat staré migrace znovu přes nový základ. Lokální návrhy 113/114 posoudit jako samostatný rozdíl proti skutečnému stavu.
4. V jednorázové izolované instanci kompatibilní se Supabase bez vnější sítě a tajných údajů obnovit pouze zrevidované DDL se zastavením při první chybě. Zkontrolovat metadata pomocí [kontroly schématu](kontrola-schematu.sql), porovnat tabulky, sloupce, FK, funkce, pohledy, granty a RLS. Před syntetickými testy ověřit prázdnost aplikačních tabulek.
5. Ověřit oddělení dvou pronajímatelů a zástupců včetně bankovních účtů a odebrání přístupu. Zapsat hash revidovaného DDL, verze nástrojů, odchylky a výsledky. Teprve poté označit základ za ověřený. Použití pro vzdálený aplikace-v6-dev je další samostatně schvalovaný krok.
