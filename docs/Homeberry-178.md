# Homeberry 178 · Roční vyúčtování, vazby a export

## První spuštění

V Supabase SQL Editoru spusť celý soubor Homeberry-178-vyuctovani.sql. Očekávaný výsledek je true ve všech třech kontrolách. Skript odpovídá migraci 145 a přidává kontrolní dotaz. Nevytváří předpisy ani úhrady. Obnov stránku aplikace.

## Kontrola roku 2026

1. V Platby → Vyúčtování vyber rok 2026, případně nemovitost. Vyber nájemníka a otevři oko. Řádky se slučují podle roku předpisu, pronajímatele, jednotky a nájemníka. Změna smlouvy se stejným nájemníkem rok nerozdělí. V přehledu jsou pouze skupiny s alespoň jedním nearchivovaným předpisem.
2. V Předpisech porovnej měsíce a částky se smlouvami a EL. Součty zahrnují platné schválené předpisy. Úhrady ukazují jednotlivé příjmy včetně data, způsobu a poznámky. Prosincová úhrada na leden patří k lednovému předpisu. Zálohy ve sloupcích služeb odpovídají EL. Částečná úhrada se mezi služby automaticky nerozděluje.
3. Ve Službách otevři řádek a zkontroluj volbu Vyúčtovat službu. Paušály se vynechávají. U smluv HNE se u nových podkladů předvybírá voda a elektřina podle názvu. Původní uložený výběr zůstává. Zkontroluj názvy a jednotky. Zadej spotřebu a cenu, případně počáteční a konečný stav a cenu. U bytů vyber Částka SVJ a opiš skutečný náklad za dané období a nájemníka. Nikdy nezadávej celý roční účet dvakrát při změně nájemníka. Disketa ukládá změny.
4. Výpočet odděluje saldo měsíčních předpisů po bonusech od rozdílu záloh a skutečných nákladů. Kladná částka je ve prospěch nájemníka. Nevyplněná cena a nula mají rozdílný význam. Zkontroluj chybějící měsíce a položky. Schválení zamkne náklady bez možnosti běžné editace.
5. Dokument a historie otevře po schválení náhled, vystavení a ruční odeslání. Přílohy zobrazují dokumenty vybrané smlouvy. Uchovej původní PDF. Vyúčtování uvádí stav před vypořádáním rozdílu služeb.
6. Záložka Výpočet dovolí založit jednu platbu pouze za rozdíl služeb. Původní saldo zůstává na předpisech. Platbu najdeš ve Všech platbách podle měsíce splatnosti. Po skutečném vypořádání zadej datum a způsob celé úhrady. Dílčí úhrady tohoto rozdílu a vzájemné zápočty nejsou podporovány.

## Další ovládání

- Smlouvy → vybrat řádek nebo otevřít detail pro čtení → Vazby. Přehled se vztahuje k jednotce. Zobrazit historii platí pro příslušnou záložku. Platby uvnitř detailu smlouvy zůstávají omezené na danou smlouvu.
- Export tabulky vedle vyhledávání ve společných seznamech nabídne Excel, CSV nebo tisk do PDF. Zahrnuje načtené řádky po filtraci nebo jediný výběr. Všechny sloupce znamenají dostupné sloupce seznamu. Export nenahrazuje databázovou zálohu.
- V historii otevři uložený předpis. Sdílet předá PDF a text systémové nabídce telefonu, případně stáhne soubor. Příjemce zkontroluj v cílové aplikaci. Některé aplikace převezmou jen soubor. Tisk textu e-mailu → Uložit jako PDF vytvoří samostatný dopis. U potvrzení najdeš tisk textu v historii konkrétního e-mailu. SMS otevře textový koncept bez přílohy a bez veřejného odkazu. Externí sdílení se nevykazuje jako doručená pošta.

## Zbývající ověření

Po instalaci zkontrolovat rozsah oprávnění na reálném účtu, prvního nájemníka s měřením a první vyúčtování SVJ. Osobně vyzkoušet sdílení na cílovém telefonu. Před schválením ověřit, že nechybí celé smlouvy bez předpisů nebo podklady z archivovaných smluv.
