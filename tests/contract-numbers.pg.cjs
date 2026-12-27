const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { PGlite } = require('./quality/node_modules/@electric-sql/pglite')

test('123 • zkratka, historie změn čísla a přístup podle smlouvy', async () => {
  const db = new PGlite()
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema hb_rent;
      create table properties(id int primary key);
      create table contracts(id uuid primary key default gen_random_uuid(), cislo_smlouvy text unique);
      insert into contracts(cislo_smlouvy) values ('OLD'),('OTHER');
      alter table contracts enable row level security;
      grant select on contracts to authenticated;
      create policy limited on contracts for select to authenticated using (cislo_smlouvy='NEW');
    `)
    const migration = readFileSync('supabase/migrations/123_contract_numbers.sql','utf8')
    await db.exec(migration)
    await db.exec(migration)
    await assert.rejects(db.exec("insert into properties values(1,'x')"))
    await db.exec(`
      insert into properties values(1,'RAD');
      update contracts set cislo_smlouvy=case cislo_smlouvy when 'OLD' then 'NEW' else 'HIDDEN' end;
      update contracts set cislo_smlouvy=cislo_smlouvy;
      set role authenticated;
    `)
    const result = await db.query('select previous_number,new_number from contract_number_history')
    assert.deepEqual(result.rows,[{previous_number:'OLD',new_number:'NEW'}])
    await assert.rejects(db.exec('delete from contract_number_history'))
    await db.exec('reset role; set role anon')
    await assert.rejects(db.query('select * from contract_number_history'))
  } finally {
    await db.close()
  }
})
