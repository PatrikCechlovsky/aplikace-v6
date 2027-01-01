// FILE: app/modules/080-platby/tiles/LandlordCostsTile.tsx
// PURPOSE: Přehled nákladových skupin a plateb pronajímatele (MVP)
// NOTES: Přehled a sloučení konceptů před úhradou

'use client'

import { supabase } from '@/app/lib/supabaseClient'
import PaymentQR from '@/app/UI/PaymentQR'
import React, { useEffect, useMemo, useState } from 'react'
import ListView, { type ListViewRow, type ListViewSortState } from '@/app/UI/ListView'
import type { CommonActionId, ViewMode } from '@/app/UI/CommonActions'
import {
  compatibleDrafts,
  mergeServiceDrafts,
  listLandlordCostGroups,
  listLandlordCostGroupItems,
  listLandlordCostPayments,
  type LandlordCostGroupRow,
  type LandlordCostGroupItemRow,
  type LandlordCostPaymentRow,
} from '@/app/lib/services/landlordCostPayments'
import { formatDate } from '@/app/lib/formatters/formatDateTime'
import '@/app/styles/components/TileLayout.css'

type Props = import('@/app/UI/CommonActions').ListTools & {
  onRegisterCommonActions?: (actions: CommonActionId[]) => void
  onRegisterCommonActionsState?: (state: { viewMode: ViewMode; hasSelection: boolean; isDirty: boolean }) => void
}

type UiGroup = {
  id: string
  name: string
  scope: string
  status: string
  period: string
  dueDate: string
  plannedTotal: number
  paidTotal: number
  difference: number
  raw: LandlordCostGroupRow
}

const GROUP_COLUMNS = [
  { key: 'name', label: 'Skupina', width: 220, sortable: true },
  { key: 'scope', label: 'Objekt', width: 220, sortable: true },
  { key: 'status', label: 'Stav', width: 140, sortable: true },
  { key: 'period', label: 'Období', width: 120, sortable: true },
  { key: 'dueDate', label: 'Splatnost', width: 120, sortable: true },
  { key: 'plannedTotal', label: 'Plán', width: 130, sortable: true, align: 'right' as const },
  { key: 'paidTotal', label: 'Zaplaceno', width: 130, sortable: true, align: 'right' as const },
  { key: 'difference', label: 'Rozdíl', width: 130, sortable: true, align: 'right' as const },
]

function formatMoney(value: number): string {
  return `${Number(value || 0).toLocaleString('cs-CZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Kč`
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
}

function mapGroupToUi(row: LandlordCostGroupRow): UiGroup {
  const kind = row.property_id ? 'Nemovitost' : row.unit_id ? 'Jednotka' : '—'
  const objectName = row.property?.display_name || row.unit?.display_name
  const scope = objectName ? kind + ' · ' + objectName : kind
  const statusMap: Record<string, string> = {
    draft: 'Koncept',
    k_uhrade: 'K úhradě',
    castecne_uhrazeno: 'Částečně uhrazeno',
    uhrazeno: 'Uhrazeno',
    po_splatnosti: 'Po splatnosti',
    zruseno: 'Zrušeno',
  }
  const period = row.period_year
    ? `${row.period_month ? String(row.period_month).padStart(2, '0') + '/' : ''}${row.period_year}`
    : '—'

  const planned = Number(row.planned_total ?? 0)
  const paid = Number(row.paid_total ?? 0)

  return {
    id: row.id,
    name: row.name,
    scope,
    status: statusMap[row.status] ?? row.status,
    period,
    dueDate: row.due_date ? formatDate(row.due_date) : '—',
    plannedTotal: planned,
    paidTotal: paid,
    difference: planned - paid,
    raw: row,
  }
}

function getSortValue(row: UiGroup, key: string): string | number {
  switch (key) {
    case 'name':
      return normalizeText(row.name)
    case 'scope':
      return normalizeText(row.scope)
    case 'status':
      return normalizeText(row.status)
    case 'period':
      return normalizeText(row.period)
    case 'dueDate':
      return normalizeText(row.dueDate)
    case 'plannedTotal':
      return row.plannedTotal
    case 'paidTotal':
      return row.paidTotal
    case 'difference':
      return row.difference
    default:
      return ''
  }
}

export default function LandlordCostsTile({ ListActions, onCloseList, onRegisterCommonActions, onRegisterCommonActionsState }: Props) {
  const [groups, setGroups] = useState<UiGroup[]>([])
  const [items, setItems] = useState<LandlordCostGroupItemRow[]>([])
  const [loadedId,loaded]=useState('')
  const [payments, setPayments] = useState<LandlordCostPaymentRow[]>([])
  const [visibleIds,limit]=useState<string[]|null>(null)
  const [annual,showAnnual]=useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [mergeIds, setMergeIds] = useState<string[]>([])
  const [merging, setMerging] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const [search, setSearch] = useState('')
  const [showArchived, setShowArchived] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sort, setSort] = useState<ListViewSortState>({ key: 'period', dir: 'desc' })

  useEffect(() => {
    if (ListActions) return
    onRegisterCommonActions?.([])
    onRegisterCommonActionsState?.({ viewMode: 'list', hasSelection: !!selectedId, isDirty: false })
  }, [ListActions, onRegisterCommonActions, onRegisterCommonActionsState, selectedId])

  useEffect(() => {
    let mounted = true
    async function load() {
      setLoading(true)
      setError(null)
      try {
        const rows = await listLandlordCostGroups({ includeArchived: showArchived })
        if (!mounted) return
        setGroups(rows.map(mapGroupToUi))
      } catch (e: any) {
        if (!mounted) return
        setError(e?.message ?? 'Nepodařilo se načíst nákladové skupiny')
      } finally {
        if (mounted) setLoading(false)
      }
    }

    void load()
    return () => {
      mounted = false
    }
  }, [showArchived, refresh])

  useEffect(() => {
    let mounted = true
    async function loadDetail() {
      loaded('')
      if (!selectedId) {
        setItems([])
        setPayments([])
        return
      }

      try {
        const [itemRows, paymentRows] = await Promise.all([
          listLandlordCostGroupItems(selectedId, showArchived),
          listLandlordCostPayments(selectedId, showArchived),
        ])
        if (!mounted) return
        setItems(itemRows)
        loaded(selectedId)
        setPayments(paymentRows)
      } catch {
        if (!mounted) return
        setItems([])
        setPayments([])
      }
    }

    void loadDetail()
    return () => {
      mounted = false
    }
  }, [selectedId, showArchived, refresh])

  const filtered = useMemo(() => {
    const q = normalizeText(search.trim())
    if (!q) return groups
    return groups.filter((g) => normalizeText([g.name, g.scope, g.raw.payee_name, g.status, g.period].join(' ')).includes(q))
  }, [groups, search])

  const sorted = useMemo(() => {
    if (!sort) return filtered
    const { key, dir } = sort
    return [...filtered].sort((a, b) => {
      const va = getSortValue(a, key)
      const vb = getSortValue(b, key)
      if (va < vb) return dir === 'asc' ? -1 : 1
      if (va > vb) return dir === 'asc' ? 1 : -1
      return 0
    })
  }, [filtered, sort])

  const rows = useMemo<ListViewRow<UiGroup>[]>(() => sorted.map((g) => ({
    id: g.id,
    data: {
      name: g.name,
      scope: g.scope,
      status: g.status,
      period: g.period,
      dueDate: g.dueDate,
      plannedTotal: formatMoney(g.plannedTotal),
      paidTotal: formatMoney(g.paidTotal),
      difference: formatMoney(g.difference),
    },
    raw: g,
  })), [sorted])

  const yearly=new Map<string,{year:string;currency:string;planned:number;paid:number;count:number}>()
  for(const g of sorted){
    if(visibleIds&&!visibleIds.includes(g.id)||g.raw.status==='zruseno'||g.raw.status==='draft'||g.raw.is_archived)continue
    const year=String(g.raw.period_year||g.raw.due_date?.slice(0,4)||'Bez roku')
    const currency=g.raw.currency||'CZK'
    const k=year+' '+currency
    const row=yearly.get(k)||{year,currency,planned:0,paid:0,count:0}
    row.count++
    row.planned+=Math.round(g.plannedTotal*100)
    row.paid+=Math.round(g.paidTotal*100)
    yearly.set(k,row)
  }
  const current = groups.find(g => g.id === selectedId)
  const payee = current?.raw.payee_name
  const terms = current?.raw.payment_terms
  const candidates = current ? groups.filter(g => g.id !== current.id && compatibleDrafts(current.raw, g.raw)) : []
  const bundle = current ? [current, ...candidates.filter(g => mergeIds.includes(g.id))] : []
  const cents = bundle.reduce((n, g) => n + Math.round(g.plannedTotal * 100), 0)

  async function merge() {
    if (merging || bundle.length < 2 || !window.confirm('Sloučit vybrané koncepty? Původní návrhy zůstanou v archivu.')) return
    setMerging(true)
    setError(null)
    try {
      const id = await mergeServiceDrafts(bundle.map(g => g.id), cents)
      setMergeIds([])
      setItems([])
      setPayments([])
      setSelectedId(id)
      setRefresh(n => n + 1)
    } catch {
      setError('Sloučení se nezdařilo. Ověřte úhrady, období a částky návrhů.')
    } finally { setMerging(false) }
  }
  const totals = useMemo(() => {
    return {
      planned: items.reduce((acc, i) => acc + Number(i.amount ?? 0), 0),
      paid: payments.filter(p=>!p.is_archived).reduce((acc, p) => acc + Number(p.amount ?? 0), 0),
    }
  }, [items, payments])

  const [allowed,allow]=useState('')
  const [recording,record]=useState('')
  const [savingCost,saveCost]=useState(false)
  const target=current && !annual && !current.raw.is_archived && current.plannedTotal>current.paidTotal &&
    current.raw.status!=='zruseno' && (!visibleIds||visibleIds.includes(current.id)) ? current.id : ''
  useEffect(()=>{
    let live=true
    allow('')
    if(target) void (async()=>{
      const {data}=await supabase.rpc('cost_access',{target,writing:true})
      if(live && data===true)allow(target)
    })()
    return ()=>{live=false}
  },[target,refresh])
  const ready=!!target && target===allowed && loadedId===target && !loading && !merging && !savingCost
  const draft=current?.raw.status==='draft'
  async function submitCost(fields?:FormData){
    if(!current||!ready||draft===!!fields)return
    if(!fields&&!window.confirm('Schválit '+current.name+' · '+formatMoney(current.plannedTotal)+'?'))return
    saveCost(true)
    setError(null)
    try{
      const payload={target,planned:current.plannedTotal}
      const {error}=fields ? await supabase.rpc('record_cost',{...payload,expected:current.paidTotal,
        paid:fields.get('paid'),price:Number(fields.get('price')),vs:fields.get('vs'),memo:fields.get('memo')})
        : await supabase.rpc('approve_cost',payload)
      if(error)throw error
      record('')
      allow('')
      setRefresh(n=>n+1)
    }catch{setError('Zápis se nezdařil. Ověřte oprávnění, částku a aktuální úhrady.')}
    finally{saveCost(false)}
  }
  if(recording && current && recording===target){
    const due=((Math.round(current.plannedTotal*100)-Math.round(current.paidTotal*100))/100).toFixed(2)
    const today=new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Prague'})
    return <form id="cost-payment" className="detail-form" onSubmit={e=>{e.preventDefault();void submitCost(new FormData(e.currentTarget))}}>
      {ListActions&&<ListActions actions={{costSave:ready?()=>document.querySelector<HTMLFormElement>('#cost-payment')?.requestSubmit():undefined,
        close:savingCost?undefined:()=>{record('');setError(null)}}}/>}
      <section className="detail-form__section">
        <h3 className="detail-form__section-title">Zapsat výdaj · {current.name} · {current.period}</h3>
        {error&&<p role="alert">{error}</p>}
        <div className="detail-form__grid detail-form__grid--narrow">
          <label className="detail-form__field">Zbývá ({current.raw.currency})<input className="detail-form__input" value={due} readOnly/></label>
          <label className="detail-form__field">Částka ({current.raw.currency})<input className="detail-form__input" name="price" type="number" step="0.01" min="0.01" max={due} defaultValue={due} required/></label>
          <label className="detail-form__field">Datum úhrady<input className="detail-form__input" type="date" name="paid" defaultValue={today} max={today} required/></label>
          <label className="detail-form__field">Variabilní symbol<input className="detail-form__input" name="vs" inputMode="numeric" pattern="[0-9]{0,10}" defaultValue={terms?.vs||''}/></label>
          <label className="detail-form__field">Poznámka<input className="detail-form__input" name="memo"/></label>
        </div>
      </section>
    </form>
  }

  return (
    <div className="tile-layout">
      <div className="tile-layout__header">
        <h1 className="tile-layout__title">Platby pronajímatele</h1>
        <p className="tile-layout__description">Seskupené náklady (SVJ, ČEZ, pojištění, daň) a skutečné platby.</p>
      </div>

      <div className="tile-layout__content" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {error ? <div className="tile-layout__error">{error} <button type="button" onClick={()=>setRefresh(n=>n+1)}>Zkusit znovu</button></div> : null}

        {ListActions && <ListActions actions={{
          costApprove: ready && draft ? ()=>void submitCost() : undefined,
          rentExpense: ready && !draft ? ()=>record(target) : undefined,
          rentYear: annual ? undefined : () => showAnnual(true),
          close: annual ? () => showAnnual(false) : onCloseList,
        }}/>}
        {annual&&<div className="hb-scroll"><table className="generic-type__table" aria-label="Roční přehled výdajů">
          <caption>Výběr podle roku předpisu bez konceptů, zrušených a archivních skupin</caption>
          <thead><tr>{['Rok','Měna','Skupiny','Plán','Zaplaceno','Rozdíl'].map(h=><th key={h}>{h}</th>)}</tr></thead>
          <tbody>{Array.from(yearly.entries()).sort().map(([k,r])=><tr key={k}><td>{r.year}</td><td>{r.currency}</td><td>{r.count}</td>
          {[r.planned,r.paid,r.planned-r.paid].map((n,i)=><td key={i}>{(n/100).toLocaleString('cs-CZ',{minimumFractionDigits:2})}</td>)}</tr>)}</tbody>
        </table></div>}
        <ListView onReturn={loading || merging || mergeIds.length ? undefined : () => setRefresh(n => n + 1)} settingsKey="LandlordCostsTile.lines" onVisibleRows={limit}
          toolbarRightSlot={!ListActions && <label><input type="checkbox" checked={annual} onChange={e=>showAnnual(e.target.checked)}/> Roční přehled</label>}
          columns={GROUP_COLUMNS}
          rows={rows}
          filterValue={search}
          onFilterChange={setSearch}
          filterPlaceholder="Hledat skupinu (název, objekt, příjemce, stav, období)..."
          showArchived={showArchived}
          onShowArchivedChange={setShowArchived}
          emptyText={loading ? 'Načítání...' : 'Žádné nákladové skupiny.'}
          selectedId={selectedId}
          onRowClick={(row) => { if (!merging) { setMergeIds([]); setSelectedId(String(row.id)) } }}
          sort={sort}
          onSortChange={setSort}
        />

        {selectedId ? (
          <div className="detail-form" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div className="detail-form__section" style={{ margin: 0 }}>
              {candidates.length > 0 && !loading && <details key={selectedId} style={{ marginBottom: 12 }}>
                <summary style={{ cursor: 'pointer' }}>Sloučit s dalším konceptem</summary>
                <p>Stejný objekt, příjemce, období a splatnost. Před platbou ověřte shodu bankovních údajů.</p>
                {candidates.map(g => <label key={g.id} style={{ display: 'block', marginBottom: 6 }}>
                  <input type="checkbox" disabled={merging} checked={mergeIds.includes(g.id)}
                    onChange={e => setMergeIds(e.target.checked ? [...mergeIds, g.id] : mergeIds.filter(x => x !== g.id))} />
                  {' '}{g.name} · {formatMoney(g.plannedTotal)}
                </label>)}
                <button type="button" className="common-actions__btn" disabled={merging || bundle.length < 2}
                  onClick={() => void merge()}>Sloučit · {formatMoney(cents / 100)}</button>
              </details>}
              {payee && <p>Příjemce · {payee}</p>}
              {terms && <div style={{overflowWrap:'anywhere'}}>
                {terms.account && current && loadedId===current.id && !current.raw.is_archived && current.raw.status!=='zruseno' && current.raw.status!=='uhrazeno' &&
                  <PaymentQR account={terms.account} amount={Math.round((current.plannedTotal-Math.max(current.paidTotal,totals.paid))*100)/100} vs={terms.vs} ss={terms.ss} ks={terms.ks}/>}
                {terms.account && <p>Účet · {terms.account}</p>}
                {terms.method && <p>Způsob úhrady · {terms.method}</p>}
                {[terms.vs && 'VS '+terms.vs, terms.ss && 'SS '+terms.ss, terms.ks && 'KS '+terms.ks].filter(Boolean).join(' · ')}
              </div>}
              <h3 className="detail-form__section-title">Položky skupiny ({items.length})</h3>
              <div style={{ overflow: 'auto', maxHeight: 280 }}>
                <table className="generic-type__table">
                  <thead>
                    <tr>
                      <th className="generic-type__cell">Název</th>
                      <th className="generic-type__cell">Zdroj</th>
                      <th className="generic-type__cell generic-type__cell--right">Částka</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.length === 0 ? (
                      <tr><td className="generic-type__cell" colSpan={3}>Žádné položky.</td></tr>
                    ) : items.map((item) => (
                      <tr key={item.id} className="generic-type__row">
                        <td className="generic-type__cell">{item.label}</td>
                        <td className="generic-type__cell">{item.source_type}</td>
                        <td className="generic-type__cell generic-type__cell--right">{formatMoney(Number(item.amount ?? 0))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="detail-form__section" style={{ margin: 0 }}>
              <h3 className="detail-form__section-title">Platby ({payments.length})</h3>
              <div style={{ overflow: 'auto', maxHeight: 280 }}>
                <table className="generic-type__table">
                  <thead>
                    <tr>
                      <th className="generic-type__cell">Datum</th>
                      <th className="generic-type__cell">Příjemce</th>
                      <th className="generic-type__cell generic-type__cell--right">Částka</th>
                    </tr>
                  </thead>
                  <tbody>
                    {payments.length === 0 ? (
                      <tr><td className="generic-type__cell" colSpan={3}>Žádné platby.</td></tr>
                    ) : payments.map((payment) => (
                      <tr key={payment.id} className="generic-type__row">
                        <td className="generic-type__cell">{formatDate(payment.paid_at)}</td>
                        <td className="generic-type__cell">{payment.payee_name || '—'}</td>
                        <td className="generic-type__cell generic-type__cell--right">{formatMoney(Number(payment.amount ?? 0))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="detail-form__section" style={{ margin: 0, gridColumn: '1 / span 2' }}>
              <h3 className="detail-form__section-title">Souhrn skupiny</h3>
              <div className="detail-form__grid detail-form__grid--narrow">
                <div className="detail-form__field">
                  <label className="detail-form__label">Součet položek</label>
                  <input className="detail-form__input detail-form__input--readonly" value={formatMoney(totals.planned)} readOnly />
                </div>
                <div className="detail-form__field">
                  <label className="detail-form__label">Součet plateb</label>
                  <input className="detail-form__input detail-form__input--readonly" value={formatMoney(totals.paid)} readOnly />
                </div>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
}
