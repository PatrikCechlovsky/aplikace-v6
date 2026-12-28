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
    exports, extra.require, fs.readFileSync(require.resolve('dejavu-fonts-ttf/ttf/DejaVuSans.ttf')).toString('base64'),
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
  assert.equal(parsed.getPage(0).node.Annots().size(),1)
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
        return { data: { verification:true,reply:{name:"Agent",email:"agent@example.invalid"},source: sample, current, eligible: true, balance: 500, due: '2026-05-25', bank } }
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
