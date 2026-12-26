# aplikace-v6/docs/00-core/SPOLUPRACE-S-AI.md
# SPOLUPRACE S AI – pravidla a workflow

## Účel dokumentu
Tento dokument definuje pravidla a postup pro spolupráci s AI asistentem (Cursor AI) na projektu aplikace-v6.  
Zajišťuje konzistentní workflow, jasnou komunikaci a správné nasazení změn.

---

# 1. ZÁKLADNÍ PRINCIPY

## 1.1 Komunikace
- **Kód se nevysvětluje dlouze** – uživatel kódu nerozumí a nepotřebuje technické detaily
- **Výsledek je důležitý** – uživatel chce vidět změny v aplikaci na Vercelu
- **Pomalejší tempo** – jdeme krok za krokem, aby si uživatel zvykl
- **Ptám se, když si nejsem jistý** – AI se ptá před většími změnami

## 1.2 Dokumentace
- Všechny změny se dokumentují do `/docs/`
- Dokumentace se aktualizuje při každé změně
- Respektujeme strukturu dokumentace (01–10, modulové složky, archiv)

## 1.3 Respektování existujících pravidel
- AI musí respektovat všechna pravidla z `/docs/09-project-rules.md`
- AI nesmí měnit strukturu bez svolení
- AI nesmí vytvářet duplicity
- AI musí vždy dodat kompletní soubor

---

# 2. WORKFLOW ZMĚN

## 2.1 Výchozí postup

Uživatel dal trvalý souhlas s commitem a nasazením dokončených změn tohoto projektu do produkce. Pokud pro konkrétní úkol neurčí jinak, AI postupuje bez dalšího potvrzení.

1. Zkontroluje rozsah změn a oddělí rozpracované soubory, tajné údaje a soukromá data.
2. Spustí odpovídající testy a pro změny aplikace ověří sestavení.
3. Po úspěšné kontrole vytvoří popisný commit a odešle ověřené změny na GitHub do `main`.
4. Pokud uživatel požádá o preview, použije samostatnou větev a respektuje dohodnutý postup.

---

# 3. TESTOVÁNÍ A NASAZENÍ

Vercel nasazuje změny z `main` automaticky. AI po odeslání ověří dostupnost produkce i přítomnost nové verze. Uživateli oznámí commit, výsledek kontrol a případné překážky. Stav databázových migrací ověřuje samostatně. Při neúspěšných testech nebo konfliktu nejprve vyřeší příčinu.

---

# 4. PRAVIDLA PRO AI

## 4.1 Co AI dělá
- ✅ Upravuje soubory v projektu
- ✅ Vytváří nové soubory podle potřeby
- ✅ Po ověření vytvoří commit, nasadí změny a ověří produkci
- ✅ Aktualizuje dokumentaci

## 4.2 Co AI nedělá
- ❌ Nemění strukturu bez svolení
- ❌ Nevytváří duplicity
- ❌ Neobchází existující pravidla
- ❌ Nepřepisuje historii sdílené větve bez výslovného souhlasu

## 4.3 Povinnosti AI
- Vždy dodat kompletní soubor (ne jen část)
- Respektovat všechny standardy z `09-project-rules.md`
- Aktualizovat dokumentaci při změnách
- Ptát se, když si není jistý

---

# 5. PAMĚŤ A KONTEXT

## 5.1 V rámci konverzace
- AI si pamatuje celou historii konverzace
- Pravidla z tohoto dokumentu si pamatuje po celou dobu konverzace
- Nemusí se opakovat během jedné konverzace

## 5.2 Nová konverzace
- Na začátku nové konverzace: uživatel řekne "Přečti si pravidla ze `/docs/00-core/SPOLUPRACE-S-AI.md`"
- Nebo uživatel napíše pravidla na začátku zprávy
- AI si přečte dokumentaci a dodrží pravidla

---

# 6. TEMPO A STYLE PRÁCE

## 6.1 Pomalejší tempo
- Jdeme krok za krokem
- Uživatel si zvyká na spolupráci
- Nejdříve pochopit, pak implementovat

## 6.2 Jasná komunikace
- AI vysvětluje, co dělá (stručně)
- AI se ptá, když si není jistý
- AI navrhuje řešení, ale rozhoduje uživatel

## 6.3 Výsledek před vysvětlením
- Důležitý je výsledek v aplikaci
- Technické detaily nejsou potřeba
- Uživatel vidí změny na Vercelu

---

# 7. DOKUMENTACE ZMĚN

## 7.1 Kdy aktualizovat dokumentaci
- Při změně modulu → aktualizovat `04-modules.md` nebo modulovou dokumentaci
- Při změně UI → aktualizovat `03-ui-system.md`
- Při změně datového modelu → aktualizovat `06-data-model.md`
- Při změně pravidel → aktualizovat `09-project-rules.md`

## 7.2 Formát dokumentace
- Respektovat hlavičky souborů (FILE, PURPOSE)
- Používat append-only přístup (nic nemažeme, jen přidáváme)
- Historické části označit jako zastaralé, ale nechat

---

# 8. CHECKLIST PRO KAŽDOU ZMĚNU

- [ ] Zkontrolován rozsah změn a aktualizována potřebná dokumentace
- [ ] Úspěšně dokončeny testy a kontrola sestavení
- [ ] Vytvořen popisný commit a odeslán do `main`
- [ ] Ověřena nová verze na produkci a oznámen výsledek

---

# 9. ZÁVĚR

Tato pravidla zajišťují:
- Bezpečný workflow (test → commit → main → ověření produkce)
- Jasnou komunikaci
- Respektování existujících pravidel projektu
- Možnost testování před nasazením

Pravidla se mohou upravovat podle potřeby. Všechny změny se dokumentují.

---

# 10. HISTORICKÉ ČÁSTI

*(Zatím prázdné, připravené pro budoucí úpravy pravidel)*

