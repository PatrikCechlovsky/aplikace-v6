import { createClient } from '@supabase/supabase-js'
import { randomUUID, randomBytes, createHash } from 'node:crypto'
import { type Source, describeStatement, serviceItems, type Item } from '../../lib/statements'
import { signedMessage } from '../../lib/receiptText'
import { makeStatement } from './pdf'
const headers = { 'Cache-Control': 'private, no-store' }
const fail = (error: string, status = 400) => Response.json({ error }, { status, headers })
const email = (v: unknown) =>
  typeof v === 'string' && v.length <= 254 && /^[^\s,;<>@]+@[^\s,;<>@]+\.[^\s,;<>@]+$/.test(v)
export async function POST(req: Request) {
  const token = req.headers.get('authorization')?.match(/^Bearer (\S+)$/)?.[1]
  if (!token) return fail('Přihlaste se.', 401)
  const env = process.env,
    url = env.NEXT_PUBLIC_SUPABASE_URL?.trim().replace(/\/$/, '')
  const key = env.SUPABASE_SECRET_KEY?.trim() || env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  if (
    !key ||
    !url ||
    !/^https:\/\/[a-z0-9.-]+$/i.test(url) ||
    url !== env.SUPABASE_PRODUCTION_ORIGIN?.trim().replace(/\/$/, '') ||
    env.VERCEL_ENV === 'preview'
  )
    return fail('Zkontrolujte produkční databázi.', 503)
  try {
    const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
    const {
      data: { user },
      error,
    } = await db.auth.getUser(token)
    if (error || !user || user.is_anonymous) return fail('Přihlaste se.', 401)
    const x = await req.json()
    const call = async (op: string, p: Record<string, unknown> = {}) => {
      const result = await db.rpc('statement_command', { who: user.id, target: x.id, op, p })
      if (result.error) throw Error(result.error.code === 'PGRST202' ? 'migration' : 'db')
      return result.data
    }
    const sendPDF = (pdf: Buffer) =>
      new Response(new Uint8Array(pdf), { headers: { ...headers, 'Content-Type': 'application/pdf' } })
    if (x.op === 'download') {
      const encoded = await call('download', { ticket: x.ticket })
      return encoded ? sendPDF(Buffer.from(encoded, 'base64')) : fail('Dokument není dostupný.')
    }
    const info = await call('read')
    const src: Source = info.src
    const annual = x.annual === true
    const configured = env.RENT_FROM?.trim() || ''
    const address = configured.match(/^[^<>\r\n]*<([^<>]+)>$/)?.[1] || configured
    const owner = src.owner
      ?.replace(/[^a-zA-Z0-9À-ž .-]/g, ' ')
      .trim()
      .slice(0, 100)
    const from = email(address) ? (owner ? owner + ' – ' : '') + 'Homeberry <' + address + '>' : ''
    const stamp = createHash('sha256')
      .update(JSON.stringify([src, from]))
      .digest('hex')
    if (x.op === 'read') return Response.json({ ...info, stamp, from }, { headers })
    if (stamp !== x.stamp) return fail('Podklady se změnily. Obnovte údaje.', 409)
    if (x.op === 'costs') {
      const items: Item[] = x.items
      if (
        !Array.isArray(items) ||
        JSON.stringify(items.map((i) => i.name)) !== JSON.stringify(serviceItems(src).map((i) => i.name)) ||
        items.some(
          (i) =>
            typeof i.include !== 'boolean' ||
            [i.quantity, i.price, i.cost].some(
              (v) => typeof v !== 'string' || (v !== '' && !/^\d{1,9}(\.\d{1,6})?$/.test(v)),
            ) ||
            Number(i.quantity) * Number(i.price) > 1e10,
        )
      )
        return fail('Ověřte množství a ceny.')
      await call('costs', {
        expected: src,
        items: items.map(({ name, include, quantity, price, cost }) => ({
          name,
          include,
          quantity,
          price,
          cost,
        })),
      })
      return Response.json({ ok: true }, { headers })
    }
    if (!['preview', 'issue', 'send'].includes(x.op)) return fail('Neznámá operace.')
    const summary = describeStatement(src, annual)
    if (annual && summary.year.incomplete)
      return fail('Zkontrolujte schválení všech předpisů, rozpis EL a náklady u vybraných služeb.')
    if (!annual && (!summary.row.valid || summary.amount <= 0 || !summary.row.due))
      return fail('Předpis musí být platný, schválený, se splatností a kladným zůstatkem.')
    const sending = x.op === 'send',
      preview = x.op === 'preview'
    if (
      sending &&
      (!email(x.to) ||
        x.confirm !== true ||
        !env.RESEND_API_KEY ||
        env.VERCEL_ENV !== 'production' ||
        !from ||
        (src.reply.email && !email(src.reply.email)))
    )
      return fail('Zkontrolujte adresáta a nastavení odesílání.')
    const ticket = randomUUID(),
      number = preview ? 'NÁHLED' : (annual ? 'V' : 'N') + src.year + '-' + ticket.slice(0, 8).toUpperCase()
    const code = randomBytes(32).toString('base64url')
    const pdf = await makeStatement(src, annual, number, preview ? undefined : code)
    if (preview) return sendPDF(pdf)
    const subject = summary.title + ' · ' + number
    const body = signedMessage(
      [
        'Dobrý den,',
        summary.title,
        summary.messages.join('\n'),
        'Podrobnosti najdete v přiloženém PDF.',
        'S pozdravem\n' + src.owner,
      ].join('\n\n'),
      src.reply,
    )
    const content = pdf.toString('base64')
    await call(x.op, {
      expected: src,
      annual,
      ticket,
      to: sending ? x.to : null,
      subject,
      body,
      pdf: content,
      hash: createHash('sha256').update(code).digest('hex'),
      snapshot: {
        number,
        kind: summary.kind,
        amount: summary.amount,
        period: summary.period,
        from,
        reply: src.reply,
      },
    })
    if (!sending) return Response.json({ state: 'issued', ticket }, { headers })
    let state = 'unknown',
      provider = null
    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        signal: AbortSignal.timeout(9000),
        headers: {
          Authorization: 'Bearer ' + env.RESEND_API_KEY,
          'Content-Type': 'application/json',
          'Idempotency-Key': 'statement-' + ticket,
        },
        body: JSON.stringify({
          from,
          reply_to: src.reply.email || undefined,
          to: [x.to],
          subject,
          text: body,
          attachments: [{ filename: number + '-' + summary.period + '.pdf', content }],
        }),
      })
      if (response.ok) {
        provider = (await response.json()).id
        if (provider) state = 'accepted'
      } else if (response.status < 500) state = 'failed'
    } catch {
      /* Unknown delivery must be reviewed before retrying. */
    }
    try {
      await call('finish', { ticket, state, provider })
    } catch {
      return fail('Výsledek není uložen. Před opakováním zkontrolujte Resend.', 502)
    }
    return Response.json({ state, ticket }, { headers })
  } catch (e) {
    return fail(
      e instanceof Error && e.message === 'migration'
        ? 'Spusťte SQL 133.'
        : 'Zkontrolujte oprávnění a obnovte podklady.',
      409,
    )
  }
}
