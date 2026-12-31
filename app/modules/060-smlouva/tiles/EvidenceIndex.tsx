'use client'
import React, { useEffect, useState } from 'react'
import '@/app/modules/080-platby/tiles/rent.css'
import RelationSummary from '@/app/UI/RelationSummary'
import ListView, { type ListViewSortState } from '@/app/UI/ListView'
import ListViewColumnsDrawer from '@/app/UI/ListViewColumnsDrawer'
import { applyColumnPrefs, loadViewPrefs, saveViewPrefs, type ViewPrefs } from '@/app/lib/services/viewPrefs'
import { supabase } from '@/app/lib/supabaseClient'
import { evidenceStatus } from '@/app/lib/evidenceStatus'
import { getIcon } from '@/app/UI/icons'
import EvidenceSheetModal from '../components/EvidenceSheetModal'

type Props = Partial<
  Pick<
    React.ComponentProps<typeof EvidenceSheetModal>,
    'onRegisterCommonActions' | 'onRegisterCommonActionsState' | 'onRegisterCommonActionHandler'
  >
> & { unit?: string; property?: string; tenant?: string; owner?: string }
type Entry = {
  closed?:string|null
  financial?:string|null
  id: string
  contract_id: string
  number: string
  tenant: string
  tenant_id: string
  owner: string
  property: string
  unit: string
  sheet_number: number
  status: string
  valid_from: string | null
  valid_to: string | null
  is_archived: boolean
  start: string
  end: string | null
  signed: string | null
  rent: number
  services: number
  total: number
  persons?:number
  bonus_amount?:number
  bonus_day?:number
  pay_day?:string
  months: string[]
}
const columns = [
  'EL',
  'Stav',
  'Jednotka',
  'Nájemník',
  'Smlouva',
  'Platí od',
  'Platí do',
  'Celkem',
  'Plán',
  'Finance',
  'Nemovitost',
  'Pronajímatel',
  'Nájemné',
  'Služby',
  'Počet osob','Den splatnosti','Bonus','Den bonusu','Podpis smlouvy','Začátek smlouvy','Konec smlouvy',
].map((key) => ({
  key,
  label: key,
  width: key === 'EL' ? 80 : key === 'Smlouva' ? 235 : 165,
  sortable: true,
}))
const date = (v: string | null) => (v ? v.split('-').reverse().join('.') : '—')
const amount = (v: number) =>
  v == null ? '—' : v.toLocaleString('cs-CZ', { style: 'currency', currency: 'CZK' })
const monthIndex = (v: string) => Number(v.slice(0, 4)) * 12 + Number(v.slice(5, 7))
function coverage(e: Entry, year: string) {
  const start = [e.start, e.valid_from, year && year + '-01-01'].filter(Boolean).sort().at(-1)
  const end = [e.end, e.valid_to, year && year + '-12-31'].filter(Boolean).sort()[0]
  if (!start || !e.valid_from || e.status === 'draft') return '—'
  if (!end) return e.months.length + ' / ∞'
  if (start > end) return '—'
  const count = monthIndex(end) - monthIndex(start) + 1
  const done = e.months.filter(
    (m) => monthIndex(m) >= monthIndex(start) && monthIndex(m) <= monthIndex(end),
  ).length
  return done + ' / ' + count + (done === count ? ' ✓' : '')
}
export default function EvidenceIndex(props: Props) {
  const {
    unit,
    property,
    owner,
    tenant,
    onRegisterCommonActions,
    onRegisterCommonActionsState,
    onRegisterCommonActionHandler,
  } = props
  const embedded = !!(unit || property || owner || tenant)
  const [rows, set] = useState<Entry[]>([])
  const [error, warn] = useState('')
  const [query, search] = useState('')
  const [archive, include] = useState(false)
  const [state, choose] = useState('')
  const [year, period] = useState('')
  const [onlyIncomplete, missing] = useState(false)
  const [selected, select] = useState('')
  const [detail, open] = useState<Entry>()
  const [edit, change] = useState(false)
  const [revision, reload] = useState(0)
  const [busy, wait] = useState(true)
  const [settings, drawer] = useState(false)
  const [sort, order] = useState<ListViewSortState>(null)
  const [prefs, save] = useState<ViewPrefs>({})
  const key = '060.evidence.index'
  useEffect(() => {
    let live = true
    void loadViewPrefs(key, {})
      .then((p) => {
        if (live && p) save(p)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])
  useEffect(() => {
    let live = true
    set([])
    wait(true)
    warn('')
    supabase
      .rpc('evidence_index', { scope: { unit, property, tenant, owner, archive } })
      .then(({ data, error }) => {
        if (!live) return
        if (error)
          warn(error.code === 'PGRST202' ? 'Přehled čeká na migraci 127.' : 'Přehled se nepodařilo načíst.')
        else set(data || [])
        wait(false)
      })
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') {
        live = false
        set([])
        open(undefined)
      }
    })
    return () => {
      live = false
      data.subscription.unsubscribe()
    }
  }, [unit, property, owner, tenant, archive, revision])
  useEffect(() => {
    if (!detail) {
      onRegisterCommonActions?.([])
      onRegisterCommonActionHandler?.(null)
      onRegisterCommonActionsState?.({ viewMode: 'list', hasSelection: false, isDirty: false })
    }
  }, [detail, onRegisterCommonActions, onRegisterCommonActionsState, onRegisterCommonActionHandler])
  if (detail)
    return (
      <EvidenceSheetModal
        key={detail.id}
        sheetId={detail.id}
        contractId={detail.contract_id}
        contractNumber={detail.number}
        contractSignedAt={detail.signed}
        contractValidTo={detail.end}
        landlordName={detail.owner}
        tenantId={detail.tenant_id}
        tenantLabel={detail.tenant}
        unitName={detail.unit}
        propertyName={detail.property}
        archived={detail.is_archived || embedded}
        readOnly={!edit || embedded || detail.is_archived}
        onEdit={() => change(true)}
        onRegisterCommonActions={onRegisterCommonActions}
        onRegisterCommonActionsState={onRegisterCommonActionsState}
        onRegisterCommonActionHandler={onRegisterCommonActionHandler}
        onSheetCreated={(id) => {
          change(true)
          open({ ...detail, id })
        }}
        onClose={() => {
          open(undefined)
          change(false)
          reload((x) => x + 1)
        }}
      />
    )
  const filtered = rows
    .map((e) => {
      const plan = coverage(e, year)
      const data: Record<string, string | number> = {
        EL: 'EL' + e.sheet_number,
        Stav: evidenceStatus(e),
        Jednotka: e.unit,
        Nájemník: e.tenant,
        Smlouva: e.number,
        'Platí od': e.valid_from || '',
        'Platí do': e.valid_to || '',
        Celkem: e.total,
        Plán: plan,
        Finance: e.closed ? 'Vypořádáno' : e.financial==='Uhrazeno' && !coverage(e,'').includes('✓') ? 'Rozpracováno' :
          e.financial==='Uhrazeno' && [e.valid_to,e.end].some(v=>v && v<new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Prague'})) ?
            'Čeká na vypořádání' : e.financial||'—',
        Nemovitost: e.property,
        Pronajímatel: e.owner,
        Nájemné: e.rent,
        Služby: e.services,
        'Počet osob':e.persons??'—',
        'Den splatnosti':e.pay_day??'—',
        Bonus:e.bonus_amount??0,
        'Den bonusu':e.bonus_amount ? e.bonus_day??'—':'—',
        'Podpis smlouvy':e.signed??'',
        'Začátek smlouvy':e.start,
        'Konec smlouvy':e.end??'',
      }
      return { id: e.id, raw: e, data, missing: [!e.valid_from ? 'začátek platnosti EL' : '',
        !e.pay_day ? 'den splatnosti' : '', !e.signed ? 'datum podpisu smlouvy' : '',
        e.bonus_amount && !e.bonus_day ? 'den bonusu' : ''].filter(Boolean) }
    })
    .filter(
      ({ data, raw: e }) =>
        (!state || state === data.Stav) &&
        (!year ||
          ((!e.valid_from || e.valid_from <= year + '-12-31') &&
            (!e.valid_to || e.valid_to >= year + '-01-01'))) &&
        (!onlyIncomplete || (!String(data.Plán).includes('✓') && data.Plán !== '—')) &&
        Object.values(data).join(' ').toLowerCase().includes(query.toLowerCase()),
    )
  if (sort)
    filtered.sort(
      (a, b) =>
        String(a.data[sort.key]).localeCompare(String(b.data[sort.key]), 'cs', { numeric: true }) *
        (sort.dir === 'asc' ? 1 : -1),
    )
  const focus = filtered.find(r => r.id === selected) ?? (tenant ? filtered[0] : undefined)
  const current = focus?.raw
  return (
    <section className={tenant ? "hb-rent hb-tenant-list" : "hb-rent"}>
      {!embedded && <h2>Přehled evidenčních listů</h2>}
      {error && <p role="alert">{error}</p>}
      <div className="hb-tools">
        <select aria-label="Stav EL" value={state} onChange={(e) => choose(e.target.value)}>
          <option value="">Všechny stavy</option>
          {Array.from(new Set(rows.map(evidenceStatus))).map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
        <select aria-label="Rok plánu" value={year} onChange={(e) => period(e.target.value)}>
          <option value="">Celá platnost</option>
          {Array.from(
            new Set([
              String(new Date().getFullYear()),
              ...rows.flatMap((r) =>
                [r.valid_from, r.valid_to, ...r.months].map((v) => v?.slice(0, 4) || ''),
              ),
            ]),
          )
            .filter(Boolean)
            .sort()
            .reverse()
            .map((v) => (
              <option key={v}>{v}</option>
            ))}
        </select>
        <label>
          <input type="checkbox" checked={onlyIncomplete} onChange={(e) => missing(e.target.checked)} />{' '}
          Neúplný plán
        </label>
      </div>
      <ListView
        columns={applyColumnPrefs(columns, prefs)}
        filterValue={query}
        onFilterChange={search}
        filterPlaceholder="Smlouva, nájemník, jednotka…"
        showArchived={archive}
        onShowArchivedChange={(v) => {
          include(v)
          select('')
          choose('')
        }}
        showArchivedLabel="Zobrazit archivní"
        selectedId={current?.id}
        onRowClick={(r) => select(String(r.id))}
        onRowDoubleClick={(r) => open(r.raw)}
        onColumnSettings={() => drawer(true)}
        sort={sort}
        onSortChange={order}
        tableWrapperMaxHeight={tenant?"calc(var(--table-header-h) + var(--table-row-h) * 5 + 2px)":"55vh"}
        emptyText={busy ? 'Načítám…' : 'Žádné evidenční listy ve výběru.'}
        toolbarRightSlot={
          <div className="common-actions">
            <button
              type="button"
              className="common-actions__btn"
              title="Zobrazit EL"
              disabled={!current}
              onClick={() => open(current)}
            >
              {getIcon('eye')}
              <span className="common-actions__label">Zobrazit EL</span>
            </button>
          </div>
        }
        rows={filtered.map((r) => ({
          ...r,
          data: {
            ...r.data,
            EL: (
              <button type="button" className="hb-open" onClick={() => open(r.raw)}>
                {r.data.EL}
              </button>
            ),
            'Platí od': date(r.raw.valid_from),
            'Platí do': date(r.raw.valid_to),
            Celkem: amount(r.raw.total),
            Nájemné: amount(r.raw.rent),
            Služby: amount(r.raw.services),
            Bonus:r.raw.bonus_amount ? amount(r.raw.bonus_amount):'—',
            'Podpis smlouvy':date(r.raw.signed),
            'Začátek smlouvy':date(r.raw.start),
            'Konec smlouvy':date(r.raw.end),
          },
        }))}
      />
      {tenant && current && focus && <RelationSummary title={'EL '+current.sheet_number+' · '+current.unit} fields={{
        Smlouva:current.number,Stav:evidenceStatus(current),'Platí od':date(current.valid_from),'Platí do':date(current.valid_to),
        Nájemné:amount(current.rent),Služby:amount(current.services),'Celkem měsíčně':amount(current.total),
        'Po slevě při splnění podmínek':current.bonus_amount?amount(current.total-current.bonus_amount):'—',
        'Plán · schválené měsíce':String(focus.data.Plán),Finance:String(focus.data.Finance)
      }}/>}
      <ListViewColumnsDrawer
        open={settings}
        columns={columns}
        onClose={() => drawer(false)}
        fixedFirstKey="EL"
        requiredKeys={['EL']}
        value={{ order: prefs.colOrder || [], hidden: prefs.colHidden || [] }}
        onChange={(v) => {
          const next = { ...prefs, colOrder: v.order, colHidden: v.hidden }
          save(next)
          void saveViewPrefs(key, next)
        }}
      />
    </section>
  )
}
