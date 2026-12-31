// Izolované služby. VM nemá přístup k procesním údajům, síti ani skutečné DB.
const { readFileSync } = require('node:fs')
const { runInNewContext } = require('node:vm')
const ts = require('typescript')
const test = require('node:test')
const assert = require('node:assert/strict')

function load(file, imports = {}, globals = {}) {
  const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  })
  const exports = {}
  runInNewContext(outputText, {
    exports, Response, Headers, URL, TextDecoder, AbortSignal,
    require(name) { assert.ok(Object.hasOwn(imports, name)); return imports[name] },
    ...globals,
  })
  return exports
}

test('SEC-07 historie nepřenese údaje při odhlášení, změně účtu nebo obnově relace', () => {
  const h = load('app/lib/formHistory.ts')
  const field = 'test.street'
  h.saveFieldHistory(field,'guest')
  h.setHistoryAccount('A')
  assert.equal(h.loadFieldHistory(field).length,0)
  for (let i=0; i<7; i++) h.saveFieldHistory(field, String(i))
  h.saveFieldHistory(field,' 4 ')
  h.setHistoryAccount('A')
  assert.equal(h.loadFieldHistory(field).join(','),'4,6,5,3,2')
  h.saveFieldHistory('token','test')
  assert.equal(h.loadFieldHistory('token').length,0)
  h.setHistoryAccount('B')
  assert.equal(h.loadFieldHistory(field).length,0)
  h.saveFieldHistory(field,'other')
  h.setHistoryAccount(null)
  h.setHistoryAccount('B')
  assert.equal(h.loadFieldHistory(field).length,0)
})

test('přihlášení, relace, odhlášení a odmítnutí hesla přes náhradu Auth', async () => {
  let session = null
  const auth = {
    signInWithPassword: async ({ email, password }) => {
      if (email !== 'synthetic@example.invalid' || password !== 'ok') return { error: true }
      session = { user: { id: 'test' } }
      return { data: { session } }
    },
    signOut: async () => { session = null },
    getSession: async () => ({ data: { session } }),
  }
  const api = load('app/lib/services/auth.ts', { '../supabaseClient': { supabase: { auth } } })
  assert.equal((await api.login('synthetic@example.invalid','bad')).error,true)
  assert.equal((await api.getCurrentSession()).data.session,null)
  await api.login('synthetic@example.invalid','ok')
  assert.equal((await api.getCurrentSession()).data.session.user.id,'test')
  await api.logout()
  assert.equal((await api.getCurrentSession()).data.session,null)
})

function aresFixture() {
  const state = { calls: 0, authStatus: 200, status: 200 }
  const fetch = async (target, options) => {
    const url = new URL(target)
    assert.equal(options.cache, 'no-store')
    assert.equal(options.redirect, 'error')
    if (url.hostname === 'auth.invalid') {
      return Response.json({ id: 'synthetic' }, {status: state.authStatus})
    }
    state.calls++
    assert.equal(url.hostname,'ares.gov.cz')
    assert.equal(options.headers.authorization,undefined)
    return Response.json({ ico:'00000000', obchodniJmeno:'TEST', internal:'DO-NOT-RETURN',
      sidlo: { nazevObce: 'Test', psc: '00000', hidden: 'DO-NOT-RETURN' } }, { status: state.status })
  }
  const globals = { fetch, process: { env: {
    NEXT_PUBLIC_SUPABASE_URL:'https://auth.invalid', NEXT_PUBLIC_SUPABASE_ANON_KEY:'synthetic'
  } } }
  const shared = load('app/lib/services/addressApi.server.ts', { 'server-only': {}, 'node:https': {} }, globals)
  const route = load('app/api/ares/route.ts', { '../../lib/services/addressApi.server': shared }, globals)
  assert.equal(route.GET,undefined)
  state.post = async (ico='00000000', authorization='Bearer synthetic') => {
    const result = await route.POST(new Request('https://test.invalid/api/ares', {
      method:'POST', headers: { authorization, 'content-type':'application/json' },
      body: JSON.stringify({ ico }),
    }))
    assert.equal(result.headers.get('cache-control'),'private, no-store')
    const body = await result.text()
    assert.doesNotMatch(body,/DO-NOT-RETURN|aresData|https:/)
    return { status: result.status, json: JSON.parse(body) }
  }
  return state
}

test('SEC-06 ARES vyžaduje ověřený účet a platný vstup', async () => {
  const s = aresFixture()
  assert.equal((await s.post('00000000','')).status,401)
  assert.equal((await s.post('123')).status,400)
  s.authStatus=401
  assert.equal((await s.post()).status,401)
  assert.equal(s.calls,0)
})

test('SEC-06 ARES vrací pouze formulářová data, omezuje požadavky a nezveřejní chybu', async () => {
  const s = aresFixture()
  assert.equal((await s.post()).json.companyName,'TEST')
  s.status = 404
  assert.equal((await s.post()).status,404)
  s.status = 500
  assert.equal((await s.post()).status,503)
  s.status = 200
  for (let i=0; i<7; i++) assert.equal((await s.post()).status,200)
  assert.equal((await s.post()).status,429)
  assert.equal(s.calls,10)
})

// Minimální náhrada Supabase QueryBuilderu nad syntetickými poli.
// Žádný soubor z adresářů data a docs/data se zde nenačítá.
function relationsFixture() {
  const tables = require('./fixtures/relations.cjs')()
  const supabase = { from(table) {
    let rows = [...tables[table]]
    let action, payload
    const query = {
      select() { return query },
      eq(key, value) { rows = rows.filter(r => r[key] === value); return query },
      in(key, list) { rows = rows.filter(r => list.includes(r[key])); return query },
      or(filter) {
        assert.equal(filter,'is_archived.is.null,is_archived.eq.false')
        rows = rows.filter(r => !r.is_archived)
        return query
      },
      order(key, {ascending}) {
        rows.sort((a,b) => (a[key] - b[key]) * (ascending ? 1 : -1))
        return query
      },
      limit(size) { rows = rows.slice(0,size); return query },
      delete() { action='remove'; return query },
      update(data) { action='update'; payload=data; return query },
      insert(data) { action='insert'; payload=data; return query },
      maybeSingle() { return query.single() },
      single() { return query.then(result => ({...result, data:result.data[0]})) },
      then(resolve) {
        if (action === 'update') rows.forEach(row => Object.assign(row,payload))
        if (action === 'remove') tables[table] = tables[table].filter(r => !rows.includes(r))
        if (action === 'insert') tables[table].push(...payload)
        return resolve({ data: rows, error: null })
      },
    }
    return query
  } }
  const imports = {
    '../supabaseClient': {supabase}, '@/app/lib/supabaseClient': {supabase},
    '../logger': {default: () => ({debug() {},error() {}})},
  }
  return { tables, contracts: load('app/lib/services/contracts.ts',imports),
    sheets: load('app/lib/services/contractEvidenceSheets.ts',imports),
    people: load('app/lib/services/tenantUsers.ts',imports) }
}

test('050/060 smlouva vede ke správné jednotce, nemovitosti a pronajímateli', async () => {
  const {contracts} = relationsFixture()
  const a = await contracts.getTenantUnitAssignmentFromContracts('A')
  assert.equal(a.contractId,'active')
  assert.equal(a.unitId,'unit-A')
  assert.equal(a.propertyName,'Property-A')
  assert.equal(a.landlordName,'Landlord-A')
  assert.equal((await contracts.getTenantUnitAssignmentFromContracts('B')).contractId,'future')
  assert.equal((await contracts.getTenantUnitAssignmentFromContracts('unknown')).type,'none')
})

test('050 osoby se filtrují podle nájemníka a archivace', async () => {
  const {people} = relationsFixture()
  assert.deepEqual((await people.listTenantUsers('A')).map(row => row.id),['a1'])
  assert.equal((await people.listTenantUsers('A',true)).length,2)
  assert.equal((await people.listTenantUsers('B'))[0].id,'b1')
})

test('060/070 výpočet osob, plochy, paušálu a nájemného pouze na správném listu', async () => {
  const {tables} = relationsFixture()
  const calls=[]
  const api={from(table){
    let rows=tables[table]
    const q={select(){return q},eq(k,v){rows=rows.filter(r=>r[k]===v);return q},in(){return q},
      single(){return {data:rows[0]}},maybeSingle(){return q.single()},then(fn){return fn({data:rows})}}
    return q
  },async rpc(name,p){calls.push([name,p]);return {data:'saved'}}}
  const sheets=load('app/lib/services/contractEvidenceSheets.ts',{'../supabaseClient':{supabase:api},'../logger':{default:()=>({debug(){},error(){}})}})
  await sheets.saveEvidenceSheetServices('sheet',[
    {service_id:'area',service_name:'Area',unit_type:'flat',unit_price:2,quantity:1},
    {service_id:'person',service_name:'Person',unit_type:'flat',unit_price:5,quantity:1},
    {service_name:'Flat',unit_type:'flat',unit_price:7,quantity:2,settlement_period:'pausalni'},
  ])
  assert.equal(calls[0][0],'save_el_lines')
  assert.equal(calls[0][1].target,'sheet')
  const rows=Array.from(calls[0][1].changes)
  assert.deepEqual(rows.map(r=>r.total_amount),[100,15,14])
  assert.equal(rows[1].unit_type,'person')
  assert.equal(rows[2].settlement_period,'pausalni')
  assert.equal(tables.contract_evidence_sheet_services.length,2)
  await sheets.saveEvidenceSheetServices('sheet',[])
  assert.equal(calls.length,1)
})

test('060 neodstraní aktivní list ani starší koncept, archivuje předchozí platnou verzi', async () => {
  const {sheets,tables} = relationsFixture()
  await assert.rejects(sheets.deleteEvidenceSheetDraft('previous'),/koncept/)
  tables.contract_evidence_sheets.push({id:'older',status:'draft',contract_id:'active',sheet_number:0})
  await assert.rejects(sheets.deleteEvidenceSheetDraft('older'),/poslední/)
  assert.equal((await sheets.activateEvidenceSheet('sheet')).status,'active')
  assert.equal((await sheets.getEvidenceSheet('previous')).status,'archived')
  assert.equal((await sheets.getEvidenceSheet('separate')).status,'draft')
})

test('formát systémových dat ošetří chybějící a neplatné hodnoty', () => {
  const f = load('app/lib/formatters/formatDateTime.ts')
  assert.equal(f.formatDate(null),'—')
  assert.equal(f.formatDateTime('invalid'),'—')
  assert.equal(f.formatDateTime('2024-02-29T13:08:09'),'29.02.2024 13:08')
})

test('SEC-11.1 aplikační klient vybere nový klíč před dočasnou zálohou', () => {
  for (const current of [undefined,'sb_publishable_synthetic']) {
    const process = {env:{NODE_ENV:'production',NEXT_PUBLIC_SUPABASE_URL:'https://test.invalid',
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:current,NEXT_PUBLIC_SUPABASE_ANON_KEY:'synthetic-legacy'}}
    const config = load('app/lib/env.ts', {}, {process})
    const client = load('app/lib/supabaseClient.ts', {
      './env':config,'@supabase/supabase-js':{createClient:(_url,key)=>key}
    })
    assert.equal(client.supabase,current || 'synthetic-legacy')
  }
})

for (const scope of ['unit','property']) test('Přílohy skupiny a jejích služeb – '+scope, async () => {
  const binding = scope+'_service_binding'
  const db = {
    service_groups: [{id:'g',name:'SVJ',[scope+'_id']:'home',
      service_group_members:['a','b'].map(id=>({[scope+'_service_id']:id}))}],
    ['v_'+scope+'_services_list']: ['a','b','c'].map(id=>({id,name:id,[scope+'_id']:id==='b'?'other':'home'})),
    v_document_latest_version: ['g','a','b','c','a'].map((entity_id,id)=>({
      id,entity_id,entity_type:id===0?'service_group':binding,is_archived:id===4
    }))
  }
  const supabase = {from(table) {
    let data=db[table]
    return {
      select(){return this}, order(){return this},
      eq(k,v){data=data.filter(r=>r[k]===v);return this},
      in(k,v){data=data.filter(r=>v.includes(r[k]));return this},
      maybeSingle(){return {data:data[0]}}, then(resolve){resolve({data})}
    }
  }}
  const {listAttachments}=load('app/lib/attachments.ts',{'@/app/lib/supabaseClient':{supabase}})
  const args={entityType:'service_group',entityId:'g',includeArchived:false}
  const rows=await listAttachments(args)
  assert.equal(rows.length,2)
  assert.equal(rows[1].service_name,'a')
  assert.equal(rows[1].entity_type,binding)
  assert.equal((await listAttachments({...args,includeArchived:true})).length,3)
  assert.equal((await listAttachments({...args,includeGroupLinks:false})).length,1)
})

test('Hněvice • voda a elektřina se vyúčtují i u starších EL s odlišným režimem',()=>{
  const api=load('app/lib/statements.ts',{'./receiptText':{}})
  const source={items:[],rows:['pausalni','rocne'].map(settlement=>({contract:'HNE-2',services:250,balance:0,valid:true,
    lines:[{name:'Voda',amount:150,settlement},{name:'Elektřina',amount:100,settlement:'pausalni'}]}))}
  const items=api.serviceItems(source)
  assert.equal(items.length,2)
  assert.equal(items[0].include,true)
  assert.equal(api.annualResult(source).charges.find(c=>c.name==='Voda').advance,300)
  assert.equal(api.annualResult(source).incomplete,true)
  source.items=[{...items[0],include:false}]
  assert.equal(api.serviceItems(source)[0].include,true)
})
