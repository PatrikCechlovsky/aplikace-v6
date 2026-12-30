import { domesticAccount } from '@/app/lib/statements'
import { processStatement } from '../statements/process'
import { createClient } from '@supabase/supabase-js'
import { timingSafeEqual } from 'node:crypto'
import QRCode from 'qrcode'
import { paymentCode } from '@/app/lib/paymentCode'

export const dynamic = 'force-dynamic'
export const maxDuration = 60
const env = process.env
type RequestData = {
  owner_name?: string
  unit_name?: string
  iban: string
  vs: string
  balance: number
  period: string
  due: string
  channel: string
  destination: string
}
async function send(row: RequestData, ticket: string, stillValid: () => Promise<boolean>) {
  const { iban, vs, balance, due, destination, period } = row
  const code = paymentCode(iban, Number(balance), vs, period.slice(5, 7) + period.slice(0, 4), '', {recipient:row.owner_name, unit:row.unit_name, period})
  if (!code) throw Error()
  const png = await QRCode.toBuffer(code, { width: 400, errorCorrectionLevel: 'M' })
  const month = period.slice(5, 7) + '/' + period.slice(0, 4)
  const date = due.split('-').reverse().join('.')
  const amount = Number(balance).toFixed(2).replace('.', ',')
  const signal = () => AbortSignal.timeout(7000)
  if (row.channel === 'email') {
    if (!/^[^\s,;<>@]+@[^\s,;<>@]+\.[^\s,;<>@]+$/.test(destination)) throw Error()
    if (!(await stillValid())) return 'skipped'
    const result = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      signal: signal(),
      headers: {
        Authorization: 'Bearer ' + env.RESEND_API_KEY,
        'Content-Type': 'application/json',
        'Idempotency-Key': 'rent-' + ticket,
      },
      body: JSON.stringify({
        from: env.RENT_FROM,
        to: [destination],
        subject: 'Předpis na ' + month,
        text: [
          'Dobrý den,',
          'posíláme předpis na ' + month + '.',
          'Zbývá uhradit ' + amount + ' Kč do ' + date + '.',
          'Číslo účtu ' + domesticAccount(iban),
          'Variabilní symbol ' + vs,
          'QR platbu najdete v příloze. Pokud jste mezitím zaplatili, platbu neopakujte. Pro změnu zasílání kontaktujte pronajímatele.',
        ].join('\n'),
        attachments: [{ filename: 'QR-platba.png', content: png.toString('base64') }],
      }),
    })
    if (!result.ok) throw Error()
  } else {
    if (
      !/^v\d+\.\d+$/.test(env.WA_VERSION || '') ||
      !/^\d+$/.test(env.WA_PHONE_ID || '') ||
      !/^\d{8,15}$/.test(destination)
    )
      throw Error()
    const url = 'https://graph.facebook.com/' + env.WA_VERSION + '/' + env.WA_PHONE_ID
    const headers = { Authorization: 'Bearer ' + env.WA_TOKEN }
    const body = new FormData()
    body.set('messaging_product', 'whatsapp')
    body.set('file', new Blob([new Uint8Array(png)], { type: 'image/png' }), 'qr.png')
    const media = await fetch(url + '/media', { method: 'POST', body, headers, signal: signal() })
    if (!media.ok) throw Error()
    const { id } = await media.json()
    if (!id) throw Error()
    if (!(await stillValid())) return 'skipped'
    const result = await fetch(url + '/messages', {
      method: 'POST',
      signal: signal(),
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: destination,
        type: 'template',
        template: {
          name: env.WA_TEMPLATE,
          language: { code: 'cs' },
          components: [
            { type: 'header', parameters: [{ type: 'image', image: { id } }] },
            { type: 'body', parameters: [month, amount, date, iban, vs].map((text) => ({ type: 'text', text })) },
          ],
        },
      }),
    })
    if (!result.ok) throw Error()
  }
  return 'sent'
}
export async function GET(req: Request) {
  const header = Buffer.from(req.headers.get('authorization') || '')
  const expected = Buffer.from('Bearer ' + env.CRON_SECRET)
  if (!env.CRON_SECRET || header.length !== expected.length || !timingSafeEqual(header, expected))
    return new Response(null, { status: 401 })
  const channels: string[] = []
  if (env.RESEND_API_KEY && env.RENT_FROM) channels.push('email')
  if (env.WA_VERSION && env.WA_PHONE_ID && env.WA_TOKEN && env.WA_TEMPLATE) channels.push('whatsapp')
  const key = env.SUPABASE_SECRET_KEY?.trim() || env.SUPABASE_SERVICE_ROLE_KEY
  if (
    env.VERCEL_ENV !== 'production' ||
    env.RENT_SEND_ENABLED !== 'true' ||
    !channels.length ||
    !key ||
    !env.NEXT_PUBLIC_SUPABASE_URL ||
    env.NEXT_PUBLIC_SUPABASE_URL !== env.SUPABASE_PRODUCTION_ORIGIN
  )
    return Response.json({ disabled: true })
  const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  async function call(op: string, ticket?: string) {
    const { data, error } = await db.rpc('rent_dispatch', { op, channels, ticket: ticket ?? null })
    if (error) throw Error('Chyba fronty předpisů')
    return data
  }
  let sent = 0,
    failed = 0
  const start = Date.now()
  while (Date.now() - start < 40000) {
    const ticket = await call('claim')
    if (!ticket) break
    let state = 'skipped'
    try {
      const row = await call('check', ticket)
      const valid = async () => JSON.stringify(row) === JSON.stringify(await call('check',ticket))
      if (row?.monthly) {
        const response = await processStatement(async (op,p={}) => {
          const result = await db.rpc('statement_command',{who:row.sender_id,target:row.id,op,p})
          if (result.error) throw Error('Nelze uložit předpis.')
          return result.data
        },{op:'send',to:row.destination,confirm:true},{ticket,valid})
        state = response.ok && (await response.json()).state==='accepted' ? 'sent' : 'failed'
        if (state==='failed') failed++
      } else if (row) state = await send(row,ticket,valid)
    } catch {
      state = 'failed'
      failed++
    }
    if (state === 'sent') sent++
    await call(state, ticket)
    await new Promise((resolve) => setTimeout(resolve, 550))
  }
  return Response.json({ sent, failed })
}
