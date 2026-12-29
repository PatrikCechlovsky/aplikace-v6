const {test}=require('node:test')
const assert=require('node:assert/strict')
const {PGlite}=require('./quality/node_modules/@electric-sql/pglite')
const {readFileSync}=require('node:fs')
test('EL • A2 zachová 700, přiřadí čtyři osoby, koncept přepočítá množství',async()=>{
 const db=new PGlite()
 try{
 await db.exec(`
 create role authenticated; create role anon;
 create table contracts(id int,tenant_id uuid,cislo_smlouvy text,is_archived bool);
 create table contract_evidence_sheets(id uuid,contract_id int,status text,is_archived bool,total_persons int,valid_from date,sheet_number int,services_total numeric,rent_amount numeric,total_amount numeric);
 create table contract_evidence_sheet_services(sheet_id uuid,unit_type text,quantity int,unit_price numeric,total_amount numeric,service_name text,is_archived bool);
 create table tenant_users(id uuid,tenant_id uuid,first_name text,last_name text,birth_date date,note text,is_archived bool);
 create table contract_evidence_sheet_users(sheet_id uuid,tenant_user_id uuid,first_name text,last_name text,birth_date date,note text,is_archived bool default false);
 insert into contracts values(1,gen_random_uuid(),'HNE-2-2026-05-20',false);
 insert into contract_evidence_sheets values(gen_random_uuid(),1,'active',false,5,'2026-07-01',2,17600,20400,38000);
 insert into contract_evidence_sheet_services select id,'flat',1,700,700,'Užívání společných prostor',false from contract_evidence_sheets;
 insert into tenant_users select gen_random_uuid(),tenant_id,'A','B',null,null,false from contracts,generate_series(1,4);
 `)
 await db.exec(readFileSync('supabase/migrations/135_sheet_people.sql','utf8'))
 const call=(ids,prev)=>db.query(`select sheet_people(id,${ids},${prev},status) as n from contract_evidence_sheets`)
 const all='array(select id from tenant_users)',empty="'{}'::uuid[]"
 await assert.rejects(call(empty,empty),/Aktivní EL/)
 assert.equal((await call(all,empty)).rows[0].n,5)
 assert.equal((await db.query('select unit_price::int as p from contract_evidence_sheet_services')).rows[0].p,140)
 await assert.rejects(call(all,empty),/změnily/)
 await db.exec("update contract_evidence_sheets set status='draft'")
 await call(empty,all)
 assert.equal((await db.query('select total_amount::int as a from contract_evidence_sheets')).rows[0].a,20540)
 }finally{await db.close()}
})
