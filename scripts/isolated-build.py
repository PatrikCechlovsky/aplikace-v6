"""Izolované sestavení z kopie kódu. Nepřenáší .env, data ani přihlašovací údaje."""
import os
import sys
import json
from pathlib import Path
import shutil
import subprocess
import tempfile

root = Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory(prefix="pronajimatel-build-") as directory:
    work = Path(directory)
    for folder in ("app", "public"):
        shutil.copytree(root / folder, work / folder)
    (work / "scripts").mkdir()
    for name in ("package.json", "next.config.mjs", "tsconfig.json", "next-env.d.ts",
                 "scripts/environment-guard.mjs"):
        shutil.copyfile(root / name, work / name)
    shutil.copytree(root / "node_modules", work / "node_modules", symlinks=True)
    env = dict(PATH=os.environ["PATH"], HOME=directory, NEXT_TELEMETRY_DISABLED="1",
               NEXT_PUBLIC_SUPABASE_URL="https://test.invalid", SUPABASE_DEVELOPMENT_ORIGIN="https://test.invalid",
               SUPABASE_PRODUCTION_ORIGIN="https://production.invalid",
               NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY="sb_publishable_synthetic", GOOGLE_PLACES_API_KEY="synthetic-places-test-987654",
               SUPABASE_SERVICE_ROLE_KEY="synthetic-role-test-987654", VISIDOO_API_KEY="synthetic-visidoo-test-987654")
    major = int(json.loads((work / "node_modules/next/package.json").read_text())["version"].split(".")[0])
    for args in (["node_modules/typescript/bin/tsc", "--noEmit", "--incremental", "false"],
                 ["node_modules/next/dist/bin/next", "build"] + (["--webpack"] if major >= 16 else [])):
        result = subprocess.run(["node", *args], cwd=work, env=env, capture_output=True)
        print(args[0], result.returncode, flush=True)
        if result.returncode:
            raise SystemExit("Kontrola selhala. Diagnostiku prověřte lokálně bez publikace logů.")
    # Only the temporary copy loses the source font. The deployed route must be self-contained.
    (work / "node_modules/dejavu-fonts-ttf/ttf/DejaVuSans.ttf").unlink()
    shutil.copyfile(root / "tests/quality/receipt-build.cjs", work / "receipt-build.cjs")
    subprocess.run(["node", "receipt-build.cjs"], cwd=work, env=env, check=True)
    chunks = list((work / ".next/static").rglob("*.js"))
    if not chunks or any(b"test-987654" in f.read_bytes() for f in chunks):
        raise SystemExit("Chyba kontroly klientského sestavení.")
    print("Zkontrolované soubory klientského JS bez serverových značek:", len(chunks))

    if "--e2e" in sys.argv:
        quality = root / "tests/quality"
        env["ISOLATED_NEXT_DIR"] = str(work)
        if os.environ.get("PLAYWRIGHT_BROWSERS_PATH"):
            env["PLAYWRIGHT_BROWSERS_PATH"] = os.environ["PLAYWRIGHT_BROWSERS_PATH"]
        subprocess.run(["node", "node_modules/@playwright/test/cli.js", "test",
                        "--config", "playwright.config.cjs"], cwd=quality, env=env, check=True)
