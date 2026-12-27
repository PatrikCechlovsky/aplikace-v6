const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { PGlite } = require('./quality/node_modules/@electric-sql/pglite')
const ts = require('typescript')
test('QR CZK zachová VS, převede účet a odmítne chybu i nulový zůstatek', () => {
  const api = {}
  require('node:vm').runInNewContext(
    ts.transpileModule(readFileSync('app/lib/paymentCode.ts', 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    { exports: api },
  )
  assert.equal(
    api.paymentCode('76327632/0300', 6000, '001'),
    'SPD*1.0*ACC:CZ7603000000000076327632*AM:6000.00*CC:CZK*X-VS:001',
  )
  for (const args of [
    ['CZ7503000000000076327632', 1],
    ['76327632/0300', 0],
    ['76327632/0300', 1, '*'],
  ])
    assert.equal(api.paymentCode(...args), '')
})
test('121 • splatnosti, historie, izolace vlastníků, dvě pozdní úhrady, doplatek, opakování', async () => {
  const db = new PGlite()
  const uid = (n) => '00000000-0000-4000-8000-00000000000' + n
  const one = async (sql) => (await db.query(sql)).rows[0]
  try {
    await db.exec(`
 create role authenticated;create role anon;create role service_role;
 create schema auth;
 create function auth.uid() returns uuid language sql as $$select current_setting('test.uid')::uuid$$;
 create function auth.jwt() returns jsonb language sql as $$select '{}'::jsonb$$;
 set test.uid='${uid(1)}';
 create table subjects(id uuid,auth_user_id uuid,display_name text,is_archived boolean,email text,phone text);
 create table units(id uuid,landlord_id uuid,property_id uuid,display_name text,is_archived boolean);
 create table bank_accounts(subject_id uuid,iban text,is_archived boolean);
 create table contracts(id uuid primary key,unit_id uuid,property_id uuid,landlord_id uuid,tenant_id uuid,cislo_smlouvy text,datum_zacatek date,datum_konec date,den_platby text,periodicita_najmu text,stav text,is_archived boolean);
 create table contract_evidence_sheets(id uuid primary key,contract_id uuid,sheet_number int,valid_from date,valid_to date,status text,rent_amount numeric,services_total numeric,total_amount numeric,is_archived boolean);
 insert into subjects values('${uid(1)}','${uid(1)}','O',false,null,null),('${uid(2)}',null,'T',false,'test@example.invalid',null);
 insert into units values('${uid(3)}','${uid(1)}','${uid(4)}','Unit',false);
 insert into bank_accounts values('${uid(1)}','CZ7603000000000076327632',false);
 insert into contracts values('${uid(5)}','${uid(3)}','${uid(4)}','${uid(1)}','${uid(2)}','TEST','2025-01-01','2025-05-31','31','mesic','aktivni',false);
 `)
    await db.exec(
      (
        readFileSync('supabase/migrations/121_rent_schedule.sql', 'utf8') +
        readFileSync('supabase/migrations/122_monthly_codes.sql', 'utf8')
      ).replaceAll("(now() at time zone 'Europe/Prague')::date", "date '2025-04-01'"),
    )
    await db.exec(`update contracts set periodicita_najmu='mesicne' where id='${uid(5)}';
 insert into contract_evidence_sheets values('${uid(6)}','${uid(5)}',1,'2025-01-01','2025-05-31','active',900,100,1000,false);
 set role authenticated;`)
    const board = async () => (await one('select rent_board() as b')).b
    const act = (id, op, p) => db.query('select rent_action($1,$2,$3)', [id, op, JSON.stringify(p)])
    const bills = (await board()).bills.reverse()
    assert.equal(bills.length, 5)
    assert.equal(bills[2].due, '2025-02-28')
    await db.exec(`set test.uid='${uid(2)}'`)
    assert.deepEqual(await board(), { contracts: [], bills: [] })
    await assert.rejects(act(bills[0].id, 'confirm', {}))
    await assert.rejects(db.query("select rent_dispatch('claim','{email}')"))
    await db.exec(`set test.uid='${uid(1)}'`)
    await act(uid(5), 'settings', {
      iban: 'CZ7603000000000076327632',
      vs: '001',
      channel: 'email',
      consent: true,
      contact: 'test@example.invalid',
    })
    for (const b of bills) await act(b.id, 'confirm', { due: b.due, rent: 900, services: 100 })
    const pay = (i, date, amount) =>
      act(bills[i].id, 'pay', { key: require('node:crypto').randomUUID(), amount, date })
    await pay(1, '2025-02-02', 1000)
    await pay(2, '2025-02-27', 1000)
    await db.exec('reset role')
    const claim = async () => (await one("select rent_dispatch('claim','{email}') t")).t
    assert.equal(await claim(), null)
    await pay(3, '2025-04-01', 1000)
    await pay(4, '2025-04-01', 400)
    const ticket = await claim()
    assert.ok(ticket)
    assert.equal(await claim(), null)
    const check = async () => (await one(`select rent_dispatch('check','{email}','${ticket}') t`)).t
    assert.equal((await check()).balance, 600)
    await assert.rejects(pay(4, '2025-04-01', 700))
    await pay(4, '2025-04-01', 600)
    assert.equal(await check(), null)
    await db.exec(
      `insert into contract_evidence_sheets values('${uid(7)}','${uid(5)}',2,'2025-05-01','2025-05-31','draft',800,100,900,false)`,
    )
    await assert.rejects(db.query(`select activate_rent_sheet('${uid(7)}')`), /potvrzený předpis/)
    assert.equal(
      (await one(`select status from contract_evidence_sheets where id='${uid(6)}'`)).status,
      'active',
    )

    const migration = readFileSync('supabase/migrations/124_payment_review.sql', 'utf8')
    await db.exec(migration)
    await db.exec(migration)
    const write = (id, op, data) => db.query('select rent_write($1,$2,$3)', [id, op, JSON.stringify(data)])
    await db.exec(`delete from hb_rent.bills where id='${bills[0].id}';set role authenticated`)
    const create = () => write(uid(5), 'create', { month: '2025-01' })
    await create()
    await assert.rejects(create(), /existuje/)
    const bill = (await board()).bills.at(-1)
    const post = (op, data) => write(bill.id, op, { revision: 0, expectedPaid: 0, ...data })
    const terms = { rent: 900, services: 100, due: '2024-12-31' }
    await assert.rejects(post('draft', terms), /důvod/)
    await post('draft', { ...terms, reason: 'splatnost' })
    assert.equal((await board()).bills.at(-1).confirmed, false)
    await post('confirm', { ...terms, revision: 1 })
    const payment = {
      revision: 1,
      key: uid(9),
      amount: 300,
      date: '2025-01-02',
      method: 'cash',
      note: 'test',
    }
    await post('pay', payment)
    await assert.rejects(post('pay', { ...payment, key: uid(8) }), /změnil/)
    const change = { ...payment, receipt: uid(9), amount: 400, method: 'bank', expectedPaid: 300 }
    await assert.rejects(post('correct', change), /důvod/)
    await post('correct', { ...change, reason: 'ověřeno' })
    const edit = { ...terms, revision: 2, expectedPaid: 400, reason: 'sleva' }
    await assert.rejects(post('edit', { ...edit, rent: 10 }), /částky/)
    await post('edit', { ...edit, rent: 800 })
    const after = (await board()).bills.at(-1)
    assert.equal(after.balance, 500)
    assert.equal(after.history[0].method, 'bank')
    assert.equal(after.changes[1].before.method, 'cash')
    await db.exec(`set test.uid='${uid(2)}'`)
    await assert.rejects(create(), /Nedostupná/)
    assert.equal((await board()).bills.length, 0)
    await db.exec(
      `reset role;update contracts set is_archived=true;set test.uid='${uid(1)}';set role authenticated`,
    )
    assert.equal((await board()).bills.at(-1).archived, true)
    await assert.rejects(post('edit', { ...edit, revision: 3 }), /platnost/)
  } finally {
    await db.close()
  }
})
