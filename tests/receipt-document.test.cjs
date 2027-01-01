const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')
const vm = require('node:vm')
function load(file, extra = {}) {
  const exports = {}
  const js = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText
  if (file.endsWith('pdf.ts')) vm.compileFunction(js, ['exports', 'require', 'HB_RECEIPT_FONT'])(
    exports, n=>n.includes('paymentLayout')?load('app/api/paymentLayout.ts'):extra.require(n), fs.readFileSync(require.resolve('dejavu-fonts-ttf/ttf/DejaVuSans.ttf')).toString('base64'),
  )
  else vm.runInNewContext(js, { exports, Buffer, Response, AbortSignal, process, require, ...extra })
  return exports
}
const text = load('app/lib/receiptText.ts')
const payment = load('app/lib/paymentCode.ts')
const sample = {
  date: '2026-05-26',
  period: '2026-06-01',
  payer: 'Eva Bílá',
  surname: 'Bílá',
  recipient: 'Jiří Žák',
  unit: 'ČSA 1/2',
  property: 'Dům',
  kind: 'Částečná úhrada',
  amount: 100,
  method: null,
}
test('Potvrzení • české PDF, bezpečný název a předmět', async () => {
  const pdf = load('app/api/receipt-document/pdf.ts', {
    require: (n) => (n.includes('receiptText') ? text : require(n)),
  })
  assert.equal(text.receiptFile(sample, 'P2026-1'), '2026-06_Potvrzeni_CSA-1-2_Bila_P2026-1.pdf')
  assert.match(text.message(sample).subject, /částečné úhradě nájemného – červen 2026/)
  const bytes = await pdf.renderReceipt(sample, 'P1', '26.05.2026')
  const signed=await pdf.renderReceipt(sample,'P1','26.05.2026','a'.repeat(43))
  const parsed=await require('pdf-lib').PDFDocument.load(signed)
  assert.equal(parsed.getPage(0).node.Annots().size(),2)
  assert.equal(bytes.slice(0, 4).toString(), '%PDF')
  assert.equal((await require('pdf-lib').PDFDocument.load(bytes)).getPageCount(), 1)
})
test('Ruční potvrzení • bez odeslání při náhledu, výslovný souhlas, PDF a QR, historie chyb', async () => {
  const env = {
    NEXT_PUBLIC_SUPABASE_URL: 'https://mock.invalid',
    SUPABASE_PRODUCTION_ORIGIN: 'https://mock.invalid',
    SUPABASE_SERVICE_ROLE_KEY: 'server',
    RENT_FROM: 'owner@example.invalid',
    RESEND_API_KEY: 'key',
    VERCEL_ENV: 'production',
  }
  const bank = { iban: 'CZ7603000000000076327632', vs: '001' }
  let current = null,
    result = 200
  const calls = [],
    events = []
  const db = {
    auth: { getUser: async () => ({ data: { user: { id: 'u' } } }) },
    rpc: async (_, x) => {
      events.push(x)
      if (x.op === 'read')
        return { data: { verification:true,contact:'user@example.invalid',reply:{name:"Agent",email:"agent@example.invalid"},source: sample, current, eligible: true, balance: 500, due: '2026-05-25', bank } }
      if (x.op === 'send') return { data: { pdf: 'YWJj', filename: 'a.pdf' } }
      return { data: true }
    },
  }
  const api = load('app/api/receipt-document/route.ts', {
    process: { env },
    require: (n) => {
      if (n.includes('supabase')) return { createClient: () => db }
      if (n.includes('paymentCode')) return payment
      if (n.includes('receiptText')) return text
      if (n === './pdf') return { renderReceipt: async () => Buffer.from('PDF') }
      return require(n)
    },
    fetch: async (url, init) => {
      calls.push(JSON.parse(init.body))
      return Response.json({ id: 'msg' }, { status: result })
    },
  })
  const id = '00000000-0000-4000-8000-000000000001'
  const send = async (op, options = {}) =>
    api.POST(
      new Request('https://mock.invalid/', {
        method: 'POST',
        headers: { Authorization: 'Bearer fake' },
        body: JSON.stringify({ op, id, ...options }),
      }),
    )
  assert.equal((await api.POST(new Request('https://mock.invalid'))).status, 401)
  env.SUPABASE_PRODUCTION_ORIGIN='https://other.invalid'
  const mismatch=await send('preview')
  assert.equal(mismatch.status,503)
  assert.match((await mismatch.json()).error,/PRODUCTION_ORIGIN/)
  env.SUPABASE_PRODUCTION_ORIGIN='https://mock.invalid/'
  delete env.SUPABASE_SERVICE_ROLE_KEY
  const missing=await send('preview')
  assert.equal(missing.status,503)
  assert.match((await missing.json()).error,/SECRET_KEY/)
  env.SUPABASE_SECRET_KEY='sb_publishable_test'
  assert.equal((await send('preview')).status,503)
  assert.equal(events.length,0)
  env.SUPABASE_SECRET_KEY='sb_secret_test'
  assert.equal((await send('preview')).status, 200)
  delete env.SUPABASE_SECRET_KEY
  env.SUPABASE_SERVICE_ROLE_KEY='server'
  assert.equal((await send('issue', { expected: sample })).status, 200)
  current = 'doc'
  const data = {
    sender:'Jiří Žák – Homeberry <owner@example.invalid>',reply:{name:'Agent',email:'agent@example.invalid'},
    doc: current,
    to: 'user@example.invalid',
    body: 'Test',
    subject: 'Test',
    balance: 500,
    qr: true,
    ...bank,
    ticket: id,
    due: '2026-05-25',
  }
  assert.equal((await send('send', data)).status, 400)
  data.confirm = true
  assert.equal((await send('send',{...data,reply:{email:'other@example.invalid'}})).status,400)
  assert.equal((await send('send', { ...data, balance: 300 })).status, 400)
  assert.equal((await send('send', { ...data, to: 'a@example.invalid,b@example.invalid' })).status, 400)
  assert.equal(calls.length, 0)
  assert.equal((await (await send('send', data)).json()).state, 'accepted')
  assert.equal(calls[0].reply_to,data.reply.email)
  assert.equal(calls[0].from,data.sender)
  assert.match(calls[0].text,/Kontakt pro platby/)
  assert.match(text.signedMessage('Test',{name:'Agent'}),/neodpovídejte/)
  assert.equal(calls[0].attachments.length, 2)
  assert.equal(calls[0].attachments[0].content, 'YWJj')
  result = 422
  await send('send', { ...data, qr: false })
  assert.equal(events.at(-1).p.state, 'failed')
  assert.equal(calls[1].attachments.length, 1)
})

test('Ověření • veřejná odpověď neobsahuje jména, adresu ani přístupový kód', async () => {
  let payload
  const mock = {rpc:async (_,p)=>{
    payload=p
    return {data:{...sample,state:'valid',number:'TEST'}}
  }}
  const api=load('app/api/overeni/route.ts',{
    process:{env:{NEXT_PUBLIC_SUPABASE_URL:'https://test.invalid',SUPABASE_PRODUCTION_ORIGIN:'https://test.invalid',SUPABASE_SECRET_KEY:'mock'}},
    require:n=>n.includes('supabase')?{createClient:()=>mock}:require(n),
  })
  const check=token=>api.POST(new Request('https://test.invalid',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({token})}))
  assert.equal((await check('TEST')).status,400)
  assert.equal(payload,undefined)
  const token='x'.repeat(43)
  const result=await check(token)
  assert.equal(result.headers.get('cache-control'),'private, no-store')
  assert.equal(payload.key_hash,require('node:crypto').createHash('sha256').update(token).digest('hex'))
  const data=await result.json()
  assert.equal(data.number,'TEST')
  for(const field of ['payer','recipient','property','unit','token'])assert.equal(data[field],undefined)
})

test('Předpis a vyúčtování • dvě částky, přeplatek, služby bez dvojího započtení a česká PDF',async()=>{
 const model=load('app/lib/statements.ts',{require:()=>text})
 const codes=[]
 const pdf=load('app/api/statements/pdf.ts',{require:n=>n.includes('receiptText')?text:n.includes('statements')?model:n.includes('paymentCode')?{paymentCode:(...args)=>{const code=payment.paymentCode(...args);codes.push(code);return code}}:require(n)})
 const row={id:'a',period:'2027-02-01',due:'2027-01-25',rent:30000,services:8000,paid:0,balance:38000,valid:true,bonus:{amount:800,earned:0,available:true,deadline:'2027-01-17',debt_free:true,debt:2000},lines:[{name:'Voda',amount:8000}]}
 const s={today:'2027-01-01',target:'a',unit:'Byt',owner:'Majitel',tenant:'Nájemník',bank:{iban:'CZ7603000000000076327632',vs:'001'},year:2027,rows:[row],items:[{name:'Voda',include:true,cost:'7000',quantity:'',price:''}]}
 assert.equal(model.requestAmounts(row).reduced,37200)
 s.previous={overdue:2000,credit:0,count:1,incomplete:false}
 assert.match(model.describeStatement(s,false).messages.join(' '),/dluh/)
 assert.match(model.describeStatement(s,false).messages.join(' '),/samostatně/)
 row.bonus.debt=0
 s.previous.overdue=0
 const clear=model.describeStatement(s,false).messages.join(' ')
 assert.match(clear,/Číslo účtu 76327632\/0300/)
 assert.doesNotMatch(clear,/IBAN|CZ76/)
 assert.equal(model.domesticAccount('CZ20 0600 0000 0002 8143 2642'),'281432642/0600')
 assert.equal(model.domesticAccount('CZ65 0800 0000 1920 0014 5399'),'19-2000145399/0800')
 assert.match(clear,/neevidujeme žádný dluh/)
 assert.doesNotMatch(clear,/samostatně|ostatní dluhy/)
 assert.match(model.debtNotice({...s,previous:undefined},row),/nemáme kompletní/)
 assert.match(model.debtNotice({...s,previous:{...s.previous,incomplete:true}},row),/nemáme kompletní/)
 const a2={...s,previous:{...s.previous,overdue:3280},rows:[{...row,bonus:null}]}
 assert.match(model.describeStatement(a2,false).messages.join(' '),/dluh po splatnosti 3\s280/)
 assert.equal(model.describeStatement(a2,false).amount,38000)
 assert.equal(model.annualResult(a2).total,model.annualResult(s).total)
 assert.match(model.debtNotice({...a2,previous:{...a2.previous,credit:100}},row),/samostatný přeplatek/)
 const partial={...s,previous:{...s.previous,credit:40,applied:60},rows:[{...row,paid:60,balance:37940}]}
 const notice=model.describeStatement(partial,false)
 assert.match(notice.messages.join(' '),/volný přeplatek 40/)
 assert.match(notice.messages.join(' '),/z přeplatku započetli 60/)
 assert.equal(notice.amount,37940)
 await pdf.makeStatement(partial,false,'P2','abc')
 assert.match(codes.at(-1),/AM:37940.00/)
 codes.length=0
 const monthly=await require('pdf-lib').PDFDocument.load(await pdf.makeStatement(s,false,'P1','abc'))
 assert.equal(codes.length,2)
 for(const code of codes) assert.match(code,/\*RN:MAJITEL\*MSG:NAJEM 02\/2027 BYT\*/)
 const ref=payment.paymentCode(s.bank.iban,100,'10006','022027','',{recipient:'FISH-COM',unit:'Apartmán č. 6',period:row.period})
 assert.match(ref,/RN:FISH-COM\*MSG:NAJEM 02\/2027 A6\*/)
 assert.doesNotMatch(payment.paymentCode(s.bank.iban,100,'','','',{recipient:'Test*AM:10',unit:'*ACC:xx',period:row.period}),/\*AM:10\*|\*ACC:XX/)

 for(const code of codes) assert.match(code,/X-VS:001\*X-SS:022027$/)
 assert.match(codes[0],/AM:37200.00/)
 assert.match(codes[1],/AM:38000.00/)
 assert.equal(monthly.getPageCount(),1)
 assert.match(monthly.getTitle(),/Předpis platby/)
 assert.equal(monthly.getPage(0).node.Annots().size(),2)
 assert.ok((await pdf.makeStatement({...s,bank:null},false,'P2','abc')).length>500)
 row.bonus.available=false
 row.bonus.earned=800
 row.paid=38000
 row.balance=-800
 assert.equal(model.requestAmounts(row).reduced,null)
 assert.equal(model.annualResult(s).total,1800)
 assert.ok((await pdf.makeStatement(s,true,'V1','abc')).length>500)
 row.balance=2000
 row.paid=35200
 assert.equal(model.annualResult(s).total,-1000)
})

test('Předpis • ruční odeslání, zastaralé podklady a příloha bez živé pošty',async()=>{
 const model=load('app/lib/statements.ts',{require:()=>text})
 const src={target:'a',email:'tenant@example.invalid',today:'2027-01-01',year:2027,unit:'Byt',owner:'Majitel',tenant:'Nájemník',reply:{name:'Správce',email:'agent@example.invalid'},bank:{iban:'CZ7603000000000076327632',vs:'001'},rows:[{id:'a',valid:true,period:'2027-02-01',due:'2027-01-25',rent:200,services:0,balance:200,paid:0,lines:[]}],items:[]}
 const mail=[],events=[]
 const db={auth:{getUser:async()=>({data:{user:{id:'owner'}}})},rpc:async(_,x)=>{events.push(x);return {data:x.op==='read'?{src,history:[]}:true}}}
 const env={NEXT_PUBLIC_SUPABASE_URL:'https://test.invalid',SUPABASE_PRODUCTION_ORIGIN:'https://test.invalid',SUPABASE_SECRET_KEY:'mock',RENT_FROM:'mail@example.invalid',RESEND_API_KEY:'fake',VERCEL_ENV:'production'}
 const services={process:{env},Uint8Array,require:n=>n.includes('supabase')?{createClient:()=>db}:n.includes('receiptText')?text:n.includes('statements')?model:n==='./pdf'?{makeStatement:async()=>Buffer.from('PDF')}:require(n),fetch:async(_,init)=>{mail.push(JSON.parse(init.body));return Response.json({id:'msg'})}}
 const processor=load('app/api/statements/process.ts',services)
 const api=load('app/api/statements/route.ts',{...services,require:n=>n==='./process'?processor:services.require(n)})
 const request=(op,x={})=>api.POST(new Request('https://test.invalid',{method:'POST',headers:{Authorization:'Bearer fake'},body:JSON.stringify({id:'a',op,...x})}))
 const {stamp}=await(await request('read')).json()
 const args={stamp,to:'tenant@example.invalid',confirm:true}
 assert.equal((await request('send',{...args,confirm:false})).status,400)
 assert.equal((await request('preview',args)).status,200)
 assert.equal(mail.length,0)
 assert.equal((await(await request('send',args)).json()).state,'accepted')
 assert.match(mail[0].html,/Příjemce platby – Majitel/)
 for(const part of [mail[0].text,mail[0].html]) assert.match(part,/NEZASÍLAT/)
 assert.doesNotMatch(text.signedMessage('Potvrzení',src.reply),/NEZASÍLAT/)
 assert.doesNotMatch(text.signedMessage('Předpis',{...src.reply,email:null},true),/NEZASÍLAT/)
 assert.equal(mail[0].reply_to,src.reply.email)
 assert.equal(mail[0].attachments[0].content,'UERG')
 assert.equal(events.at(-1).op,'finish')
 src.bank=null
 const noQR={...args,stamp:(await(await request('read')).json()).stamp}
 assert.equal((await request('preview',noQR)).status,200)
 assert.equal((await(await request('send',noQR)).json()).state,'accepted')
 assert.match(mail[1].text,/sjednaným ve smlouvě/)
 assert.doesNotMatch(mail[1].text,/IBAN/)
 assert.equal(mail[1].attachments[0].content,'UERG')
 src.rows[0].balance=0
 assert.equal((await request('send',{...args,stamp:(await(await request('read')).json()).stamp})).status,400)
 src.rows[0].paid=100
 assert.equal((await request('send',args)).status,409)
 assert.equal(mail.length,2)
 src.mailMode='monthly'
 src.email='test@example.invalid'
 src.rows[0].paid=0
 src.rows[0].balance=200
 const run=valid=>processor.processStatement(async(op,p)=>op==='read'?{src}:true,
   {op:'send',confirm:true,to:src.email},{ticket:'ticket',valid:async()=>valid})
 assert.equal((await run(false)).status,409)
 assert.equal(mail.length,2)
 assert.equal((await run(true)).status,200)
 assert.equal(mail.length,3)
 src.mailMode='off'
 assert.notEqual((await run(true)).status,200)
 src.previous={overdue:21000,credit:0,incomplete:false,count:1}
 src.rows.unshift({...src.rows[0],id:'jan',period:'2027-01-01',due:'2026-12-25',balance:21000})
 src.email=null
 const testArgs={...args,stamp:(await(await request('read')).json()).stamp}
 assert.equal((await request('test',testArgs)).status,400)
 assert.equal(mail.length,3)
 db.auth.getUser=async()=>({data:{user:{id:'owner',email:'self@example.invalid',email_confirmed_at:'2026-01-01'}}})
 assert.equal((await request('test',testArgs)).status,200)
 assert.equal(mail[3].to[0],'self@example.invalid')
 assert.match(mail[3].subject,/TEST/)
 assert.match(mail[3].text,/dluh po splatnosti 21\s000/)
 assert.match(mail[3].text,/NEZASÍLAT/)
 assert.equal(events.at(-2).op,'test')
 assert.equal(events.at(-1).op,'test_finish')
 assert.equal(mail.length,4)
 src.email='batch@example.invalid'
 const check=async()=> (await request('read',{batch:true})).json()
 assert.equal((await check()).reason,'Nezasílat')
 src.mailMode='manual'
 const batchArgs={batch:true,stamp:(await check()).stamp,to:src.email,confirm:true}
 assert.equal((await request('send',{...batchArgs,to:'other@example.invalid'})).status,409)
 assert.equal((await request('send',batchArgs)).status,200)
 assert.equal(mail[4].to[0],src.email)
 assert.equal(mail[4].attachments[0].content,'UERG')
 db.rpc=async(name)=>({data:{src,mail:{state:'accepted',provider:'private'}}})
 assert.equal((await check()).state,'accepted')
 assert.equal((await check()).provider,undefined)
 assert.equal((await request('send',batchArgs)).status,409)
 assert.equal(mail.length,5)
})

test('A6 • televize a internet tvoří jediný sloupec za 5 + 7 měsíců',()=>{
 const model=load('app/lib/statements.ts',{require:()=>text})
 const rows=Array.from({length:12},(_,i)=>({contract:'HNE-6',valid:true,services:800,balance:0,
   lines:[{name:i<5?'Televize, internet':'Televize a internet',amount:800}]}))
 const s={rows,items:[]}
 assert.deepEqual(Array.from(model.serviceItems(s),i=>i.name),['Televize a internet'])
 assert.equal(model.serviceItems(s)[0].include,false)
 assert.equal(model.annualServiceName('Internet'),'Internet')
 s.items=[{name:'Televize, internet',include:true,cost:'8500'}]
 assert.equal(model.annualResult(s).charges.length,0)
 rows.forEach(r=>r.contract='MAN-625')
 assert.equal(model.annualResult(s).charges[0].advance,9600)
 assert.equal(model.annualResult(s).adjustment,1100)
 s.items.push({name:'Televize a internet',include:true,cost:'1000'})
 assert.equal(model.annualResult(s).adjustment,100)
 assert.equal(rows[0].lines[0].name,'Televize, internet')
})

test('SVJ • záloha jen jednou, rozpis, nová služba a kontrola režimu',()=>{
 const api=load('app/lib/statements.ts',{require:()=>text})
 const s={items:[],rows:[{contract:'CSA-514',services:1200,balance:0,valid:true,lines:[{name:'Teplo',amount:1200,settlement:'pausalni'}]}]}
 const [heat]=api.serviceItems(s)
 assert.equal(heat.include,true)
 heat.parts=[{label:'Leden',amount:'500'},{label:'Únor',amount:'800'}]
 s.items=[heat,{extra:true,name:'Výtah',cost:'60',price:'',quantity:'',include:true}]
 assert.equal(api.validCosts(s,s.items),true)
 assert.equal(api.annualResult(s).total,-160)
 assert.equal(api.annualResult(s).charges[1].advance,0)
 assert.equal(api.validCosts(s,[...s.items,s.items[1]]),false)
 heat.parts[0].amount=''
 assert.equal(api.annualResult(s).incomplete,true)
 s.rows[0].contract='HNE-1'
 assert.equal(api.validCosts(s,s.items),false)
 assert.equal(api.serviceItems(s)[0].include,false)
})
