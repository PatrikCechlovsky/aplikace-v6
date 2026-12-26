const {test} = require('node:test')
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const {PGlite} = require('@electric-sql/pglite')

test('040 → 080 | skupiny služeb a návrhy plateb', async t => {
  const db = new PGlite()
  t.after(() => db.close())
  const id = n => "'00000000-0000-0000-0000-"+String(n).padStart(12,'0')+"'"
  const one = async sql => (await db.query(sql)).rows[0]
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    grant usage on schema auth to authenticated;
    create function auth.uid() returns uuid language sql as $$select current_setting('test.uid')::uuid$$;
    create function auth.jwt() returns jsonb language sql as $$select current_setting('test.jwt')::jsonb$$;
    create table app_admins(user_id uuid);
    create table subjects(id uuid primary key,auth_user_id uuid);
    create table properties(id uuid primary key,landlord_id uuid,is_archived bool default false);
    create table units(like properties including all,property_id uuid);
    create table service_catalog(id uuid primary key,name text,base_price numeric);
    create table property_services(id uuid primary key,property_id uuid,name text,amount numeric,service_id uuid,
      periodicity_id uuid,is_rebillable bool,split_to_units bool,split_basis text,is_archived bool default false,valid_from date,valid_to date);
    create table unit_services(like property_services including all,unit_id uuid);
    insert into subjects values (${id(1)},${id(11)}),(${id(2)},${id(22)});
    insert into properties(id,landlord_id) values (${id(3)},${id(1)}),(${id(4)},${id(2)});
    insert into units(id,landlord_id,property_id) values (${id(5)},${id(2)},${id(3)});
    insert into property_services(id,property_id,name,amount) values
      (${id(6)},${id(3)},'Voda',100.10),(${id(7)},${id(3)},'Teplo',200.20),(${id(8)},${id(4)},'Cizí',10);
    insert into unit_services(id,unit_id,name,amount) values (${id(9)},${id(5)},'Internet',300);
  `)
  const migration = name => readFileSync('supabase/migrations/'+name+'.sql','utf8')
  await db.exec(migration('118_create_landlord_cost_payments'))
  await db.exec('grant select on all tables in schema public to authenticated; grant insert,update on landlord_cost_groups,landlord_cost_group_items,landlord_cost_payments to authenticated')
  await db.exec(migration('119_service_groups'))
  await db.exec(`set role authenticated; set test.uid=${id(11)}; set test.jwt='{}'`)
  const save = (name, ids, scope=id(3)+',null', payee='SVJ', edit='null,null') =>
    one(`select save_service_group(${scope},${edit},'${name}','${payee}',31,array[${ids.map(id)}]::uuid[]) as id`)
  const plan = (ids, amount, scope=id(3)+',null', month='2028-02-01') =>
    one(`select plan_service_payment(${scope},array['${ids.join("','")}']::uuid[],array(select (select revision from service_groups where id=x) from unnest(array['${ids.join("','")}']::uuid[]) x),'${month}',${amount}) as id`)
  const a = await save('První',[6])
  const b = await save('Druhá',[7])
  const group = await one(`select * from service_groups where id='${a.id}'`)
  await t.test('cizí služba, duplicita a neaktuální verze nezmění původní členství', async () => {
    await assert.rejects(save('Jiná',[8]),/row-level/)
    await assert.rejects(save('Duplicita',[6]),/unique/)
    await assert.rejects(save('Změna',[7],undefined,'SVJ',`'${a.id}','${group.revision}'`),/unique/)
    await assert.rejects(save('Změna',[6],undefined,'SVJ',`'${a.id}',${id(88)}`),/Obnovte/)
    assert.equal((await one('select count(*) n from service_groups')).n,2)
  })
  await t.test('nesprávný součet vrátí celou transakci',async () => {
    await assert.rejects(plan([a.id,b.id],301),/částky/)
    assert.equal((await one('select count(*) n from landlord_cost_groups')).n,0)
  })
  await t.test('společný koncept, haléře, přestupný únor a opakovaný pokus',async () => {
    await plan([a.id,b.id],300.30)
    assert.deepEqual(await one('select planned_total,due_date::text,status from landlord_cost_groups'),
      {planned_total:'300.30',due_date:'2028-02-29',status:'draft'})
    await assert.rejects(plan([a.id],100.10),/unique/)
    await save('Úprava',[6],undefined,'Jiný',`'${a.id}','${group.revision}'`)
    await assert.rejects(plan([a.id,b.id],300.30),/příjemce/)
    await assert.rejects(one(`select plan_service_payment(${id(3)},null,array['${a.id}']::uuid[],array['${group.revision}']::uuid[],'2028-03-01',100.10)`),/Obnovte/)
    assert.equal((await one('select name from landlord_cost_groups')).name,'Druhá + První')
  })
  await t.test('pozdější sloučení zachová původní koncepty, odmítne opakování a skutečnou úhradu',async () => {
    const current = await one(`select revision from service_groups where id='${a.id}'`)
    await save('Voda',[6],undefined,'SVJ',`'${a.id}','${current.revision}'`)
    const pair = async month => [
      (await plan([a.id],100.10,undefined,month)).id,
      (await plan([b.id],200.20,undefined,month)).id,
    ]
    const merge = ids => one(`select merge_service_drafts(array['${ids.join("','")}']::uuid[],300.30) id`)
    const march = await pair('2028-03-01')
    const april = await pair('2028-04-01')
    await assert.rejects(merge([march[0],april[1]]),/Nelze/)
    const combined = await merge(march)
    assert.equal((await one(`select count(*) n from landlord_cost_groups where is_archived and merged_into='${combined.id}'`)).n,2)
    assert.equal((await one(`select sum(amount) total from landlord_cost_group_items where group_id='${combined.id}'`)).total,'300.30')
    await assert.rejects(merge(march),/Nelze/)
    await db.exec(`insert into landlord_cost_payments(group_id,paid_at,amount) values ('${april[0]}','2028-04-01',10)`)
    await assert.rejects(merge(april),/Nelze/)
    assert.equal((await one('select count(*) n from landlord_cost_groups where not is_archived and period_month=4')).n,2)
  })
  await t.test('anonymní relace ani jiný vlastník nevidí skupiny domu',async () => {
    await db.exec(`set test.jwt='{"is_anonymous":true}'`)
    assert.equal(await one('select * from service_groups'),undefined)
    await db.exec(`set test.jwt='{}'; set test.uid=${id(22)}`)
    assert.equal(await one('select * from service_groups'),undefined)
    await assert.rejects(plan([a.id],100.10),/Neplatný/)
    const unit = 'null,'+id(5)
    const c = await save('Byt',[9],unit)
    await plan([c.id],300,unit)
    assert.equal((await one('select name from landlord_cost_groups')).name,'Byt')
  })
})
