// Spustit s testovacím @electric-sql/pglite 0.3.14 dostupným přes NODE_PATH.
// Pouze PostgreSQL v paměti. Testovací tabulka subjects záměrně umožní číst všechny řádky.
const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { PGlite } = require('@electric-sql/pglite')
const key = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
const [a,b,x,y] = [1,2,3,4].map(key)

test('SEC-03 v PostgreSQL', async t => {
  const db = new PGlite()
  t.after(() => db.close())
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql as
      $$ select current_setting('test.uid')::uuid $$;
    create function auth.jwt() returns jsonb language sql as
      $$ select jsonb_build_object('is_anonymous', current_setting('test.anonymous',true) = 'true') $$;
    create table subjects(id uuid primary key, auth_user_id uuid, is_user boolean,
      is_archived boolean default false, ic text, email text);
    create table subject_permissions(subject_id uuid, permission_code text);
    create table permission_types(code text, active boolean);
    insert into auth.users values ('${a}'), ('${b}');
    insert into subjects(id,auth_user_id,is_user) values ('${a}','${a}',true), ('${b}','${b}',true);
    insert into subjects(id,ic,email) values
      ('${x}','00000001','A@example.invalid'), ('${y}','00000002','B@example.invalid');
    insert into subject_permissions values ('${a}','manage_full'), ('${b}','admin_full');
    insert into permission_types values ('manage_full',true), ('admin_full',true);
    grant usage on schema auth to authenticated;
    grant select on subjects,subject_permissions,permission_types to authenticated;
  `)
  await db.exec(readFileSync('supabase/migrations/113_subject_duplicate_access.sql','utf8'))
  const check = async (actor, ic, email = null, exclude = null) => {
    await db.exec(`reset role; set role authenticated; set test.uid = '${actor}'`)
    const r = await db.query('select public.check_subject_duplicates($1,$2,$3) as matched', [ic,email,exclude])
    return r.rows[0].matched
  }
  const admin = sql => db.exec('reset role; ' + sql)
  await t.test('bez přiděleného rozsahu odmítne i správce', async () => {
    assert.equal(await check(b,'00000001'),null)
  })
  await admin(`insert into subject_duplicate_access values ('${a}','${x}',null), ('${b}','${y}',null)`)
  await t.test('vlastní shoda, cizí shoda a neexistující údaj', async () => {
    assert.equal(await check(a,'00000001'),true)
    assert.equal(await check(a,null,'a@example.invalid'),true)
    assert.equal(await check(a,'00000002','b@example.invalid'),false)
    assert.equal(await check(a,'00000003'),false)
    assert.equal(await check(b,'00000001'),false)
    assert.equal(await check(b,'00000002'),true)
  })
  await t.test('vyloučení při editaci ani cizí ID nerozšiřuje rozsah', async () => {
    assert.equal(await check(a,'00000001',null,x),false)
    assert.equal(await check(a,'00000001',null,y),true)
    assert.equal(await check(a,'00000002',null,x),false)
  })
  await t.test('uživatel nevidí cizí povolení a nemůže si je přidělit', async () => {
    assert.equal((await db.query('select count(*)::int as n from subject_duplicate_access')).rows[0].n,1)
    await assert.rejects(db.exec(`insert into subject_duplicate_access values ('${a}','${y}',null)`), { code: '42501' })
    await db.exec('reset role; set role anon')
    await assert.rejects(db.query('select public.check_subject_duplicates(null,null,null)'), { code: '42501' })
  })
  await t.test('udělení, vypršení a odebrání přístupu', async () => {
    await admin(`insert into subject_duplicate_access values ('${a}','${y}',null)`)
    assert.equal(await check(a,'00000002'),true)
    await admin(`update subject_duplicate_access set expires_at=now() where user_id='${a}' and subject_id='${y}'`)
    assert.equal(await check(a,'00000002'),false)
    await admin(`delete from subject_duplicate_access where user_id='${a}' and subject_id='${y}'`)
    assert.equal(await check(a,'00000002'),false)
  })
  await t.test('přímé RPC odmítne neplatný formát i při platné shodě druhého pole', async () => {
    assert.equal(await check(a,'123','a@example.invalid'),null)
    assert.equal(await check(a,'00000001','chyba'),null)
    assert.equal(await check(a,null,null),null)
  })
  await t.test('RLS cílové tabulky má přednost i před schválenou vazbou', async () => {
    await admin(`alter table subjects enable row level security;
      create policy simulated on subjects for select to authenticated using (id <> '${x}');`)
    assert.equal(await check(a,'00000001'),false)
    assert.equal(await check(b,'00000002'),true)
  })
  await t.test('neaktivní oprávnění, archivovaný uživatel a anonymní relace', async () => {
    await admin("update permission_types set active=false")
    assert.equal(await check(a,'00000001'),null)
    await admin(`update permission_types set active=true; update subjects set is_archived=true where id='${a}'`)
    assert.equal(await check(a,'00000001'),null)
    await admin('update subjects set is_archived=false; set test.anonymous = true')
    assert.equal(await check(a,'00000001'),null)
  })
})
