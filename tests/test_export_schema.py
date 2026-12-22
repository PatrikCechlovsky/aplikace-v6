"""Pouze syntetické SQL, bez síťových požadavků a bez skutečných hesel."""
import importlib.util
import io
import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from contextlib import redirect_stdout
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('schema', Path(__file__).resolve().parents[1]/'scripts/export-schema.py')
schema = importlib.util.module_from_spec(spec)
spec.loader.exec_module(schema)
REF = 'a'*20
URL = 'https://'+REF+'.supabase.co'
SQL = ('--\n-- PostgreSQL database dump\n--\n\\restrict abc123\n'
       + ''.join('CREATE TABLE "public"."'+name+'" ("id" integer);\n' for name in sorted(schema.CORE))
       + 'ALTER TABLE "public"."subjects" ENABLE ROW LEVEL SECURITY;\n'
         'CREATE POLICY "p" ON "public"."subjects" USING (false);\n'
         '--\n-- PostgreSQL database dump complete\n--\n\n\\unrestrict abc123\n')

class ExportTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        (self.root/'.env.local').write_text('NEXT_PUBLIC_SUPABASE_URL='+URL+'\n')
        self.dev = self.root/'.env.development.local'

    def test_ref(self):
        self.assertEqual(schema.target(self.root,REF),'db.'+REF+'.supabase.co')
        for wrong in ['b'*20,URL,REF+':5432',REF+'@other.invalid','']:
            with self.assertRaises(schema.Stop):
                schema.target(self.root,wrong)

    def test_collision(self):
        for config in ['NEXT_PUBLIC_SUPABASE_URL='+URL,'SUPABASE_DEVELOPMENT_ORIGIN='+URL,
                       'SUPABASE_PRODUCTION_ORIGIN=https://other.invalid']:
            self.dev.write_text(config)
            with self.assertRaises(schema.Stop):
                schema.target(self.root,REF)

    def test_preflight_offline(self):
        ca = self.root/'prod-ca.crt'
        ca.write_text('BEGIN CERTIFICATE')
        with patch.object(schema,'validate_ca'),patch.object(schema,'CA',ca), patch.object(schema,'OUT',self.root), patch.object(
            schema,'tools',return_value='/fake'),patch.object(schema,'dump') as run,patch('sys.argv',['test']),redirect_stdout(io.StringIO()):
            schema.main()
            run.assert_not_called()

    def test_bad_ca(self):
        for value in ('BEGIN CERTIFICATE','PRIVATE KEY'):
            ca = self.root/'cert'
            ca.write_text(value)
            with self.assertRaises(schema.Stop):
                schema.validate_ca(ca)

    def test_client(self):
        with patch('subprocess.run') as run:
            schema.dump('/fake',schema.target(self.root,REF),self.root,self.root/'cert')
            cmd = run.call_args.args[0]
            options = run.call_args.kwargs
            self.assertIn('--schema-only',cmd)
            self.assertIn('--password',cmd)
            self.assertNotIn('--data-only',cmd)
            self.assertNotIn('--clean',cmd)
            self.assertEqual(options['env']['PGSSLMODE'],'verify-full')
            self.assertIn('default_transaction_read_only=on',options['env']['PGOPTIONS'])
            self.assertNotIn('PGPASSWORD',options['env'])
            self.assertNotIn('PGSERVICE',options['env'])
            self.assertTrue(options['capture_output'])

    def test_clean(self):
        with redirect_stdout(io.StringIO()):
            schema.save(subprocess.CompletedProcess([],0,SQL.encode(),b''),self.root)
        self.assertEqual((self.root/'schema.k-revizi.sql').read_text(),SQL)
        self.assertEqual(json.loads((self.root/'kontrola.json').read_text())['stav'],'ČEKÁ NA RUČNÍ REVIZI')

    def test_forbidden(self):
        for line in ['COPY x FROM stdin;', 'INSERT INTO x VALUES (1);','SELECT pg_catalog.setval(1);',
                     'CREATE USER MAPPING FOR x SERVER y;', 'SELECT 1;\n\\! other',
                     "DEFAULT 'test@example.invalid'", "DEFAULT 'https://test.invalid'",
                     "DEFAULT 'sb_secret_synthetic'", "DEFAULT 'sb_publishable_synthetic'",
                     "DEFAULT '00000000-0000-4000-8000-000000000001'", "password = 'synthetic'",
                     "DEFAULT '-----BEGIN PRIVATE KEY-----'"]:
            with self.subTest(category=line.split()[0]):
                result=schema.inspect(SQL.replace('ALTER TABLE',line+'\nALTER TABLE'))
                self.assertEqual(result['stav'],'BLOKOVÁNO')
                self.assertNotIn('synthetic',json.dumps(result))

    def test_routine(self):
        body = '    AS $function$\nBEGIN\n  INSERT INTO x VALUES (NEW.id);\nEND;\n$function$;\n'
        sample = SQL.replace('ALTER TABLE',body+'ALTER TABLE')
        self.assertEqual(schema.inspect(sample)['DML v rutinách k ruční kontrole'],1)
        self.assertEqual(schema.inspect(sample)['stav'],'ČEKÁ NA RUČNÍ REVIZI')
        self.assertEqual(schema.inspect(sample.replace('NEW.id',"'sb_secret_synthetic'"))['stav'],'BLOKOVÁNO')

    def test_partial(self):
        for partial in [SQL[:-15],SQL.replace('subjects','absent'),SQL.replace('CREATE POLICY','--'),SQL.replace('unrestrict abc','unrestrict def')]:
            self.assertEqual(schema.inspect(partial)['stav'],'BLOKOVÁNO')

    def test_quarantine(self):
        for rc,stdout,stderr in [(1,SQL,b''),(0,SQL,b'synthetic'),(0,SQL.replace('ALTER TABLE','COPY x FROM stdin;\nALTER TABLE'),b'')]:
            with tempfile.TemporaryDirectory() as folder:
                with self.assertRaises(schema.Stop):
                    schema.save(subprocess.CompletedProcess([],rc,stdout.encode(),stderr),Path(folder))
                self.assertFalse(list(Path(folder).glob('*.sql')))
                self.assertNotIn('synthetic',''.join(p.read_text() for p in Path(folder).glob('*')))

if __name__ == '__main__':
    unittest.main()
