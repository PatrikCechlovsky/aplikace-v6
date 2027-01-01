'use client'
import React, { useEffect, useState } from 'react'
import { supabase } from '@/app/lib/supabaseClient'
import { czAmount as money, czDate } from '@/app/lib/receiptText'
import {
  annualPolicy,
  advances,
  annualResult,
  cost,
  serviceItems,
  round,
  type Source,
  type Item,
} from '@/app/lib/statements'
import ListView, { type ListViewRow } from '@/app/UI/ListView'
import DetailTabs from '@/app/UI/DetailTabs'
import Attachments, {
  type AttachmentsManagerApi,
  type AttachmentsManagerUiState,
} from '@/app/UI/detail-sections/DetailAttachmentsSection'
import { getIcon, type IconKey } from '@/app/UI/icons'
import type { Board } from './RentTile'
import Statements from './Statements'
import './rent.css'
type Bill = Board['bills'][number]
export type Decision = {
  owner: string
  tenant: string
  unit: string
  year: number
  approved?: string
  started: boolean
  difference: number
  created?: string
  bill: string
  paid?: string
  due: string
  method: string
}
type Info = { src: Source; stamp: string }
const methods: Record<string, string> = { bank: 'Převod', cash: 'Hotovost', other: 'Jiné', card: 'Karta' }
const month = (s: string) => s.slice(5, 7) + '/' + s.slice(0, 4)
function icon(k: IconKey, title: string, click: () => void, disabled = false) {
  return (
    <button
      type="button"
      className="common-actions__btn"
      title={title}
      aria-label={title}
      disabled={disabled}
      onClick={click}
    >
      {getIcon(k)}
    </button>
  )
}
function Grid({
  name,
  rows,
  open,
  tools, ListActions, onCloseList, refresh,
}: import('@/app/UI/CommonActions').ListTools & {
  refresh?: () => void
  name: string
  rows: ListViewRow[]
  open?: (id: string) => void
  tools?: React.ReactNode
}) {
  const [q, search] = useState(''),
    [id, pick] = useState('')
  const shown = rows.filter((r) =>
    Object.values(r.data).join(' ').toLowerCase().includes(q.trim().toLowerCase()),
  )
  const [visibleIds,limit]=useState<string[]|null>(null)
  const visible=visibleIds ? shown.filter(r=>visibleIds.includes(String(r.id))) : shown
  const active = visible.find((r) => r.id === id)?.id ?? visible[0]?.id
  return (
    <ListView
      settingsKey={'annual-' + name} onVisibleRows={limit}
      columns={Array.from(new Set(rows.flatMap((r) => Object.keys(r.data)))).map((key) => ({
        key,
        label: key,
        width: key === 'Nájemník' || key === 'Smlouva' ? 215 : 155,
      }))}
      rows={shown}
      onReturn={refresh}
      filterValue={q}
      onFilterChange={search}
      selectedId={active}
      onRowClick={(r) => pick(String(r.id))}
      onRowDoubleClick={(r) => open?.(String(r.id))}
      toolbarRightSlot={ListActions ? <ListActions actions={{
        view: open && active != null ? () => open(String(active)) : undefined,
        close: onCloseList,
      }}/> :
        <div className="common-actions">
          {tools}
          {open && icon('view', 'Otevřít detail', () => open(String(active)), active == null)}
        </div>
      }
    />
  )
}
function totals(rows: Bill[]) {
  const valid = rows.filter((b) => b.valid && b.confirmed)
  const sum = (fn: (b: Bill) => number) => money(round(valid.reduce((s, b) => s + fn(b), 0)))
  return {
    Nájemné: sum((b) => b.rent),
    Slevy: sum((b) => b.bonus?.earned || 0),
    Služby: sum((b) => b.services),
    Předepsáno: sum((b) => b.rent + b.services - (b.bonus?.earned || 0)),
    Uhrazeno: sum((b) => b.paid),
    'Saldo předpisů': sum((b) => -b.balance),
  }
}
export default function AnnualTile({ ListActions, onCloseList }: import('@/app/UI/CommonActions').ListTools = {}) {
  const [board, set] = useState<Board>(),
    [statuses, status] = useState<Decision[]>(),
    [error, warn] = useState(''),
    [year, choose] = useState('2026'),
    [focus, show] = useState(''),
    [rev, reload] = useState(0)
  useEffect(() => {
    let live = true
    const sub = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') {
        live = false
        set(undefined)
        status(undefined)
        show('')
      }
    })
    Promise.all([supabase.rpc('rent_board', { p_unit: null }), supabase.rpc('annual_status')])
      .then(([a, b]) => {
        if (!live) return
        if (a.error) {
          warn('Předpisy se nepodařilo načíst.')
          return
        }
        warn('')
        set(a.data)
        status(b.error ? undefined : b.data)
      })
      .catch(() => {
        if (live) warn('Obnovte přehled.')
      })
    return () => {
      live = false
      sub.data.subscription.unsubscribe()
    }
  }, [rev])
  const refresh = () => {
    show('')
    set(undefined)
    reload((n) => n + 1)
  }
  if (!board)
    return (
      <section>
        {error || 'Načítám přehled…'}
        {error && icon('refresh', 'Obnovit', refresh)}
      </section>
    )
  const all = board.bills.filter((b) => !b.archived && !b.readOnly)
  const groups = new Map<string, Bill[]>()
  for (const b of all) {
    if (!b.period.startsWith(year)) continue
    const tenant =
      b.tenant_id || board.contracts.find((c) => c.id === b.contract_id)?.tenantKey || b.contract_id
    const key = [b.owner_id, b.unit_id, tenant, year].join('/')
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(b)
  }
  const decision = (key: string) =>
    statuses?.find((d) => [d.owner, d.unit, d.tenant, d.year].join('/') === key)
  const active = groups.get(focus)
  if (active)
    return (
      <Detail
        bills={[...active].sort((a, b) => a.period.localeCompare(b.period))}
        decision={decision(focus)}
        enabled={!!statuses}
        close={refresh}
      />
    )
  const rows = Array.from(groups, ([id, bills]) => {
    const b = bills[0],
      d = decision(id)
    return {
      id,
      data: {
        Jednotka: b.unit_name,
        Nájemník: b.tenant_name,
        Stav: bills.some((b) => !b.valid || !b.confirmed)
          ? 'Ke kontrole'
          : d?.paid || (d?.approved && d.difference === 0)
            ? 'Vypořádáno'
            : d?.created
              ? d.due && d.due < new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Prague'}) ? 'Po splatnosti' : 'K úhradě'
              : d?.approved
                ? 'Schváleno'
                : d?.started
                  ? 'Rozpracováno'
                  : 'Nové',
        Měsíců: new Set(bills.map((b) => b.period)).size,
        ...totals(bills),
        'Rozdíl služeb': d?.approved ? money(d.difference) : '—',
        'Kdo platí': d?.approved && d.difference ? (d.difference>0?'Pronajímatel':'Nájemník') : '—',
        Splatnost: d?.due ? czDate(d.due) : '—',
        'Uhrazeno dne': d?.paid ? czDate(d.paid) : '—',
        'Zbývá za služby': d?.created ? money(d.paid ? 0 : Math.abs(d.difference)) : '—',
        Nemovitost: b.property_name,
        Pronajímatel: b.owner_name,
      },
    }
  }).sort((a, b) => a.data.Jednotka.localeCompare(b.data.Jednotka, 'cs', { numeric: true }))
  return (
    <section className="detail-form__section">
      <header className="hb-document-header">
        <h3>Vyúčtování</h3>
        <select aria-label="Rok předpisu" value={year} onChange={(e) => choose(e.target.value)}>
          {Array.from(new Set(['2026', ...all.map((b) => b.period.slice(0, 4))]))
            .sort()
            .map((v) => (
              <option key={v}>{v}</option>
            ))}
        </select>
      </header>
      {!statuses && <p role="alert">Stav vyúčtování není dostupný. Ověřte instalaci SQL 178. {icon('refresh', 'Obnovit', refresh)}</p>}
      <Grid ListActions={ListActions} onCloseList={onCloseList} refresh={refresh} name="overview" rows={rows} open={show} />
    </section>
  )
}
function Detail({
  bills,
  decision,
  enabled,
  close,
}: {
  bills: Bill[]
  decision?: Decision
  enabled: boolean
  close: () => void
}) {
  const [tab, go] = useState('Detail'),
    [info, set] = useState<Info>(),
    [error, warn] = useState(''),
    [busy, lock] = useState(false),
    [editing, edit] = useState<Item>(),
    [doc, display] = useState(false),
    [date, when] = useState(''),
    [method, pick] = useState('bank'),
    [contract, choose] = useState(bills[0].contract_id),
    [gaps, setGaps] = useState<string[]>([]),
    [changed, flag] = useState(false)
  const anchor = bills.find((b) => b.valid && b.confirmed)
  async function request(op: string, params: object = {}, stamp = info?.stamp) {
    const { data } = await supabase.auth.getSession()
    if (!data.session) throw Error('Přihlaste se.')
    const res = await fetch('/api/statements', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + data.session.access_token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: anchor?.id, annual: true, op, stamp, ...params }),
    })
    const value = await res.json()
    if (!res.ok) throw Error(value.error)
    return value
  }
  async function run(fn: () => Promise<void>) {
    warn('')
    lock(true)
    try {
      await fn()
    } catch (e) {
      warn(e instanceof Error ? e.message : 'Obnovte údaje.')
    } finally {
      lock(false)
    }
  }
  const id = anchor?.id
  useEffect(() => {
    if (id)
      void run(async () => {
        const v: Info = await request('read')
        if (enabled) {
          const state = await request('annualCheck', {}, v.stamp)
          setGaps(state.gaps || [])
          flag(state.changed || state.approved !== (decision?.approved ?? null))
        }
        set(v)
      })
  }, [id])
  const b = bills[0],
    s = info?.src,
    items = s ? serviceItems(s) : [],
    r = s && annualResult(s)
  const policy = s ? annualPolicy(s) : 'el'
  const [adding, addNew] = useState(false)
  const original = adding ? undefined : items.find((i) => i.extra && i.name === editing?.name)
  const blocked = busy || !enabled || changed || !s || !!decision?.approved
  const save = (list: Item[]) =>
    run(async () => {
      await request('costs', { items: list })
      set(await request('read'))
      edit(undefined)
    })
  const action = (op: string, label: string) => {
    if (window.confirm(label + '?'))
      void run(async () => {
        await request(op, { date, method })
        close()
      })
  }
  const fields = (values: Record<string, React.ReactNode>) => (
    <div className="detail-form__grid detail-form__grid--narrow">
      {Object.entries(values).map(([k, v]) => (
        <label key={k} className="detail-form__field">
          {k}
          <input readOnly className="detail-form__input" value={String(v ?? '—')} />
        </label>
      ))}
    </div>
  )
  if (doc && anchor) return <Statements annualOnly id={anchor.id} close={() => display(false)} />
  const tabs = ['Detail', 'Předpisy', 'Úhrady', 'Služby', 'Výpočet', 'Přílohy', 'Systém']
  const approved = decision?.approved
  const missing =
    !!gaps.length ||
    !r ||
    r.incomplete ||
    bills.some((x) => !x.valid || !x.confirmed) ||
    s?.rows.length !== bills.length
  const contracts = Array.from(new Map(bills.map((x) => [x.contract_id, x.cislo_smlouvy])))
  return (
    <section className="detail-form__section">
      <header className="hb-document-header">
        <h3>
          {editing?.name || b.unit_name} · {b.tenant_name} · {b.period.slice(0, 4)}
        </h3>
        <div className="common-actions">
          {editing ? (
            icon(
              'save',
              'Uložit službu',
              () => {
                if (editing.extra && !editing.name.trim()) return warn('Doplňte název služby.')
                if (editing.extra && !original) {
                  if (items.some((i) => i.name.trim().toLowerCase() === editing.name.trim().toLowerCase()))
                    return warn('Služba již existuje.')
                  return save([...items, { ...editing, name: editing.name.trim() }])
                }
                return save(items.map((i) => (i.name === editing.name ? editing : i)))
              },
              blocked,
            )
          ) : (
            <>
              {tab === 'Služby' &&
                policy === 'svj' &&
                icon(
                  'add',
                  'Přidat službu SVJ bez zálohy',
                  () => {
                    addNew(true)
                    edit({ name: '', include: true, extra: true, quantity: '', price: '', cost: '' })
                  },
                  blocked,
                )}
              {tab === 'Služby' && icon('save', 'Uložit výběr služeb', () => save(items), blocked)}
              {icon(
                'file',
                'Dokument a historie',
                () => display(true),
                !approved || changed || missing || busy,
              )}
            </>
          )}
          {icon('close', 'Zavřít', () => (editing ? edit(undefined) : close()), busy)}
        </div>
      </header>
      {error && <p role="alert">{error}</p>}
      {changed && <p role="alert">Podklady se změnily. Zkontrolujte schválené vyúčtování.</p>}
      {!!gaps.length && <p role="alert">Chybí předpis pro {gaps.map(month).join(', ')}.</p>}
      {!anchor && <p>Nejprve schvalte předpis.</p>}
      {editing ? (
        <>
          {editing.extra && (
            <label>
              Název služby SVJ
              <input
                className="detail-form__input"
                value={editing.name}
                maxLength={64}
                disabled={blocked || !!original}
                onChange={(e) => edit({ ...editing, name: e.target.value })}
              />
            </label>
          )}
          {editing.extra &&
            original &&
            icon(
              'close',
              'Odebrat službu SVJ',
              () => {
                if (confirm('Odebrat službu z vyúčtování?')) void save(items.filter((i) => i !== original))
              },
              blocked,
            )}
          <Service value={editing} edit={edit} disabled={blocked} fixed={policy !== 'el'} />
        </>
      ) : (
        <>
          <DetailTabs items={tabs.map((id) => ({ id, label: id }))} activeId={tab} onChange={go} />
          {tab === 'Detail' &&
            fields({
              Pronajímatel: b.owner_name,
              Nemovitost: b.property_name,
              Jednotka: b.unit_name,
              Nájemník: b.tenant_name,
              ...totals(bills),
              'Schválené předpisy': bills.filter((x) => x.confirmed && x.valid).length + ' / ' + bills.length,
              Smlouvy: contracts.map((c) => c[1]).join(', '),
            })}
          {tab === 'Předpisy' && (
            <Grid
              name="months"
              rows={bills.map((x) => ({
                id: x.id,
                data: {
                  Období: month(x.period),
                  Splatnost: x.due ? czDate(x.due) : '—',
                  Stav: x.valid && x.confirmed ? 'Schváleno' : 'Ke kontrole',
                  ...totals([x]),
                  ...Object.fromEntries(
                    items.filter((item) => !item.extra).map(({ name }) => {
                      const row = s?.rows.find((m) => m.id === x.id)
                      return ['EL · ' + name, money(row ? advances(row, name, s?.items) : 0)]
                    }),
                  ),
                  Smlouva: x.cislo_smlouvy,
                  EL: x.sheet_number,
                },
              }))}
            />
          )}
          {tab === 'Úhrady' && (
            <Grid
              name="receipts"
              rows={bills.flatMap((x) =>
                (x.history || []).map((h) => ({
                  id: h.id,
                  data: {
                    Období: month(x.period),
                    Datum: czDate(h.date),
                    Částka: money(h.amount),
                    Způsob: methods[h.method || ''] || 'Neuvedeno',
                    Poznámka: h.note,
                    Smlouva: x.cislo_smlouvy,
                  },
                })),
              )}
            />
          )}
          {tab === 'Služby' && (
            <Grid
              name="services"
              open={(name) => {
                addNew(false)
                edit(items.find((i) => i.name === name))
              }}
              rows={items.map((i) => ({
                id: i.name,
                data: {
                  Služba: i.name,
                  Režim: (
                    <span
                      style={{
                        background: i.include ? '#075ca9' : '#087760',
                        color: 'white',
                        borderRadius: 15,
                        padding: '3px 10px',
                      }}
                    >
                      {i.include ? (i.extra ? 'SVJ navíc' : 'Vyúčtovat') : 'Paušální'}
                    </span>
                  ),
                  Předepsáno: money(
                    i.extra
                      ? 0
                      : s!.rows.filter((r) => r.valid).reduce((a, r) => a + advances(r, i.name, s!.items), 0),
                  ),
                  Spotřeba: i.quantity,
                  Jednotka: i.unit,
                  Cena: i.price,
                  Náklad: !i.include || cost(i) == null ? '—' : money(cost(i)!),
                },
              }))}
            />
          )}
          {tab === 'Výpočet' && r && (
            <>
              {missing && (
                <p role="alert">Doplňte náklady a zkontrolujte schválení předpisů i součet položek EL.</p>
              )}
              <Grid
                name="result"
                rows={r.charges.map((c) => ({
                  id: c.name,
                  data: {
                    Služba: c.name,
                    'Předepsané zálohy': money(c.advance),
                    Skutečnost: c.actual == null ? '—' : money(c.actual),
                    Rozdíl: c.difference == null ? '—' : money(c.difference),
                  },
                }))}
              />
              {fields({
                'Saldo předpisů': money(r.paymentBalance),
                'Rozdíl služeb': missing ? '—' : money(r.adjustment),
                'Celkem před vypořádáním': missing ? '—' : money(r.total),
                Schváleno: approved && new Date(approved).toLocaleString('cs-CZ'),
              })}
              {!approved ? (
                <button
                  className="detail-form__input"
                  disabled={blocked || missing || !s?.items.length}
                  onClick={() => action('annualApprove', 'Schválit a zamknout náklady za celý rok')}
                >
                  Schválit vyúčtování
                </button>
              ) : (
                !!decision.difference && (
                  <>
                    <h4>
                      {decision.difference > 0 ? 'Vrátit nájemníkovi' : 'Přijmout od nájemníka'} ·{' '}
                      {money(Math.abs(decision.difference))} za služby
                    </h4>
                    {decision.created &&
                      fields({
                        Splatnost: czDate(decision.due),
                        Uhrazeno: decision.paid && czDate(decision.paid),
                        Způsob: methods[decision.method],
                      })}
                    {!decision.paid && (
                      <div className="detail-form__grid detail-form__grid--narrow">
                        <label>
                          {decision.created ? 'Datum skutečné úhrady' : 'Splatnost'}
                          <input
                            type="date"
                            className="detail-form__input"
                            value={date}
                            onChange={(e) => when(e.target.value)}
                          />
                        </label>
                        {decision.created && (
                          <select
                            aria-label="Způsob úhrady"
                            value={method}
                            onChange={(e) => pick(e.target.value)}
                          >
                            {['bank', 'cash', 'other'].map((k) => (
                              <option key={k} value={k}>
                                {methods[k]}
                              </option>
                            ))}
                          </select>
                        )}
                        <button
                          disabled={!date || changed || busy || missing}
                          onClick={() =>
                            decision.created
                              ? action('annualPay', 'Zapsat úplnou úhradu')
                              : action('annualCreate', 'Založit platbu pouze za rozdíl služeb')
                          }
                        >
                          {decision.created ? 'Zapsat úplnou úhradu' : 'Založit platbu'}
                        </button>
                      </div>
                    )}
                  </>
                )
              )}
            </>
          )}
          {tab === 'Přílohy' && (
            <>
              <select aria-label="Smlouva" value={contract} onChange={(e) => choose(e.target.value)}>
                {contracts.map(([id, n]) => (
                  <option key={id} value={id}>
                    {n}
                  </option>
                ))}
              </select>
              <Files key={contract} contract={contract} />
            </>
          )}
          {tab === 'Systém' &&
            fields({
              'Uloženo služeb': s?.items.length,
              Schváleno: approved,
              'Platba založena': decision?.created,
              'Datum úhrady': decision?.paid,
            })}
        </>
      )}
    </section>
  )
}
function Files({ contract }: { contract: string }) {
  const ref = React.useRef<AttachmentsManagerApi | null>(null)
  const register = React.useCallback((a: AttachmentsManagerApi | null) => {
    ref.current = a
  }, [])
  const [state, set] = useState<AttachmentsManagerUiState>({
    mode: 'list',
    hasSelection: false,
    isDirty: false,
  })
  return (
    <>
      <div className="common-actions">
        {state.mode === 'list' ? (
          <>
            {icon('add', 'Přiložit doklad ke smlouvě', () => ref.current?.add())}
            {icon('view', 'Otevřít doklad', () => ref.current?.view(), !state.hasSelection)}
          </>
        ) : (
          <>
            {state.mode !== 'read' && icon('save', 'Uložit doklad', () => void ref.current?.save())}
            {icon('close', 'Zpět na doklady', () => ref.current?.close())}
          </>
        )}
      </div>
      <Attachments
        variant="manager"
        entityType="contracts"
        entityId={contract}
        mode="edit"
        onRegisterManagerApi={register}
        onManagerStateChange={set}
      />
    </>
  )
}
function Service({
  value: v,
  edit,
  disabled,
  fixed,
}: {
  fixed: boolean
  value: Item
  edit: (i: Item) => void
  disabled: boolean
}) {
  const [mode, set] = useState(
    v.parts?.length ? 'Rozpis' : v.start ? 'Odečty' : v.quantity || v.price ? 'Spotřeba' : 'Částka SVJ',
  )
  const field = (key: keyof Item, label: string) => (
    <label>
      {label}
      <input
        className="detail-form__input"
        inputMode="decimal"
        value={String(v[key] ?? '')}
        onChange={(e) => {
          const i = { ...v, [key]: e.target.value.replace(',', '.') }
          if (mode === 'Odečty')
            i.quantity = i.start && i.end ? String(Number((+i.end - +i.start).toFixed(6))) : ''
          edit(i)
        }}
      />
    </label>
  )
  return (
    <fieldset disabled={disabled} className="detail-form__grid detail-form__grid--narrow">
      <label>
        <input
          type="checkbox"
          disabled={fixed}
          checked={v.include}
          onChange={(e) => edit({ ...v, include: e.target.checked })}
        />{' '}
        Vyúčtovat službu
      </label>
      {v.include && (
        <>
          {' '}
          <label>
            Výpočet
            <select
              className="detail-form__input"
              value={mode}
              onChange={(e) => {
                set(e.target.value)
                edit({
                  ...v,
                  parts: e.target.value === 'Rozpis' ? [{ label: '', amount: '' }] : undefined,
                  start: '',
                  end: '',
                  cost: '',
                  price: '',
                  quantity: '',
                })
              }}
            >
              {['Částka SVJ', 'Spotřeba', 'Odečty', 'Rozpis'].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          {mode === 'Rozpis' ? (
            <>
              {v.parts?.map((p, j) => (
                <React.Fragment key={j}>
                  <label>
                    Položka {j + 1}
                    <input
                      className="detail-form__input"
                      value={p.label}
                      maxLength={60}
                      onChange={(e) =>
                        edit({
                          ...v,
                          parts: v.parts?.map((t, k) => (j === k ? { ...t, label: e.target.value } : t)),
                        })
                      }
                    />
                  </label>
                  <label>
                    Částka (Kč)
                    <input
                      className="detail-form__input"
                      inputMode="decimal"
                      value={p.amount}
                      onChange={(e) =>
                        edit({
                          ...v,
                          parts: v.parts?.map((t, k) =>
                            j === k ? { ...t, amount: e.target.value.replace(',', '.') } : t,
                          ),
                        })
                      }
                    />
                    {icon(
                      'close',
                      'Odebrat položku ' + (j + 1),
                      () => edit({ ...v, parts: v.parts?.filter((_, k) => k !== j) }),
                      v.parts?.length === 1,
                    )}
                  </label>
                </React.Fragment>
              ))}
              {icon(
                'add',
                'Přidat položku',
                () => edit({ ...v, parts: [...(v.parts || []), { label: '', amount: '' }] }),
                (v.parts?.length || 0) >= 40,
              )}
            </>
          ) : mode === 'Částka SVJ' ? (
            field('cost', 'Skutečné náklady (Kč)')
          ) : (
            <>
              {mode === 'Odečty' ? (
                <>
                  {field('start', 'Počáteční stav')}
                  {field('end', 'Konečný stav')}
                  <label>
                    Spotřeba
                    <input className="detail-form__input" readOnly value={v.quantity} />
                  </label>
                </>
              ) : (
                field('quantity', 'Spotřeba')
              )}
              <label>
                Jednotka
                <select
                  className="detail-form__input"
                  value={v.unit || ''}
                  onChange={(e) => edit({ ...v, unit: e.target.value })}
                >
                  {['', 'm³', 'kWh', 'GJ', 'ks'].map((u) => (
                    <option key={u}>{u}</option>
                  ))}
                </select>
              </label>
              {field('price', 'Cena za jednotku (Kč)')}
            </>
          )}
          <label>
            Celkem
            <input className="detail-form__input" readOnly value={cost(v) == null ? '—' : money(cost(v)!)} />
          </label>
        </>
      )}
    </fieldset>
  )
}
