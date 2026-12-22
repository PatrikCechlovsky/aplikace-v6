# Testovací Supabase – stručně pro vlastníka

1. **Hotovo podle vlastníka** – projekt aplikace-v6-dev je založen v regionu eu-west-1. Nezakládejte druhý DEV. V [Supabase Dashboard](https://supabase.com/dashboard) ověřte název, region a odlišnost identifikátoru vůči produkci.
2. Nepřenášejte zálohu, data, přístupové údaje ani integrace. Ověřte omezení veřejné registrace, externích e-mailů, webhooků a callbacků. Nepoužívejte produkční adresy pro přesměrování.
3. V SQL Editoru **nového projektu** lze spustit pouze [kontrolu schématu](kontrola-schematu.sql). V prázdném projektu jsou chybějící tabulky očekávané. Nepouštějte celou složku migrací. Před první změnou vyžádejte schválené výchozí DDL bez dat.
4. V kořeni projektu je připravený ignorovaný soubor `.env.development.local`. V čistém shellu bez přednastavených proměnných Supabase a Vercelu vyplňte pouze následující čtyři řádky. Hodnoty neposílejte do chatu.

   | Proměnná | Odkud ji vzít |
   |---|---|
   | NEXT_PUBLIC_SUPABASE_URL | Connect v aplikace-v6-dev, URL projektu bez další cesty |
   | NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY | Settings → API Keys v témže DEV, veřejný Publishable klíč |
   | SUPABASE_DEVELOPMENT_ORIGIN | Nezávisle ověřený origin DEV podle identifikátoru projektu |
   | SUPABASE_PRODUCTION_ORIGIN | Pouze veřejný kontrolní origin produkce pro zákaz záměny, bez klíče a bez spojení |

   Ostatní řádky ponechte prázdné včetně NEXT_PUBLIC_SUPABASE_ANON_KEY. Nemažte je, překrývají starší soubor. Před startem zkontrolujte také proměnné shellu, které mají vyšší prioritu. Tento soubor platí pro next dev v daném adresáři. Netýká se produkčního buildu, samostatných skriptů ani jiné kopie. Nespouštějte scripts/check-ui-prefs-table.js, čte přímo původní .env.local. Pro sestavení bez připojení používejte python3 scripts/isolated-build.py. Aplikační testy nad DEV až po schválení schématu a přípravě syntetických účtů.
5. Pro Preview později zopakujte postup s jiným prázdným projektem. Vercel Preview potřebuje vlastní veřejné proměnné a SUPABASE_PREVIEW_ORIGIN i SUPABASE_PRODUCTION_ORIGIN. Změny Vercelu vyžadují zvláštní schválení.

## Předání vývojáři

- [Mapa všech migrací](migrace.md) a [blokující návaznosti](../../SAMOSTATNA-PRACE-ETAPA-02.md). Vyžádat pouze zkontrolované definice bez dat z důvěryhodného zdroje, bez rolí s hesly a bez tajných hodnot. Nekopírovat spravované Auth a Storage. Zvlášť prověřit funkce, výchozí hodnoty, politiky a spouštěče.
- V dočasné lokální DB ověřit čisté vytvoření, unikátní pořadí, sloupce, typy, FK, indexy, funkce, granty, RLS a pohledy. Vynechat historické testovací importy. Po schválení přenést jen ověřené schéma a nezbytné anonymní číselníky. Vytvořit soukromé úložiště documents s ověřenými pravidly až po potvrzení vazeb. Ověřit zálohu i obnovu podle oddílu 2 předchozího reportu.
- Pro integrační zkoušku vytvořit výhradně syntetické identity přes podporované Auth bez doručování skutečným osobám. Vlastníci A/B, každý jeden zástupce, pátý účet bez vazby. ID uživatele a subjektu mají být odlišná. Každý vlastník má vlastní nemovitost, jednotku, účet, smlouvu, list a přílohu. Lokální vzor je v tests/izolace.pg.cjs a tests/fixtures/relations.cjs. Testovací náhrady auth.uid a auth.jwt ani pomocné role se do Supabase nepřenášejí.
- Kontrolovat pod uživatelským JWT přes klienta s veřejným klíčem. Vlastník vidí vlastní skupinu, zástupce pouze přidělený rozsah, cizí účet a anonym nic. Ověřit vložení, změnu rodiče, odebrání zastoupení, opakování se stávající relací a beze změny druhé skupiny. Otestovat nenulová oprávnění, shodné e-maily, archivované subjekty a omezení přímého RPC. Výsledek ze správní konzole s vyššími právy neprokazuje účinnost RLS.
- Při selhání zastavit připojování klientů, zaznamenat jen název kontroly a kód chyby. Nepřepínat na produkci jako náhradní řešení.

Podklady poskytovatele pro [založení projektu](https://supabase.com/docs/guides/getting-started/quickstarts/nextjs), [migrace](https://supabase.com/docs/guides/deployment/database-migrations) a [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security).
