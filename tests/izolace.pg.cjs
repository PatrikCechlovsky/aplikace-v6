// Syntetická data pouze pro instanci PostgreSQL v paměti.
const {test} = require('node:test')
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const {PGlite} = require('@electric-sql/pglite')
const uid = n => '10000000-0000-4000-8000-'+String(n).padStart(12,'0')

test('SEC-05 – 007, 099, 100, 114, 115 a 116 na dvou skupinách', async t => {
  const db = new PGlite()
  t.after(() => db.close())
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql as
      $$ select nullif(current_setting('test.uid',true),'')::uuid $$;
    create function auth.jwt() returns jsonb language sql as $$ select jsonb_build_object(
      'is_anonymous',current_setting('test.guest',true)='true','email','same@example.invalid') $$;
    create table subjects(id uuid primary key,auth_user_id uuid,email text,is_archived boolean default false);
    create table app_admins(user_id uuid primary key);
    create table subject_permissions(subject_id uuid references subjects,permission_code text);
    create table properties(id int primary key,landlord_id uuid references subjects);
    create table units(id int primary key,property_id int references properties);
    create table bank_accounts(id int primary key,subject_id uuid references subjects);
    alter table properties enable row level security;
    alter table units enable row level security;
    alter table bank_accounts enable row level security;
    grant usage on schema auth to authenticated;
    grant select on subjects,app_admins,subject_permissions to authenticated;
    grant select,update,insert,delete on properties,units,bank_accounts to authenticated;
  `)
  for (const name of ['007_create_subject_delegates','099_fix_bank_accounts_rls_delegates',
      '100_fix_properties_units_rls_delegates','114_restrict_subject_delegates','115_bank_accounts_scope','116_property_identity_scope']) {
    await db.exec(readFileSync('supabase/migrations/'+name+'.sql','utf8'))
  }
  await db.exec('grant select, delete on subject_delegates to authenticated')
  for (const n of [1,2,3,4]) {
    await db.query('insert into subjects(id,auth_user_id) values($1,$2)',[uid(n),uid(10+n)])
  }
  for (const n of [1,2]) {
    await db.query('insert into subject_delegates(subject_id,delegate_subject_id) values($1,$2)',[uid(n),uid(n+2)])
    await db.query('insert into properties values($1,$2)',[n,uid(n)])
    await db.query('insert into units values($1,$1)',[n])
    await db.query('insert into bank_accounts values($1,$2)',[n,uid(n)])
  }
  await db.exec(`
    insert into subject_permissions select id,'admin_full' from subjects;
    insert into subject_permissions select id,'read_full' from subjects;
    create policy test_extra on bank_accounts for all using(true) with check(true);
    grant select on bank_accounts to anon;
  `)
  const as = n => db.exec("reset role; set role authenticated; set test.uid='"+uid(n+10)+"'")
  const verify = async ids => {
    for (const table of ['properties','units','bank_accounts']) {
      const rows = (await db.query('select id from '+table+' order by id')).rows
      assert.deepEqual(rows.map(r=>r.id),ids,table)
      const other = ids[0]===1 ? 2 : 1
      for (const q of ['update '+table+' set id=id','delete from '+table]) {
        assert.equal((await db.query(q+' where id=$1',[other])).affectedRows,0,table)
      }
    }
  }
  for (const n of [1,2,3,4,5]) {
    await as(n)
    await verify(n===5 ? [] : [n%2 ? 1 : 2])
  }
  await t.test('SEC-11 shodný e-mail neopravňuje k bankovnímu účtu',async () => {
    await db.exec("reset role; update subjects set email='same@example.invalid'")
    await as(5)
    assert.equal((await db.query('select id from bank_accounts')).rows.length,0)
    await assert.rejects(db.query('insert into bank_accounts values(12,$1)',[uid(1)]),{code:'42501'})
    await db.exec('reset role; update subjects set email=null')
  })
  await t.test('SEC-12 shodný e-mail bez vazby, přesun a vložení cizí jednotky',async () => {
    await db.exec("reset role; update subjects set email='same@example.invalid'")
    await as(5)
    await verify([])
    await as(3)
    await verify([1])
    await assert.rejects(db.query('update properties set landlord_id=$1 where id=1',[uid(2)]),{code:'42501'})
    await assert.rejects(db.query('update units set property_id=2 where id=1'),{code:'42501'})
    await assert.rejects(db.query('insert into units values(20,2)'),{code:'42501'})
    await assert.rejects(db.query('insert into properties values(20,$1)',[uid(2)]),{code:'42501'})
    await db.exec('reset role; update subjects set email=null')
  })
  await t.test('SEC-11 vlastní a delegovaný zápis, zákaz změny na cizí subjekt',async () => {
    for (const actor of [1,3]) {
      await as(actor)
      await db.query('insert into bank_accounts values (10,$1)',[uid(1)])
      assert.equal((await db.query('update bank_accounts set id=11 where id=10')).affectedRows,1)
      await assert.rejects(db.query('update bank_accounts set subject_id=$1 where id=11',[uid(2)]),{code:'42501'})
      assert.equal((await db.query('delete from bank_accounts where id=11')).affectedRows,1)
      await assert.rejects(db.query('insert into bank_accounts values(12,$1)',[uid(2)]),{code:'42501'})
    }
  })
  await t.test('SEC-11 anonymní relace, archivovaný aktér i cíl',async () => {
    await as(1)
    await db.exec("set test.guest='true'")
    assert.equal((await db.query('select id from bank_accounts')).rows.length,0)
    await db.exec("set test.guest='false'; reset role; set role anon")
    assert.equal((await db.query('select id from bank_accounts')).rows.length,0)
    for (const n of [1,3]) {
      await db.exec('reset role')
      await db.query('update subjects set is_archived=true where id=$1',[uid(n)])
      await as(3)
      assert.equal((await db.query('select id from bank_accounts')).rows.length,0)
      await db.exec('reset role; update subjects set is_archived=false')
    }
  })
  await as(1)
  await db.query('delete from subject_delegates where subject_id=$1',[uid(1)])
  await as(3)
  await verify([])
  await assert.rejects(db.query('insert into bank_accounts values(20,$1)',[uid(1)]),{code:'42501'})
  await as(4)
  await verify([2])
})
