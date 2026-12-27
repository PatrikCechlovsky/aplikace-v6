'use client'
import React, { useEffect, useState } from 'react'
import { supabase } from '@/app/lib/supabaseClient'
import PaymentQR from '@/app/UI/PaymentQR'
import { czIban } from '@/app/lib/paymentCode'
import ListView, { type ListViewSortState, type ListViewColumn } from '@/app/UI/ListView'
import './rent.css'

type Contract = {
  id: string
  tenantKey: string
  unit: string
  tenant: string
  number: string
  start: string
  end: string | null
  status: string
  iban?: string
  vs?: string
  channel?: string
  contact?: string
  sheets: { number: number; start: string; end: string; total: number }[] | null
}
type Bill = {
  id: string
  contract_id: string
  unit_name: string
  tenant_name: string
  period: string
  rent: number
  services: number
  balance: number
  paid: number
  confirmed: boolean
  valid: boolean
  full_month: boolean
  due: string
  reason?: string
  delivery: string
  history: { date: string; amount: number }[] | null
}
type Board = { contracts: Contract[]; bills: Bill[] }
type Props = { unitId?: string; view?: 'contracts' | 'payments' | 'tenant' }
const money = (n: number) => n.toLocaleString('cs-CZ', { style: 'currency', currency: 'CZK' })
const fmt = (s: string | null) => (s ? s.split('-').reverse().join('.') : '—')
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Prague' })
const current = (c: Contract) => c.start <= today() && (!c.end || c.end >= today())
function state(b: Bill) {
  if (!b.valid) return 'Zkontrolovat EL'
  if (!b.confirmed) return 'Návrh'
  if (!b.balance) return 'Uhrazeno'
  return (
    [b.paid ? 'Částečně' : '', b.due < today() ? 'Po splatnosti' : ''].filter(Boolean).join(' · ') ||
    'K úhradě'
  )
}
export default function RentTile({ unitId, view = 'payments' }: Props) {
  const [opened, open] = useState<string | null>(null)
  const [selected, select] = useState<string | null>(null)
  const [sort, sortBy] = useState<ListViewSortState>(null)
  function inspect(id: string) {
    select(id)
    open(id)
    warn('')
  }
  const [board, set] = useState<Board>()
  const [error, warn] = useState('')
  const [history, show] = useState(!unitId)
  const [query, search] = useState('')
  const [month, period] = useState('')
  const [filter, choose] = useState('')
  const [busy, lock] = useState(false)
  const [annual, toggle] = useState(false)
  const [year, pick] = useState(today().slice(0, 4))
  const [revision, reload] = useState(0)
  useEffect(() => {
    let live = true
    set(undefined)
    warn('')
    const load = () => {
      supabase.rpc('rent_board', { p_unit: unitId ?? null }).then(({ data, error }) => {
        if (!live) return
        if (error)
          warn(
            error.code === 'PGRST202'
              ? 'Přehled čeká na databázovou migraci 121.'
              : 'Přehled se nepodařilo načíst.',
          )
        else set(data)
      })
    }
    load()
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT' || event === 'SIGNED_IN') {
        live = false
        set(undefined)
        reload((v) => v + 1)
      }
    })
    return () => {
      live = false
      data.subscription.unsubscribe()
    }
  }, [unitId, revision])
  async function act(id: string, op: string, p: Record<string, unknown> = {}) {
    if (busy) return
    lock(true)
    warn('')
    try {
      const { error } = await supabase.rpc('rent_action', {
        p_id: id,
        p_op: op,
        p,
      })
      if (error)
        warn(error.code === 'P0001' ? error.message : 'Zápis se nezdařil. Před opakováním obnovte seznam.')
      else reload((v) => v + 1)
    } finally {
      lock(false)
    }
  }
  const contracts = (board?.contracts || []).filter(
    (c) =>
      (history || current(c)) &&
      [c.unit, c.number, c.tenant].join(' ').toLowerCase().includes(query.toLowerCase()),
  )
  const list = contracts.filter(
    (c, i) => view !== 'tenant' || contracts.findIndex((t) => t.tenantKey === c.tenantKey) === i,
  )
  const bills = (board?.bills || []).filter(
    (b) =>
      contracts.some((c) => c.id === b.contract_id) &&
      (annual ? b.period.startsWith(year + '-') : b.period.startsWith(month)) &&
      state(b).includes(filter),
  )
  const sum = (field: 'paid' | 'balance') =>
    money(bills.filter((b) => b.confirmed && b.valid).reduce((a, b) => a + b[field], 0))

  const b = board?.bills.find((x) => x.id === opened)
  const c = contracts.find((x) => x.id === b?.contract_id)
  const columns: ListViewColumn[] = [
    { key: 'unit_name', width: 160, label: 'Jednotka' },
    { key: 'tenant_name', width: 180, label: 'Nájemník' },
    { key: 'period', width: 105, label: 'Období' },
    { key: 'due', width: 116, label: 'Splatnost' },
    { key: 'total', width: 126, label: 'Celkem', align: 'right' },
    { key: 'paid', width: 126, label: 'Přijato', align: 'right' },
    { key: 'balance', width: 126, label: 'Zbývá', align: 'right' },
    { key: 'status', width: 195, label: 'Stav' },
    { key: 'number', width: 230, label: 'Smlouva' },
  ]
  const rows = bills.map((x) => ({
    ...x,
    total: x.rent + x.services,
    status: state(x),
    number: contracts.find((y) => y.id === x.contract_id)?.number || '',
  }))
  if (sort)
    rows.sort((a, b) => {
      const key = sort.key as keyof typeof a
      const x = a[key],
        y = b[key]
      return (
        (sort.dir === 'asc' ? 1 : -1) *
        (typeof x === 'number' && typeof y === 'number'
          ? x - y
          : String(x ?? '').localeCompare(String(y ?? ''), 'cs', {
              numeric: true,
            }))
      )
    })
  const content =
    b && c && view === 'payments' ? (
      <section className="hb-rent detail-form" key={b.id}>
        <div className="hb-tools">
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              open(null)
              warn('')
            }}
          >
            ← Zpět
          </button>
          <b>
            {b.unit_name} · {b.tenant_name} · {b.period.slice(5, 7)}/{b.period.slice(0, 4)}
          </b>
          <strong className={b.balance ? 'pending' : ''}>{state(b)}</strong>
        </div>
        <div className="detail-form__section">
          <h2 className="detail-form__section-title">Rozpis a úhrady</h2>
          <div className="detail-form__grid detail-form__grid--narrow">
            {[
              ['Smlouva', c.number],
              ...(unitId || b.confirmed || !b.valid
                ? [
                    ['Splatnost', fmt(b.due)],
                    ['Nájemné', money(b.rent)],
                    ['Služby', money(b.services)],
                  ]
                : []),
              ['Celkem', money(b.rent + b.services)],
              ['Přijato', money(b.paid)],
              ['Zbývá', money(b.balance)],
            ].map(([label, value]) => (
              <label key={label} className="detail-form__field">
                <span className="detail-form__label">{label}</span>
                <input readOnly className="detail-form__input detail-form__input--readonly" value={value} />
              </label>
            ))}
          </div>
        </div>
        {error && <p role="alert">{error}</p>}
        {!b.valid && <p>Zkontrolujte evidenční list smlouvy.</p>}
        {b.history?.map((h, i) => (
          <p key={i}>
            {fmt(h.date)} · {money(h.amount)}
          </p>
        ))}
        {b.delivery && (
          <p>
            Rozesílka ·{' '}
            {
              (
                {
                  claimed: 'Zpracovává se',
                  sent: 'Předáno poskytovateli',
                  skipped: 'Přeskočeno',
                  failed: 'Ověřit u poskytovatele',
                } as Record<string, string>
              )[b.delivery]
            }
          </p>
        )}
        {b.valid && b.confirmed && b.balance > 0 && c.iban && c.vs && (
          <PaymentQR account={c.iban} vs={c.vs} amount={b.balance} />
        )}
        {!unitId && b.valid && (!b.confirmed || b.balance > 0) && (
          <form
            className="detail-form__grid detail-form__grid--narrow"
            onSubmit={(e) => {
              e.preventDefault()
              const form = e.currentTarget
              const p = Object.fromEntries(new FormData(form))
              if (
                b.confirmed &&
                !window.confirm('Zapsat skutečně přijatou úhradu ' + p.amount + ' Kč pro ' + c.number + '?')
              )
                return
              if (!form.dataset.key) form.dataset.key = crypto.randomUUID()
              void act(b.id, b.confirmed ? 'pay' : 'confirm', {
                ...p,
                key: form.dataset.key,
              })
            }}
          >
            {b.confirmed ? (
              <>
                <label className="detail-form__field">
                  Datum úhrady
                  <input
                    className="detail-form__input"
                    name="date"
                    type="date"
                    defaultValue={today()}
                    max={today()}
                    required
                  />
                </label>
                <label className="detail-form__field">
                  Částka v Kč
                  <input
                    className="detail-form__input"
                    name="amount"
                    type="number"
                    min="0.01"
                    step="0.01"
                    max={b.balance}
                    required
                  />
                </label>
              </>
            ) : (
              <>
                <label className="detail-form__field">
                  Splatnost
                  <input
                    className="detail-form__input"
                    type="date"
                    name="due"
                    required
                    defaultValue={b.due || ''}
                  />
                </label>
                <label className="detail-form__field">
                  Nájemné
                  <input
                    className="detail-form__input"
                    name="rent"
                    type="number"
                    defaultValue={b.rent}
                    min="0"
                    step="0.01"
                    required
                  />
                </label>
                <label className="detail-form__field">
                  Služby
                  <input
                    className="detail-form__input"
                    name="services"
                    type="number"
                    defaultValue={b.services}
                    min="0"
                    step="0.01"
                    required
                  />
                </label>
                <label className="detail-form__field">
                  {b.full_month ? 'Důvod změny' : 'Neúplný měsíc · ověřte částku a uveďte důvod'}
                  <input
                    className="detail-form__input"
                    name="reason"
                    defaultValue={b.reason || ''}
                    required={!b.full_month}
                  />
                </label>
              </>
            )}
            <button disabled={busy}>{b.confirmed ? 'Přidat úhradu' : 'Potvrdit předpis'}</button>
          </form>
        )}
      </section>
    ) : (
      <div className="hb-rent">
        <div className="hb-tools">
          {(annual || view !== 'payments') && (
            <input
              aria-label="Hledat"
              placeholder="Jednotka, nájemník, smlouva"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
          )}
          {unitId && (
            <label>
              <input type="checkbox" checked={history} onChange={(e) => show(e.target.checked)} /> Zobrazit
              historii
            </label>
          )}
          {view === 'payments' && (
            <>
              <select aria-label="Stav" value={filter} onChange={(e) => choose(e.target.value)}>
                <option value="">Všechny stavy</option>
                {['Návrh', 'K úhradě', 'Uhrazeno', 'Částečně', 'Po splatnosti', 'Zkontrolovat EL'].map(
                  (v) => (
                    <option key={v}>{v}</option>
                  ),
                )}
              </select>
              {annual ? (
                <input type="number" aria-label="Rok" value={year} onChange={(e) => pick(e.target.value)} />
              ) : (
                <input
                  aria-label="Měsíc"
                  type="month"
                  value={month}
                  onChange={(e) => period(e.target.value)}
                />
              )}
              <button type="button" onClick={() => toggle(!annual)}>
                {annual ? 'Seznam' : 'Roční přehled'}
              </button>
            </>
          )}

          {view === 'payments' && !annual && (
            <button
              type="button"
              disabled={!bills.some((x) => x.id === selected)}
              onClick={() => selected !== null && inspect(selected)}
            >
              {unitId ? 'Detail' : 'Otevřít předpis'}
            </button>
          )}
          <button type="button" disabled={busy} onClick={() => reload((v) => v + 1)}>
            Obnovit
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
        {!board && !error && 'Načítám…'}
        {board && (
          <>
            {view === 'payments' && (
              <p>
                Potvrzené předpisy ve výběru · přijato <b>{sum('paid')}</b> · zbývá <b>{sum('balance')}</b>
              </p>
            )}
            {view !== 'payments' || !unitId ? (
              <details open={view !== 'payments'}>
                <summary>
                  {unitId ? 'Historie a platnost' : 'Smlouvy · příprava předpisů a nastavení QR'}
                </summary>
                {list.map((c) => (
                  <details key={c.id}>
                    <summary>
                      {c.unit} · {c.tenant} ·{' '}
                      {view === 'tenant' ? 'Smlouvy' : c.number + ' · ' + fmt(c.start) + ' – ' + fmt(c.end)}
                    </summary>
                    {contracts
                      .filter((x) => (view === 'tenant' ? x.tenantKey === c.tenantKey : x.id === c.id))
                      .map((x) => (
                        <div key={x.id}>
                          <b>{x.number}</b> · {fmt(x.start)} – {fmt(x.end)} · {x.status}
                          {(x.sheets || []).map((s) => (
                            <p key={s.number}>
                              EL{s.number} · {fmt(s.start)} – {fmt(s.end)} · {money(s.total)}
                            </p>
                          ))}
                        </div>
                      ))}
                    {!unitId && (
                      <>
                        {c.channel && c.channel !== 'off' && (
                          <button type="button" disabled={busy} onClick={() => act(c.id, 'disable')}>
                            Vypnout rozesílku
                          </button>
                        )}
                        <button type="button" disabled={busy} onClick={() => act(c.id, 'sync')}>
                          Doplnit návrhy z EL
                        </button>
                        <form
                          onSubmit={(e) => {
                            e.preventDefault()
                            const data = new FormData(e.currentTarget)
                            const iban = czIban(String(data.get('iban')))
                            if (!iban) {
                              warn('Zkontrolujte český IBAN.')
                              return
                            }
                            void act(c.id, 'settings', {
                              ...Object.fromEntries(data),
                              iban,
                              consent: data.has('consent'),
                            })
                          }}
                        >
                          <label>
                            IBAN pronajímatele
                            <input name="iban" required defaultValue={c.iban || ''} />
                          </label>
                          <label>
                            Variabilní symbol
                            <input name="vs" required pattern="[0-9]{1,10}" defaultValue={c.vs || ''} />
                          </label>
                          <label>
                            První den měsíce
                            <select name="channel" defaultValue={c.channel || 'off'}>
                              <option value="off">Neposílat</option>
                              <option value="email">E-mail</option>
                              <option value="whatsapp">WhatsApp</option>
                            </select>
                          </label>
                          <label>
                            Kontakt z karty nájemníka
                            <input
                              name="contact"
                              defaultValue={c.contact || ''}
                              placeholder="E-mail / 420…"
                            />
                          </label>
                          <label>
                            <input name="consent" type="checkbox" /> Ověřil jsem kontakt i souhlas s tímto
                            kanálem
                          </label>
                          <button disabled={busy}>Uložit nastavení</button>
                        </form>
                        <small>
                          Po dvou pozdních úhradách ze tří splatných předpisů. Pouze potvrzený zůstatek na
                          příští měsíc. Vyžaduje zapnutou službu rozesílky.
                        </small>
                      </>
                    )}
                  </details>
                ))}
                {!list.length && 'Žádné dostupné smlouvy.'}
              </details>
            ) : null}

            {view === 'payments' && !annual && (
              <ListView
                columns={columns.map((column) => ({
                  ...column,
                  sortable: true,
                }))}
                filterValue={query}
                onFilterChange={search}
                filterPlaceholder="Jednotka, nájemník, smlouva"
                selectedId={selected}
                onRowClick={(r) => select(r.raw!.id)}
                onRowDoubleClick={(r) => inspect(r.raw!.id)}
                sort={sort}
                onSortChange={sortBy}
                emptyText="Žádné předpisy ve výběru."
                tableWrapperMaxHeight="60vh"
                rows={rows.map((x) => ({
                  id: x.id,
                  raw: x,
                  data: {
                    unit_name: (
                      <button type="button" className="hb-open" onClick={() => inspect(x.id)}>
                        {x.unit_name}
                      </button>
                    ),
                    tenant_name: x.tenant_name,
                    period: x.period.slice(5, 7) + '/' + x.period.slice(0, 4),
                    due: fmt(x.due),
                    total: money(x.total),
                    paid: money(x.paid),
                    balance: money(x.balance),
                    status: <strong className={x.balance ? 'pending' : ''}>{x.status}</strong>,
                    number: x.number,
                  },
                }))}
              />
            )}
            {view === 'payments' && annual && (
              <div className="hb-scroll">
                <table>
                  <thead>
                    <tr>
                      {['Jednotka · nájemník', ...Array.from({ length: 12 }, (_, i) => String(i + 1))].map(
                        (h) => (
                          <th key={h}>{h}</th>
                        ),
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {contracts
                      .filter((c) => bills.some((b) => b.contract_id === c.id))
                      .map((c) => (
                        <tr key={c.id}>
                          <td>
                            {c.unit} · {c.tenant} · {c.number}
                          </td>
                          {Array.from({ length: 12 }, (_, i) => {
                            const b = bills.find(
                              (x) => x.contract_id === c.id && Number(x.period.slice(5, 7)) === i + 1,
                            )
                            return (
                              <td key={i}>
                                {b ? (
                                  <button type="button" onClick={() => inspect(b.id)}>
                                    {money(b.rent + b.services)}
                                    <br />
                                    {state(b)}
                                  </button>
                                ) : (
                                  '—'
                                )}
                              </td>
                            )
                          })}
                        </tr>
                      ))}
                  </tbody>
                </table>
                {!bills.length && <p>Žádné předpisy ve výběru.</p>}
              </div>
            )}
          </>
        )}
      </div>
    )
  return unitId ? (
    content
  ) : (
    <div className="tile-layout">
      <div className="tile-layout__header">
        <h1 className="tile-layout__title">Předpisy nájemníků</h1>
      </div>
      <div className="tile-layout__content" style={{ overflow: 'auto' }}>
        {content}
      </div>
    </div>
  )
}
