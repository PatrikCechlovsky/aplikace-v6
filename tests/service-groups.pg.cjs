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
  await t.test('120 – navazující skupina, společná platnost a oddělená historie',async () => {
    await db.exec(`reset role;
      create table generic_types(id uuid primary key);
      alter table property_services add column billing_periodicity_id uuid,add column category_id uuid,
        add column billing_type_id uuid,add column vat_rate_id uuid,add column unit_id uuid,add column payer_side text,add column note text,
        alter column id set default gen_random_uuid();
      alter table unit_services add column billing_periodicity_id uuid,add column category_id uuid,
        add column billing_type_id uuid,add column vat_rate_id uuid,add column service_unit_id uuid,add column payer_side text,add column note text,
        alter column id set default gen_random_uuid();
      grant insert,update on property_services,unit_services to authenticated;
      update unit_services set valid_to='2028-02-29';`)
    await db.exec(migration('120_service_group_versions'))
    await db.exec('set role authenticated')
    const original = await one('select *,valid_to::text as ending from service_groups')
    assert.equal(original.ending,'2028-02-29')
    const write = async (group,items,action) => (await db.query('select write_service_group($1,$2,$3) id',
      [JSON.stringify(group),JSON.stringify(items),action])).rows[0].id
    const base = {...original,valid_from:'2028-03-01',valid_to:null,vs:'0012'}
    const rows=[{id:id(9).slice(1,-1),amount:320},{name:'Úklid',amount:120}]
    await assert.rejects(write({...base,valid_from:'2028-03-02'},rows,'copy'),/následující/)
    await assert.rejects(write(base,[...rows,{name:'Chyba',amount:-20}],'copy'),/částka/)
    assert.equal((await one('select count(*) n from unit_services')).n,1)
    const next = await write(base,rows,'copy')
    const get = () => one(`select * from service_groups where id='${next}'`)
    assert.equal((await get()).previous_id,original.id)
    assert.equal((await get()).vs,'0012')
    assert.equal((await one("select count(*) n from unit_services where valid_from='2028-03-01'")).n,2)
    assert.equal((await one(`select amount from unit_services where id=${id(9)}`)).amount,'300')
    await assert.rejects(write(original,rows,'update'),/Předchozí/)
    await write(await get(),[],'archive')
    assert.equal((await one('select count(*) n from unit_services where is_archived')).n,2)
    await write(await get(),[],'restore')
    await assert.rejects(db.exec("update unit_services set amount=1 where valid_from='2028-03-01'"),/detailu skupiny/)
    const planned=await plan([next],440,'null,'+id(5),'2028-03-01')
    assert.deepEqual((await one(`select payment_terms from landlord_cost_groups where id='${planned.id}'`)).payment_terms,{vs:'0012'})
    await db.exec(`set test.uid=${id(11)}`)
    await assert.rejects(write(base,rows,'copy'),/Neplatný/)
    const first = await one(`select * from service_groups where id='${a.id}'`)
    const edited = {...first,valid_from:'2028-01-01',valid_to:'2028-12-31'}
    const lines=[{id:id(6).slice(1,-1),amount:130,is_rebillable:true,split_to_units:true,split_basis:'persons'}]
    await write(edited,lines,'update')
    await assert.rejects(write(edited,lines,'update'),/změnila/)
    const updated = await one(`select * from service_groups where id='${a.id}'`)
    const continued=await write({...updated,valid_from:'2029-01-01',valid_to:null,vs:'033'},lines,'copy')
    const second=await write({...updated,name:'Druhá složka',valid_from:'2029-01-01',valid_to:null,vs:'034'},[{name:'Servis',amount:20}],'create')
    await assert.rejects(plan([continued,second],150,undefined,'2029-01-01'),/platebních/)
    const x=await plan([continued],130,undefined,'2029-01-01')
    const y=await plan([second],20,undefined,'2029-01-01')
    await assert.rejects(one(`select merge_service_drafts(array['${x.id}','${y.id}']::uuid[],150)`),/Nelze/)
    const third=await write({...updated,name:'Třetí složka',valid_from:'2029-01-01',valid_to:null,vs:'033'},[{name:'Úklid',amount:10}],'create')
    const z=await plan([third],10,undefined,'2029-01-01')
    const combined=await one(`select merge_service_drafts(array['${x.id}','${z.id}']::uuid[],140) id`)
    assert.equal((await one(`select payment_terms->>'vs' vs from landlord_cost_groups where id='${combined.id}'`)).vs,'033')
    assert.equal((await one("select count(*) n from property_services where split_to_units and split_basis='persons'")).n,2)
    const bulk=migration('121_rent_schedule').split('-- Atomic series')[1]
    await db.exec(`reset role; alter table generic_types add column name text;
      insert into generic_types values (${id(88)},'Měsíčně');
      update service_groups set periodicity_id=${id(88)} where id='${continued}';
      grant select on generic_types to authenticated;`)
    await db.exec('create function public.plan_monthly_series'+bulk.split('create function public.plan_monthly_series')[1].split('notify pgrst')[0])
    await db.exec('set role authenticated')
    const series=month=>one(`select plan_monthly_series(${id(3)},null,array[id],array[revision],'${month}',130,3) n from service_groups where id='${continued}'`)
    assert.equal((await series('2029-03-01')).n,3)
    await assert.rejects(series('2029-02-01'))
    assert.equal((await one('select count(*) n from landlord_cost_groups where period_year=2029 and period_month=2')).n,0)
  })
})
