import { randomUUID, randomBytes, createHash } from 'node:crypto'
import { type Source, describeStatement, validCosts, type Item } from '../../lib/statements'
import { signedMessage, homeberryUrl } from '../../lib/receiptText'
import { makeStatement } from './pdf'
const headers = { 'Cache-Control': 'private, no-store' }
const fail = (error: string, status = 400) => Response.json({ error }, { status, headers })
const email = (v: unknown) =>
  typeof v === 'string' && v.length <= 254 && /^[^\s,;<>@]+@[^\s,;<>@]+\.[^\s,;<>@]+$/.test(v)
type Input = { batch?:boolean; changedRecipient?:string; verifyDelivery?:boolean; date?: string; method?: string; op: string; annual?: boolean; ticket?: string; stamp?: string; items?: Item[]; to?: string; confirm?: boolean }
export async function processStatement(
  call: (op:string,p?:Record<string,unknown>)=>Promise<any>,
  x:Input,
  automatic?:{ticket:string;valid:()=>Promise<boolean>},
  selfEmail?: string,
) {
    const env = process.env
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
    if (x.batch === true) {
      const to = src.email?.trim() || ''
      const previous = info.mail
      const {amount,row} = describeStatement(src,false)
      const changed = previous?.state==='accepted' && !!previous.recipient && !!to && previous.recipient.trim().toLowerCase()!==to.toLowerCase()
      const blocked = !changed && previous && ['accepted','unknown','pending'].includes(previous.state)
      const reason = blocked ? 'Předchozí odeslání' : src.mailMode==='off' ? 'Nezasílat' :
        !email(to) ? 'Chybí platný e-mail' : !row.valid || !row.due || amount<=0 ? 'Není k úhradě' :
        !env.RESEND_API_KEY || !from || env.VERCEL_ENV!=='production' || (src.reply.email && !email(src.reply.email)) ? 'Zkontrolujte odesílatele' : ''
      if (x.op==='read') {
        let event=''
        if(x.verifyDelivery===true && previous?.state==='accepted' && /^[a-f0-9-]{36}$/i.test(previous.provider||'') && env.RESEND_API_KEY){
          try{
            const response=await fetch('https://api.resend.com/emails/'+previous.provider,{
              headers:{Authorization:'Bearer '+env.RESEND_API_KEY},cache:'no-store',signal:AbortSignal.timeout(6000)})
            event=response.ok ? (await response.json()).last_event : 'unavailable'
          }catch{event='unavailable'}
        }
        return Response.json({stamp,to,amount,reason,event,changed,mode:src.mailMode,qr:!!src.bank,
          state:previous?.state,recipient:previous?.recipient,issued:previous?.issued},{headers})
      }
      if(x.op==='send' && (reason || x.to!==to || (changed && x.changedRecipient!==previous.recipient)))return fail(reason || 'Změnil se adresát.',409)
    }
    if (x.op === 'read') return Response.json({ ...info, stamp, from }, { headers })
    if (x.op==='send' && (!src.email?.trim() || x.to!==src.email.trim())) return fail('Ověřte aktuální e-mail na kartě nájemníka.',409)
    if (!annual && x.op === 'send' && src.mailMode === 'off') return fail('Zasílání předpisů je vypnuté.')
    if (automatic && (x.op !== 'send' || annual || src.mailMode !== 'monthly' || src.email?.trim() !== x.to))
      return fail('Ověřte příjemce a nastavení smlouvy.',409)
    if (!automatic && stamp !== x.stamp) return fail('Podklady se změnily. Obnovte údaje.', 409)
    if (['annualCheck','annualApprove','annualCreate','annualPay'].includes(x.op)) {
      if (!annual || automatic) return fail('Vyberte roční vyúčtování.')
      const result = describeStatement(src,true).year
      if (x.op !== 'annualCheck' && result.incomplete) return fail('Nejprve doplňte a uložte služby.')
      const answer = await call(x.op,{expected:src,difference:result.adjustment,date:x.date,method:x.method})
      return Response.json(answer,{headers})
    }
    if (x.op === 'costs') {
      const items = x.items
      if (
        !Array.isArray(items) ||
        !validCosts(src,items) ||
        items.some(
          (i) =>
            typeof i.include !== 'boolean' ||
            (i.unit !== undefined && !['','m³','kWh','GJ','ks'].includes(i.unit)) ||
            ((i.start || i.end) && (!i.start || !i.end || Number(i.end)<Number(i.start) || Number((Number(i.end)-Number(i.start)).toFixed(6))!==Number(i.quantity))) ||
            [i.quantity, i.price, i.cost,i.start??'',i.end??''].some(
              (v) => typeof v !== 'string' || (v !== '' && !/^\d{1,9}(\.\d{1,6})?$/.test(v)),
            ) ||
            Number(i.quantity) * Number(i.price) > 1e10,
        )
      )
        return fail('Ověřte množství a ceny.')
      await call('costs', {
        expected: src,
        items: items.map(({ name, include, quantity, price, cost, start, end, unit, extra, parts }) => ({
          extra:extra===true||undefined,parts:parts?.map(({label,amount})=>({label,amount})),
          start,end,unit,
          name,
          include,
          quantity,
          price,
          cost,
        })),
      })
      return Response.json({ ok: true }, { headers })
    }
    const test = x.op === 'test'
    if (test) {
      if (annual || automatic || !email(selfEmail)) return fail('Ověřte svůj přihlašovací e-mail.')
      x = { ...x, to: selfEmail, confirm: true }
    }
    if (!['preview', 'issue', 'send', 'test'].includes(x.op)) return fail('Neznámá operace.')
    const summary = describeStatement(src, annual)
    if (annual && summary.year.incomplete)
      return fail('Zkontrolujte schválení všech předpisů, rozpis EL a náklady u vybraných služeb.')
    if (annual && x.op !== 'preview') {
      const state=await call('annualCheck',{expected:src})
      if(!state.approved || state.changed || state.gaps?.length)
        return fail('Zkontrolujte a schvalte rok v nabídce Platby → Vyúčtování.',409)
    }
    if (!annual && (!summary.row.valid || summary.amount <= 0 || !summary.row.due))
      return fail('Předpis musí být platný, schválený, se splatností a kladným zůstatkem.')
    const sending = test || x.op === 'send',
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
      number = test ? 'TEST - NEPLATIT' : preview ? 'NÁHLED' : (annual ? 'V' : 'N') + src.year + '-' + ticket.slice(0, 8).toUpperCase()
    const code = randomBytes(32).toString('base64url')
    const pdf = await makeStatement(src, annual, number, preview || test ? undefined : code)
    if (preview) return sendPDF(pdf)
    const subject = (test ? 'TEST – NEPLATIT · ' : '') + summary.title + (annual ? '' : ' · ' + src.unit) + ' · ' + number
    const body = signedMessage(
      [
        'Dobrý den,',
        annual ? summary.title : 'zasíláme Vám předpis nájemného na ' + summary.title.split(' · ').pop() + ' (' + src.unit + ').',
        summary.messages.join('\n'),
        !annual && src.bank ? 'V přiloženém PDF najdete platební údaje a QR kód pro každou možnost úhrady.' : 'Podrobnosti najdete v přiloženém PDF.',
        'S pozdravem\n' + src.owner,
      ].join('\n\n'),
      src.reply,
      !annual,
    )
    const content = pdf.toString('base64')
    if (automatic && !(await automatic.valid())) return fail('Podklady se změnily.',409)
    if (test) await call('test', { ticket, expected: src })
    else await call(x.op, {
      dispatch: automatic?.ticket,
      changedRecipient:x.batch===true ? x.changedRecipient : undefined,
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
          html: annual ? undefined : statementHtml(subject,body),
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
      await call(test ? 'test_finish' : 'finish', { ticket, state, provider })
    } catch {
      return fail('Výsledek není uložen. Před opakováním zkontrolujte Resend.', 502)
    }
    return Response.json({ state, ticket }, { headers })
}


function statementHtml(subject:string, body:string) {
  const escape = (v:string) => v.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
  const rows = body.split('\n').map(line => {
    if (line === homeberryUrl) return '<a style="color:#05655e" href="' + homeberryUrl + '">Poznat Homeberry →</a>'
    if (!line) return '<div style="height:12px"></div>'
    const card = line.startsWith('Se slevou ') ? '#e2f7ef' :
      /^(Bez slevy zaplaťte|K úhradě )/.test(line) ? '#eff3f8' : ''
    return '<div style="margin:3px 0;' + (card ? 'padding:14px;border-radius:10px;font-weight:bold;background:'+card : '') + '">' + escape(line) + '</div>'
  })
  return '<div lang="cs" style="max-width:580px;margin:auto;padding:20px;font:16px/1.5 Arial,sans-serif;color:#14263f"><b style="color:#05655e">homeberry</b><h2 style="font-size:20px">' +
    escape(subject) + '</h2>' + rows.join('') + '</div>'
}
