// Exercise the compiled server route with synthetic data, without the source TTF or network access.
const assert = require('node:assert/strict')
const fs = require('node:fs')
assert.ok(!fs.existsSync('node_modules/dejavu-fonts-ttf/ttf/DejaVuSans.ttf'))
process.env.SUPABASE_PRODUCTION_ORIGIN = process.env.NEXT_PUBLIC_SUPABASE_URL
global.fetch = async (input) => {
  const url = String(input.url || input)
  if (url.includes('/auth/v1/user')) return Response.json({ id: 'owner' })
  if (url.includes('/rpc/receipt_command')) return Response.json({
    eligible: true,
    source: {
      date: '2026-03-15', amount: 20370, method: null, payer: 'Eva Žáková', recipient: 'Jiří Žák',
      unit: 'Byt 1/20', property: 'Dům', period: '2026-04-01', kind: 'Úplná úhrada',
    },
  })
  throw Error('Network disabled')
}
async function check() {
  const api = require('./.next/server/app/api/receipt-document/route.js').routeModule.userland
  const result = await api.POST(new Request('https://test.invalid', {
    method: 'POST', headers: { Authorization: 'Bearer synthetic' },
    body: JSON.stringify({ id: '00000000-0000-4000-8000-000000000001', op: 'preview' }),
  }))
  assert.equal(result.status, 200)
  assert.equal(Buffer.from(await result.arrayBuffer()).subarray(0, 5).toString(), '%PDF-')
  console.log('PDF s diakritikou ze serverového balíčku OK')
}
check().catch((err) => { console.error(err); process.exitCode = 1 })
