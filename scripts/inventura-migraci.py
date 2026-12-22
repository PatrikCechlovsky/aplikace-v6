"""Lokální inventura DDL. SQL se nikdy nespouští, zapisují se pouze názvy objektů."""
from pathlib import Path
import re
from collections import Counter

root = Path(__file__).resolve().parents[1]
files = sorted((root / 'supabase/migrations').glob('*.sql'))
versions = Counter(p.stem.split('_')[0] for p in files)
seen = set()
out = ['# Přehled závislostí lokálních migrací', '',
       'Statické rozpoznání CREATE TABLE / VIEW, REFERENCES a ALTER TABLE. Pořadí je lexikografické. Chybějící předchůdce může být podmíněný nebo součástí výchozího schématu. Dynamické SQL, nepřímé vazby a závislosti politik ověřit zvlášť. Přehled neurčuje pořadí spuštění.', '',
       '| Soubor | Vytváří | Cíle FK a ALTER | Dosud bez CREATE | Kontrola |',
       '|---|---|---|---|---|']
def fmt(names):
    return ', '.join(sorted(names)) or '–'
for p in files:
    text = re.sub(r'/\*.*?\*/|--[^\n]*', '', p.read_text(), flags=re.S).lower().replace('"','')
    target = r'(?:public\.)?([a-z_]\w*)\b(?!\.)'
    creates = set(re.findall(r'\bcreate\s+(?:or\s+replace\s+)?(?:table|view)\s+(?:if\s+not\s+exists\s+)?'+target,text))
    refs = set(re.findall(r'\b(?:references|alter\s+table(?:\s+if\s+exists)?)\s+'+target,text)) - {'on'}
    version = p.stem.split('_')[0]
    flags = []
    if versions[version] > 1: flags.append('kolize čísla')
    if not version.isdigit(): flags.append('nestandardní číslo')
    if re.search(r'\b(?:drop\s+(?:table|column)|truncate|delete\s+from)\b',text): flags.append('prověřit ztrátu dat')
    if re.search(r'\binsert\s+into\b',text): flags.append('zápisy')
    if re.search(r'\bcreate\s+policy\b',text): flags.append('politiky')
    out.append('| '+' | '.join([p.name,fmt(creates),fmt(refs),fmt(refs-seen-creates),fmt(flags)])+' |')
    seen.update(creates)
(root/'docs/etapa02/migrace.md').write_text('\n'.join(out)+'\n')
