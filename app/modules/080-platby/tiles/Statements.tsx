'use client'
import React, { useEffect, useState } from 'react'
import { supabase } from '@/app/lib/supabaseClient'
import { getIcon, type IconKey } from '@/app/UI/icons'
import { czAmount as money, czDate, signedMessage } from '@/app/lib/receiptText'
import {
  type Source,
  type Item,
  describeStatement,
  annualResult,
  serviceItems,
  advances,
  cost,
} from '@/app/lib/statements'
type Entry = {
  id: string
  subject: string
  recipient: string
  issued: string
  finished: string
  body: string
  status: string
}
type Info = { src: Source; stamp: string; history: Entry[]; from: string }
const states: Record<string, string> = {
  issued: 'Vystaveno',
  accepted: 'Přijato službou',
  pending: 'Odesílání neověřeno',
  failed: 'Chyba odeslání',
  unknown: 'Výsledek neznámý',
}
const time = (v: string) => new Date(v).toLocaleString('cs-CZ', { timeZone: 'Europe/Prague' })
export default function Statements({ id, close }: { id: string; close: () => void }) {
  const [info, set] = useState<Info>()
  const [tab, go] = useState('Předpis')
  const [items, update] = useState<Item[]>([])
  const [to, address] = useState('')
  const [error, warn] = useState('')
  const [message, tell] = useState('')
  const [busy, lock] = useState(false)
  const [pdf, display] = useState('')
  const annual = tab === 'Vyúčtování'
  async function request(op: string, body: Record<string, unknown> = {}) {
    const { data } = await supabase.auth.getSession()
    if (!data.session) throw Error('Přihlaste se.')
    const res = await fetch('/api/statements', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + data.session.access_token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, annual, stamp: info?.stamp, op, ...body }),
    })
    if (!res.ok) throw Error((await res.json()).error || 'Operaci nelze dokončit.')
    if (op === 'preview' || op === 'download') return URL.createObjectURL(await res.blob())
    return res.json()
  }
  async function refresh() {
    const i: Info = await request('read')
    set(i)
    address(i.src.email || '')
    update(serviceItems(i.src))
  }
  async function run(fn: () => Promise<void>) {
    if (busy) return
    lock(true)
    warn('')
    tell('')
    try {
      await fn()
    } catch (e) {
      warn(e instanceof Error ? e.message : 'Operaci nelze dokončit.')
    } finally {
      lock(false)
    }
  }
  useEffect(() => {
    void run(refresh)
  }, [id])
  useEffect(
    () => () => {
      if (pdf) URL.revokeObjectURL(pdf)
    },
    [pdf],
  )
  function icon(i: IconKey, label: string, click: () => void, disabled = false) {
    return (
      <button
        type="button"
        className="common-actions__btn"
        title={label}
        aria-label={label}
        disabled={busy || disabled}
        onClick={click}
      >
        {getIcon(i)}
      </button>
    )
  }
  const back = icon('close', 'Zavřít', () => (pdf ? display('') : close()))
  if (!info)
    return (
      <section>
        {back}
        <p role="status">{error || 'Načítám…'}</p>
      </section>
    )
  const s = info.src
  const { row, messages, title } = describeStatement(s, annual)
  const b = row.bonus
  const result = annualResult(s, items)
  const dirty = JSON.stringify(items) !== JSON.stringify(serviceItems(s))
  const disable = annual ? dirty || result.incomplete : !s.bank || row.balance <= 0
  const body = signedMessage(
    [
      'Dobrý den,',
      title,
      messages.join('\n'),
      'Podrobnosti najdete v přiloženém PDF.',
      'S pozdravem\n' + s.owner,
    ].join('\n\n'),
    s.reply,
  )
  const issue = (op: string) =>
    run(async () => {
      if (op === 'send' && !window.confirm('Vystavit a odeslat ' + title + ' na ' + to + '?')) return
      const r = await request(op, { to, confirm: op === 'send' })
      if (op === 'preview') {
        display(r)
        return
      }
      go('Historie')
      tell(states[r.state])
      await refresh()
    })
  return (
    <section className="detail-form__section">
      <header style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 6 }}>
        <strong>
          {s.unit} · {s.tenant} · {annual ? s.year : row.period.slice(0, 7)}
        </strong>
        <div className="common-actions">
          {!pdf && (
            <>
              {annual &&
                icon(
                  'save',
                  'Uložit náklady a výběr služeb',
                  () =>
                    run(async () => {
                      await request('costs', { items })
                      await refresh()
                      tell('Náklady uloženy.')
                    }),
                  !dirty,
                )}
              {(annual || tab === 'Předpis') && (
                <>
                  {icon('view', 'Náhled PDF', () => issue('preview'), disable)}
                  {icon('download', 'Vystavit a uložit do historie', () => issue('issue'), disable)}
                  {icon(
                    'email',
                    'Vystavit a odeslat e-mail',
                    () => issue('send'),
                    disable || !to.trim() || !info.from,
                  )}
                </>
              )}
              {icon('refresh', 'Obnovit', () => run(refresh), dirty)}
            </>
          )}
          {back}
        </div>
      </header>
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {pdf ? (
        <>
          <a href={pdf} target="_blank" rel="noreferrer">
            Otevřít PDF
          </a>
          <iframe title="Dokument" src={pdf} style={{ width: '100%', height: '65vh' }} />
        </>
      ) : (
        <>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '12px 0' }}>
            {['Předpis', ...(b ? ['Bonus'] : []), 'Vyúčtování', 'Historie'].map((t) => (
              <button
                type="button"
                key={t}
                disabled={busy || (dirty && t !== tab)}
                aria-pressed={t === tab}
                style={{ fontWeight: t === tab ? 700 : 400 }}
                onClick={() => {
                  go(t)
                  warn('')
                  tell('')
                }}
              >
                {t}
              </button>
            ))}
          </div>
          {tab === 'Bonus' && b && (
            <form
              className="detail-form__grid detail-form__grid--narrow"
              onSubmit={(e) => {
                e.preventDefault()
                e.stopPropagation()
                const f = new FormData(e.currentTarget)
                void run(async () => {
                  const { error } = await supabase.rpc('bonus_settings', {
                    target: id,
                    mode: 'bill',
                    settings: {
                      expected: b,
                      blocked: f.has('blocked'),
                      external: Number(f.get('external')),
                      cleared: f.get('cleared'),
                    },
                  })
                  if (error) throw Error(error.message)
                  await refresh()
                  tell('Podmínky předpisu uloženy.')
                })
              }}
            >
              <label>
                Bonus do {czDate(b.deadline)}
                <input className="detail-form__input" value={money(b.amount)} readOnly />
              </label>
              <label>
                Přiznáno
                <input className="detail-form__input" value={money(b.earned)} readOnly />
              </label>
              <label>
                <input name="blocked" type="checkbox" defaultChecked={b.blocked} /> Pozastavit bonus pro tento
                měsíc
              </label>
              {b.debt_free && (
                <>
                  <label>
                    Další dluh mimo evidované předpisy (Kč)
                    <input
                      className="detail-form__input"
                      name="external"
                      type="number"
                      step=".01"
                      min="0"
                      defaultValue={b.external}
                    />
                  </label>
                  <label>
                    Datum doplacení tohoto dluhu
                    <input
                      className="detail-form__input"
                      name="cleared"
                      type="date"
                      max={s.today}
                      defaultValue={b.cleared || ''}
                    />
                  </label>
                  <label>
                    Dluh ke kontrole nároku
                    <input className="detail-form__input" readOnly value={money(b.debt)} />
                  </label>
                </>
              )}
              <button
                type="submit"
                className="common-actions__btn"
                title="Uložit podmínky bonusu"
                disabled={busy}
              >
                {getIcon('save')}
              </button>
            </form>
          )}
          {annual && (
            <>
              <div className="hb-scroll">
                <table>
                  <thead>
                    <tr>
                      {[
                        'Měsíc',
                        ...result.charges.map((c) => c.name),
                        'Zálohy',
                        'Nájemné',
                        'Možný bonus',
                        'Přiznáno',
                        'Nájem po bonusu',
                        'Uhrazený nájem',
                        'Předpis',
                        'Uhrazeno',
                        'Rozdíl',
                        'Poslední úhrada',
                        'Smlouva',
                      ].map((h, i) => (
                        <th key={i}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {s.rows.map((r) => (
                      <tr key={r.id}>
                        <td>
                          {r.period.slice(0, 7)}
                          {!r.valid ? ' ⚠' : ''}
                        </td>
                        {result.charges.map((c) => (
                          <td key={c.name}>{money(advances(r, c.name))}</td>
                        ))}
                        {[
                          r.services,
                          r.rent,
                          r.bonus?.amount || 0,
                          r.bonus?.earned || 0,
                          r.rent - (r.bonus?.earned || 0),
                          r.paid === 0 ? 0 : r.balance <= 0 ? r.rent - (r.bonus?.earned || 0) : null,
                          r.balance + r.paid,
                          r.paid,
                          -r.balance,
                        ].map((n, i) => (
                          <td key={i}>{n === null ? 'Nerozděleno' : money(n)}</td>
                        ))}
                        <td>{r.last ? czDate(r.last) : '—'}</td>
                        <td>{r.contract}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="hb-scroll">
                <table>
                  <thead>
                    <tr>
                      {[
                        'Vyúčtovat',
                        'Předepsáno',
                        'Spotřeba',
                        'Cena za jednotku',
                        'Skutečný náklad',
                        'Rozdíl',
                      ].map((h) => (
                        <th key={h}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((item, k) => {
                      const c = result.charges.find((x) => x.name === item.name)
                      const change = (patch: Partial<Item>) =>
                        update(items.map((v, j) => (j === k ? { ...v, ...patch } : v)))
                      return (
                        <tr key={item.name}>
                          <td>
                            <label>
                              <input
                                type="checkbox"
                                checked={item.include}
                                onChange={(e) => change({ include: e.target.checked })}
                              />
                              {item.name}
                            </label>
                          </td>
                          <td>{c ? money(c.advance) : '—'}</td>
                          {(['quantity', 'price', 'cost'] as const).map((field) => (
                            <td key={field}>
                              <input
                                style={{ width: 110 }}
                                aria-label={item.name + ' ' + field}
                                type="number"
                                min="0"
                                step="any"
                                disabled={!item.include}
                                value={item[field]}
                                placeholder={
                                  field === 'cost' && cost(item) !== null ? String(cost(item)) : ''
                                }
                                onChange={(e) => change({ [field]: e.target.value })}
                              />
                            </td>
                          ))}
                          <td>{c?.difference != null ? money(c.difference) : '—'}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              <small>
                Rozsah zahrnuje evidované předpisy tohoto nájemníka a jednotky v roce {s.year}. Zadaný
                skutečný náklad má přednost před výpočtem ze spotřeby.
              </small>
              {dirty && <p>Uložte výběr služeb a náklady disketou.</p>}
              {result.incomplete ? (
                <p role="status">
                  Zkontrolujte schválení měsíců, součet služeb v EL a náklady vybraných služeb.
                </p>
              ) : (
                <p>
                  Saldo úhrad {money(result.paymentBalance)} · rozdíl služeb {money(result.adjustment)} ·{' '}
                  <b>
                    {result.total >= 0 ? 'Přeplatek' : 'Nedoplatek'} {money(Math.abs(result.total))}
                  </b>
                </p>
              )}
            </>
          )}
          {tab === 'Předpis' && disable && (
            <p>
              {row.balance <= 0
                ? 'Předpis nemá neuhrazený zůstatek.'
                : 'Doplňte ověřený účet a VS u smlouvy.'}
            </p>
          )}
          {(annual || tab === 'Předpis') && !disable && (
            <div className="detail-form__grid detail-form__grid--narrow">
              <label>
                Odesílatel
                <input className="detail-form__input" readOnly value={info.from} />
              </label>
              <label>
                Odpovědi
                <input className="detail-form__input" readOnly value={s.reply.email || '—'} />
              </label>
              <label>
                Adresát
                <input
                  className="detail-form__input"
                  type="email"
                  value={to}
                  onChange={(e) => address(e.target.value)}
                />
                {!to.trim() && <small role="alert">Pro odeslání doplňte e-mail adresáta.</small>}
                {!annual && !s.bank && <small role="alert">Pro předpis s QR doplňte IBAN a variabilní symbol.</small>}
              </label>
              <label style={{ gridColumn: '1/-1' }}>
                Text e-mailu
                <textarea readOnly rows={12} className="detail-form__input" value={body} />
              </label>
            </div>
          )}
          {tab === 'Historie' && (
            <div className="hb-scroll">
              <table>
                <thead>
                  <tr>
                    {['Vystaveno', 'Dokument', 'Adresát', 'Stav', 'Výsledek odeslání', 'PDF'].map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {info.history.map((h) => (
                    <tr key={h.id}>
                      <td>{time(h.issued)}</td>
                      <td>
                        <details>
                          <summary>{h.subject}</summary>
                          <p style={{ whiteSpace: 'pre-wrap' }}>{h.body}</p>
                        </details>
                      </td>
                      <td>{h.recipient || '—'}</td>
                      <td>{states[h.status]}</td>
                      <td>{h.finished ? time(h.finished) : '—'}</td>
                      <td>
                        {icon('view', 'Otevřít dokument', () =>
                          run(async () => display(await request('download', { ticket: h.id }))),
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  )
}
