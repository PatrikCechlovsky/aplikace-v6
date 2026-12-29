'use client'
import { approvalTime, linkCells, type BillLinks } from '@/app/lib/billLinks'
import React, { useEffect, useState } from 'react'
import { supabase } from '@/app/lib/supabaseClient'
import { getIcon, type IconKey } from '@/app/UI/icons'
import PaymentList from '@/app/UI/PaymentList'
import RentTile from '../../080-platby/tiles/RentTile'
import BillForm from './BillForm'
import ListView from '@/app/UI/ListView'
import './sheet-plan.css'

type Row = BillLinks & {
  bonus?: import('@/app/lib/bonus').Bonus

  cancelled?: string
  change_reason?: string
  sheet?: string
  delivery?: string | null
  id: string
  period: string
  rent: number
  services: number
  due: string | null
  paid: number
  confirmed: boolean
  full: boolean
  valid: boolean
  reason: string | null
}
type Plan = {
  rule?: { amount: number; day: number; debt_free: boolean } | null
  sheet: string
  status: string
  start: string
  end: string | null
  day: number | null
  contract: string
  rent: number
  services: number
  rows: Row[]
  events: { date: string; op: string; before: Row | null; after: Row | null }[]
}
const money = (n: number) => n.toLocaleString('cs-CZ', { style: 'currency', currency: 'CZK' })
const fmt = (d: string | null) => (d ? d.split('-').reverse().join('.') : '—')
const month = (d: string) => d.slice(5, 7) + '/' + d.slice(0, 4)
const total = (rows: Row[]) =>
  money(rows.reduce((a, x) => a + x.rent + x.services - (x.bonus?.earned || 0), 0))
const shift = (ym: string, n: number) =>
  new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5) - 1 + n, 1)).toISOString().slice(0, 7)
const names: Record<string, string> = {
  approve: 'Schválit vybrané',
  cancel: 'Zrušit předpisy',
  reopen: 'Odschválit',
  recalculate: 'Přepočítat podle EL',
  edit: 'Upravit návrh',
  generate: 'Vytvořit plán',
  replace: 'Nahrazení z nového EL',
  activate: 'Aktivovat EL',
  detail: 'Detail předpisu',
}
function Icon({
  icon,
  title,
  click,
  disabled = false,
}: {
  icon: IconKey
  title: string
  click: () => void
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      className="common-actions__btn"
      title={title}
      aria-label={title}
      disabled={disabled}
      onClick={click}
    >
      <span aria-hidden="true">{getIcon(icon)}</span>
      <span className="common-actions__label">{title}</span>
    </button>
  )
}
export default function SheetPlan({
  id,
  readOnly,
  links,
  onActivated,
}: {
  id: string
  links?: BillLinks
  readOnly: boolean
  onActivated: () => void
}) {
  const ruleForm = React.useRef<HTMLFormElement>(null)
  const [rules, configure] = useState(false)
  const [enabled, enable] = useState(false)
  const [plan, set] = useState<Plan>()
  const [error, warn] = useState('')
  const [notice, info] = useState('')
  const [revision, load] = useState(0)
  const [query, search] = useState('')
  const [ids, pick] = useState<string[]>([])
  const [action, go] = useState('')
  const [focus, show] = useState('')
  const [busy, lock] = useState(false)
  const [range, choose] = useState('all')
  const [from, start] = useState('')
  const [to, end] = useState('')
  const [day, setDay] = useState('')
  const [status, filter] = useState('')
  useEffect(() => {
    let live = true
    set(undefined)
    warn('')
    go('')
    pick([])
    show('')
    supabase.rpc('sheet_plan', { p_sheet: id, p_op: 'read', p: {} }).then(({ data, error }) => {
      if (!live) return
      if (error) {
        warn(error.code === 'PGRST202' ? 'Platební plán čeká na migraci 125.' : error.message)
        return
      }
      const p = data as Plan
      set(p)
      start(p.start.slice(0, 7))
      end(p.end?.slice(0, 7) || shift(p.start.slice(0, 7), 11))
      choose(p.end ? 'all' : 'custom')
      setDay(String(p.day || 25))
    })
    return () => {
      live = false
    }
  }, [id, revision])
  if (!plan || plan.sheet !== id) return <p role="status">{error || 'Načítám plán…'}</p>
  const p = plan
  if (rules)
    return (
      <section className="detail-form">
        <div className="detail-form__section-title">
          Bonus za včasnou úhradu
          <span className="common-actions">
            {!readOnly && (
              <Icon
                icon="save"
                title="Uložit pravidla bonusu"
                disabled={busy}
                click={() => ruleForm.current?.requestSubmit()}
              />
            )}
            <Icon
              icon="close"
              title="Zavřít"
              click={() => {
                configure(false)
                warn('')
              }}
            />
          </span>
        </div>
        <form
          ref={ruleForm}
          onSubmit={async (e) => {
            e.preventDefault()
            e.stopPropagation()
            const f = new FormData(e.currentTarget)
            lock(true)
            const { error } = await supabase.rpc('bonus_settings', {
              target: id,
              mode: 'sheet',
              settings: {
                amount: enabled ? Number(f.get('amount')) : 0,
                day: enabled ? Number(f.get('day')) : 17,
                debt_free: f.has('debt'),
              },
            })
            lock(false)
            if (error) warn(error.message)
            else {
              configure(false)
              load((x) => x + 1)
            }
          }}
        >
          <div className="detail-form__grid detail-form__grid--narrow">
            <label>
              <input
                disabled={readOnly}
                type="checkbox"
                checked={enabled}
                onChange={(e) => enable(e.target.checked)}
              />{' '}
              Poskytovat bonus
            </label>
            {enabled && (
              <>
                <label className="detail-form__field">
                  Bonus v Kč
                  <input
                    className="detail-form__input"
                    type="number"
                    step="0.01"
                    min="0.01"
                    max={p.rent}
                    required
                    name="amount"
                    readOnly={readOnly}
                    defaultValue={p.rule?.amount || ''}
                  />
                </label>
                <label className="detail-form__field">
                  Den bonusu v předchozím měsíci
                  <input
                    className="detail-form__input"
                    type="number"
                    min="1"
                    max={p.day || 31}
                    name="day"
                    required
                    readOnly={readOnly}
                    defaultValue={p.rule?.day || 17}
                  />
                </label>
                <label>
                  <input
                    disabled={readOnly}
                    type="checkbox"
                    name="debt"
                    defaultChecked={p.rule?.debt_free ?? true}
                  />{' '}
                  Vyžadovat bezdlužnost k termínu bonusu
                </label>
              </>
            )}
          </div>
          <p>Platí pro návrhy a nově vytvořené měsíce tohoto EL. Schválené předpisy zůstávají beze změny.</p>
          {error && <p role="alert">{error}</p>}
        </form>
      </section>
    )
  const draft = p.status === 'draft'
  const low = p.start.slice(0, 7),
    high = p.end?.slice(0, 7)
  const current = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Prague' }).slice(0, 7)
  const anchor = current > low ? current : low
  const limit = (v: string) => (high && high < v ? high : v)
  const ranges: Record<string, string[]> = {
    all: [low, high || ''],
    year: [anchor, limit(shift(anchor, 11))],
    dec: [anchor, limit(anchor.slice(0, 4) + '-12')],
  }
  const cancelled: Row[] = p.events.flatMap((ev) =>
    ev.op === 'cancel' && ev.before
      ? [{ ...ev.before, paid: 0, sheet: p.sheet, valid: false, full: true, cancelled: ev.date }]
      : [],
  )
  const available = (status === 'cancelled' ? cancelled : p.rows).filter(
    (r) =>
      (!status || status === 'cancelled' || status === (r.confirmed ? 'approved' : 'draft')) &&
      [month(r.period), r.period, fmt(r.due), r.reason].join(' ').toLowerCase().includes(query.toLowerCase()),
  )
  const eligible = (x: Row) => x.valid && !x.delivery && !x.paid && p.status === 'active'
  const candidates = available.filter((x) => eligible(x) && x.confirmed === (status === 'approved'))
  const selected = available.filter((r) => eligible(r) && ids.includes(r.id))
  const draftsOnly = selected.length > 0 && selected.every((r) => !r.confirmed)
  const approvedOnly = selected.length > 0 && selected.every((r) => r.confirmed)
  const allChecked = candidates.length > 0 && candidates.every((r) => ids.includes(r.id))
  const row = available.find((x) => x.id === focus)
  const review =
    action === 'activate' ? p.rows : action === 'detail' || action === 'edit' ? (row ? [row] : []) : selected
  const changed = action === 'activate'
  const first =
    from && to && to >= from
      ? (+to.slice(0, 4) - +from.slice(0, 4)) * 12 + +to.slice(5) - +from.slice(5) + 1
      : 0
  const missing =
    first - p.rows.filter((r) => r.period.slice(0, 7) >= from && r.period.slice(0, 7) <= to).length
  const enter = (a: string) => {
    warn('')
    info('')
    go(a)
  }
  async function apply(data: FormData) {
    if (busy || readOnly) return
    lock(true)
    warn('')
    try {
      const { data: count, error } = await supabase.rpc(
        action === 'reopen' || action === 'cancel' ? 'revise_sheet_bills' : 'sheet_plan',
        {
          p_sheet: id,
          p_op: action,
          p: {
            ...Object.fromEntries(data),
            expected: p,
            ids: action === 'edit' ? [focus] : selected.map((x) => x.id),
            from,
            to,
            day: Number(day),
            reviewed: changed,
            partial: selected.length === 1 && !selected[0].full,
          },
        },
      )
      if (error) {
        warn(error.message)
        return
      }
      info(
        changed
          ? 'EL aktivován. Zkontrolujte plán před schválením.'
          : action === 'approve'
            ? 'Schváleno předpisů: ' + count
            : names[action] + ' · počet změn ' + count,
      )
      if (changed) onActivated()
      load((v) => v + 1)
    } catch {
      warn('Zkontrolujte připojení a obnovte plán.')
    } finally {
      lock(false)
    }
  }
  let gap = anchor
  for (const r of p.rows) {
    if (r.period.slice(0, 7) < gap) continue
    if (r.period.slice(0, 7) !== gap || !r.confirmed || !r.valid) break
    gap = shift(gap, 1)
  }
  const days = Math.ceil((Date.parse(gap + '-01T00:00:00') - Date.now()) / 86400000)
  const cells = (r: Row) => linkCells({ ...links, cislo_smlouvy: p.contract, ...r })
  const approvals = new Map(
    [...p.events]
      .reverse()
      .filter((ev) => ev.op === 'approve')
      .map((ev) => [ev.after?.id, ev.date]),
  )
  const approved = (r: Row) => approvalTime(r, approvals.get(r.id))
  const back = <Icon title="Zpět" icon="chevron-left" click={() => enter('')} disabled={busy} />
  const tools = (
    <div className="common-actions">
      {!draft && !readOnly && <Icon icon="add" title="Vytvořit plán" click={() => enter('generate')} />}
      <Icon icon="eye" title="Zobrazit předpis" disabled={!row} click={() => enter('detail')} />
      {!readOnly && !draft && (
        <>
          {row?.confirmed && row.paid > 0 && row.valid && !row.cancelled && p.status === 'active' ? (
            <Icon icon="payments" title="Upravit úhrady předpisu" click={() => enter('receipts')} />
          ) : (
            <Icon
              icon="edit"
              title="Upravit návrh"
              disabled={!row || row.confirmed || !eligible(row)}
              click={() => enter('edit')}
            />
          )}
          <Icon icon="check" title="Schválit vybrané" disabled={!draftsOnly} click={() => enter('approve')} />
          <Icon
            icon="sync"
            title="Přepočítat návrhy"
            disabled={!draftsOnly}
            click={() => enter('recalculate')}
          />
          <Icon icon="undo" title="Odschválit" disabled={!approvedOnly} click={() => enter('reopen')} />
          <Icon
            icon="close"
            title="Zrušit předpisy"
            disabled={!selected.length}
            click={() => enter('cancel')}
          />
        </>
      )}
      {!readOnly && draft && (
        <Icon icon="check" title="Zkontrolovat aktivaci" click={() => enter('activate')} />
      )}

      <Icon icon="refresh" title="Obnovit" click={() => load((v) => v + 1)} />
    </div>
  )
  const submit = (
    <div className="common-actions">
      <button
        className="common-actions__btn"
        type="submit"
        title={names[action]}
        aria-label={names[action]}
        disabled={busy || (action === 'generate' && !missing)}
      >
        {getIcon('check')}
        <span className="common-actions__label">{names[action]}</span>
      </button>
    </div>
  )
  const reviewColumns = [
    'Období',
    'Splatnost',
    'Nájemné',
    'Služby',
    'Celkem',
    ...(changed ? ['Nově', 'Rozdíl po úhradách'] : []),
    'Uhrazeno',
    'Stav',
    ...(review.some((r) => r.reason) ? ['Důvod'] : []),
    ...(action === 'detail'
      ? ['Schváleno', 'Smlouva', 'EL', 'Nájemník', 'Jednotka', 'Nemovitost', 'Pronajímatel']
      : []),
  ]
  const statusBadge = (r: Row) => (
    <span className={r.confirmed && r.valid ? 'approved' : 'proposal'}>
      {r.cancelled
        ? 'Zrušeno'
        : !r.valid
          ? 'Zkontrolovat EL'
          : r.confirmed
            ? 'Schváleno'
            : !r.full
              ? 'Neúplný měsíc'
              : 'Návrh'}
    </span>
  )
  if (
    (action === 'detail' || action === 'receipts') &&
    row?.confirmed &&
    row.valid &&
    row.paid > 0 &&
    !readOnly &&
    !row.cancelled &&
    p.status === 'active'
  ) {
    return (
      <RentTile
        key={row.id}
        planBill={{
          id: row.id,
          sheet: p.sheet,
          receipts: action === 'receipts',
          close: () => load((v) => v + 1),
        }}
      />
    )
  }
  return (
    <section className="sheet-plan">
      {action && (
        <header>
          <b>{names[action]}</b>
          <div className="common-actions">{back}</div>
        </header>
      )}
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
      {action === 'detail' && row ? (
        <BillForm
          bill={row}
          links={cells(row)}
          approved={approved(row)}
          readOnly={readOnly || draft || !!row.cancelled || p.status !== 'active'}
          onAction={(op) => {
            pick([row.id])
            enter(op)
          }}
        />
      ) : action ? (
        <form
          className="detail-form"
          onSubmit={(e) => {
            e.preventDefault()
            void apply(new FormData(e.currentTarget))
          }}
        >
          {action === 'generate' ? (
            <>
              <div className="detail-form__grid detail-form__grid--narrow">
                <label>
                  Rozsah
                  <select
                    className="detail-form__input"
                    value={range}
                    onChange={(e) => {
                      const key = e.target.value
                      choose(key)
                      if (key !== 'custom') {
                        start(ranges[key][0])
                        end(ranges[key][1])
                      }
                    }}
                  >
                    <option value="all" disabled={!high}>
                      Celá platnost EL
                    </option>
                    <option value="year" disabled={!!high && high < anchor}>
                      12 měsíců od aktuálního nebo prvního měsíce
                    </option>
                    <option value="dec" disabled={!!high && high < anchor}>
                      Do konce roku
                    </option>
                    <option value="custom">Vlastní období</option>
                  </select>
                </label>
                <label>
                  Od
                  <input
                    className="detail-form__input"
                    type="month"
                    min={low}
                    max={high}
                    value={from}
                    required
                    readOnly={range !== 'custom'}
                    onChange={(e) => start(e.target.value)}
                  />
                </label>
                <label>
                  Do
                  <input
                    className="detail-form__input"
                    type="month"
                    min={from}
                    max={high}
                    value={to}
                    required
                    readOnly={range !== 'custom'}
                    onChange={(e) => end(e.target.value)}
                  />
                </label>
                <label>
                  Den splatnosti v předchozím měsíci
                  <input
                    className="detail-form__input"
                    type="number"
                    value={day}
                    min={1}
                    max={31}
                    required
                    onChange={(e) => setDay(e.target.value)}
                  />
                </label>
              </div>
              <p>
                Nájemné {money(p.rent)} · služby {money(p.services)} · měsíců {first} · nových návrhů{' '}
                {missing} za {money(missing * (p.rent + p.services))}
              </p>
              <p>Existující předpisy zůstanou beze změny. U neúplných měsíců ověřte částku jednotlivě.</p>
            </>
          ) : (
            <>
              {changed && (
                <p>
                  Nový EL nahradí částky níže. Schválení i úhrady zůstanou zachované. Kladný rozdíl je
                  doplatek, záporný přeplatek.
                </p>
              )}
              {changed && (
                <label>
                  <input type="checkbox" name="generate" defaultChecked={!!p.day} /> Doplnit chybějící návrhy{' '}
                  {high ? 'do konce platnosti' : 'na prvních 12 měsíců'}
                </label>
              )}
              {changed && !p.day && (
                <label>
                  Den splatnosti v předchozím měsíci pro nové návrhy
                  <input
                    type="number"
                    min={1}
                    max={31}
                    value={day}
                    onChange={(e) => setDay(e.target.value)}
                  />
                </label>
              )}
              {(action === 'reopen' || action === 'cancel') && (
                <label className="detail-form__field">
                  Důvod změny
                  <input className="detail-form__input" name="reason" required maxLength={500} />
                </label>
              )}
              {action === 'reopen' && (
                <p>Vybrané předpisy se vrátí mezi návrhy. Před evidencí úhrady je znovu schvalte.</p>
              )}
              {action === 'cancel' && (
                <p>Vybrané předpisy budou odstraněny z plánu. Důvod i původní hodnoty zůstanou v historii.</p>
              )}
              {action === 'approve' && <p>Schválením umožníte evidenci úhrad. Teď se nikomu nic neodešle.</p>}
              {action === 'recalculate' && (
                <p>Nájemné a služby se převezmou z EL, splatnost ze smlouvy. Ruční úpravy se nepřepíšou.</p>
              )}
              {action !== 'edit' && !!review.length && (
                <ListView
                  filterValue=""
                  onFilterChange={() => {}}
                  toolbarLeftSlot={
                    <strong>
                      {action === 'approve' ? 'Ke schválení' : changed ? 'Původní předpisy' : 'Předpisy'} (
                      {review.length}) · {total(review)}
                    </strong>
                  }
                  toolbarRightSlot={action === 'approve' ? submit : null}
                  tableWrapperMaxHeight="45vh"
                  columns={reviewColumns.map((key) => ({
                    key,
                    label: key,
                    width:
                      (
                        {
                          Období: 88,
                          Splatnost: 114,
                          Nájemné: 126,
                          Služby: 116,
                          Celkem: 126,
                          Uhrazeno: 116,
                          Stav: review.some((r) => !r.full || !r.valid) ? 176 : 114,
                          Nově: 126,
                          EL: 72,
                          Důvod: 260,
                        } as Record<string, number>
                      )[key] || 220,
                    align: ['Nájemné', 'Služby', 'Celkem', 'Nově', 'Rozdíl po úhradách', 'Uhrazeno'].includes(
                      key,
                    )
                      ? 'right'
                      : 'left',
                  }))}
                  rows={review.map((r) => ({
                    id: r.id,
                    raw: r,
                    data: {
                      ...cells(r),
                      'Možný bonus': r.bonus ? money(r.bonus.amount) : '—',
                      'Termín bonusu': r.bonus ? fmt(r.bonus.deadline) : '—',
                      Přiznáno: r.bonus ? money(r.bonus.earned) : '—',
                      Období: month(r.period),
                      Splatnost: fmt(r.due),
                      Nájemné: money(r.rent),
                      Služby: money(r.services),
                      Celkem: <b>{money(r.rent + r.services - (r.bonus?.earned || 0))}</b>,
                      Uhrazeno: money(r.paid),
                      Stav: statusBadge(r),
                      Schváleno: approved(r),
                      Důvod: r.reason ? <span title={r.reason}>{r.reason}</span> : '—',
                      Nově: money(p.rent + p.services),
                      'Rozdíl po úhradách': money(p.rent + p.services - r.paid),
                    },
                  }))}
                />
              )}
              {action === 'edit' && row && (
                <div className="detail-form__grid detail-form__grid--narrow">
                  <label>
                    Období
                    <input className="detail-form__input" readOnly value={month(row.period)} />
                  </label>
                  <label>
                    Splatnost
                    <input
                      className="detail-form__input"
                      required
                      type="date"
                      name="due"
                      defaultValue={row.due || ''}
                    />
                  </label>
                  <label>
                    Nájemné
                    <input
                      className="detail-form__input"
                      type="number"
                      required
                      min={0}
                      step=".01"
                      name="rent"
                      defaultValue={row.rent}
                    />
                  </label>
                  <label>
                    Služby
                    <input
                      className="detail-form__input"
                      type="number"
                      required
                      min={0}
                      step=".01"
                      name="services"
                      defaultValue={row.services}
                    />
                  </label>
                  <label>
                    Důvod
                    <input className="detail-form__input" name="reason" maxLength={500} required />
                  </label>
                </div>
              )}
            </>
          )}
          {action !== 'detail' && action !== 'approve' && submit}
        </form>
      ) : (
        <>
          <PaymentList
            scope="060.plan"
            amounts={status === 'cancelled' ? [] : available}
            checked={selected}
            sums={{
              Nájemné: 'rent',
              Služby: 'services',
              Celkem: 'total',
              Uhrazeno: 'paid',
              Zbývá: 'balance',
            }}
            toolbarRightSlot={
              <>
                <Icon
                  icon="discount"
                  title="Bonus za včasnou úhradu"
                  click={() => {
                    enable(!!p.rule?.amount)
                    configure(true)
                  }}
                />
                {draft && <span title="Koncept EL. Před aktivací uložte úpravy EL.">⚠️</span>}
                {p.status === 'active' && (!high || gap <= high) && days <= 60 && (
                  <span
                    role="img"
                    tabIndex={0}
                    aria-label={'Chybí schválený předpis ' + gap}
                    title={'První měsíc bez schváleného předpisu ' + gap.slice(5) + '/' + gap.slice(0, 4)}
                  >
                    ⚠️
                  </span>
                )}
                <select
                  aria-label="Stav plánu"
                  value={status}
                  onChange={(e) => {
                    filter(e.target.value)
                    show('')
                    pick([])
                  }}
                >
                  <option value="">Všechny</option>
                  <option value="draft">Návrhy</option>
                  <option value="approved">Schválené</option>
                  {!!cancelled.length && <option value="cancelled">Zrušené</option>}
                </select>
                {tools}
              </>
            }
            columns={[
              ...(!draft && !readOnly && available.some(eligible)
                ? [
                    {
                      key: 'select',
                      width: 46,
                      label: 'Výběr',
                      headerContent: (
                        <input
                          type="checkbox"
                          disabled={!candidates.length}
                          title={
                            status === 'approved'
                              ? 'Vybrat schválené bez úhrady'
                              : 'Vybrat všechny viditelné návrhy'
                          }
                          aria-label={
                            status === 'approved'
                              ? 'Všechny schválené bez úhrady'
                              : 'Všechny viditelné návrhy'
                          }
                          ref={(node) => {
                            if (node)
                              node.indeterminate = !allChecked && candidates.some((r) => ids.includes(r.id))
                          }}
                          checked={allChecked}
                          onChange={(e) => pick(e.target.checked ? candidates.map((r) => r.id) : [])}
                        />
                      ),
                    },
                  ]
                : []),
              ...[
                'Období',
                'Splatnost',
                'Celkem',
                'Uhrazeno',
                'Zbývá',
                'Stav úhrady',
                'Možný bonus',
                'Termín bonusu',
                'Přiznáno',
                'Stav',
                ...(status === 'cancelled' ? ['Zrušeno dne', 'Důvod zrušení'] : []),
                'Schváleno',
                'Smlouva',
                'EL',
                'Nájemník',
                'Jednotka',
                'Nemovitost',
                'Pronajímatel',
                'Nájemné',
                'Služby',
              ].map((key) => ({
                key,
                label: key,
                width:
                  (
                    {
                      Období: 88,
                      Splatnost: 110,
                      Celkem: 124,
                      Uhrazeno: 124,
                      Stav: 142,
                      Schváleno: 192,
                      Smlouva: 228,
                      EL: 72,
                    } as Record<string, number>
                  )[key] || 200,
              })),
            ]}
            rows={available.map((r) => ({
              id: r.id,
              raw: r,
              data: {
                ...cells(r),
                'Možný bonus': r.bonus ? money(r.bonus.amount) : '—',
                'Termín bonusu': r.bonus ? fmt(r.bonus.deadline) : '—',
                Přiznáno: r.bonus ? money(r.bonus.earned) : '—',
                Schváleno: approved(r),
                'Zrušeno dne': r.cancelled
                  ? new Date(r.cancelled).toLocaleString('cs-CZ', { timeZone: 'Europe/Prague' })
                  : '—',
                'Důvod zrušení': r.change_reason || '—',
                select: eligible(r) ? (
                  <input
                    type="checkbox"
                    aria-label={'Vybrat ' + month(r.period)}
                    checked={ids.includes(r.id)}
                    onChange={(e) => pick(e.target.checked ? [...ids, r.id] : ids.filter((x) => x !== r.id))}
                  />
                ) : null,
                Období: (
                  <button
                    type="button"
                    className="plan-period"
                    title="Detail předpisu"
                    onClick={() => {
                      show(r.id)
                      enter('detail')
                    }}
                  >
                    {month(r.period)}
                  </button>
                ),
                Splatnost: fmt(r.due),
                Celkem: money(r.rent + r.services - (r.bonus?.earned || 0)),
                Uhrazeno: money(r.paid),
                Nájemné: money(r.rent),
                Služby: money(r.services),
                Zbývá: r.cancelled ? '—' : money(r.rent + r.services - (r.bonus?.earned || 0) - r.paid),
                'Stav úhrady':
                  !r.confirmed || !r.valid || r.cancelled
                    ? '—'
                    : r.paid > r.rent + r.services - (r.bonus?.earned || 0)
                      ? 'Přeplatek'
                      : r.paid === r.rent + r.services - (r.bonus?.earned || 0)
                        ? 'Uhrazeno'
                        : r.paid
                          ? 'Částečně'
                          : 'Neuhrazeno',
                Stav: statusBadge(r),
              },
            }))}
            filterValue={query}
            onFilterChange={(v) => {
              search(v)
              pick([])
              show('')
            }}
            filterPlaceholder="Hledat období nebo důvod"
            selectedId={focus}
            onRowClick={(r) => show(String(r.id))}
            onRowDoubleClick={(r) => {
              show(String(r.id))
              enter('detail')
            }}
            tableWrapperMaxHeight="43vh"
            emptyText="Žádné předpisy ve výběru."
          />
        </>
      )}
    </section>
  )
}
