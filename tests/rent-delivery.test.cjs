const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const compile = (file) =>
  ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true, target: ts.ScriptTarget.ES2022 },
  }).outputText
const statements = {}
vm.runInNewContext(compile('app/lib/statements.ts'), { exports: statements, require: () => ({}) })
const payment = {}
vm.runInNewContext(compile('app/lib/paymentCode.ts'), { exports: payment })
for (const channel of ['email', 'whatsapp'])
  test('Měsíční rozesílka • ' + channel + ' • žádné připojení k síti', async () => {
    const env = {
      VERCEL_ENV: 'production',
      CRON_SECRET: 'test',
      RENT_SEND_ENABLED: 'true',
      SUPABASE_SERVICE_ROLE_KEY: 'mock',
      NEXT_PUBLIC_SUPABASE_URL: 'https://test.invalid',
      SUPABASE_PRODUCTION_ORIGIN: 'https://test.invalid',
      WA_VERSION: 'v99.0',
      WA_PHONE_ID: '123',
      WA_TOKEN: 'x',
      WA_TEMPLATE: 'test',
      RENT_FROM: 'x',
      RESEND_API_KEY: 'x',
    }
    const item = {
      period: '2027-01-01',
      due: '2026-12-25',
      balance: 6000,
      iban: 'CZ7603000000000076327632',
      vs: '001',
      channel,
      destination: channel === 'email' ? 'test@example.invalid' : '420000000000',
    }
    let checks = 0,
      claimed = false,
      fail = false
    const requests = [],
      results = []
    const db = {
      rpc: async (name, { op }) => {
        assert.equal(name, 'rent_dispatch')
        if (op === 'claim') {
          const data = claimed ? null : 'ticket'
          claimed = true
          return { data }
        }
        if (op === 'check') return { data: ++checks === 2 && fail ? null : item }
        results.push(op)
        return {}
      },
    }
    const api = {}
    const libs = {
      '@/app/lib/statements': statements,
      '@supabase/supabase-js': { createClient: () => db },
      '@/app/lib/paymentCode': payment,
      'node:crypto': require('node:crypto'),
      qrcode: require('qrcode'),
    }
    vm.runInNewContext(compile('app/api/rent-reminders/route.ts'), {
      exports: api,
      require: (n) => libs[n],
      process: { env },
      Buffer,
      Blob,
      FormData,
      Response,
      AbortSignal,
      setTimeout: (f) => f(),
      fetch: async (url, params) => {
        if (url.endsWith('/media')) {
          assert.ok(params.body.get('file').size > 100)
          return Response.json({ id: 'qr' })
        }
        requests.push(JSON.parse(params.body))
        return Response.json({})
      },
    })
    const run = () => api.GET(new Request('https://test.invalid', { headers: { authorization: 'Bearer test' } }))
    assert.equal((await run()).status, 200)
    assert.equal(requests.length, 1)
    assert.match(JSON.stringify(requests[0]), /6000,00/)
    assert.match(JSON.stringify(requests[0]), /25.12.2026/)
    if (channel === 'email')
      assert.equal(Buffer.from(requests[0].attachments[0].content, 'base64').toString('ascii', 1, 4), 'PNG')
    else assert.equal(requests[0].template.components[0].parameters[0].image.id, 'qr')
    checks = 0
    claimed = false
    fail = true
    await run()
    assert.equal(requests.length, 1)
    assert.deepEqual(results, ['sent', 'skipped'])
  })
