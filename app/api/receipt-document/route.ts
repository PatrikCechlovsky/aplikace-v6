import { createClient } from '@supabase/supabase-js'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import QRCode from 'qrcode'
import { paymentCode } from '../../lib/paymentCode'
import { receiptFile, signedMessage, message } from '../../lib/receiptText'
import { renderReceipt } from './pdf'
export const dynamic = 'force-dynamic'
const headers = { 'Cache-Control': 'private, no-store' }
const fail = (error: string, status = 400) => Response.json({ error }, { status, headers })
export async function POST(req: Request) {
  const token = req.headers.get('authorization')?.match(/^Bearer (\S+)$/)?.[1]
  if (!token) return fail('Přihlaste se.', 401)
  const env = process.env
  const url = env.NEXT_PUBLIC_SUPABASE_URL?.trim().replace(/\/$/, '')
  const production = env.SUPABASE_PRODUCTION_ORIGIN?.trim().replace(/\/$/, '')
  if (!url || !production || url !== production || !/^https:\/\/[a-z0-9.-]+$/i.test(url))
    return fail(
      'Adresa produkční databáze nesouhlasí. Ve Vercelu zkontrolujte SUPABASE_PRODUCTION_ORIGIN a NEXT_PUBLIC_SUPABASE_URL.',
      503,
    )
  const key = env.SUPABASE_SECRET_KEY?.trim() || env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  if (!key || key.startsWith('sb_publishable_') || key === env.NEXT_PUBLIC_SUPABASE_ANON_KEY)
    return fail(
      'Chybí tajný klíč Supabase pro potvrzení. Ve Vercelu nastavte SUPABASE_SECRET_KEY pro Production a proveďte nové nasazení.',
      503,
    )
  const db = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  try {
    const {
      data: { user },
      error,
    } = await db.auth.getUser(token)
    if (error || !user || user.is_anonymous) return fail('Přihlaste se znovu.', 401)
    const x = await req.json()
    if (!/^[a-f0-9-]{36}$/i.test(x.id) || !['read', 'preview', 'issue', 'send', 'afterPay'].includes(x.op))
      return fail('Neplatný požadavek.')
    const call = async (op: string, p: Record<string, unknown> = {}) => {
      const { data, error } = await db.rpc('receipt_command', { who: user.id, rid: x.id, op, p })
      if (error) throw Error(error.code === 'PGRST202' ? 'migration' : 'unavailable')
      return data
    }
    let info = await call('read')
    const s = info.source
    const code =
      info.bank?.vs && paymentCode(info.bank?.iban || '', Number(info.balance), info.bank?.vs || '', s.period.slice(5, 7) + s.period.slice(0, 4), '', { recipient:s.recipient, unit:s.unit, period:s.period })
    const from = (env.RENT_FROM || '').trim()
    const address = from.match(/^[^<>\r\n]*<([^<>]+)>$/)?.[1] || from
    const valid = (a: string) => a.length <= 254 && /^[^\s,;<>@]+@[^\s,;<>@]+\.[^\s,;<>@]+$/.test(a)
    const name = String(s.recipient || '')
      .replace(/[^a-zA-Z0-9À-ž .-]/g, ' ')
      .trim()
      .slice(0, 100)
    const sender = valid(address) ? (name ? name + ' – Homeberry' : 'Homeberry') + ' <' + address + '>' : ''
    const reply = info.reply
    const mail = !!(
      env.VERCEL_ENV === 'production' &&
      env.RESEND_API_KEY &&
      sender &&
      reply &&
      (!reply.email || valid(reply.email))
    )
    if (x.op === 'read')
      return Response.json({ ...info, sender, account: user.id, mail, qr: !!code }, { headers })
    if (!info.eligible || !s.payer || !s.recipient)
      return fail('Ověřte platnost předpisu a jména obou stran.')
    const afterPay = x.op === 'afterPay'
    if (afterPay) {
      const { data: mode, error } = await db.rpc('receipt_delivery_mode', { rid: x.id })
      if (error || !['ask','auto'].includes(mode) || mode !== x.mode || (mode === 'ask' && x.confirm !== true))
        return fail('Zkontrolujte nastavení zasílání potvrzení.')
      if (!mail || !valid(x.to || '') || x.to !== info.contact?.trim() || Number(x.amount) !== Number(s.amount))
        return fail('Ověřte e-mail nájemníka, částku a nastavení pošty.')
      x.op = 'issue'
      x.expected = s
    }
    if (x.op === 'preview' || x.op === 'issue') {
      if (info.current) return fail('Potvrzení už existuje. Obnovte seznam.', 409)
      const date = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Prague' })
      const number =
        x.op === 'issue'
          ? 'P' + date.slice(0, 4) + '-' + randomUUID().slice(0, 8).toUpperCase()
          : 'NÁHLED – NEVYSTAVENO'
      if (x.op === 'issue' && !info.verification)
        return fail('Pro vystavení ověřitelného PDF spusťte SQL 132.', 503)
      const token = x.op === 'issue' ? randomBytes(32).toString('base64url') : undefined
      let pdf: Buffer
      try {
        pdf = await renderReceipt(s, number, date.split('-').reverse().join('.'), token)
      } catch (error) {
        if (error instanceof Error && error.message === 'text-too-long')
          return fail('Některý údaj je příliš dlouhý pro potvrzení. Zkontrolujte názvy a jména.', 422)
        return fail('Nepodařilo se vytvořit PDF potvrzení. Zkuste obnovit náhled.', 500)
      }
      if (x.op === 'preview')
        return new Response(new Uint8Array(pdf), {
          headers: { ...headers, 'Content-Type': 'application/pdf' },
        })
      if (JSON.stringify(s) !== JSON.stringify(x.expected))
        return fail('Úhrada se změnila. Obnovte náhled.', 409)
      await call('issue', {
        expected: s,
        number,
        verification_hash: createHash('sha256').update(token!).digest('hex'),
        filename: receiptFile(s, number),
        pdf: pdf.toString('base64'),
      })
      if (!afterPay) return Response.json({ ok: true }, { headers })
      info = await call('read')
      if (info.number !== number || JSON.stringify(info.source) !== JSON.stringify(s))
        return fail('Ověřte uložené potvrzení v historii.')
      Object.assign(x, message(s), { sender, reply, doc: info.current, balance: info.balance,
        due: info.due, confirm: true, ticket: x.id, qr: false })

    }
    if (!reply) return fail('Nejdříve spusťte SQL 131 pro kontakty plateb.', 503)
    if (
      x.sender !== sender ||
      !x.reply ||
      ['email', 'phone', 'person', 'name'].some((k) => reply[k] !== x.reply[k])
    )
      return fail('Kontakt nebo odesílatel se změnil. Obnovte náhled.')
    if (!mail) return fail('Ruční odesílání není nakonfigurováno.', 503)
    if (
      !info.current ||
      x.doc !== info.current ||
      x.balance !== info.balance ||
      x.due !== info.due ||
      x.confirm !== true ||
      !x.ticket ||
      typeof x.qr !== 'boolean' ||
      (x.qr && (!code || x.iban !== info.bank?.iban || x.vs !== info.bank?.vs))
    )
      return fail('Zkontrolujte aktuální potvrzení a zůstatek.')
    if (
      typeof x.to !== 'string' || x.to !== info.contact?.trim() ||
      x.to.length > 254 ||
      !/^[^\s,;<>@]+@[^\s,;<>@]+\.[^\s,;<>@]+$/.test(x.to) ||
      typeof x.subject !== 'string' ||
      !x.subject.trim() ||
      x.subject.length > 200 ||
      /[\r\n]/.test(x.subject) ||
      typeof x.body !== 'string' ||
      !x.body.trim() ||
      x.body.length > 6000
    )
      return fail('Ověřte adresáta, předmět a text.')
    const body = signedMessage(x.body, reply)
    const png = x.qr ? await QRCode.toBuffer(code, { width: 440 }) : null
    const file = await call('send', {
      expected: s,
      doc: x.doc,
      ticket: x.ticket,
      balance: info.balance,
      to: x.to,
      subject: x.subject,
      body,
      sender,
      reply,
      qr: x.qr,
    })
    let state = 'unknown',
      provider = null
    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        signal: AbortSignal.timeout(9000),
        headers: {
          Authorization: 'Bearer ' + env.RESEND_API_KEY,
          'Content-Type': 'application/json',
          'Idempotency-Key': 'receipt-' + x.ticket,
        },
        body: JSON.stringify({
          from: sender,
          reply_to: reply.email || undefined,
          to: [x.to],
          subject: x.subject,
          text: body,
          attachments: [
            { filename: file.filename, content: file.pdf.replace(/\s/g, '') },
            ...(png ? [{ filename: 'QR-doplatek.png', content: png.toString('base64') }] : []),
          ],
        }),
      })
      if (response.ok) {
        provider = (await response.json()).id
        if (provider) state = 'accepted'
      } else if (response.status < 500) state = 'failed'
    } catch {
      /* An uncertain provider result must not trigger automatic retries. */
    }
    try {
      await call('finish', { ticket: x.ticket, state, provider })
    } catch {
      return fail('Výsledek není zaznamenaný. Před opakováním ověřte odeslání u poskytovatele.', 502)
    }
    return Response.json({ state }, { headers })
  } catch (e) {
    return fail(
      e instanceof Error && e.message === 'migration'
        ? 'Spusťte SQL 130.'
        : 'Operaci nelze dokončit. Ověřte oprávnění a obnovte údaje.',
      409,
    )
  }
}
