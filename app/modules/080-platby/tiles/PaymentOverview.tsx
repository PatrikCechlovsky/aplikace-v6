'use client'
import { approvalTime, linkCells } from '@/app/lib/billLinks'
import React, { useEffect, useState } from 'react'
import { supabase } from '@/app/lib/supabaseClient'
import { listLandlordCostGroups } from '@/app/lib/services/landlordCostPayments'
import BillForm from '../../060-smlouva/components/BillForm'
import RelationSummary from '@/app/UI/RelationSummary'
import ListView from '@/app/UI/ListView'
import type { Board } from './RentTile'
import './rent.css'

type Scope = import('@/app/UI/CommonActions').ListTools & { active?:boolean;onCount?:(n:number)=>void; finance?: boolean; units?: string[]; propertyId?: string; ownerId?: string; unitId?: string }
type Entry = {
  bill?: Board['bills'][number]
  id: string
  month: string
  place: string
  party: string
  due: string
  total: number
  paid: number
  currency: string
  direction: string
  state: string
  source: string
}
const amount = (n: number, currency: string) =>
  n.toLocaleString('cs-CZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ' + currency
const date = (v: string) => (v ? v.split('-').reverse().join('.') : '—')
const status = (draft: boolean, paid: number, total: number, due: string) => {
  if (draft) return 'Návrh'
  if (paid >= total) return paid > total ? 'Přeplatek' : 'Uhrazeno'
  if (due && due < new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Prague' }))
    return 'Po splatnosti'
  return paid ? 'Částečně' : 'Neuhrazeno'
}
export function FinanceOverview() {
  return <PaymentOverview finance />
}
export default function PaymentOverview(props: Scope) {
  const overview = <OverviewContent {...props} />
  if (props.finance || props.unitId || props.propertyId || props.ownerId || props.active === false) return overview
  return <div className="tile-layout">
    <div className="tile-layout__header"><h1 className="tile-layout__title">Všechny platby</h1></div>
    <div className="tile-layout__content" style={{ overflow: 'auto' }}>{overview}</div>
  </div>
}
function OverviewContent({ ListActions, onCloseList, active=true,onCount,finance, units, propertyId, ownerId, unitId }: Scope) {
  const related=!!(unitId||propertyId||ownerId)
  const [future,showFuture]=useState(false)
  const [retry,refresh]=useState(0)
  const [partial,report]=useState('')
  const [rows, set] = useState<Entry[]>()
  const [error, warn] = useState(false)
  const [query, search] = useState('')
  const [visibleIds,limit]=useState<string[]|null>(null)
  const [selected, select] = useState('')
  const [focus, show] = useState('')
  const [currency, denom] = useState('CZK')
  const [year, pick] = useState(String(new Date().getFullYear()))
  useEffect(() => {
    let alive = true,
      seq = 0
    async function load() {
      const request = ++seq
      set(undefined)
      warn(false)
      try {
        const [rentResult,costResult,annualResult] = await Promise.allSettled([
          supabase.rpc('rent_board', { p_unit: unitId ?? null }),
          listLandlordCostGroups({ landlordId: ownerId, unitId }),
          supabase.rpc('annual_status'),
        ])
        if (!alive || seq !== request) return
        const rent=rentResult.status==='fulfilled'?rentResult.value:null
        const annual=annualResult.status==='fulfilled'?annualResult.value:null
        const costs=costResult.status==='fulfilled'?costResult.value:[]
        const missing=[!rent?.data||rent.error?'předpisy':'',costResult.status==='rejected'?'výdaje':'',!annual||annual.error?'vyúčtování':''].filter(Boolean)
        if(missing.length&&(finance||missing.length===3))throw new Error('incomplete')
        report(missing.join(', '))
        const board = (rent?.data || {bills:[]}) as Board
        const incoming = board.bills
          .filter(
            (b) =>
              !b.archived && (!unitId||b.unit_id===unitId) &&
              (!ownerId || b.owner_id === ownerId) &&
              (!units || (b.property_id ? b.property_id === propertyId : units.includes(b.unit_id))),
          )
          .map((b) => ({
            id: 'r' + b.id,
            bill: b,
            month: b.period.slice(0, 7),
            place: b.unit_name,
            party: b.tenant_name,
            due: b.due,
            total: b.rent + b.services - (b.bonus?.earned || 0),
            paid: b.paid,
            currency: 'CZK',
            direction: 'Příjem',
            state: b.valid
              ? status(!b.confirmed, b.paid, b.rent + b.services - (b.bonus?.earned || 0), b.due)
              : 'Zkontrolovat EL',
            source: b.cislo_smlouvy,
          }))
        const outgoing = costs
          .filter(
            (c) =>
              c.status !== 'zruseno' && (!unitId||c.unit_id===unitId) && (!ownerId||c.landlord_id===ownerId) &&
              (!propertyId || c.property_id === propertyId || (!!c.unit_id && units?.includes(c.unit_id))),
          )
          .map((c) => ({
            id: 'c' + c.id,
            month: c.period_year
              ? String(c.period_year) + (c.period_month ? '-' + String(c.period_month).padStart(2, '0') : '')
              : '',
            place: c.unit?.display_name || c.property?.display_name || '—',
            party: c.payee_name || c.name,
            due: c.due_date || '',
            total: Number(c.planned_total),
            paid: Number(c.paid_total),
            currency: c.currency,
            direction: 'Výdaj',
            state: status(
              c.status === 'draft',
              Number(c.paid_total),
              Number(c.planned_total),
              c.due_date || '',
            ),
            source: c.name,
          }))
        const settlements:Entry[]=((Array.isArray(annual?.data)?annual.data:[]) as import('./AnnualTile').Decision[]).flatMap(d=>{
          const linked=incoming.find(x=>x.bill.id===d.bill)
          if(!linked||!d.created||!d.due)return []
          const total=Math.abs(d.difference),paid=d.paid?total:0
          return [{id:'annual-'+d.bill,month:(d.due||"").slice(0,7),place:linked.place,party:linked.party,
            due:d.due,total,paid,currency:'CZK',direction:d.difference>0?'Výdaj':'Příjem',
            state:status(false,paid,total,d.due),source:'Vyúčtování služeb '+d.year}]
        })
        set([...incoming, ...outgoing,...settlements].sort((a, b) => b.month.localeCompare(a.month)))
      } catch {
        if (alive && seq === request) warn(true)
      }
    }
    void load()
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') {
        ++seq
        set([])
      } else if (event === 'SIGNED_IN') void load()
    })
    return () => {
      alive = false
      data.subscription.unsubscribe()
    }
  }, [ownerId, unitId, propertyId, units,related,finance,retry])
  useEffect(()=>{if(rows)onCount?.(rows.length)},[rows,onCount])
  if(!active)return null
  if (error) return <p role="alert">Přehled plateb se nepodařilo načíst. <button type="button" onClick={()=>refresh(n=>n+1)}>Obnovit</button></p>
  if (!rows) return <p>Načítám přehled…</p>
  const shown = rows.filter(
    (r) =>
      (!related || future || !r.due || r.paid>0 || r.due<=new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Prague'})) &&
      [r.source, r.party, r.place, ...(r.bill ? Object.values(linkCells(r.bill)) : [])]
        .join(' ')
        .toLowerCase()
        .includes(query.toLowerCase()),
  )
  if (finance) {
    const valid = rows.filter(
      (r) =>
        r.month.startsWith(year + '-') &&
        r.currency === currency &&
        !['Návrh', 'Zkontrolovat EL'].includes(r.state),
    )
    const monthly = Array.from({ length: 12 }, (_, i) => {
      const period = year + '-' + String(i + 1).padStart(2, '0')
      const sum = (dir: string, key: 'total' | 'paid') =>
        valid.filter((r) => r.month === period && r.direction === dir).reduce((a, r) => a + r[key], 0)
      return {
        period,
        income: sum('Příjem', 'total'),
        received: sum('Příjem', 'paid'),
        cost: sum('Výdaj', 'total'),
        sent: sum('Výdaj', 'paid'),
      }
    })
    const peak = Math.max(1, ...monthly.flatMap((r) => [r.received, r.sent]))
    return (
      <section className="hb-rent">
        <div className="hb-tools">
          <input aria-label="Rok" type="number" value={year} onChange={(e) => pick(e.target.value)} />
          <select aria-label="Měna" value={currency} onChange={(e) => denom(e.target.value)}>
            {Array.from(new Set(['CZK', ...rows.map((r) => r.currency)])).map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </div>
        <p>
          Podle měsíce předpisu. Zahrnuty jsou platné schválené předpisy a náklady s určeným měsícem, bez
          archivu. Datum úhrady může spadat do jiného měsíce.
        </p>
        <div className="hb-scroll">
          <table>
            <thead>
              <tr>
                {[
                  'Období',
                  'Plán příjmů',
                  'Přijato',
                  'Plán výdajů',
                  'Zaplaceno',
                  'Rozdíl úhrad',
                  'Přijato / zaplaceno',
                ].map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {monthly.map((r) => (
                <tr key={r.period}>
                  <td>{r.period}</td>
                  {[r.income, r.received, r.cost, r.sent, r.received - r.sent].map((n, i) => (
                    <td key={i}>{amount(n, currency)}</td>
                  ))}
                  <td>
                    {[r.received, r.sent].map((n, i) => (
                      <div
                        key={i}
                        style={{
                          width: (110 * n) / peak,
                          height: 6,
                          margin: 2,
                          background: i ? '#b45309' : '#047857',
                        }}
                      />
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    )
  }
  const visible=visibleIds?shown.filter(r=>visibleIds.includes(r.id)):shown
  const chosen = visible.find(r => r.id === selected)
  const detail = visible.find((r) => r.id === focus) ?? (related?visible[0]:undefined)
  if (detail && !related)
    return (
      <section className="hb-rent">
        <button type="button" title="Zpět" aria-label="Zpět" onClick={() => show('')}>
          ←
        </button>
        <h3>{detail.source}</h3>
        {detail.bill && (
          <p>
            {linkCells(detail.bill).EL} · {detail.bill.property_name} · {detail.bill.owner_name} · Schváleno{' '}
            {approvalTime(detail.bill)}
          </p>
        )}
        <p>
          {detail.place} · {detail.party} · {detail.month}
        </p>
        <p>
          {detail.direction} · {detail.state} · splatnost {date(detail.due)}
        </p>
        <p>
          Celkem {amount(detail.total, detail.currency)} · uhrazeno {amount(detail.paid, detail.currency)} ·
          rozdíl {amount(detail.total - detail.paid, detail.currency)}
        </p>
      </section>
    )
  return (
    <section className={related?"hb-rent hb-tenant-list":"hb-rent hb-full-list"}>
      {partial&&<p role="alert">Neúplný přehled. Nelze načíst {partial}. <button type="button" onClick={()=>refresh(n=>n+1)}>Obnovit</button></p>}
      {ListActions && !related && <ListActions actions={{
        view: chosen ? () => show(chosen.id) : undefined,
        close: onCloseList,
      }}/>}
      <ListView onReturn={related ? undefined : () => refresh(n => n + 1)} settingsKey="PaymentOverview.lines"  onVisibleRows={limit}
        selectedId={related ? detail?.id : chosen?.id} onRowClick={r => (related ? show : select)(String(r.id))}
        tableWrapperMaxHeight={related?'calc(var(--table-row-h,40px)*5 + 44px)':undefined}
        filterValue={query}
        onFilterChange={search}
        filterPlaceholder="Místo, osoba, smlouva nebo služba"
        toolbarRightSlot={<>
          {related&&<label><input type="checkbox" checked={future} onChange={event=>showFuture(event.target.checked)}/> Zobrazit budoucí</label>}
</>
        }
        columns={[
          'Období',
          'Směr',
          ...(!unitId ? ['Místo'] : []),
          'Protistrana',
          'Splatnost',
          'Celkem',
          'Uhrazeno',
          'Stav',
          'Schváleno',
          'Smlouva',
          'EL',
          ...(!propertyId && !unitId ? ['Nemovitost'] : []),
          ...(!ownerId ? ['Pronajímatel'] : []),
        ].map((key) => ({
          key,
          label: key,
          width: key === 'Smlouva' ? 230 : key === 'Schváleno' ? 195 : key === 'EL' ? 72 : 150,
        }))}
        rows={shown.map((r) => ({
          id: r.id,
          raw: r,
          data: {
            ...linkCells(r.bill || {}),
            Schváleno: r.bill ? approvalTime(r.bill) : '—',
            Období: (
              <button type="button" className="hb-open" onClick={() => show(r.id)}>
                {r.month || 'Detail'}
              </button>
            ),
            Směr: r.direction,
            Místo: r.place,
            Protistrana: r.party,
            Splatnost: date(r.due),
            Celkem: amount(r.total, r.currency),
            Uhrazeno: amount(r.paid, r.currency),
            Stav: r.state,
          },
        }))}
        onRowDoubleClick={(r) => show(String(r.id))}
        emptyText="Žádné platby ve výběru."
      />
      {related&&detail&&<div className="hb-inline-detail">
        {detail.bill?<BillForm key={detail.id} bill={{...detail.bill,sheet:detail.bill.sheet_id,reason:detail.bill.reason??null}}
          approved={approvalTime(detail.bill)} links={linkCells(detail.bill)} readOnly onAction={()=>{}}/>:
          <RelationSummary title={detail.source} fields={{Období:detail.month,Protistrana:detail.party,Směr:detail.direction,Stav:detail.state,
          Splatnost:date(detail.due),Celkem:amount(detail.total,detail.currency),Uhrazeno:amount(detail.paid,detail.currency),Rozdíl:amount(detail.total-detail.paid,detail.currency)}}/>}
      </div>}
    </section>
  )
}
