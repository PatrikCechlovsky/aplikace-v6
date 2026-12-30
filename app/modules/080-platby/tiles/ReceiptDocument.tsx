'use client'
import {printMessage,draftSMS,shareDocument} from '@/app/lib/shareDocument'
import React, { useEffect, useRef, useState } from 'react'
import { supabase } from '@/app/lib/supabaseClient'
import { getAttachmentSignedUrl } from '@/app/lib/attachments'
import { getIcon, type IconKey } from '@/app/UI/icons'
import ListView from '@/app/UI/ListView'
import {
  signedMessage,
  type PaymentReply,
  message,
  czAmount,
  czDate,
  methodLabel,
  type ReceiptSource,
} from '@/app/lib/receiptText'
type EventRow = {
  sender?: string
  reply_to?: string
  id: string
  number: string
  at: string
  state: string
  address: string
  subject: string
  body: string
  actor: string
}
type Info = {
  bonus?: import('@/app/lib/bonus').Bonus

  sender: string
  reply?: PaymentReply
  account: string
  source: ReceiptSource
  current: string | null
  filename: string
  snapshot: ReceiptSource
  number: string
  issued: string
  eligible: boolean
  contact: string
  balance: number
  due: string
  qr: boolean
  mail: boolean
  bank?: { iban: string; vs: string }
  history: EventRow[]
}
const states: Record<string, string> = {
  issued: 'Vystaveno',
  accepted: 'Odesláno · přijato službou',
  pending: 'Čeká na výsledek',
  failed: 'Neodesláno',
  unknown: 'Výsledek neznámý',
  voided: 'Zneplatněno',
}
const time = (s: string) => new Date(s).toLocaleString('cs-CZ', { timeZone: 'Europe/Prague' })
export default function ReceiptDocument({ id, changed, close }: { id: string; changed: () => void; close: () => void }) {
  const mailId = React.useId()
  const [info, set] = useState<Info>()
  const [error, warn] = useState('')
  const [notice, notify] = useState('')
  const [busy, lock] = useState(false)
  const [panel, show] = useState('pdf')
  const [url, display] = useState('')
  const [to, address] = useState('')
  const [subject, title] = useState('')
  const [body, edit] = useState('')
  const [late, setLate] = useState(false)
  const [balance, setBalance] = useState(true)
  const [bonus, setBonus] = useState('')
  const [qr, setQR] = useState(false)
  const [event, select] = useState<EventRow>()
  const [ticket, attempt] = useState('')
  const frame = useRef<HTMLIFrameElement>(null)
  const guard = useRef(false)
  async function request(op: string, p: Record<string, unknown> = {}) {
    const { data } = await supabase.auth.getSession()
    if (!data.session) throw Error('Přihlaste se znovu.')
    const res = await fetch('/api/receipt-document', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + data.session.access_token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, op, ...p }),
    })
    if (!res.ok) throw Error((await res.json()).error || 'Operace se nezdařila.')
    return op === 'preview' ? URL.createObjectURL(await res.blob()) : await res.json()
  }
  async function refresh() {
    display('')
    const i: Info = await request('read')
    set(i)
    display(
      i.current
        ? await getAttachmentSignedUrl({ filePath: 'receipt:' + i.current, expiresInSeconds: 3600 })
        : await request('preview'),
    )
  }
  async function run(fn: () => Promise<void>) {
    if (guard.current) return
    guard.current = true
    lock(true)
    warn('')
    notify('')
    try {
      await fn()
    } catch (e) {
      warn(e instanceof Error ? e.message : 'Operace se nezdařila.')
    } finally {
      lock(false)
      guard.current = false
    }
  }
  useEffect(() => {
    void run(refresh)
  }, [id])
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url)
    },
    [url],
  )
  function action(icon: IconKey, label: string, click: () => void, disabled = false) {
    return (
      <button
        type="button"
        className="common-actions__btn"
        title={label}
        aria-label={label}
        disabled={disabled || busy}
        onClick={click}
      >
        {getIcon(icon)}
        <span className="common-actions__label">{label}</span>
      </button>
    )
  }
  if (!info)
    return (
      <div role="status">
        {error || 'Načítám potvrzení…'}
        {action('close', 'Zavřít potvrzení', close)}
        {error && action('sync', 'Zkusit znovu', () => void run(refresh))}
      </div>
    )
  const i = info,
    s = i.snapshot || i.source
  const sent = i.history.filter((h) => h.id === i.current && h.state === 'accepted')
  const days = i.due ? Math.round((Date.parse(s.date) - Date.parse(i.due)) / 86400000) : 0
  const text = [
    body,
    balance
      ? i.balance > 0
        ? 'K úhradě zbývá ' + czAmount(i.balance) + '.'
        : i.balance < 0
          ? 'Přeplatek činí ' + czAmount(-i.balance) + '.'
          : 'Předpis je uhrazen v plné výši.'
      : '',
    late && days > 0 ? 'Platba byla přijata po splatnosti (' + czDate(i.due) + ').' : '',
    Number(bonus) > 0 ? 'Uplatněný bonus činí ' + czAmount(Number(bonus)) + '.' : '',
    qr ? 'V příloze najdete také QR kód na doplatek ' + czAmount(i.balance) + '.' : '',
    'V příloze zasílám potvrzení o přijetí platby.',
    'S pozdravem\n' + s.recipient,
  ]
    .filter(Boolean)
    .join('\n\n')
  function compose() {
    const draft = message(s)
    address(i.contact || '')
    title(draft.subject)
    edit(draft.body)
    setQR(false)
    setBonus(i.bonus?.earned ? String(i.bonus.earned) : '')
    setBalance(true)
    setLate(false)
    attempt(crypto.randomUUID())
    show('mail')
    notify('')
    warn('')
  }
  async function send() {
    if (!window.confirm('Odeslat potvrzení ' + i.number + ' na ' + to + '?')) return
    const result = await request('send', {
      doc: i.current,
      confirm: true,
      ticket,
      to,
      subject,
      body: text,
      sender: i.sender,
      reply: i.reply,
      balance: i.balance,
      due: i.due,
      qr,
      iban: i.bank?.iban,
      vs: i.bank?.vs,
    })
    show('history')
    select(undefined)
    notify(
      result.state === 'accepted'
        ? 'Zprávu převzala e-mailová služba.'
        : result.state === 'failed'
          ? 'Služba zprávu odmítla.'
          : 'Výsledek není jistý. Před dalším pokusem ověřte odeslání.',
    )
    changed()
    await refresh()
  }
  return (
    <section className="detail-form__section">
      <header className="hb-document-header">
        <h3 className="detail-form__section-title">
          {panel === 'mail' ? 'Odeslání potvrzení' : i.current ? 'Potvrzení o přijetí platby' : 'Náhled potvrzení'}
        </h3>
        {panel === 'mail' ? (
            <div className="common-actions">
              <button
                type="submit" form={mailId}
                className="common-actions__btn"
                title="Odeslat e-mail"
                aria-label="Odeslat e-mail"
                disabled={!i.mail || !to.trim() || busy || !body.trim() || !subject.trim()}
              >
                {getIcon('email')}
              </button>
              {action('close', 'Zrušit', () => show('pdf'))}
            </div>
        ) : (
          <div className="common-actions">
            {panel !== 'pdf' && action('eye', 'Náhled PDF', () => show('pdf'))}
            {!i.current &&
              action(
                'file',
                'Vystavit a uložit PDF',
                () =>
                  void run(async () => {
                    if (
                      !window.confirm('Vystavit potvrzení na ' + czAmount(s.amount) + ' a uložit PDF do příloh?')
                    )
                      return
                    await request('issue', { expected: i.source })
                    changed()
                    show('pdf')
                    await refresh()
                  }),
                !i.eligible || !url,
              )}
            {i.current && (
              <>
                {action(
                  'download',
                  'Stáhnout PDF',
                  () => {
                    const a = document.createElement('a')
                    a.href = url
                    a.download = i.filename
                    a.click()
                  },
                  !url,
                )}
                {panel==='pdf'&&action('share','Sdílet potvrzení s textem',()=>void run(async()=>{
                  const res=await fetch(url)
                  if(!res.ok)throw Error('Obnovte potvrzení.')
                  await shareDocument(new File([await res.blob()],i.filename,{type:'application/pdf'}),sent[0]?.body||message(s).body,url)
                }),!url)}
                {panel === 'pdf' && action('print', 'Tisk', () => frame.current?.contentWindow?.print(), !url)}
                {action('email', sent.length ? 'Odeslat znovu' : 'Připravit e-mail', compose, !i.eligible)}
              </>
            )}
            {panel !== 'history' && action('history', 'Historie potvrzení', () => {
              select(undefined)
              show('history')
            })}
            {action(
              'sync',
              'Obnovit',
              () =>
                void run(async () => {
                  show('pdf')
                  await refresh()
                }),
            )}
            {action('close', 'Zavřít potvrzení', close)}
          </div>
        )}
      </header>
      {panel !== 'mail' && (
        <div className="detail-form__grid detail-form__grid--narrow">
          {[
            ['Plátce', s.payer], ['Jednotka', s.unit],
            ['Datum úhrady', czDate(s.date)], ['Částka', czAmount(s.amount)],
            ['Způsob úhrady', methodLabel(s.method)], ['Období', s.period.slice(5,7)+'/'+s.period.slice(0,4)],
            ...(i.current ? [['Číslo potvrzení', i.number], ['Vystaveno', time(i.issued)]] : []),
          ].map(([label,value]) => (
            <label key={label} className="detail-form__field">{label}
              <input className="detail-form__input detail-form__input--readonly" readOnly value={value} />
            </label>
          ))}
          {i.current && <span>Odesláno {sent.length}×</span>}
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {panel === 'pdf' && url && (
        <>
        <a href={url} target="_blank" rel="noreferrer">Otevřít PDF</a>
        <iframe
          ref={frame}
          title="Potvrzení o přijetí platby"
          src={url}
          className="hb-document-preview"
        />
        </>
      )}
      {panel === 'history' && (
        <>
          <ListView settingsKey="ReceiptDocument.lines"
            filterValue=""
            onFilterChange={() => {}}
            toolbarLeftSlot={<b>Historie</b>}
            columns={['Čas', 'Potvrzení', 'Událost', 'Adresát', 'Uživatel'].map((key) => ({
              key,
              label: key,
              width: 215,
            }))}
            rows={i.history.map((h, k) => ({
              id: k,
              raw: h,
              data: {
                Čas: time(h.at),
                Potvrzení: h.number,
                Událost: states[h.state],
                Adresát: h.address || '—',
                Uživatel: h.actor ? (h.actor === i.account ? 'Můj účet' : 'Jiný účet') : 'Systém',
              },
            }))}
            onRowClick={(row) => select(row.raw)}
            emptyText="Potvrzení zatím nebylo vystaveno."
          />
          {event && (
            <>
              <b>{event.subject}</b>
              {event.sender && (
                <div>
                  Odesílatel · {event.sender}
                  <br />
                  Odpovědi · {event.reply_to || 'Bez adresy pro odpovědi'}
                </div>
              )}
              <p style={{ whiteSpace: 'pre-wrap' }}>{event.body}</p>
              {event.body&&action('print','Text e-mailu · tisk nebo uložit jako PDF',()=>printMessage(event.subject,event.body))}
              {event.body&&event.id===i.current&&action('send','Připravit SMS bez přílohy',()=>draftSMS(event.body))}
              {event.id !== i.current &&
                action(
                  'eye',
                  'Otevřít původní neplatné PDF',
                  () =>
                    void run(async () => {
                      const link = await getAttachmentSignedUrl({ filePath: 'receipt:' + event.id })
                      window.open(link, '_blank', 'noopener,noreferrer')
                    }),
                )}
            </>
          )}
        </>
      )}
      {panel === 'mail' && (
        <form id={mailId}
          className="detail-form__grid detail-form__grid--narrow"
          onSubmit={(e) => {
            e.preventDefault()
            e.stopPropagation()
            void run(send)
          }}
        >
          <label className="detail-form__field">
            Odesílatel
            <input className="detail-form__input" readOnly value={i.sender || ''} />
          </label>
          <label className="detail-form__field">
            Odpovědi na
            <input
              className="detail-form__input"
              readOnly
              value={i.reply?.email || 'Bez adresy pro odpovědi'}
            />
          </label>
          <label className="detail-form__field">
            Adresát
            <input
              className="detail-form__input"
              type="email"
              required
              maxLength={254}
              value={to}
              onChange={(e) => address(e.target.value)}
            />
            {!to.trim() && <small role="alert">Pro odeslání doplňte e-mail adresáta.</small>}
          </label>
          <label className="detail-form__field">
            Předmět
            <input
              className="detail-form__input"
              required
              maxLength={200}
              value={subject}
              onChange={(e) => title(e.target.value)}
            />
          </label>
          <label style={{ gridColumn: '1/-1' }}>
            Text zprávy
            <textarea
              className="detail-form__input"
              style={{ height: 135, width: '100%' }}
              required
              maxLength={4800}
              value={body}
              onChange={(e) => edit(e.target.value)}
            />
          </label>
          <label>
            <input type="checkbox" checked={balance} onChange={(e) => setBalance(e.target.checked)} /> Uvést
            zůstatek
          </label>
          {days > 0 && (
            <label>
              <input type="checkbox" checked={late} onChange={(e) => setLate(e.target.checked)} /> Uvést
              opoždění
            </label>
          )}
          <label>
            Ověřený bonus v Kč (volitelné)
            <input
              className="detail-form__input"
              type="number"
              min="0"
              step="0.01"
              value={bonus}
              onChange={(e) => setBonus(e.target.value)}
            />
          </label>
          {i.balance > 0 && (
            <label title={i.qr ? '' : 'Zkontrolujte účet a variabilní symbol ve smlouvě.'}>
              <input
                type="checkbox"
                disabled={!i.qr}
                checked={qr}
                onChange={(e) => setQR(e.target.checked)}
              />{' '}
              Přiložit QR na doplatek
            </label>
          )}
          <div style={{ gridColumn: '1/-1', overflowWrap: 'anywhere' }}>
            <b>Náhled zprávy</b>
            <p style={{ whiteSpace: 'pre-wrap' }}>{i.reply ? signedMessage(text, i.reply) : text}</p>📎{' '}
            {i.filename}
            {qr ? ' + QR-doplatek.png' : ''}
            {!i.mail && (
              <p role="alert">
                {!i.reply
                  ? 'Pro odesílání spusťte SQL 131 pro kontakty plateb.'
                  : 'Zkontrolujte kontakt u pronajímatele a nastavení odesílatele v Resend.'}
              </p>
            )}

          </div>
        </form>
      )}
    </section>
  )
}
