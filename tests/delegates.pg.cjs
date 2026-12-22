// Izolovaný PostgreSQL se syntetickými účty. Nikdy nepoužívá síťové připojení.
const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { PGlite } = require('@electric-sql/pglite')

const key = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
const [owner, other, delegate, admin] = [1, 2, 3, 4].map(key)

test('SEC-05 – zastupování dvou nezávislých vlastníků', async t => {
  const db = new PGlite()
  t.after(() => db.close())
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql as
      $$ select nullif(current_setting('test.uid',true),'')::uuid $$;
    create function auth.jwt() returns jsonb language sql as
      $$ select jsonb_build_object('is_anonymous', current_setting('test.anonymous',true) = 'true') $$;
    create table subjects(id uuid primary key, auth_user_id uuid, is_archived boolean default false);
    create table app_admins(user_id uuid primary key);
    insert into subjects(id,auth_user_id) values ('${owner}','${owner}'), ('${other}','${other}'), ('${delegate}','${delegate}');
    insert into app_admins values ('${admin}');
    grant usage on schema auth to authenticated,anon;
    grant select on subjects, app_admins to authenticated;
  `)
  const migration = name => db.exec(readFileSync('supabase/migrations/' + name + '.sql','utf8'))
  await migration('007_create_subject_delegates')
  await db.exec('grant select,insert,update,delete on subject_delegates to authenticated,anon')
  await migration('114_restrict_subject_delegates')
  const as = id => db.exec(`reset role; set role authenticated; set test.uid = '${id}'`)
  const insert = (a,b) => db.query('insert into subject_delegates(subject_id,delegate_subject_id) values ($1,$2)', [a,b])
  const count = async () => (await db.query('select count(*)::int as n from subject_delegates')).rows[0].n
  await t.test('SEC-08 katalogové dotazy nad prázdným testovacím základem', async () => {
    const results = await db.exec(readFileSync('docs/etapa02/kontrola-schematu.sql','utf8'))
    assert.equal(results[1].rows.find(r => r.name === 'subjects').existuje, true)
    assert.equal(results[1].rows.find(r => r.name === 'contracts').existuje, false)
  })
  await t.test('SEC-05 dva zástupci, rozdílné identity Auth a odvolání vazby', async () => {
    const second = key(5)
    const secondAuth = key(6)
    await db.query('insert into subjects(id,auth_user_id) values ($1,$2)', [second,secondAuth])
    await as(owner)
    await insert(owner, delegate)
    await as(other)
    await insert(other, second)
    const visible = async () => (await db.query('select subject_id from subject_delegates')).rows.map(r => r.subject_id)
    await as(secondAuth)
    assert.deepEqual(await visible(),[other])
    assert.equal((await db.query('update subject_delegates set delegate_subject_id=$1',[delegate])).affectedRows,0)
    await as(delegate)
    assert.deepEqual(await visible(),[owner])
    await as(owner)
    assert.equal((await db.query('delete from subject_delegates')).affectedRows,1)
    await as(delegate)
    assert.deepEqual(await visible(),[])
    await as(secondAuth)
    assert.deepEqual(await visible(),[other])
    await as(other)
    assert.equal((await db.query('delete from subject_delegates')).affectedRows,1)
    await db.exec('reset role')
  })
  // Anonymní role nesmí využít ani testovací identitu z předchozí relace.
  await db.exec('set role anon')
  await assert.rejects(insert(owner, delegate), {code:'42501'})
  await db.exec("set test.uid = ''")
  await assert.rejects(insert(owner, delegate), {code:'42501'})
  await as(owner)
  await insert(owner, delegate)
  assert.equal(await count(),1)
  await assert.rejects(db.query('update subject_delegates set subject_id=$1',[other]),{code:'42501'})
  await as(other)
  assert.equal(await count(),0)
  await assert.rejects(insert(owner, other), {code:'42501'})
  assert.equal((await db.query('delete from subject_delegates')).affectedRows,0)
  await as(delegate)
  assert.equal(await count(),1)
  assert.equal((await db.query('delete from subject_delegates')).affectedRows,0)
  await as(admin)
  await insert(other, delegate)
  assert.equal(await count(),2)
  await as(owner)
  assert.equal(await count(),1)
  await db.exec("set test.anonymous = 'true'")
  assert.equal(await count(),0)
})
