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
    await db.exec('reset role')
    await db.exec(readFileSync('supabase/migrations/129_receipt_fields.sql', 'utf8'))
    await db.exec('set role authenticated')
    await assert.rejects(post('correct', { ...change, method: 'unknown' }), /způsob/)
    await post('correct', { ...change, method: '', reason: '' })
    const corrected = (await board()).bills.at(-1)
    assert.equal(corrected.history[0].method, null)
    assert.ok(corrected.changes.some((x) => x.reason === 'Oprava úhrady' && x.before.method === 'cash'))
    const edit = { ...terms, revision: 2, expectedPaid: 400, reason: 'sleva' }
    await assert.rejects(post('edit', { ...edit, rent: 10 }), /částky/)
    await post('edit', { ...edit, rent: 800 })
    const after = (await board()).bills.at(-1)
    assert.equal(after.balance, 500)
    assert.equal(after.history[0].method, null)
    assert.ok(after.changes.some((x) => x.before.method === 'cash'))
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

test('125 • plán EL, schválení, opravy, změna EL a zachování úhrad', async () => {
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

    await db.exec(readFileSync('supabase/migrations/124_payment_review.sql', 'utf8'))
    await db.exec(readFileSync('supabase/migrations/125_sheet_plan.sql', 'utf8'))
    await db.exec(`insert into contract_evidence_sheets values('${uid(6)}','${uid(5)}',1,'2025-01-01','2025-05-31','active',900,100,1000,false);
    set role authenticated;`)
    const rpc = async (op = 'read', data = {}, id = uid(6)) =>
      (await db.query('select sheet_plan($1,$2,$3) as data', [id, op, JSON.stringify(data)])).rows[0].data
    const params = { expected: await rpc(), from: '2025-01', to: '2025-05', day: 31 }
    assert.equal(await rpc('generate', params), 5)
    await assert.rejects(rpc('generate', params), /změnil/)
    params.expected = await rpc()
    assert.equal(await rpc('generate', params), 0)
    const ids = params.expected.rows.map((x) => x.id)
    assert.equal(params.expected.rows[2].due, '2025-02-28')
    await assert.rejects(rpc('approve', { ...params, ids: [ids[0], uid(8)] }), /výběr/i)
    await rpc('recalculate', { ...params, ids: [ids[1]] })
    assert.equal(await rpc('cancel', { expected: await rpc(), ids: [ids[1]] }), 1)
    assert.equal((await rpc()).events.find((e) => e.op === 'cancel').before.adjustments.length, 1)
    await rpc('generate', { ...params, expected: await rpc() })
    await rpc('edit', {
      expected: await rpc(),
      ids: [ids[0]],
      rent: 850,
      services: 100,
      due: '2024-12-29',
      reason: 'sleva',
    })
    await assert.rejects(rpc('recalculate', { expected: await rpc(), ids: [ids[0]] }), /Ruční/)
    assert.equal(await rpc('approve', { expected: await rpc(), ids: [ids[0], ids[4]] }), 2)
    const migration = readFileSync('supabase/migrations/126_bill_links.sql', 'utf8')
    await db.exec(`reset role;create table properties(id uuid primary key,landlord_id uuid,display_name text);
      insert into properties values('${uid(4)}','${uid(1)}','Home');`)
    await db.exec(migration)
    await db.exec(migration)
    await db.exec('set role authenticated')
    await db.exec('reset role;begin')
    const bonusSql=readFileSync('supabase/migrations/133_bonuses.sql','utf8').split('create or replace function public.receipt_command')[0].replaceAll('begin;','').replaceAll('commit;','')
    await db.exec(bonusSql)
    await db.exec(bonusSql)
    await db.exec('set role authenticated')
    const bonus=async(target,mode,obj)=>db.query('select bonus_settings($1,$2,$3)',[target,mode,JSON.stringify(obj)])
    await bonus(uid(6),'sheet',{amount:80,day:17,debt_free:true})
    const after=await rpc()
    assert.equal(after.rows[4].bonus,null)
    assert.equal(after.rows[2].bonus.deadline,'2025-02-17')
    await rpc('approve',{expected:after,ids:[ids[2]]})
    const value=async()=> (await rpc()).rows[2].bonus.earned
    await db.exec(`reset role;insert into hb_rent.receipts(id,bill,paid,amount,actor) values(gen_random_uuid(),'${ids[2]}','2025-02-17',1000,'${uid(1)}');set role authenticated`)
    assert.equal(await value(),0)
    await db.exec(`reset role;insert into hb_rent.receipts(id,bill,paid,amount,actor) values(gen_random_uuid(),'${ids[0]}','2025-02-05',950,'${uid(1)}');set role authenticated`)
    assert.equal(await value(),80)
    assert.equal((await db.query('select rent_board() as b')).rows[0].b.bills.find(r=>r.id===ids[2]).balance,-80)
    await db.exec(`reset role;update hb_rent.receipts set amount=400 where bill='${ids[2]}';
      insert into hb_rent.receipts(id,bill,paid,amount,actor) values(gen_random_uuid(),'${ids[2]}','2025-02-18',520,'${uid(1)}');set role authenticated`)
    assert.equal(await value(),0)
    await db.exec(`reset role;update hb_rent.receipts set paid='2025-02-17' where bill='${ids[2]}';set role authenticated`)
    assert.equal(await value(),80)
    await bonus(ids[2],'bill',{expected:(await rpc()).rows[2].bonus,blocked:true,external:0})
    assert.equal(await value(),0)
    await db.exec('rollback;set role authenticated')
    const linked = await rpc()
    const stamp = linked.rows[4].approved_at
    assert.ok(stamp)
    assert.equal(stamp, linked.events.find((ev) => ev.op === 'approve' && ev.after.id === ids[4]).date)
    assert.equal(linked.rows[1].approved_at, null)
    assert.equal(linked.rows[4].property_name, 'Home')
    assert.equal(linked.rows[4].tenant_name, 'T')
    assert.equal(linked.rows[4].owner_name, 'O')
    assert.equal(linked.rows[4].sheet_number, 1)
    await db.query("select rent_action($1,'confirm',$2)", [
      ids[2],
      JSON.stringify({ rent: 900, services: 100, due: '2025-02-28' }),
    ])
    const board = (await db.query('select rent_board() as b')).rows[0].b
    assert.ok(board.bills.find((r) => r.id === ids[2]).approved_at)
    assert.equal(board.bills.find((r) => r.id === ids[4]).approved_at, stamp)
    await db.query("select rent_action($1,'pay',$2)", [
      ids[4],
      JSON.stringify({ key: uid(8), amount: 950, date: '2025-03-01' }),
    ])
    await db.exec(
      `reset role;insert into contract_evidence_sheets values('${uid(7)}','${uid(5)}',2,'2025-04-01','2025-05-31','draft',800,100,900,false);set role authenticated`,
    )
    const expected = await rpc('read', {}, uid(7))
    await assert.rejects(rpc('activate', { expected }, uid(7)), /Potvrďte/)
    assert.equal(await rpc('activate', { expected, reviewed: true, generate: 'on', day: 25 }, uid(7)), 2)
    const result = await rpc('read', {}, uid(7))
    assert.equal(result.rows[1].approved_at, stamp)
    assert.equal(result.rows[1].sheet_number, 2)
    assert.equal(result.rows[1].paid, 950)
    assert.equal(result.rows[1].id, ids[4])
    assert.equal(result.rows[1].rent, 800)
    assert.equal(result.rows[1].confirmed, true)
    await db.exec(`reset role;
      alter table contracts add column datum_podpisu date,add column najem_vyse numeric;
      alter table contract_evidence_sheets add column total_persons int,alter column id set default gen_random_uuid();
      create table contract_evidence_sheet_users(sheet_id uuid,tenant_user_id uuid,first_name text,last_name text,birth_date date,note text,is_archived boolean default false);
      create table contract_evidence_sheet_services(sheet_id uuid,service_id uuid,service_name text,unit_type text,unit_price numeric,quantity numeric,total_amount numeric,order_index int,is_archived boolean default false);
      insert into contract_evidence_sheet_services values('${uid(7)}',null,'Water','flat',100,1,100,1,false);
      insert into contract_evidence_sheet_users values('${uid(7)}',null,'Test','A',null,null,false);
    `)
    const migration127 = readFileSync('supabase/migrations/127_contract_continuation.sql', 'utf8')
    await db.exec(migration127)
    await db.exec(migration127)
    const copy = (key, src) =>
      db.query(
        `insert into contracts(id,landlord_id,tenant_id,unit_id,property_id,datum_zacatek,datum_konec,datum_podpisu,cislo_smlouvy,previous_contract_id,continuation_options,najem_vyse)
      values($1,'${uid(1)}','${uid(2)}','${uid(3)}','${uid(4)}','2025-06-01','2026-05-31','2025-05-20','NEXT','${uid(5)}',$2,900)`,
        [key, JSON.stringify({ sheet: true, sourceSheet: src, people: true, services: true })],
      )
    await assert.rejects(copy(uid(9), uid(6)), /vydaný/)
    await copy(uid(9), uid(7))
    const copied = await one(
      `select sheet_number,status,total_persons,total_amount,(select count(*)::int from contract_evidence_sheet_services where sheet_id=e.id) items from contract_evidence_sheets e where contract_id='${uid(9)}'`,
    )
    assert.equal(copied.status, 'draft')
    assert.equal(copied.sheet_number, 1)
    assert.equal(copied.total_persons, 2)
    assert.equal(Number(copied.total_amount), 1000)
    assert.equal(copied.items, 1)
    assert.equal((await one(`select count(*)::int n from hb_rent.bills where contract_id='${uid(9)}'`)).n, 0)
    await db.exec('set role authenticated')
    const revise = async (op, ids, reason = 'test') =>
      db.query('select revise_sheet_bills($1,$2,$3)', [
        uid(7),
        op,
        JSON.stringify({ expected: await rpc('read', {}, uid(7)), ids, reason }),
      ])
    await rpc('approve', { expected: await rpc('read', {}, uid(7)), ids: [ids[3]] }, uid(7))
    await assert.rejects(revise('reopen', [ids[3]], ''), /důvod/)
    await assert.rejects(revise('cancel', [ids[3], ids[4]]), /úhrady/)
    await assert.rejects(revise('reopen', [ids[4]]), /úhrady/)
    await revise('reopen', [ids[3]])
    const reopened = await rpc('read', {}, uid(7))
    assert.equal(reopened.rows[0].confirmed, false)
    assert.equal(reopened.rows[0].approved_at, null)
    await rpc('approve', { expected: reopened, ids: [ids[3]] }, uid(7))
    await revise('cancel', [ids[3]])
    const cancelled = await rpc('read', {}, uid(7))
    assert.equal(cancelled.rows.length, 1)
    assert.equal(cancelled.events.find((x) => x.op === 'cancel').before.change_reason, 'test')
    assert.equal(cancelled.rows[0].paid, 950)
    const overview = async (scope = {}) =>
      (await db.query('select evidence_index($1) as entries', [JSON.stringify(scope)])).rows[0].entries
    assert.equal((await overview()).length, 3)
    assert.equal((await overview({ unit: uid(8) })).length, 0)
    assert.equal((await overview({ tenant: uid(2) })).find((r) => r.id === uid(7)).months.length, 1)
    assert.equal((await one("select bill_info('" + ids[4] + "') as b")).b.history.length, 1)
    await db.exec(
      'reset role;alter table subjects add first_name text, add last_name text, add company_name text',
    )
    const migration130 = readFileSync('supabase/migrations/130_receipt_documents.sql', 'utf8')
    await db.exec(migration130)
    await db.exec(migration130)
    await db.exec('create table subject_delegates(subject_id uuid,delegate_subject_id uuid,id uuid default gen_random_uuid())')
    const contacts=readFileSync('supabase/migrations/131_payment_contacts.sql','utf8')
    await db.exec(contacts)
    await db.exec(contacts)
    const checkSql=readFileSync('supabase/migrations/132_receipt_verification.sql','utf8')
    await db.exec(checkSql)
    await db.exec(checkSql)
    const complete=readFileSync('supabase/migrations/133_bonuses.sql','utf8')
    await db.exec(complete)
    await db.exec(complete)
    const scoped=readFileSync('supabase/migrations/134_scoped_sheet_plans.sql','utf8')
    await db.exec(scoped)
    await db.exec(scoped)
    await db.exec(`alter table contract_evidence_sheet_services add column id uuid default gen_random_uuid(),add column valid_from date,add column valid_to date,add column updated_at timestamptz default now();
      create table if not exists generic_types(code text,category text);
      insert into generic_types(code,category) values('mesicne','service_periodicities'),('rocne','service_periodicities');`)
    const intervals=readFileSync('supabase/migrations/136_el_intervals.sql','utf8')
    await db.exec(intervals)
    await db.exec(intervals)
    await db.exec('begin')
    const draftId=(await one("select id from contract_evidence_sheets where status='draft' limit 1")).id
    const saveLine=async changes=>(await db.query('select save_el_lines($1,$2) id',[draftId,JSON.stringify(changes)])).rows[0].id
    const line={el_options:{note:'Kontrola',isRebillable:true},service_name:'Test',unit_type:'person',unit_price:140,quantity:1,order_index:12,payment_period:'mesicne',settlement_period:'rocne'}
    const saved=await saveLine([line])
    const fetchLine=()=>one(`select *,updated_at::text stamp from contract_evidence_sheet_services where id='${saved}'`)
    const prior=await fetchLine()
    assert.equal(Number(prior.total_amount),280)
    assert.equal(prior.el_options.note,'Kontrola')
    assert.equal(prior.payment_period,'mesicne')
    assert.equal(await saveLine([{...line,id:saved,updated_at:prior.stamp,settlement_period:'pausalni'}]),saved)
    assert.equal((await fetchLine()).settlement_period,'pausalni')
    await db.exec('rollback')
    await assert.rejects(saveLine([line,{...line,payment_period:'unknown'}]),/periodicitu/)
    assert.equal((await one("select count(*)::int n from contract_evidence_sheet_services where service_name='Test'")).n,0)
    const fixSql=readFileSync('supabase/migrations/137_active_el_correction.sql','utf8')
    await db.exec(fixSql)
    await db.exec(fixSql)
    const textSql=readFileSync('supabase/migrations/138_el_text.sql','utf8')
    await db.exec('create table if not exists public.unit_services(payer_side text);create table if not exists public.property_services(payer_side text)')
    await db.exec(textSql)
    await db.exec(textSql)
    assert.equal((await one("insert into public.unit_services(payer_side) values('tenant') returning payer_side")).payer_side,'landlord')
    assert.equal((await one("insert into public.property_services(payer_side) values(null) returning payer_side")).payer_side,'landlord')
    const rename=(sheet,item,stamp)=>db.query("select edit_el_text($1,$2,$3,'TV','Test')",[sheet,item,stamp])
    await db.exec(`begin;update contract_evidence_sheets set status='archived',is_archived=true where id='${draftId}'`)
    const original=await one(`select *,updated_at::text stamp from contract_evidence_sheet_services where sheet_id='${draftId}'`)
    await db.exec('set role authenticated')
    await rename(draftId,original.id,original.stamp)
    await db.exec('reset role')
    const revised=await one(`select * from contract_evidence_sheet_services where id='${original.id}'`)
    assert.equal((await one(`select new_name from el_text_log('${draftId}')`)).new_name,'TV')
    assert.equal(revised.service_name,'TV')
    assert.equal(revised.el_options.payerSide,'tenant')
    for(const key of ['total_amount','quantity','unit_price','service_id','payment_period','settlement_period'])assert.equal(revised[key],original[key])
    assert.equal((await one("select count(*)::int n from hb_rent.el_text_changes")).n,1)
    await assert.rejects(rename(draftId,original.id,original.stamp),/Obnovte/)
    await db.exec('rollback')
    await db.exec(`begin;set role authenticated;set test.uid='${uid(2)}'`)
    await assert.rejects(rename(uid(7),original.id,original.stamp),/povolena/)
    await db.exec('rollback')
    await db.exec('alter table contract_evidence_sheets add column if not exists description text, add column if not exists notes text')
    const settlementSql=readFileSync('supabase/migrations/139_el_settlement.sql','utf8')
    await db.exec(settlementSql)
    await db.exec(settlementSql)
    await db.exec(readFileSync('supabase/migrations/141_payment_credit.sql','utf8'))
    const prefSql=readFileSync('supabase/migrations/142_contract_delivery.sql','utf8')
    await db.exec(prefSql)
    await db.exec(prefSql)
    const preference=(mode,contact='test@example.invalid')=>db.query('select rent_preference($1,$2)',[uid(5),JSON.stringify({mode,contact,tenant:uid(2),consent:true})])
    await assert.rejects(preference('monthly','other@example.invalid'),/Ověřte/)
    await preference('monthly')
    assert.equal((await one("select mode from hb_rent.delivery_preferences")).mode,'monthly')
    await db.exec('begin')
    await db.exec(prefSql.replace(/^begin;/,'').replace('commit;','').replaceAll("(now() at time zone 'Europe/Prague')::date","date '2025-02-01'"))
    const eligibleNow=async()=> (await db.query('select * from hb_rent.eligible where id=$1',[ids[2]])).rows
    assert.equal((await eligibleNow()).length,1)
    assert.equal((await eligibleNow())[0].monthly,true)
    await db.exec("update subjects set email='different@example.invalid' where id='"+uid(2)+"'")
    assert.equal((await eligibleNow()).length,0)
    await db.exec("update subjects set email='test@example.invalid' where id='"+uid(2)+"'")
    const dispatch=(await one("select rent_dispatch('claim','{email}') as ticket")).ticket
    assert.ok(dispatch)
    const monthlyRead=(await db.query("select statement_command($1,$2,'read') as x",[uid(1),ids[2]])).rows[0].x
    const autoPayload={expected:monthlyRead.src,dispatch,ticket:uid(4),annual:false,to:'test@example.invalid',snapshot:{number:'N2'},hash:'9'.repeat(64),pdf:Buffer.alloc(500,3).toString('base64')}
    await db.query("select statement_command($1,$2,'send',$3)",[uid(1),ids[2],JSON.stringify(autoPayload)])
    assert.equal((await eligibleNow()).length,0)
    assert.equal((await one("select rent_dispatch('claim','{email}') as ticket")).ticket,null)
    await db.exec('rollback')
    await preference('manual')
    const correction=(id,change=null)=>db.query('select correct_el_line($1,$2)',[id,change&&JSON.stringify(change)])
    await assert.rejects(correction(uid(7)),/kopii EL/)
    await db.exec(`begin;update contracts set periodicita_najmu='mesic' where cislo_smlouvy='NEXT';update contract_evidence_sheets set status='active',is_archived=false where id='${draftId}'`)
    const activeLine=await one(`select id,updated_at::text stamp from contract_evidence_sheet_services where sheet_id='${draftId}'`)
    const change={id:activeLine.id,updated_at:activeLine.stamp,service_name:'Water',unit_type:'person',unit_price:70,payment_period:'mesicne',settlement_period:'rocne'}
    await db.exec('set role authenticated')
    const draftPlan=()=>rpc('read',{},draftId)
    await rpc('generate',{expected:await draftPlan(),from:'2025-06',to:'2025-07',day:25},draftId)
    const firstDraft=(await draftPlan()).rows[0].id
    await correction(draftId,change)
    assert.equal((await draftPlan()).rows[0].id,firstDraft)
    assert.deepEqual((await draftPlan()).rows.map(r=>r.services),[140,140])
    await db.exec('rollback')
    await db.exec(`begin;update contracts set periodicita_najmu='mesic' where cislo_smlouvy='NEXT';update contract_evidence_sheets set status='active',is_archived=false where id='${draftId}'`)
    await db.exec(`set role authenticated;set test.uid='${uid(2)}'`)
    await assert.rejects(correction(draftId,change),/dostupná/)
    await db.exec('rollback')
    await db.exec(readFileSync('supabase/migrations/145_annual_review.sql','utf8'))
    await db.exec(readFileSync('supabase/migrations/146_receipt_allocations.sql','utf8'))
    await db.exec(readFileSync('supabase/migrations/147_forward_credit.sql','utf8'))
    const nextContract=(await one("select id from contracts where cislo_smlouvy='NEXT'")).id
    const createSql=readFileSync('supabase/migrations/149_delegated_bill_create.sql','utf8')
    await db.exec(createSql)
    await db.exec(createSql)
    await db.exec(readFileSync('scripts/checks/hnevice-a2.sql','utf8'))
    await db.exec(`begin;insert into subjects(id,auth_user_id,display_name,is_archived) values('${uid(8)}','${uid(8)}','Delegate',false);
      insert into subject_delegates values('${uid(1)}','${uid(8)}','${uid(3)}');
      set test.uid='${uid(8)}';set role authenticated`)
    const delegated=()=>rpc('read',{},uid(7))
    await assert.rejects(delegated(),/dostupný/)
    await db.exec('rollback')
    await db.exec(`begin;insert into subjects(id,auth_user_id,display_name,is_archived) values('${uid(8)}','${uid(8)}','Delegate',false);
      insert into subject_delegates values('${uid(1)}','${uid(8)}','${uid(3)}');
      insert into hb_rent.plan_grants(property_id,owner_id,delegate_id,account_id,link_id)
        values('${uid(4)}','${uid(1)}','${uid(8)}','${uid(8)}','${uid(3)}');
      set test.uid='${uid(8)}';set role authenticated`)
    await db.exec('savepoint before_text_check')
    await assert.rejects(db.query('select edit_el_text($1)',[uid(7)]),/povolena/)
    await db.exec('rollback to before_text_check')
    await db.exec('reset role;update hb_rent.plan_grants set edit_el_text=true;set role authenticated')
    assert.equal((await one(`select edit_el_text('${uid(7)}') as id`)).id,uid(7))
    assert.equal((await delegated()).plan_only,true)
    assert.equal((await overview()).length,3)
    await bonus(uid(7),'sheet',{amount:80,day:17,debt_free:true})
    assert.equal((await delegated()).rule.amount,80)
    assert.equal(await rpc('generate',{expected:await delegated(),from:'2025-04',to:'2025-04',day:25},uid(7)),1)
    const generated=(await delegated()).rows.find(x=>x.period==='2025-04-01')
    assert.equal(generated.bonus.amount,80)
    await rpc('approve',{expected:await delegated(),ids:[generated.id]},uid(7))
    await revise('reopen',[generated.id])
    assert.equal((await db.query('select rent_board() as b')).rows[0].b.bills.length,0)
    await db.exec('reset role;savepoint read_test')
    const readerSql=readFileSync('supabase/migrations/150_bill_read_grants.sql','utf8').replace(/^begin;|commit;\s*$/g,'')
    await db.exec(readerSql)
    await db.exec(readerSql)
    const emailSql=readFileSync('supabase/migrations/153_current_tenant_email.sql','utf8').replace(/^begin;/,'').replace('commit;','')
    await db.exec(emailSql)
    await db.exec(emailSql)
    await db.exec('insert into hb_rent.bill_read_grants(property_id,owner_id,delegate_id,account_id,link_id) select property_id,owner_id,delegate_id,account_id,link_id from hb_rent.plan_grants;set role authenticated')
    await db.exec(`reset role;savepoint roles;
      create table app_admins(user_id uuid);
      create table landlord_cost_groups(id uuid primary key,landlord_id uuid,property_id uuid,unit_id uuid,planned_total numeric,paid_total numeric,status text,currency text,is_archived boolean,updated_at timestamptz);
      create table landlord_cost_group_items(group_id uuid);
      create table landlord_cost_payments(id uuid default gen_random_uuid(),group_id uuid,paid_at date,amount numeric,currency text,payee_name text,variable_symbol text,note text,is_archived boolean default false);
      insert into landlord_cost_groups values('${uid(3)}','${uid(1)}','${uid(4)}',null,100,0,'draft','CZK',false,now());
      alter table landlord_cost_groups enable row level security;
      grant select on landlord_cost_groups to authenticated;`)
    await db.exec(`alter table bank_accounts enable row level security;
      create policy fixture_access on bank_accounts for all to authenticated using(true);
      grant select,insert,update,delete on bank_accounts to authenticated;`)
    const rolesSql=readFileSync('supabase/migrations/151_finance_roles.sql','utf8').replace(/^begin;|commit;\s*$/g,'')
    await db.exec(rolesSql)
    await db.exec(rolesSql)
    const deliverySql=readFileSync('supabase/migrations/154_receipt_mode.sql','utf8').replace(/^begin;/,'').replace('commit;','')
    await db.exec(deliverySql)
    const permissions=async(change=null)=>(await db.query('select finance_permissions($1,$2,$3,$4) as p',[uid(1),uid(8),uid(4),change])).rows[0].p[0]
    const payCost=(before,amount)=>db.query("select record_cost($1,$2,100,current_date,$3,'123','test')",[uid(3),before,amount])
    const checkDenied=async fn=>{
      await db.exec('savepoint denial')
      await assert.rejects(fn())
      await db.exec('rollback to denial')
    }
    await db.exec('set role authenticated')
    const rights={read:true,manage:true,plan:true,text:true,costs:true,pay:true}
    await checkDenied(()=>permissions({expected:null,rights}))
    await checkDenied(()=>payCost(0,20))
    await db.exec(`set test.uid='${uid(1)}'`)
    const prevRights=await permissions()
    assert.equal(prevRights.manager,true)
    await permissions({expected:prevRights,rights})
    await checkDenied(()=>permissions({expected:prevRights,rights}))
    await db.exec(`set test.uid='${uid(8)}'`)
    assert.equal((await permissions()).manage,true)
    assert.equal((await one('select count(*)::int as n from landlord_cost_groups')).n,1)
    assert.ok((await one('select rent_board() as data')).data.bills.some(b=>!b.readOnly && b.id===generated.id))
    await checkDenied(()=>db.query('select rent_preference($1,$2)',[uid(5),JSON.stringify({tenant:uid(2),mode:'manual',iban:'OTHER',vs:'123'})]))
    const receiptPref=(receiptMode,receiptConsent=false)=>db.query('select rent_document_preference($1,$2)',[uid(5),JSON.stringify({tenant:uid(2),receiptMode,receiptConsent,contact:'test@example.invalid'})])
    const receiptChoice=async()=> (await one('select rent_board() as data')).data.contracts.find(c=>c.id===uid(5)).receiptMode
    assert.equal(await receiptChoice(),'ask')
    await checkDenied(()=>receiptPref('auto'))
    await receiptPref('off')
    await preference('manual')
    assert.equal(await receiptChoice(),'off')
    await receiptPref('auto',true)
    assert.equal(await receiptChoice(),'auto')
    await db.exec('reset role')
    assert.equal((await one("select actor from hb_rent.delivery_preferences where contract_id='"+uid(5)+"'")).actor,uid(8))
    await db.exec('set role authenticated')
    const currentRevision=async()=> (await one('select rent_board() as data')).data.bills.find(b=>b.id===generated.id).changes?.length||0
    await db.query("select rent_write($1,'confirm',$2)",[generated.id,JSON.stringify({expectedPaid:0,revision:await currentRevision(),rent:generated.rent,services:generated.services,due:generated.due,reason:'Schválení'})])
    await db.query("select rent_write($1,'edit',$2)",[generated.id,JSON.stringify({expectedPaid:0,revision:await currentRevision(),rent:generated.rent,services:generated.services,due:'2025-03-26',reason:'Posun splatnosti'})])
    assert.equal((await one('select rent_board() as data')).data.bills.find(b=>b.id===generated.id).due,'2025-03-26')
    await checkDenied(()=>db.query('insert into bank_accounts(subject_id,iban) values($1,$2)',[uid(1),'OTHER']))
    const approveCost=()=>db.query('select approve_cost($1,100)',[uid(3)])
    await checkDenied(()=>payCost(0,20))
    await approveCost()
    await checkDenied(approveCost)
    await payCost(0,20)
    await checkDenied(()=>payCost(0,20))
    await checkDenied(()=>payCost(20,90))
    await payCost(20,80)
    assert.equal((await one('select status from landlord_cost_groups')).status,'uhrazeno')
    await db.exec('reset role;delete from subject_delegates;set role authenticated')
    assert.equal((await one('select count(*)::int as n from landlord_cost_groups')).n,0)
    await db.exec('rollback to roles;set role authenticated')
    const readerBoard=(await one('select rent_board() as data')).data
    assert.ok(readerBoard.bills.some(b=>b.readOnly && b.id===generated.id))
    assert.ok(readerBoard.contracts.every(c=>c.readOnly && !c.iban && !c.contact))
    assert.equal((await one(`select rent_board('${uid(8)}') as data`)).data.bills.length,0)
    await db.exec('reset role;delete from subject_delegates;set role authenticated')
    assert.equal((await one('select rent_board() as data')).data.bills.length,0)
    await db.exec('rollback to read_test')
    await db.exec(`reset role;update hb_rent.plan_grants set settlement=true;
       update contracts set periodicita_najmu='mesic' where cislo_smlouvy='NEXT';
       update contract_evidence_sheets set status='archived',valid_to='2025-06-30',is_archived=false where id='${draftId}';
       set role authenticated`)
    const createJune=()=>db.query("select rent_write($2,'create',$1)",[JSON.stringify({month:'2025-06'}),nextContract])
    await db.exec('savepoint create_june')
    await createJune()
    await assert.rejects(createJune(),/již předpis existuje/)
    await db.exec('rollback to create_june')
    await db.exec(`set test.uid='${uid(2)}'`)
    await assert.rejects(createJune(),/Nedostupná/)
    await db.exec('rollback to create_june')
    const historic=()=>rpc('read',{},draftId)
    assert.equal((await historic()).finance,true)
    await db.query("select el_description($1,$2,'test','memo')",[draftId,JSON.stringify({description:'',notes:''})])
    await rpc('generate',{expected:await historic(),from:'2025-06',to:'2025-06',day:25},draftId)
    await db.query('select correct_past_rent($1,$2,$3)',[draftId,(await historic()).rent,950])
    const past=(await historic()).rows[0]
    assert.equal(past.rent,950)
    await rpc('approve',{expected:await historic(),ids:[past.id]},draftId)
    const payPast=(amount,expectedPaid,key,revision=0)=>db.query("select rent_write($1,'pay',$2)",[past.id,JSON.stringify({amount,expectedPaid,key,revision,method:'cash',date:'2025-07-02'})])
    await db.exec('savepoint credit')
    const credit={amount:past.rent+past.services+800,expectedPaid:0,key:uid(1),revision:0,method:'cash',date:'2025-07-02',allowCredit:true}
    await db.query("select rent_write($1,'pay',$2)",[past.id,JSON.stringify(credit)])
    assert.equal((await historic()).rows[0].paid,credit.amount)
    await db.query("select rent_write($1,'correct',$2)",[past.id,JSON.stringify({...credit,expectedPaid:credit.amount,receipt:credit.key,amount:credit.amount-100})])
    assert.equal((await historic()).rows[0].paid,credit.amount-100)
    await db.exec('rollback to credit')
    await payPast(100,0,uid(1))
    const blockedOp=async (op,rx)=>{
      await db.exec('savepoint check_lock')
      await assert.rejects(op(),rx)
      await db.exec('rollback to check_lock')
    }
    await blockedOp(()=>db.query('select correct_past_rent($1,950,980)',[draftId]),/schválený/)
    const finishPast=async()=>rpc('settle',{expected:await historic(),checked:true},draftId)
    await blockedOp(finishPast,/zůstatky/)
    const correctPast=(amount,expectedPaid,revision)=>db.query("select rent_write($1,'correct',$2)",[past.id,JSON.stringify({receipt:uid(1),expectedPaid,revision,amount,date:'2025-07-02',method:'bank'})])
    await correctPast(120,100,0)
    await blockedOp(()=>correctPast(121,100,0),/změnil/)
    await payPast(Number(past.rent)+Number(past.services)-120,120,uid(2),1)
    await db.exec("reset role")
    assert.ok((await db.query("select receipt_command($1,$2,'read') as r",[uid(8),uid(1)])).rows[0].r.eligible)
    assert.ok((await db.query("select statement_command($1,$2,'read') as r",[uid(8),past.id])).rows[0].r.src)
    await db.exec('set role authenticated')
    await finishPast()
    assert.ok((await historic()).closed)
    assert.ok((await overview()).find(x=>x.id===draftId).closed)
    await blockedOp(()=>correctPast(110,Number(past.rent)+Number(past.services),1),/vypořádaný/)
    assert.ok((await db.query('select rent_board() as b')).rows[0].b.bills.some(x=>x.id===past.id && x.settled))
    await blockedOp(async()=>rpc('unsettle',{expected:await historic(),reason:'Test'},draftId),/pronajímatel/)
    await db.exec('reset role')
    await blockedOp(()=>db.exec(`update hb_rent.receipts set amount=10 where bill='${past.id}'`),/vypořádaný/)
    await db.exec(`set test.uid='${uid(1)}';set role authenticated`)
    await rpc('unsettle',{expected:await historic(),reason:'Test'},draftId)
    assert.equal((await historic()).closed,null)
    await db.exec(`set test.uid='${uid(8)}'`)
    await db.exec(`reset role;delete from subject_delegates;set role authenticated`)
    assert.equal((await db.query('select rent_board() as b')).rows[0].b.bills.length,0)
    await blockedOp(()=>correctPast(110,Number(past.rent)+Number(past.services),1),/platnost EL/)
    await assert.rejects(delegated(),/dostupný/)
    await db.exec('rollback')
    const allocSql=readFileSync("supabase/migrations/146_receipt_allocations.sql","utf8")
    const previousSql=readFileSync('supabase/migrations/144_statement_previous_payments.sql','utf8')
    await db.exec(readFileSync("supabase/migrations/145_annual_review.sql","utf8"))
    await db.exec(previousSql)
    await db.exec(previousSql)
    await db.exec(allocSql)
    await db.exec(allocSql)
    const forwardSql=readFileSync('supabase/migrations/147_forward_credit.sql','utf8')
    await db.exec(forwardSql)
    await db.exec(forwardSql)
    const handoverSql=readFileSync('supabase/migrations/148_contract_handover.sql','utf8')
    await db.exec(handoverSql)
    await db.exec(handoverSql)
    await db.exec('begin')
    const assign=async(amount,undo=null)=>(await db.query(
      'select rent_allocate($1,$2,(select id from hb_rent.receipts where bill=$1 order by paid desc,created_at desc limit 1),$3,$4) a',
      [ids[4],ids[0],amount,undo])).rows[0].a
    await db.exec(`set test.uid='${uid(2)}'`)
    await blockedOp(()=>assign(10),/dostupné/)
    await db.exec(`set test.uid='${uid(1)}'`)
    await db.exec('savepoint handover')
    await db.exec(`
      insert into subjects(id,display_name,is_archived) values('${uid('a')}','Other',false);
      insert into contracts(id,landlord_id,unit_id,property_id,tenant_id,cislo_smlouvy,datum_zacatek,datum_konec,periodicita_najmu,is_archived)
      values('${uid('b')}','${uid(1)}','${uid(3)}','${uid(4)}','${uid('a')}','NEXT','2025-06-01','2025-06-30','mesic',false);
      insert into contract_evidence_sheets(id,contract_id,sheet_number,valid_from,valid_to,status,rent_amount,services_total,is_archived)
      values('${uid('c')}','${uid('b')}',1,'2025-06-01','2025-06-30','active',900,100,false);
      insert into hb_rent.bills(id,contract_id,unit_id,owner_id,tenant_id,sheet_id,period,rent,services,due,confirmed)
      values('${uid('d')}','${uid('b')}','${uid(3)}','${uid(1)}','${uid('a')}','${uid('c')}','2025-06-01',900,100,'2025-05-25',true);
      set role authenticated;`)
    const move=async(op,p)=>(await db.query('select rent_handover($1,$2) v',[op,JSON.stringify(p)])).rows[0].v
    const plan={source:uid('d'),target:ids[0],amount:20}
    const id=await move('plan',plan)
    await blockedOp(()=>move('apply',{id}),/přeplatek/)
    await db.exec(`reset role;insert into hb_rent.receipts(id,bill,paid,amount,actor) values('${uid('e')}','${uid('d')}','2025-06-02',1020,'${uid(1)}');set role authenticated`)
    const apply={id,receipt:uid('e'),verified:true,proof:'test evidence'}
    await blockedOp(()=>move('apply',{id,receipt:uid('e')}),/souhlas/)
    await db.exec(`set test.uid='${uid(2)}'`)
    assert.equal((await move('list',{contract:uid('b')})).length,0)
    await blockedOp(()=>move('apply',apply),/dostupné/)
    await db.exec(`set test.uid='${uid(1)}'`)
    await move('apply',apply)
    await blockedOp(()=>move('apply',apply),/přeplatek/)
    const balances=async()=> (await db.query('select rent_board() as b')).rows[0].b.bills.filter(x=>[ids[0],uid('d')].includes(x.id)).map(x=>x.balance)
    assert.deepEqual(await balances(),[0,930])
    await move('cancel',{id})
    assert.deepEqual(await balances(),[-20,950])
    await db.exec(`reset role;update hb_rent.receipts set amount=900 where id='${uid('e')}';set role authenticated`)
    const forwardPlan={source:ids[4],target:uid('d'),amount:45}
    await blockedOp(()=>move('plan',{...forwardPlan,amount:51}),/částku/)
    const forwardId=await move('plan',forwardPlan)
    const paid=(await db.query('select rent_board() as b')).rows[0].b.bills.find(x=>x.id===ids[4])
    await move('apply',{...apply,id:forwardId,receipt:paid.history.at(-1).id})
    assert.deepEqual(await balances(),[55,950])
    await move('cancel',{id:forwardId})
    assert.deepEqual(await balances(),[100,950])
    await db.exec(`reset role;update contracts set datum_zacatek='2025-06-02' where id='${uid('b')}';set role authenticated`)
    await blockedOp(()=>move('plan',forwardPlan),/navazujících/)
    await db.exec('rollback to handover')
    await db.exec('savepoint extra_credit')
    const extraPayment={key:uid(9),date:'2025-03-02',method:'cash',amount:20,expectedPaid:950,revision:(await one("select count(*) n from hb_rent.adjustments where bill='"+ids[4]+"'")).n,allowCredit:true,extraPayment:true}
    await db.query("select rent_write($1,'pay',$2)",[ids[4],JSON.stringify(extraPayment)])
    assert.equal(+(await db.query('select balance from hb_rent.review where id=$1',[ids[4]])).rows[0].balance,-70)
    await db.exec('rollback to extra_credit')
    await db.exec('savepoint forward_credit')
    await db.query('update hb_rent.bills set due=current_date+15 where id=$1',[ids[4]])
    await db.query("update hb_rent.receipts set amount=100 where bill=$1",[ids[4]])
    await db.query("insert into hb_rent.receipts(id,bill,paid,amount,actor) values($1,$2,'2025-01-03',1050,$3)",[uid(9),ids[0],uid(1)])
    const forward=async amount=>(await db.query('select rent_allocate($1,$2,$3,$4,null) id',[ids[0],ids[4],uid(9),amount])).rows[0].id
    const creditSnapshot=async()=>(await db.query("select hb_rent.previous_payments($1,current_date) v",[ids[4]])).rows[0].v
    const beforeCredit=await creditSnapshot()
    await blockedOp(()=>forward(101),/zůstatky/)
    const applied=await forward(60)
    assert.equal((await creditSnapshot()).credit,beforeCredit.credit-60)
    assert.equal((await creditSnapshot()).applied,60)
    assert.equal(+(await db.query("select paid from hb_rent.review where id=$1",[ids[4]])).rows[0].paid,160)
    await blockedOp(()=>forward(41),/zůstatky/)
    await assign(null,applied)
    assert.deepEqual(await creditSnapshot(),beforeCredit)
    await db.exec('rollback to forward_credit')
    await blockedOp(()=>assign(51),/zůstatky/)
    const transfer=await assign(50)
    await blockedOp(()=>assign(1),/zůstatky/)
    const checkAlloc=async()=> (await db.query('select paid,direct_paid,allocated,balance,last_paid,allocations from hb_rent.review where id=$1',[ids[0]])).rows[0]
    const allocated=await checkAlloc()
    assert.equal(+allocated.paid,50)
    assert.equal(+allocated.direct_paid,0)
    assert.equal(+allocated.balance,900)
    assert.equal(allocated.allocations[0].incoming,true)
    assert.equal(+(await one('select sum(amount) total from hb_rent.receipts')).total,950)
    await blockedOp(()=>db.query('update hb_rent.receipts set amount=5 where bill=$1',[ids[4]]),/započtení/)
    await assign(null,transfer)
    assert.equal(+(await checkAlloc()).balance,950)
    assert.ok((await checkAlloc()).allocations[0].reversed)
    await blockedOp(()=>assign(null,transfer),/dostupné/)
    await db.query("insert into hb_rent.receipts(id,bill,paid,amount,actor) values(gen_random_uuid(),$1,'2025-01-03',900,$2)",[ids[0],uid(1)])
    await assign(50)
    const resolved=await checkAlloc()
    assert.equal(+resolved.balance,0)
    assert.equal(+resolved.direct_paid,900)
    assert.equal(new Date(resolved.last_paid).toISOString().slice(0,10),resolved.allocations.find(a=>!a.reversed).date)
    const tenantBoard=(await one("select rent_board(null) as data")).data.bills
    assert.equal(tenantBoard.find(b=>b.id===ids[4]).allocated,-50)
    assert.equal(tenantBoard.find(b=>b.id===ids[0]).paid,950)
    await db.exec('rollback')
    const statement=async (op,p={},actor=uid(1))=>(await db.query('select statement_command($1,$2,$3,$4) as v',[actor,ids[4],op,JSON.stringify(p)])).rows[0].v
    await assert.rejects(statement('read',{},uid(2)))
    await preference('off')
    const disabled=await statement('read')
    assert.equal(disabled.src.mailMode,'off')
    assert.ok(Number.isFinite(disabled.src.previous.overdue))
    await assert.rejects(statement('send',{expected:disabled.src,annual:false}),/vypnuté/)
    await preference('manual')
    const report=await statement('read')
    assert.ok(report.src.rows.length)
    await statement('costs',{expected:report.src,items:[{name:'Water',cost:500}]})
    {     await db.exec('begin')
    await db.exec('update hb_rent.bills set confirmed=true where not confirmed')
    let expected=(await statement('read')).src
    const action=async(op,user=uid(1))=>(await db.query('select annual_action($1,$2,$3,$4) as a',[user,ids[4],op,JSON.stringify({expected,difference:100,date:'2025-01-01',method:'bank'})])).rows[0].a
    await blockedOp(()=>action('annualApprove',uid(2)),/dostupný/)
    assert.deepEqual((await action('annualCheck')).gaps,['2025-04-01'])
    await blockedOp(()=>action('annualApprove'),/Chybějící předpis/)
    await db.exec(`insert into hb_rent.bills(contract_id,unit_id,owner_id,tenant_id,sheet_id,period,rent,services,due,confirmed)
      select c.id,c.unit_id,c.landlord_id,c.tenant_id,e.id,'2025-04-01',e.rent_amount,e.services_total,'2025-03-31',true
      from contracts c join contract_evidence_sheets e on c.id=e.contract_id where c.cislo_smlouvy='TEST' and e.is_archived is not true
      and '2025-04-01' between e.valid_from and e.valid_to limit 1`)
    expected=(await statement('read')).src
    assert.deepEqual((await action('annualCheck')).gaps,[])
    await action('annualApprove')
    await blockedOp(()=>statement('costs',{expected,items:[]}),/přepsat/)
    await action('annualCreate')
    await blockedOp(()=>action('annualCreate'),/postup/)
    await action('annualPay')
    await blockedOp(()=>action('annualPay'),/postup/)
    await db.exec('rollback') }
    await assert.rejects(statement('issue',{expected:report.src}),/změnily/)
    await statement('issue',{expected:(await statement('read')).src,ticket:uid(8),annual:true,snapshot:{number:'V1'},hash:'d'.repeat(64),pdf:Buffer.alloc(500,1).toString('base64')})
    assert.equal((await statement('read')).history.length,1)
    await db.exec(readFileSync('supabase/migrations/140_statement_files.sql','utf8'))
    const filesFor=async(kind,id)=>(await db.query('select statement_files($1,$2) as f',[kind,id])).rows[0].f
    assert.deepEqual(await filesFor('rent_bill',ids[4]),[])
    const originalPdf=Buffer.alloc(500,2).toString('base64')
    await statement('issue',{expected:(await statement('read')).src,ticket:uid(9),annual:false,snapshot:{number:'N1'},hash:'7'.repeat(64),pdf:originalPdf})
    const sheet=(await one("select sheet_id from hb_rent.bills where id='"+ids[4]+"'")).sheet_id
    assert.equal((await filesFor('rent_bill',ids[4]))[0].id,uid(9))
    assert.equal((await filesFor('contract_evidence_sheets',sheet))[0].id,uid(9))
    assert.equal((await statement('download',{ticket:uid(9)})).replace(/\s/g,''),originalPdf)
    const batchSql=readFileSync('supabase/migrations/152_manual_statement_batch.sql','utf8')
    await db.exec(batchSql)
    await db.exec(readFileSync('supabase/migrations/150_bill_read_grants.sql','utf8'))
    await db.exec(readFileSync('supabase/migrations/153_current_tenant_email.sql','utf8'))
    const receiptModeSql=readFileSync('supabase/migrations/154_receipt_mode.sql','utf8')
    await db.exec(receiptModeSql)
    await db.exec(receiptModeSql)
    await db.exec('begin')
    const batchId=(await one("select id from hb_rent.review where valid and confirmed and balance>0 and due is not null and archived is not true limit 1")).id
    const batch=async(op,p={},actor=uid(1))=>(await db.query('select statement_batch($1,$2,$3,$4) as v',[actor,batchId,op,JSON.stringify(p)])).rows[0].v
    await blockedOp(()=>batch('read',{},uid(2)),/dostupný/)
    const batchInfo=await batch('read')
    const batchParams={expected:batchInfo.src,ticket:uid('c'),annual:false,snapshot:{number:'N2'},hash:'9'.repeat(64),pdf:originalPdf,to:batchInfo.src.email}
    await blockedOp(()=>batch('send',{...batchParams,to:'wrong@example.invalid'}),/adresu/)
    await batch('send',batchParams)
    assert.equal((await batch('read')).mail.state,'pending')
    await blockedOp(()=>batch('send',{...batchParams,ticket:uid('d')}),/evidujeme/)
    await db.query("select statement_command($1,$2,'finish',$3)",[uid(1),batchId,JSON.stringify({ticket:batchParams.ticket,state:'accepted',provider:uid('b')})])
    assert.equal((await batch('read')).mail.provider,uid('b'))
    await blockedOp(()=>batch('send',batchParams),/evidujeme/)
    await db.exec("update subjects set email='new@example.invalid' where id='"+uid(2)+"'")
    const updated={...batchParams,expected:(await batch('read')).src,to:'new@example.invalid',ticket:uid('d'),hash:'b'.repeat(64)}
    await blockedOp(()=>batch('send',updated),/evidujeme/)
    await batch('send',{...updated,changedRecipient:batchParams.to})
    await blockedOp(()=>batch('send',{...updated,changedRecipient:batchParams.to}),/evidujeme/)
    assert.equal((await filesFor('rent_bill',batchId)).filter(x=>x.id===batchParams.ticket).length,1)
    await db.exec('rollback')
    const verify=async(key='a'.repeat(64),file=null)=>(await db.query('select verify_receipt($1,$2,$3) as v',['1'.repeat(64),key,file])).rows[0].v
    assert.equal((await verify('d'.repeat(64))).state,'issued')
    const receipt = (await one("select id from hb_rent.receipts where bill='" + ids[4] + "'")).id
    const command = async (op, p = {}, actor = uid(1)) =>
      (await db.query('select receipt_command($1,$2,$3,$4) as info', [actor, receipt, op, JSON.stringify(p)]))
        .rows[0].info
    await db.exec('set role authenticated')
    const contact=async (owner,settings=null)=>(await db.query('select payment_contact($1,$2) as c',[owner,settings])).rows[0].c
    await assert.rejects(contact(uid(2)))
    await assert.rejects(contact(uid(1),{person:uid(2)}))
    await db.exec(`reset role;insert into subject_delegates values('${uid(1)}','${uid(2)}');set role authenticated`)
    assert.equal((await contact(uid(1),{person:uid(2),email:'agent@example.invalid'})).reply.email,'agent@example.invalid')
    await db.exec('reset role;delete from subject_delegates;set role authenticated')
    assert.equal((await contact(uid(1))).reply.person,uid(1))
    await assert.rejects(command('read'), /permission denied/)
    await db.exec('reset role;set role service_role')
    await assert.rejects(command('read', {}, uid(2)), /Nedostupná/)
    const { source } = await command('read')
    const input = {
      verification_hash:'a'.repeat(64),
      expected: source,
      pdf: Buffer.alloc(500).toString('base64'),
      number: 'P1',
      filename: 'a.pdf',
    }
    const doc = await command('issue', input)
    const hash=require('node:crypto').createHash('sha256').update(Buffer.from(input.pdf,'base64')).digest('hex')
    assert.equal((await verify()).state,'valid')
    assert.equal((await verify(null,hash)).matches,true)
    assert.equal((await verify(undefined,'f'.repeat(64))).matches,false)
    assert.equal((await verify('e'.repeat(64),hash)).state,'unknown')
    assert.equal((await verify()).payer,undefined)
    assert.equal(await command('issue', input), doc)
    const payload = {
      reply:(await command('read')).reply,sender:'Homeberry <test@example.invalid>',
      expected: source,
      doc,
      balance: (await command('read')).balance,
      to: 'test@example.invalid',
      subject: 'Test',
      body: 'Test',
      qr: false,
    }
    for (const n of [1, 2, 3]) {
      const ticket = uid(n)
      assert.equal((await command('send', { ...payload, ticket })).pdf.replace(/\s/g, ''), input.pdf)
      await assert.rejects(command('send', { ...payload, ticket: uid(4) }), /probíhá/)
      await command('finish', { ticket, state: n === 3 ? 'failed' : 'accepted' })
    }
    assert.equal((await command('read')).history.length, 4)
    assert.equal((await command('read')).history.find(x=>x.state==='accepted').sender,payload.sender)
    await assert.rejects(command('send',{...payload,reply:{},ticket:uid(6)}),/Kontakt/)
    await db.exec('reset role;set role authenticated')
    const files = async () => (await one("select receipt_files('rent_bill','" + ids[4] + "') as f")).f
    assert.equal((await files())[0].sent, 2)
    assert.equal((await one("select receipt_pdf('" + doc + "') as data")).data.replace(/\s/g, ''), input.pdf)
    await db.exec("reset role;update hb_rent.receipts set amount=900 where id='" + receipt + "'")
    assert.ok((await files())[0].voided)
    assert.equal((await verify()).state,'void')
    await assert.rejects(command('issue', input), /změnila/)
    const next = await command('issue', { ...input, expected: (await command('read')).source, number: 'P2',verification_hash:'b'.repeat(64) })
    assert.notEqual(doc, next)
    assert.equal((await verify()).state,'replaced')
    for(let i=0;i<31;i++)await verify()
    assert.equal((await verify()).state,'limited')
    await db.exec('set role anon')
    await assert.rejects(verify(),/permission denied/)
    await db.exec('reset role')
    assert.equal(
      (await one("select previous from hb_rent.receipt_docs where id='" + next + "'")).previous,
      doc,
    )
    await db.exec('set role authenticated')
    await db.exec(`set test.uid='${uid(2)}'`)
    assert.deepEqual(await filesFor('contract_evidence_sheets',sheet),[])
    assert.deepEqual(await filesFor('rent_bill',ids[4]),[])
    assert.equal((await files()).length, 0)
    assert.equal((await one("select receipt_pdf('" + doc + "') as data")).data, null)
    assert.equal((await overview()).length, 0)
    assert.equal((await one("select bill_info('" + ids[4] + "') as b")).b, null)
    await assert.rejects(rpc(), /dostupný/)
  } finally {
    await db.close()
  }
})
