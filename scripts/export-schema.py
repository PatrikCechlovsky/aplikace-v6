#!/usr/bin/env python3
"""Pouze příprava, dokud vlastník výslovně nezvolí --export."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import ssl
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
OUT = Path.home() / ".pronajimatel-v6-schema"
CA = OUT / "prod-ca.crt"
# Bez výběru schématu. Zahrnout i vlastní politiky a triggery ve spravovaných schématech.
FLAGS = ["--schema-only", "--format=plain", "--no-owner", "--no-tablespaces",
         "--no-comments", "--no-security-labels", "--no-publications",
         "--no-subscriptions", "--password", "--lock-wait-timeout=5s",
         "--encoding=UTF8", "--quote-all-identifiers"]
CORE = {"subjects","properties","units","contracts","subject_delegates",
        "subject_permissions","contract_evidence_sheets","bank_accounts"}
CHECKS = {
    "datový příkaz": r'^\s*(?:copy\s|insert\s+into\b|update\s+[^\s]+\s+set\b|delete\s+from\b|merge\s+into\b|truncate\b|select\s+(?:pg_catalog\.)?(?:setval|lo_create|lo_put)\b|\\\.)',
    "přenos nebo externí objekt": r'\b(?:create\s+(?:server|user mapping|foreign table|subscription|publication)|alter\s+subscription|dblink(?:_connect)?\s*\(|http_(?:post|get)\s*\()',
    "aktivní příkaz klienta": r'^\s*\\(?!(?:un)?restrict\s+[A-Za-z0-9]+\s*$)',
    "tajný údaj": r'''(?:sb_(?:secret|publishable)_|AIza[\w-]{25,}|eyJ[\w-]{6,}\.[\w-]+\.|-----BEGIN [^-]*PRIVATE KEY|(?:password|passwd|secret|token|api[_-]?key|authorization|apikey|access[_-]?key|credential)\b["']?\s*(?::=|=>|=|:|,|\s)\s*['"]?[^\s,;)]{5,}|bearer\s+\S+|(?:gh[pousr]_|github_pat_|AKIA)[a-z0-9_]{12,}|SCRAM-SHA-256\$|\bmd5[a-f0-9]{32}\b)''',
    "síťová adresa nebo kontakt": r'(?:https?|postgres(?:ql)?|redis|smtp)://|[\w.+%-]+@[\w.-]+\.[a-z]{2,}|\+\d[\d ()-]{7,}\d|\b[a-z0-9]{20}\.supabase\.co',
    "identifikátor nebo osobní údaj": r"\b[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\b|\b\d{6}/\d{3,4}\b|\b\d{2,10}/\d{4}\b|\bCZ\d{22}\b|['\"]\d{4}-\d{2}-\d{2}['\"]",
    "dlouhá hodnota": r"""['"][a-z0-9_+/=.-]{40,}['"]""",
}

class Stop(Exception):
    pass

def origin(path, field):
    if not path.exists():
        return None
    if path.is_symlink() or not path.is_file():
        raise Stop("Neplatný lokální konfigurační soubor.")
    with path.open() as f:
        values = [line.partition('=')[2].strip() for line in f
                  if re.match(r'^\s*(?:export\s+)?'+field+r'\s*=',line)]
    if not values or values == ['']:
        return None
    if len(values) != 1:
        raise Stop("Nejednoznačná konfigurace cíle.")
    value = values[0]
    if value[:1] in ("'", '"') and value[-1:] == value[:1]:
        value = value[1:-1]
    return value

def target(root, ref):
    if not re.fullmatch('[a-z0-9]{20}',ref):
        raise Stop("Zadejte pouze Reference ID projektu, bez adresy či hesla.")
    url = 'https://' + ref + '.supabase.co'
    dev = root / '.env.development.local'
    configured = origin(root / '.env.local','NEXT_PUBLIC_SUPABASE_URL')
    if not configured or configured.rstrip('/') != url:
        raise Stop("Zastaveno. ID nesouhlasí s původním produkčním originem.")
    pin = origin(dev,'SUPABASE_PRODUCTION_ORIGIN')
    if pin and pin.rstrip('/') != url:
        raise Stop("Zastaveno. Neshoda kontrolního originu produkce.")
    for field in ('SUPABASE_DEVELOPMENT_ORIGIN','NEXT_PUBLIC_SUPABASE_URL','SUPABASE_PREVIEW_ORIGIN'):
        if (origin(dev,field) or '').rstrip('/') == url:
            raise Stop("Zastaveno. Cíl je označený jako DEV nebo Preview.")
    return 'db.' + ref + '.supabase.co'

def inspect(sql):
    # Výstup neobsahuje názvy uživatelských objektů ani úryvky zdrojů.
    # Těla běžných rutin pg_dump mohou obsahovat DML jako zdrojový kód.
    # Pouze pro rozlišení DML. Citlivé hodnoty se hledají v celém SQL včetně rutin.
    bodies = list(re.finditer(r'(?ms)^[ \t]+AS (\$[A-Za-z_0-9]*\$).*?\1;[ \t]*$',sql))
    hits = {}
    routine_dml = 0
    for label,rx in CHECKS.items():
        lines = []
        for m in re.finditer(rx,sql,re.I|re.M):
            if (label == 'datový příkaz' and
                re.match(r'(?:insert|update|delete)\b',m.group().lstrip(),re.I) and
                any(b.start()<m.start()<b.end() for b in bodies)):
                routine_dml += 1
                continue
            line = sql.count('\n',0,m.start()+len(m.group())-len(m.group().lstrip()))+1
            if line not in lines:
                lines.append(line)
            if len(lines)>=20:
                break
        if lines:
            hits[label] = lines
    if '\x00' in sql or not sql.startswith('--\n-- PostgreSQL database dump') or not re.search(
            r'(?m)^-- PostgreSQL database dump complete\s*\n--\s*(?:\\unrestrict [A-Za-z0-9]+\s*)?\Z',sql):
        hits["formát nebo konec exportu"] = []
    opened = re.findall(r'(?m)^\\restrict (\S+)',sql)
    closed = re.findall(r'(?m)^\\unrestrict (\S+)',sql)
    if opened != closed or len(opened)>1:
        hits["neúplné omezení psql"] = []
    tables = set(re.findall(r'(?im)^CREATE TABLE (?:ONLY )?"public"\."([^"]+)"',sql))
    missing = sorted(CORE-tables)
    counts = {name:len(re.findall(r'(?im)^CREATE (?:OR REPLACE )?'+name+r'\s',sql))
              for name in ('TABLE','VIEW','FUNCTION','POLICY','TRIGGER','INDEX','EXTENSION')}
    if not counts['POLICY'] or not re.search(r'(?im)^ALTER TABLE .*ENABLE ROW LEVEL SECURITY;',sql):
        hits["chybí politiky nebo RLS"] = []
    return {"stav":"BLOKOVÁNO" if hits or missing else "ČEKÁ NA RUČNÍ REVIZI",
            "nálezy podle řádků":hits,"chybějící základní tabulky":missing,
            "DML v rutinách k ruční kontrole":routine_dml, "počty příkazů":counts,"sha256":hashlib.sha256(sql.encode()).hexdigest()}

def tools():
    for binary in ['/opt/homebrew/opt/libpq/bin/pg_dump','/usr/local/opt/libpq/bin/pg_dump',
                   '/Applications/Postgres.app/Contents/Versions/latest/bin/pg_dump',shutil.which('pg_dump')]:
        if binary and Path(binary).is_absolute() and os.access(binary,os.X_OK):
            version = subprocess.check_output([binary,'--version'],env={'LC_ALL':'C'},
                                              stderr=subprocess.DEVNULL,timeout=5)
            if re.search(rb'PostgreSQL\) (?:1[6-9]|[2-9]\d)\.',version):
                return binary
    raise Stop("Chybí aktuální pg_dump (16+). Na Macu použijte brew install libpq.")

def dump(binary,host,folder,ca):
    # Klient dostane jen povolené proměnné. Heslo zůstává mimo argumenty, soubory i prostředí.
    env = {'LC_ALL':'C','HOME':str(folder),'PGPASSFILE':str(folder/'no-passfile'),
           'PGSSLMODE':'verify-full','PGSSLROOTCERT':str(ca),'PGGSSENCMODE':'disable',
           'PGCONNECT_TIMEOUT':'10','PGOPTIONS':'-c default_transaction_read_only=on -c statement_timeout=60000'}
    return subprocess.run([binary,*FLAGS,'--host',host,'--port','5432','--username','postgres',
                           '--dbname','postgres'],env=env,stdin=subprocess.DEVNULL,
                          capture_output=True,timeout=180)

def save(result,folder):
    if result.returncode:
        raise Stop("pg_dump selhal. Zkontrolujte heslo, certifikát, IPv6 a verzi klienta. Neúplný výstup nebyl uložen.")
    sql = result.stdout.decode('utf-8')
    report = inspect(sql)
    if result.stderr.strip():
        report["stav"] = "BLOKOVÁNO"
        report["nálezy podle řádků"]["diagnostika pg_dump"] = []
    with (folder/'kontrola.json').open('x') as out:
        json.dump(report,out,ensure_ascii=False,indent=2)
    if report["stav"] == "BLOKOVÁNO":
        raise Stop("Export neprošel kontrolou. SQL nebylo uloženo. Viz kontrola.json.")
    with (folder/'schema.k-revizi.sql').open('xb') as out:
        out.write(result.stdout)
    print("Statická kontrola prošla. Před použitím je nutná ruční revize a izolovaná zkouška.")

def validate_ca(path):
    try:
        pem = path.read_bytes()
        if b'PRIVATE KEY' in pem:
            raise Stop("Použijte pouze veřejný certifikát CA bez soukromého klíče.")
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
        ctx.load_verify_locations(cafile=str(path))
        if not ctx.cert_store_stats()['x509_ca']:
            raise Stop("Soubor neobsahuje certifikát autority CA.")
    except ssl.SSLError:
        raise Stop("Neplatný veřejný CA certifikát.")

def main():
    parser = argparse.ArgumentParser(description='Bez --export probíhá pouze lokální příprava.')
    parser.add_argument('--export',action='store_true',help='Výslovně povolit čtení schématu aplikace-v6')
    args = parser.parse_args()
    os.umask(0o077)
    if OUT.is_symlink() or ROOT in OUT.resolve().parents or OUT.resolve()==ROOT:
        raise Stop("Neplatný adresář pro export.")
    OUT.mkdir(mode=0o700,exist_ok=True)
    if not OUT.is_dir() or OUT.stat().st_uid != os.getuid() or OUT.stat().st_mode & 0o077:
        raise Stop("Složka exportu musí být soukromá a vlastněná aktuálním uživatelem.")
    binary = tools()
    if (not CA.is_file() or CA.is_symlink() or CA.stat().st_uid != os.getuid()
            or CA.stat().st_mode & 0o022 or b'BEGIN CERTIFICATE' not in CA.read_bytes()):
        raise Stop("Uložte veřejný Supabase CA certifikát jako ~/.pronajimatel-v6-schema/prod-ca.crt")
    validate_ca(CA)
    if not args.export:
        print("Lokální nástroje a soubor CA připraveny. Bez připojení.")
        return
    if not sys.stdin.isatty() or not sys.stderr.isatty():
        raise Stop("Export vyžaduje interaktivní terminál.")
    ref = input("Reference ID z Dashboardu projektu aplikace-v6 (nikdy heslo ani URL): ").strip()
    host = target(ROOT,ref)
    if input("Pro čtení schématu potvrďte přesný název projektu: ").strip() != 'aplikace-v6':
        raise Stop("Projekt nebyl potvrzen.")
    folder = Path(tempfile.mkdtemp(prefix='revize-',dir=OUT))
    print("Soukromá složka pod ~/.pronajimatel-v6-schema/",folder.name,sep='',flush=True)
    print("Heslo zadejte pouze do skryté výzvy Password programu pg_dump.",flush=True)
    save(dump(binary,host,folder,CA),folder)

if __name__ == '__main__':
    try:
        main()
    except Stop as exc:
        sys.exit(str(exc))
    except (OSError,ValueError,EOFError,KeyboardInterrupt,subprocess.SubprocessError):
        sys.exit("Kontrola nebo export přerušen. Z bezpečnostních důvodů se diagnostika nevypisuje.")
