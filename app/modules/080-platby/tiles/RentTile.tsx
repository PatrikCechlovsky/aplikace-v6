'use client'
import BatchMail from './BatchMail'
import Statements from './Statements'
import ReceiptDocument from './ReceiptDocument'
import PaymentList from '@/app/UI/PaymentList'
import BillForm from '../../060-smlouva/components/BillForm'
import { approvalTime, linkCells, type BillLinks } from '@/app/lib/billLinks'
import type { CommonActionId, CommonActionsUiState } from '@/app/UI/CommonActions'
import { getIcon, type IconKey } from '@/app/UI/icons'
import React, { useEffect, useState } from 'react'
import { supabase } from '@/app/lib/supabaseClient'
import PaymentQR from '@/app/UI/PaymentQR'
import { czIban } from '@/app/lib/paymentCode'
import ListView, { type ListViewSortState, type ListViewColumn } from '@/app/UI/ListView'
import './rent.css'

type Contract = {
  readOnly?: boolean
  delegated?: boolean
  id: string
  archived?: boolean
  tenantKey: string
  unit: string
  tenant: string
  number: string
  start: string
  end: string | null
  status: string
  iban?: string
  vs?: string
  mailMode?: 'manual'|'off'|'monthly'|'legacy'
  channel?: string
  contact?: string
  sheets: { number: number; start: string; end: string; total: number }[] | null
}
type Bill = BillLinks & {
  readOnly?: boolean
  allocations?:Movement[]
  direct_paid?:number
  allocated?:number
  last_paid?:string|null
  settled?:boolean
  delegated?:boolean
  bonus?: import('@/app/lib/bonus').Bonus

  owner_id: string
  unit_id: string
  archived?: boolean
  cislo_smlouvy: string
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

  history: Receipt[] | null
  changes?: { date: string; actor: string; reason: string; before: Snapshot; after: Snapshot }[] | null
}
type Receipt = { id: string; date: string; amount: number; method?: string; note?: string; actor: string }
type Snapshot = Partial<Receipt> & {
  paid?: string
  rent?: number
  services?: number
  due?: string
  reason?: string
}
type Mode = 'statements' | 'view' | 'edit' | 'pay' | 'correct' | 'receipt' | 'document' | 'create'
const methods: Record<string, string> = { bank: 'Převod', cash: 'Hotovost', card: 'Karta', other: 'Jiné' }
export type Board = { version?: number; contracts: Contract[]; bills: Bill[] }

type Props = import('@/app/UI/CommonActions').ListTools & {
  mobilePayments?: boolean
  planBill?: { id: string; sheet: string; receipts?: boolean; firstPayment?:boolean; close: () => void }
  tenantId?: string
  embedded?: boolean
  contractId?: string
  settings?: boolean
  unitId?: string
  view?: 'contracts' | 'payments' | 'tenant'
  onRegisterCommonActions?: (actions: CommonActionId[]) => void
  onRegisterCommonActionsState?: (ui: CommonActionsUiState) => void
  onRegisterCommonActionHandler?: (handler: ((id: CommonActionId) => void) | null) => void
}
function RentIcon({
  icon,
  label,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { icon: IconKey; label: string }) {
  return (
    <button type="button" className="common-actions__btn" title={label} aria-label={label} {...props}>
      <span aria-hidden="true" className="common-actions__icon">
        {getIcon(icon)}
      </span>
      <span className="common-actions__label">{label}</span>
    </button>
  )
}
const money = (n: number) => n.toLocaleString('cs-CZ', { style: 'currency', currency: 'CZK' })

function SettlementPreview({ bills, year }: { bills: Bill[]; year: string }) {
  const groups = new Map<string, Bill[]>()
  for (const bill of bills) {
    const group = groups.get(bill.contract_id) ?? []
    group.push(bill)
    groups.set(bill.contract_id, group)
  }

  function totals(rows: Bill[]) {
    const approved = rows.filter((row) => row.confirmed && row.valid)
    const sum = (field: 'rent' | 'services' | 'paid') => approved.reduce((a, row) => a + row[field], 0)
    const rent = sum('rent') - approved.reduce((v, r) => v + (r.bonus?.earned || 0), 0)
    const services = sum('services')
    const paid = sum('paid')
    return (
      <>
        <td>
          {approved.length} / {rows.length}
        </td>
        <td>{money(rent)}</td>
        <td>{money(services)}</td>
        <td>{money(rent + services)}</td>
        <td>{money(paid)}</td>
        <td>{money(approved.reduce((a, row) => a + Math.max(row.balance, 0), 0))}</td>
        <td>{money(approved.reduce((a, row) => a + Math.max(-row.balance, 0), 0))}</td>
        <td>{money(approved.reduce((a, row) => a + (row.balance <= 0 ? row.services : 0), 0))}</td>
      </>
    )
  }
  if (!bills.length) return null
  return (
    <section>
      <h3>Podklady pro vyúčtování {year} · aktuální výběr</h3>
      <div className="hb-scroll">
        <table aria-label="Podklady pro vyúčtování">
          <thead>
            <tr>
              {[
                'Jednotka',
                'Nájemník',
                'Smlouva',
                'Schváleno / ve výběru',
                'Nájemné',
                'Zálohy',
                'Předepsáno',
                'Uhrazeno',
                'Chybí',
                'Přeplatek',
                'Zálohy z plně uhrazených předpisů',
              ].map((label) => (
                <th key={label}>{label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from(groups, ([id, rows]) => (
              <tr key={id}>
                <td>{rows[0].unit_name}</td>
                <td>{rows[0].tenant_name}</td>
                <td>{rows[0].cislo_smlouvy}</td>
                {totals(rows)}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th colSpan={3}>Celkem</th>
              {totals(bills)}
            </tr>
          </tfoot>
        </table>
      </div>
      <p>
        Částky zahrnují platné schválené předpisy za vybrané období bez ohledu na datum úhrady. Částečné
        úhrady zatím nejsou rozdělené mezi nájemné a služby.
      </p>
    </section>
  )
}

const fmt = (s: string | null) => (s ? s.split('-').reverse().join('.') : '—')
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Prague' })
const current = (c: Contract) => c.start <= today() && (!c.end || c.end >= today())
function state(b: Bill) {
  if (!b.valid) return 'Zkontrolovat EL'
  if (!b.confirmed) return 'Návrh'
  if (b.balance < 0) return 'Přeplatek'
  if (!b.balance) {
    const date=resolved(b)
    return date && b.due ? (date>b.due?'Uhrazeno pozdě':'Uhrazeno včas') : 'Uhrazeno'
  }
  if (!b.paid && b.due>today()) return 'Budoucí'
  return (
    [b.paid ? 'Částečně uhrazeno' : '', b.due < today() ? 'Po splatnosti' : ''].filter(Boolean).join(' · ') ||
    'K úhradě'
  )
}

function describe(x: Snapshot) {
  return x.amount != null
    ? [fmt(x.paid || null), money(x.amount), methods[x.method || ''] || 'Neuvedeno', x.note]
        .filter(Boolean)
        .join(' · ')
    : [fmt(x.due || null), 'nájem ' + money(x.rent || 0), 'služby ' + money(x.services || 0), x.reason]
        .filter(Boolean)
        .join(' · ')
}
function phase(c: Contract) {
  if (c.archived) return 'Archiv'
  if (c.status === 'vyporadani') return 'Ve vypořádání'
  if (c.status === 'ukoncena' || c.status === 'ukonceno' || (c.end && c.end < today())) return 'Ukončené'
  if (c.start > today()) return 'Budoucí'
  return c.status === 'aktivni' ? 'Aktivní' : 'Neaktivní'
}
export default function RentTile({
  ListActions, onCloseList,
  mobilePayments = false,
  planBill,
  embedded,
  contractId,
  settings,
  unitId,
  tenantId,
  view = 'payments',
  onRegisterCommonActions,
  onRegisterCommonActionsState,
  onRegisterCommonActionHandler,
}: Props) {
  const [quick, chooseQuick] = useState<'late'|'soon'|'pay'|'statements'|'document'|'table'|null>(null)
  const [newContract, chooseContract] = useState('')
  const [newMonth, chooseMonth] = useState('')
  const [includePaid, setIncludePaid]=useState(false)
  const [quickSearch, setQuickSearch] = useState('')
  const [quickMonth, setQuickMonth] = useState('')
  const [opened, open] = useState<string | null>(planBill?.id ?? null)
  const desktopPicker = !mobilePayments && quick === 'pay' && opened === null
  const compact = (desktopPicker || (mobilePayments && quick !== 'table')) && !planBill && !unitId && !embedded
  const [visibleIds,limitRows]=useState<string[]|null>(null)
  const [selected, select] = useState<string | null>(null)
  const [sort, sortBy] = useState<ListViewSortState>(null)

  const [mode, setMode] = useState<Mode>(planBill?.firstPayment?'pay':'view')
  const [attachments, openAttachments] = useState(false)
  const [receiptVisit, visit] = useState(0)
  const [returnReceipts, showReceipts] = useState(!!planBill?.receipts)
  const [receiptQuery, findReceipt] = useState('')
  const [receipt, setReceipt] = useState<string>()
  const [archive, setArchive] = useState(false)
  const [future,showFuture]=useState(false)
  function inspect(id: string, next: Mode = 'view') {
    openAttachments(false)
    showReceipts(false)
    findReceipt('')
    setMode(next)
    setReceipt(undefined)
    select(id)
    open(id)
    warn('')
  }
  const [account,showAccount]=useState('')
  const [preferredReceipt, preferReceipt]=useState('')
  const [batch,openBatch]=useState(false)
  const [reviewOpen, openReview] = useState(false)
  const [includeSettled, showSettled] = useState(false)
  const [reviewSelection, selectReview] = useState('')
  const [reviewQuery, searchReview] = useState('')
  const [board, set] = useState<Board>()
  const [error, warn] = useState('')
  const [relation,selectRelation]=useState('')
  const [history, show] = useState(!unitId)
  const [query, search] = useState('')
  const [savedPreference, showPreference] = useState('')
  const [busy, lock] = useState(false)
  const [annual, toggle] = useState(false)
  const [year, pick] = useState(today().slice(0, 4))
  const [revision, reload] = useState(0)
  const previousOrder = React.useRef<string[]>([])
  const user = React.useRef<string>()
  const canResume = !busy && opened === null && mode === 'view' && !account && !savedPreference && !planBill
  // Quick payments and the annual overview have no ListView of their own.
  useEffect(() => {
    if (!canResume || !(compact || annual || reviewOpen)) return
    let timer: number | undefined
    function resume() {
      window.clearTimeout(timer)
      if (!document.hidden) timer = window.setTimeout(() => {
        if (!document.hidden) reload(n => n + 1)
      }, 150)
    }
    window.addEventListener('focus', resume)
    document.addEventListener('visibilitychange', resume)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('focus', resume)
      document.removeEventListener('visibilitychange', resume)
    }
  }, [canResume, compact, annual, reviewOpen])
  useEffect(() => {
    let live = true
    set(undefined)
    warn('')
    const load = async () => {
      await supabase.rpc('rent_board', { p_unit: unitId ?? null }).then(({ data, error }) => {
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
    void load().catch(() => { if (live) warn('Přehled se nepodařilo načíst.') })
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      const next = session?.user.id
      const changed = user.current !== next
      user.current = next
      if (event === 'SIGNED_OUT' || (event === 'SIGNED_IN' && changed)) {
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
  async function act(id: string, op: string, p: Record<string, unknown> = {}, reviewCredit = false) {
    if (busy) return
    lock(true)
    warn('')
    try {
      const write = ['create', 'edit', 'pay', 'correct', 'confirm', 'draft'].includes(op)
      if (op==='preference') showPreference('')
      const { data: result, error } = op==='preference'
        ? await supabase.rpc('rent_preference',{p_id:id,p})
        : await supabase.rpc(write ? 'rent_write' : 'rent_action', {
        p_id: id,
        p_op: op,
        p,
      })
      if (error)
        warn(error.code === 'P0001' ? error.message : 'Zápis se nezdařil. Před opakováním obnovte seznam.')
      else {
        if (op==='preference') showPreference(id)
        if (write) {
          inspect(result as string, op === 'create' ? 'edit' : 'view')
          showReceipts(op === 'correct' || op === 'pay')
          if (reviewCredit) {
            preferReceipt(String(op==='correct' ? p.receipt : p.key))
            showAccount(id)
          }
          if (compact && op === 'pay' && typeof p.key === 'string') {
            setReceipt(p.key)
            setMode('document')
            chooseQuick('document')
          }
        }
        reload((v) => v + 1)
      }
    } catch {
      warn('Spojení se přerušilo. Před opakováním obnovte seznam.')
    } finally {
      lock(false)
    }
  }
  const contracts = (board?.contracts || []).filter(
    (c) =>
      (!tenantId || c.tenantKey === tenantId) &&
      (!contractId || c.id === contractId) &&
      (!c.archived || archive) &&
      (history || current(c)) &&
      [c.unit, c.number, c.tenant].join(' ').toLowerCase().includes(query.toLowerCase()),
  )
  const list = contracts.filter(
    (c, i) => view !== 'tenant' || contracts.findIndex((t) => t.tenantKey === c.tenantKey) === i,
  )
  const bills = (board?.bills || []).filter(
    b => contracts.some(c=>c.id===b.contract_id) &&
      (!tenantId || annual || future || b.due<=today() || b.paid>0) &&
      (!annual || b.period.startsWith(year + '-'))
  )
  const b = board?.bills.find((x) => x.id === opened)

  function missingPaymentData(bill: Bill) {
    if (bill.readOnly || !bill.valid || !bill.confirmed || bill.balance <= 0 || bill.archived) return []
    const info=board?.contracts.find(contract=>contract.id===bill.contract_id)
    if(!info || info.archived)return []
    return [!info.iban ? 'IBAN pro QR' : '', !info.vs ? 'variabilní symbol pro QR' : '',
      info.channel==='email' && !info.contact?.trim() ? 'e-mail pro rozesílku' : ''].filter(Boolean)
  }
  const c = board?.contracts.find((x) => x.id === b?.contract_id)
  const receiptId = receipt ?? (!receiptQuery && !b?.allocations?.some(a=>a.incoming&&!a.reversed) && b?.history?.length === 1 ? b.history[0].id : undefined)
  const [docRevision, refreshDocs] = useState(0)
  const [documentRows, documents] = useState<
    { receipt: string; number: string; issued: string; last: string; sent: number; voided: string | null }[]
  >([])
  useEffect(() => {
    let live = true
    documents([])
    if (opened && view === 'payments')
      void supabase.rpc('receipt_files', { kind: 'rent_bill', entity: opened }).then(({ data }) => {
        if (live && Array.isArray(data)) documents(data)
      })
    return () => {
      live = false
    }
  }, [opened, docRevision, view, revision])
  const activeDocs = new Map(documentRows.filter((r) => !r.voided).map((r) => [r.receipt, r]))
  const docTime = (v?: string) =>
    v ? new Date(v).toLocaleString('cs-CZ', { timeZone: 'Europe/Prague' }) : '—'
  const correction = mode === 'pay' ? undefined : b?.history?.find((h) => h.id === receiptId)
  const writable = !embedded && !unitId && board?.version === 124
  const documentsAllowed = (item?: Bill) =>
    writable && !item?.readOnly && item?.valid && !board?.contracts.find((x) => x.id === item.contract_id)?.archived
  const contractPayments = !!(embedded && contractId && !unitId && view === 'payments')
  const canOpenStatement = (item?: Bill) => !!(item?.confirmed && !item.readOnly && item.valid && !item.archived &&
    (documentsAllowed(item) || (contractPayments && item.contract_id === contractId &&
      board?.contracts.some(contract => contract.id === contractId && !contract.archived))))
  const editable = (item?:Bill)=>documentsAllowed(item) && !item?.settled
  const canEditBill=(item?:Bill)=>editable(item) && !item?.paid && !item?.delivery
  const paying = mode === 'pay' || mode === 'correct'
  const columns: ListViewColumn[] = [
    { key: 'unit_name', width: 160, label: 'Jednotka' },
    { key: 'tenant_name', width: 180, label: 'Nájemník' },
    { key: 'period', width: 105, label: 'Období' },
    { key: 'due', width: 116, label: 'Splatnost' },
    { key: 'total', width: 126, label: 'Celkem', align: 'right' },
    { key: 'paid', width: 126, label: 'Uhrazeno', align: 'right' },
    { key: 'balance', width: 126, label: 'Zbývá', align: 'right' },
    { key: 'status', width: 195, label: 'Stav' },
    { key: 'resolved', width: 130, label: 'Doplaceno' },
    { key: 'direct_paid', width: 130, label: 'Přijato' },
    { key: 'allocated', width: 130, label: 'Započtení' },
    { key: 'approved_at', width: 195, label: 'Schváleno' },
    { key: 'sheet_number', width: 74, label: 'EL' },
    ...(!contractId ? [{ key: 'number', width: 230, label: 'Smlouva' }] : []),
    { key: 'property_name', width: 200, label: 'Nemovitost' },
    { key: 'owner_name', width: 190, label: 'Pronajímatel' },

    { key: 'rent', width: 135, label: 'Nájemné' },
    { key: 'services', width: 135, label: 'Služby' },
    { key: 'deliveryMode', width: 215, label: 'Zasílání předpisů' },
    { key: 'phase', width: 165, label: 'Stav smlouvy' },
  ]
  const rows = bills.map((x) => ({
    ...x,
    total: x.rent + x.services - (x.bonus?.earned || 0),
    status: state(x),resolved:resolved(x),
    deliveryMode: deliveryLabels[contracts.find(c=>c.id===x.contract_id)?.mailMode || 'manual'],
    number: contracts.find((y) => y.id === x.contract_id)?.number || '',

    phase: phase(contracts.find((y) => y.id === x.contract_id)!),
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

  const visibleRows=visibleIds?rows.filter(x=>visibleIds.includes(String(x.id))):rows
  const chosen = visibleRows.find(x=>x.id===selected) ?? (tenantId?visibleRows[0]:undefined)
  // Compare the filtered, sorted order before and after the write. A paid row
  // can disappear even when its ID still exists in the underlying dataset.
  useEffect(() => {
    if (!board || opened !== null || annual || compact || reviewOpen || account || mode !== 'view') return
    const order = visibleRows.map(row => row.id)
    if (selected != null && !order.includes(selected)) {
      const old = previousOrder.current
      const index = old.indexOf(selected)
      if (index >= 0) {
        const remaining = new Set(order)
        const next = old.slice(index + 1).find(id => remaining.has(id))
          ?? old.slice(0, index).reverse().find(id => remaining.has(id))
        select(next ?? order[0] ?? null)
      }
    }
    previousOrder.current = order
  }, [board, opened, annual, compact, reviewOpen, account, mode, selected, visibleRows])
  const active = b ?? chosen
  const canPay = !!(editable(active) && active?.confirmed && (active.balance > 0 || !active.archived && !!active.allocations))
  const draft = mode === 'edit' && !b?.confirmed
  function back() {
    if (planBill) return planBill.close()
    open(null)
    setMode('view')
    setReceipt(undefined)
    warn('')
  }
  function run(action: CommonActionId) {
    if (busy) return
    switch (action) {
      case 'add':
        if (writable) {
          open(null)
          chooseContract(editable(chosen) ? chosen?.contract_id || '' : '')
          chooseMonth(today().slice(0, 7))
          setMode('create')
          warn('')
        }
        break
      case 'view':
        if (chosen) inspect(chosen.id)
        break
      case 'edit':
        if (active && canEditBill(active)) inspect(active.id, 'edit')
        break
      case 'rentPay':
        if (active && canPay) inspect(active.id, 'pay')
        else if (writable) {
          setQuickSearch('')
          setQuickMonth('')
          setIncludePaid(false)
          chooseQuick('pay')
        }
        break
      case 'rentReload':
        reload((v) => v + 1)
        break
      case 'rentYear':
      case 'rentList':
        toggle(action === 'rentYear')
        break
    }
  }
  useEffect(() => {
    if (embedded || unitId || ListActions) return
    onRegisterCommonActions?.([])
    onRegisterCommonActionsState?.({ viewMode: 'list', hasSelection: false, isDirty: false })
    onRegisterCommonActionHandler?.(null)
  }, [embedded, unitId, ListActions, onRegisterCommonActions, onRegisterCommonActionsState, onRegisterCommonActionHandler])
  const anchor=board?.bills.find(x=>x.id===account && x.tenant_id && !x.archived && (!tenantId||x.tenant_id===tenantId))
  const retry = error && <RentIcon icon="refresh" label="Obnovit" disabled={busy} onClick={() => run('rentReload')} />
  if (board&&anchor) return <AccountPanel board={board} items={accountRows(board,anchor)} anchor={anchor} preferredReceipt={preferredReceipt} close={()=>{showAccount('');preferReceipt('')}} refresh={()=>{preferReceipt('');reload(v=>v+1)}}/>
  if(batch && board && writable)return <BatchMail board={board} close={()=>{openBatch(false);reload(n=>n+1)}}/>
  if (reviewOpen && opened === null) {
    return <section className="hb-rent hb-full-list">
      <div className="hb-document-header">
        <strong>Kontrola nedoplatků a přeplatků</strong>
        {(!board || error) && <RentIcon icon="close" label="Zavřít kontrolu" onClick={()=>openReview(false)}/>}
      </div>
      {error ? <p role="alert">{error}{retry}</p> : !board ? <p>Načítám…</p> :
        <BalanceReview pay={id=>inspect(id, "pay")} ListActions={ListActions} close={()=>openReview(false)}
          selected={reviewSelection} select={selectReview} includeSettled={includeSettled} showSettled={showSettled} board={board} query={reviewQuery} search={searchReview}
          allocate={showAccount} detail={id=>{inspect(id);showReceipts(true)}}/>}
    </section>
  }
  if (compact && opened !== null && (!board || !b || !c || (mode === 'document' && !correction))) {
    return <section className="hb-quick"><button type="button" onClick={back}>‹ Platby</button>
      {retry}<p role="status">{error || (board ? 'Záznam již není dostupný. Obnovte seznam.' : 'Načítám…')}</p>
    </section>
  }
  if (compact && opened === null && mode === 'view') {
    const actions = [
      ['statements','Připravit předpis','Náhled PDF a odeslání e-mailem','email'],
      ['pay','Přijmout platbu','Zapsat úhradu a připravit potvrzení','payments'],
      ['document','Potvrzení o platbě','Vybrat úhradu, vystavit nebo odeslat PDF','file'],
    ] as const
    const normalize = (value:string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
    const now = today()
    const week = new Date(Date.parse(now) + 7 * 86400000).toISOString().slice(0,10)
    const eligible = (board?.bills || []).filter(item =>
      documentsAllowed(item) && item.confirmed && !item.archived &&
      board?.contracts.some(contract => contract.id === item.contract_id))
    const pending = eligible.filter(item => !item.settled && item.balance > 0 && item.due)
    // A credit may cover several arrears. Keep the whole case for review until explicitly assigned.
    const review = new Set<string>()
    for (const item of pending) {
      if (!board || !item.tenant_id || item.due >= now || !item.owner_id || !item.unit_id) continue
      const { sources } = allocationChoices(accountRows(board,item))
      if (sources.some(s => canApply(s.x,item))) review.add(item.id)
    }
    const outstanding = (rows:Bill[]) => rows.filter(item => !review.has(item.id))
    const queues = [
      { key:'late', label:'Po splatnosti', rows:pending.filter(item => item.due < now) },
      { key:'soon', label:'Do 7 dnů', rows:pending.filter(item => item.due >= now && item.due < week) },
    ] as const
    const queue = queues.find(group => group.key === quick)
    const matches = (queue?.rows || eligible).filter(item =>
      item.period.startsWith(quickMonth) &&
      normalize([item.unit_name,item.tenant_name,item.cislo_smlouvy].join(' ')).includes(normalize(quickSearch.trim())) &&
      (quick === 'document' ? item.history?.length : (item.balance>0 || (quick==='pay' && includePaid && !!item.allocations)) && (quick!=='pay' || !item.settled)))
    if (queue || quick==='pay') matches.sort((a,b) => (a.due || '9999').localeCompare(b.due || '9999') || a.unit_name.localeCompare(b.unit_name,'cs',{numeric:true}))
    const total = (rows:Bill[]) => money(rows.reduce((sum,item) => sum + Math.round(item.balance*100),0)/100)
    return <section className="hb-quick">
      <header>
        {quick && !desktopPicker && <button type="button" onClick={()=>chooseQuick(null)}>‹ Platby</button>}
        {desktopPicker && ListActions && <ListActions actions={{ close: () => chooseQuick(null) }} />}
        {desktopPicker && !ListActions && <RentIcon icon="close" label="Zavřít výběr" onClick={()=>chooseQuick(null)} />}
        <h2>{queue?.label || actions.find(a=>a[0]===quick)?.[1] || 'K vyřízení'}</h2>
        {!quick && onCloseList && <RentIcon icon="close" label="Zavřít seznam předpisů" onClick={onCloseList}/>}
      </header>
      {error && <p role="alert">{error}{retry}</p>}
      {!board && !error && <p role="status">Načítám…</p>}
      {!quick ? <>
        {board && writable && !error && <div className="hb-queues">
          {queues.map(group => <button key={group.key} type="button" data-kind={group.key}
            onClick={()=>{chooseQuick(group.key);setQuickMonth('');setQuickSearch('')}}>
            <span>{group.label} <b>{outstanding(group.rows).length}</b></span>
            <strong>{total(outstanding(group.rows))}</strong>
            <small>{group.key==='late'?review.size ? 'K prověření navíc · '+review.size : 'Zbývá uhradit':'Od dneška včetně'}</small>
          </button>)}
        </div>}
        {actions.map(([key,title,description,icon])=>
          <button className="hb-quick-action" key={key} type="button" onClick={()=>{const [y,m] = today().split('-').map(Number)
            setIncludePaid(false)
            chooseQuick(key)
            setQuickMonth(key === 'statements' ? new Date(Date.UTC(y,m,1)).toISOString().slice(0,7) : '')
            setQuickSearch('')}}>
            <span aria-hidden="true">{getIcon(icon)}</span>
            <span><b>{title}</b><small>{description}</small></span>
          </button>)}
        {writable && <button type="button" onClick={()=>openBatch(true)}>Hromadné odeslání předpisů</button>}
        {writable && <button type="button" onClick={()=>openReview(true)}>Kontrola nedoplatků a přeplatků</button>}
        <button type="button" onClick={()=>chooseQuick('table')}>Celá tabulka předpisů</button>
      </> : <>
        <input type="search" aria-label="Nájemník nebo jednotka" placeholder="Nájemník, jednotka nebo smlouva" value={quickSearch} onChange={e=>setQuickSearch(e.target.value)} />
        <label>Období <input type="month" value={quickMonth} onChange={e=>setQuickMonth(e.target.value)} /></label>
        {quick==='pay' && <label><input type="checkbox" checked={includePaid} onChange={e=>setIncludePaid(e.target.checked)}/> Zahrnout uhrazené pro další příjem</label>}
        {queue && <strong role="status">Zbývá uhradit · {outstanding(matches).length} · {total(outstanding(matches))}</strong>}
        {queue && matches.some(item=>review.has(item.id)) && <aside className="hb-credit-review">
          <strong>K prověření · {matches.filter(x=>review.has(x.id)).length}</strong>
          <small>Existuje volný přeplatek. Tyto měsíce jsou mimo součet do kontroly započtení.</small>
          {matches.filter(x=>review.has(x.id)).map(item=>
            <button type="button" key={item.id} onClick={()=>showAccount(item.id)}>
              <span><b>{item.tenant_name}</b><small>{item.unit_name} · {monthLabel(item.period)}</small>
              <small>Zůstatek před započtením {money(item.balance)}</small></span>
              <b>Prověřit</b>
            </button>)}
        </aside>}
        {board && !matches.length && <p>Žádné odpovídající {quick==='document'?'úhrady':'schválené předpisy k úhradě'}.</p>}
        {(queue ? outstanding(matches) : matches).map(item => (quick==='document' ? item.history || [] : [null]).map(r =>
          <button type="button" key={r?.id || item.id} onClick={()=>{
            if (desktopPicker) chooseQuick(null)
            inspect(item.id,quick==='late'||quick==='soon'?'view':quick)
            if(r) setReceipt(r.id)
          }}>
            <span><b>{item.tenant_name}</b><small>{item.unit_name} · {item.period.slice(5,7)}/{item.period.slice(0,4)}</small>
              {queue && item.paid>0 && <small>Částečně uhrazeno · {money(item.paid)}</small>}
              <small>{r ? 'Přijato '+fmt(r.date)+' · '+(methods[r.method||'']||'Neuvedeno') : 'Splatnost '+fmt(item.due)}</small></span>
            <b>{quick==='pay' && item.balance<=0 ? state(item) : money(r?.amount ?? item.balance)}</b>
          </button>))}
      </>}
    </section>
  }
  const tableActions = (
    <div className={annual ? "common-actions hb-annual-actions" : "common-actions"} aria-label="Akce předpisů">
      {!annual && (
        <>
          {!unitId && !contractId && !tenantId && <label className="generic-type__checkbox-label"><input type="checkbox" checked={archive} onChange={e=>setArchive(e.target.checked)}/> Zobrazit archivní</label>}
          {tenantId && <label><input type="checkbox" checked={future} onChange={e=>showFuture(e.target.checked)}/> Zobrazit budoucí</label>}
          {unitId && <label><input type="checkbox" checked={history} onChange={e=>show(e.target.checked)}/> Zobrazit historii</label>}
          {!contractId && !tenantId && !embedded && !unitId && <RentIcon icon="account-balance" label="Kontrola nedoplatků a přeplatků" disabled={!writable} onClick={()=>openReview(true)} />}
          {writable && board?.contracts.some(x=>!x.archived && !x.readOnly) && <RentIcon icon="add" label="Přidat předpis" onClick={() => run('add')} />}
          <RentIcon icon="eye" label="Zobrazit" disabled={!chosen} onClick={() => run('view')} />
          <RentIcon icon="paperclip" label="Přílohy předpisu" disabled={!chosen || chosen.readOnly} onClick={()=>{if(chosen){inspect(chosen.id);openAttachments(true)}}}/>
          <RentIcon icon="wallet" label="Saldo a započtení" disabled={!chosen?.allocations || !chosen.tenant_id || chosen.archived} onClick={()=>chosen && showAccount(chosen.id)}/>
          {contractPayments && <RentIcon icon="email" label="Připravit předpis k odeslání"
            disabled={!canOpenStatement(chosen)}
            onClick={() => { if (chosen && canOpenStatement(chosen)) inspect(chosen.id, 'statements') }} />}
          {writable && (
            <>
              <RentIcon
                icon="edit"
                label="Upravit"
                disabled={!canEditBill(chosen)}
                onClick={() => run('edit')}
              />
              <RentIcon
                icon="payments"
                label="Zapsat úhradu"
                disabled={busy}
                onClick={() => run('rentPay')}
              />
            </>
          )}
        </>
      )}
      {!annual && <RentIcon icon="calendar" label="Roční přehled" onClick={() => run('rentYear')} />}
      {!annual && onCloseList && <RentIcon icon="close" label="Zavřít seznam předpisů" onClick={()=>mobilePayments ? chooseQuick(null) : onCloseList()}/>}
      {annual && <RentIcon icon="close" label="Zavřít roční přehled" onClick={() => run('rentList')} />}
    </div>
  )
  const related=list.find(c=>c.id===relation)||list[0]
  const annualTools = (
    <div className="hb-tools">
      <input aria-label="Hledat" placeholder="Jednotka, nájemník, smlouva" value={query} onChange={e=>search(e.target.value)}/>
      <input type="number" aria-label="Rok" value={year} onChange={e=>pick(e.target.value)}/>
    </div>
  )
  if (planBill && (!b || !c || b.id !== planBill.id || b.sheet_id !== planBill.sheet || !b.confirmed)) {
    return (
      <div className="common-actions">
        <span role="status">
          {error || (board ? 'Předpis se změnil nebo již není dostupný.' : 'Načítám předpis…')}
        </span>
        {retry}<RentIcon icon="close" label="Zpět" onClick={back} />
      </div>
    )
  }
  const moves = b?.allocations?.filter(a=>!a.reversed) || []
  const receiptRows = (b?.history || [])
    .map((h) => ({
      id: h.id,
      raw: h,
      data: {
        Datum: fmt(h.date),
        Částka: money(h.amount),
        'Na předpis': money((cents(h.amount) - moves.filter(a=>!a.incoming && a.receipt===h.id).reduce((sum,a)=>sum+cents(a.amount),0))/100),
        Potvrzení: activeDocs.get(h.id)?.number || 'Nevystaveno',
        Odesláno: activeDocs.has(h.id) ? activeDocs.get(h.id)?.sent + '×' : '—',
        'Poslední odeslání': docTime(activeDocs.get(h.id)?.last),
        Vystaveno: docTime(activeDocs.get(h.id)?.issued),
        Způsob: methods[h.method || ''] || 'Neuvedeno',
        Poznámka: [
          h.note === 'HB128 · Excel plateb 2026 · způsob neuveden' ? 'Import z Excelu 2026' : h.note,
          ...moves.filter(a=>!a.incoming && a.receipt===h.id).map(a=>'Započteno na '+monthLabel(a.period)+' · '+money(a.amount))
        ].filter(Boolean).join(' · ') || '—',
      },
    }))
    // Započtení mění pokrytí předpisu. V součtu skutečných příjmů má nulovou hodnotu.
    .concat(moves.filter(a=>a.incoming).map(a=>({
      id:'allocation-'+a.id,
      raw:{id:'allocation-'+a.id,date:a.date,amount:0,actor:''},
      data:{
        Datum:fmt(a.date), Částka:'—', 'Na předpis':money(a.amount),
        Potvrzení:'—',Odesláno:'—','Poslední odeslání':'—',Vystaveno:'—',
        Způsob:'Započtení',Poznámka:'Uhrazeno přeplatkem platby '+monthLabel(a.period)+' · '+fmt(a.date)
      }
    })))
    .sort((a,b)=>a.raw.date.localeCompare(b.raw.date))
    .filter((r) => Object.values(r.data).join(' ').toLowerCase().includes(receiptQuery.toLowerCase()))
  const existingBill = newMonth && board?.bills.find(item => item.contract_id === newContract && item.period === newMonth + '-01')
  const content =
    mode === 'create' && writable && board ? (
      <section className="hb-rent detail-form">
        {error && <p role="alert">{error}</p>}
        <form
          className="detail-form__grid detail-form__grid--narrow"
          onSubmit={(e) => {
            e.preventDefault()
            const p = Object.fromEntries(new FormData(e.currentTarget))
            if (existingBill) {
              setMode('view')
              inspect(existingBill.id)
              return
            }
            void act(String(p.contract), 'create', p)
          }}
        >
          <div className="common-actions" style={{ gridColumn: '1 / -1' }}>
            <b style={{ marginRight: 'auto' }}>Nový předpis podle EL</b>
            <RentIcon type="submit" icon={existingBill ? 'eye' : 'save'} label={existingBill ? 'Otevřít existující předpis' : 'Vytvořit návrh'} disabled={busy} />
            <RentIcon icon="close" label="Zpět" disabled={busy} onClick={back} />
          </div>
          <label className="detail-form__field">
            Smlouva
            <select
              className="detail-form__input"
              name="contract"
              value={newContract}
              onChange={e => { chooseContract(e.target.value); warn('') }}
              required
            >
              <option value="">Vyberte smlouvu</option>
              {board.contracts
                .filter((x) => !x.archived && !x.readOnly)
                .map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.unit} · {x.tenant} · {x.number} · {phase(x)}
                  </option>
                ))}
            </select>
          </label>
          <label className="detail-form__field">
            Období
            <input
              className="detail-form__input"
              name="month"
              type="month"
              required
              value={newMonth}
              onChange={e => { chooseMonth(e.target.value); warn('') }}
            />
          </label>
          <label className="detail-form__field">
            {existingBill ? 'Předpis již existuje' : 'Splatnost podle smlouvy nebo vlastní'}
            {existingBill ? <output className="detail-form__input">{monthLabel(existingBill.period)} · {money(existingBill.rent + existingBill.services - (existingBill.bonus?.earned || 0))}</output> :
              <input className="detail-form__input" name="due" type="date" key={newContract+newMonth} />}
          </label>
        </form>
      </section>
    ) : b && c && view === 'payments' ? (
      <section className="hb-rent detail-form" key={b.id}>
        {error && <p role="alert">{error}</p>}
        {mode === 'statements' && canOpenStatement(b) && (
          <Statements
            monthlyOnly={contractPayments}
            id={b.id}
            close={() => {
              if (compact || contractPayments) back()
              else setMode('view')
              reload((v) => v + 1)
            }}
          />
        )}
        {mode === 'view' && (
          <BillForm
            key={receiptVisit}
            startAttachments={attachments}
            startReceipts={returnReceipts}
            bill={{ ...b, paymentStatus:state(b), sheet: b.sheet_id, reason: b.reason || null }}
            links={{ ...linkCells(b), ...(b.readOnly ? {Přístup:'Pouze čtení'} : {}), 'Stav smlouvy': phase(c), ...(b.allocations ? {
              'Přijato přímo':money(b.direct_paid??b.paid),'Započtení':money(b.allocated||0),'Doplaceno':fmt(resolved(b)||null)
            }:{}) }}
            approved={approvalTime(b)}
            readOnly={!editable(b)}
            onAction={() => {}}
            actions={
              <div className="common-actions">
                {canEditBill(b) && !planBill && (
                  <RentIcon icon="edit" label="Upravit" onClick={() => inspect(b.id, 'edit')} />
                )}
                {editable(b) && b.confirmed && !moves.length && !!b.history?.length && (
                  <RentIcon
                    icon="payments"
                    label={b.history.length === 1 ? 'Upravit přijatou platbu' : 'Vybrat úhradu k opravě'}
                    onClick={() => {
                      if (b.history?.length === 1) {
                        setReceipt(b.history[0].id)
                        setMode('correct')
                      } else {
                        findReceipt('')
                        visit((v) => v + 1)
                        showReceipts(true)
                      }
                    }}
                  />
                )}
                {canOpenStatement(b) && (
                  <RentIcon
                    icon="email"
                    label={contractPayments ? 'Připravit předpis k odeslání' : 'Předpis, bonus a roční vyúčtování'}
                    onClick={() => setMode('statements')}
                  />
                )}
          {b?.allocations && b.tenant_id && !b.archived && <RentIcon icon="wallet" label="Saldo a započtení" onClick={()=>showAccount(b.id)}/>}
                {canPay && <RentIcon icon="add" label="Zapsat úhradu" onClick={() => inspect(b.id, 'pay')} />}
                <RentIcon icon="close" label="Zpět" disabled={busy} onClick={back} />
              </div>
            }
            qr={
              !c.archived &&
              b.valid &&
              b.confirmed &&
              b.balance > 0 &&
              c.iban &&
              c.vs && <PaymentQR rent={{recipient:b.owner_name,unit:b.unit_name,period:b.period}} account={c.iban} vs={c.vs} ss={b.period.slice(5,7) + b.period.slice(0,4)} amount={b.balance} />
            }
            receipts={
              <PaymentList
                scope="080.receipts"
                amounts={receiptRows.map((r) => ({ id:r.id, rent: 0, services: 0, paid: r.raw.amount }))}
                sums={{ Částka: 'paid' }}
                filterValue={receiptQuery}
                onFilterChange={(v) => {
                  findReceipt(v)
                  setReceipt(undefined)
                }}
                filterPlaceholder="Hledat úhradu"
                selectedId={receiptId}
                onRowClick={(r) => setReceipt(String(r.id))}
                onRowDoubleClick={(r) => {
                  setReceipt(String(r.id))
                  if (String(r.id).startsWith('allocation-')) showAccount(b.id)
                  else setMode('receipt')
                }}
                toolbarRightSlot={
                  <div className="common-actions">
                    {canPay && (
                      <RentIcon icon="add" label="Nová úhrada" onClick={() => inspect(b.id, 'pay')} />
                    )}
                    <RentIcon
                      icon="eye"
                      label="Zobrazit úhradu"
                      disabled={!correction && !String(receiptId).startsWith('allocation-')}
                      onClick={() => correction ? setMode('receipt') : showAccount(b.id)}
                    />
                    {documentsAllowed(b) && (
                      <RentIcon
                        icon="file"
                        label="Potvrzení o přijetí platby"
                        disabled={!correction}
                        onClick={() => setMode('document')}
                      />
                    )}
                    {editable(b) && (
                      <RentIcon
                        icon="edit"
                        disabled={!!b.allocations?.some(a=>!a.reversed) || !correction} label={b.allocations?.some(a=>!a.reversed)?"Nejdřív vraťte započtení":"Opravit úhradu"}
                        onClick={() => setMode('correct')}
                      />
                    )}
                  </div>
                }
                columns={[
                  'Datum',
                  'Na předpis',
                  'Způsob',
                  'Poznámka',
                  'Částka',
                  'Potvrzení',
                  'Odesláno',
                  'Poslední odeslání',
                  'Vystaveno',
                ].map((key) => ({
                  key,
                  label: key,
                  width: key === 'Poznámka' ? 320 : 150,
                }))}
                rows={receiptRows}
                emptyText="Žádné úhrady ve výběru."
              />
            }
            system={
              !!b.changes?.length && (
                <ListView settingsKey="RentTile.lines"
                  filterValue=""
                  onFilterChange={() => {}}
                  toolbarLeftSlot={<b>Historie oprav</b>}
                  columns={['Datum', 'Důvod', 'Původně', 'Nově', 'Účet'].map((key) => ({
                    key,
                    label: key,
                    width: 240,
                  }))}
                  rows={b.changes.map((x, id) => ({
                    id,
                    data: {
                      Datum: new Date(x.date).toLocaleString('cs-CZ'),
                      Důvod: x.reason,
                      Původně: describe(x.before),
                      Nově: describe(x.after),
                      Účet: x.actor,
                    },
                  }))}
                />
              )
            }
          />
        )}
        {mode === 'document' && correction && documentsAllowed(b) && (
          <ReceiptDocument
            key={correction.id}
            id={correction.id}
            changed={() => refreshDocs((n) => n + 1)}
            close={() => {
              if (compact) back()
              else { showReceipts(true); setMode('view') }
            }}
          />
        )}
        {mode === 'receipt' && correction && (
          <section className="detail-form__section">
            <div className="common-actions">
              {documentsAllowed(b) && (
                <RentIcon
                  icon="file"
                  label="Potvrzení o přijetí platby"
                  onClick={() => setMode('document')}
                />
              )}
              {editable(b) && (
                <RentIcon icon="edit" disabled={!!b.allocations?.some(a=>!a.reversed) || !correction} label={b.allocations?.some(a=>!a.reversed)?"Nejdřív vraťte započtení":"Opravit úhradu"} onClick={() => setMode('correct')} />
              )}
              <RentIcon
                icon="close"
                label="Zavřít úhradu"
                onClick={() => {
                  showReceipts(true)
                  setMode('view')
                }}
              />
            </div>
            <div className="detail-form__grid detail-form__grid--narrow">
              {[
                ['Datum úhrady', fmt(correction.date)],
                ['Částka', money(correction.amount)],
                ['Způsob úhrady', methods[correction.method || ''] || 'Neuvedeno'],
                ['Poznámka', correction.note || '—'],
              ].map(([label, value]) => (
                <label key={label} className="detail-form__field">
                  {label}
                  <input className="detail-form__input detail-form__input--readonly" readOnly value={value} />
                </label>
              ))}
            </div>
          </section>
        )}
        {editable(b) &&
          mode !== 'view' &&
          mode !== 'statements' &&
          mode !== 'receipt' &&
          mode !== 'document' && (
            <>
              <form
                className="detail-form__section detail-form__grid detail-form__grid--narrow"
                onSubmit={(e) => {
                  e.preventDefault()
                  const form = e.currentTarget
                  const p = Object.fromEntries(new FormData(form))
                  if (
                    mode === 'pay' &&
                    !window.confirm(
                      (b.balance<=0?'Předpis je již uhrazen. Zapsat další příjem ':'Zapsat skutečně přijatou úhradu ') + p.amount + ' Kč pro ' + c.number + '?',
                    )
                  )
                    return
                  if (mode === 'pay' && !form.dataset.key) form.dataset.key = crypto.randomUUID()

                  const reviewCredit = p.reviewCredit === 'on'
                  delete p.reviewCredit
                  const saveDraft =
                    (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'draft'
                  void act(b.id, mode === 'edit' && !b.confirmed ? (saveDraft ? 'draft' : 'confirm') : mode, {
                    revision: b.changes?.length || 0,
                    expectedPaid: b.direct_paid ?? b.paid,
                    extraPayment: mode==='pay' && b.balance<=0,
                    allowCredit: paying && Number(p.amount) > b.balance + (correction?.amount || 0),
                    receipt: mode === 'correct' ? receiptId : undefined,
                    ...p,
                    key: form.dataset.key,
                  }, reviewCredit)
                }}
              >
                <div className="common-actions" style={{ gridColumn: '1 / -1' }}>
                  <b style={{ marginRight: 'auto' }}>
                    {mode === 'correct' ? 'Oprava úhrady' : paying ? 'Nová úhrada' : 'Úprava předpisu'}
                  </b>
                  {draft && (
                    <RentIcon type="submit" icon="save" value="draft" label="Uložit návrh" disabled={busy} />
                  )}
                  <RentIcon
                    type="submit"
                    icon={draft ? 'check' : 'save'}
                    disabled={busy}
                    label={
                      mode === 'pay'
                        ? 'Přidat úhradu'
                        : mode === 'correct'
                          ? 'Uložit opravu'
                          : b.confirmed
                            ? 'Uložit změny'
                            : 'Potvrdit předpis'
                    }
                  />
                  <RentIcon
                    icon="close"
                    label="Zrušit změny"
                    disabled={busy}
                    onClick={() => {
                      if (mode === 'correct') {
                        showReceipts(true)
                        setMode('view')
                      } else if (compact) back()
                      else inspect(b.id)
                    }}
                  />
                </div>
                {paying ? (
                  <>
                    <PaymentFields hasDebt={!!board && !!b.allocations && accountRows(board,b).some(x=>
                      x.valid && x.confirmed && !x.settled && canApply(b,x))} key={b.id+':'+(correction?.id||'new')} bill={b} correction={correction} />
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
                      {b.full_month
                        ? 'Důvod změny (při úpravě povinný)'
                        : 'Neúplný měsíc · ověřte částku a uveďte důvod'}
                      <input
                        className="detail-form__input"
                        name="reason"
                        maxLength={500}
                        required={b.confirmed || !b.full_month}
                      />
                    </label>
                  </>
                )}
              </form>
            </>
          )}
      </section>
    ) : (
      <div className={tenantId?"hb-rent hb-tenant-list":!embedded&&!annual?"hb-rent hb-full-list":"hb-rent"}>
        {ListActions ? <ListActions actions={annual ? {
          close: () => run('rentList'),
        } : {
          rentBatch: writable ? ()=>openBatch(true) : undefined,
          rentReview: writable ? () => openReview(true) : undefined,
          add: writable && board?.contracts.some(x => !x.archived && !x.readOnly) ? () => run('add') : undefined,
          view: chosen ? () => run('view') : undefined,
          rentAttachments: chosen && !chosen.readOnly ? () => { inspect(chosen.id); openAttachments(true) } : undefined,
          rentAccount: chosen?.allocations && chosen.tenant_id && !chosen.archived ? () => showAccount(chosen.id) : undefined,
          edit: writable && canEditBill(chosen) ? () => run('edit') : undefined,
          rentPay: writable && !chosen?.readOnly ? () => run('rentPay') : undefined,
          rentYear: () => run('rentYear'),
          close: mobilePayments ? () => chooseQuick(null) : onCloseList,
        }}/> : annual && tableActions}
        {annual && annualTools}
        {error && <p role="alert">{error}{retry}</p>}
        {!board && !error && 'Načítám…'}
        {board && (
          <>
            {unitId && view!=='payments' ? <>
              <ListView settingsKey={'relations-'+view} columns={['Smlouva','Nájemník','Od','Do','Stav'].map(key=>({key,label:key,width:180}))}
               rows={list.map(c=>({id:c.id,data:{Smlouva:c.number,Nájemník:c.tenant,Od:fmt(c.start),Do:fmt(c.end),Stav:c.status}}))}
               filterValue={query} onFilterChange={search} selectedId={related?.id} onRowClick={r=>selectRelation(String(r.id))}
               toolbarRightSlot={<label><input type="checkbox" checked={history} onChange={e=>show(e.target.checked)}/> Zobrazit historii</label>}/>
              {related&&<section className="detail-form__section"><div className="detail-form__grid detail-form__grid--narrow">
                {Object.entries({Smlouva:related.number,Nájemník:related.tenant,Jednotka:related.unit,Stav:related.status,'Platí od':fmt(related.start),'Platí do':fmt(related.end)}).map(([k,v])=><label key={k}>{k}<input readOnly className="detail-form__input" value={v}/></label>)}
              </div></section>}
            </> : view !== 'payments' ? (
              <details open>
                <summary>{unitId ? 'Historie a platnost' : 'Platební údaje, QR a rozesílka'}</summary>
                {list.map((c) => (
                  <details key={c.id} open={!!contractId}>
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
                    {!c.archived && !c.readOnly && <DeliveryForm contract={c} editable={!!settings}
                      busy={busy} saved={savedPreference===c.id} submit={data=>act(c.id,'preference',data)} />}
                  </details>
                ))}
                {!list.length && 'Žádné dostupné smlouvy.'}
              </details>
            ) : null}

            {contractId && board && view==='payments' && !annual && <ContractBalance items={board.bills.filter(x=>x.contract_id===contractId&&!x.archived)}/>}
            {view === 'payments' && !annual && (
              <PaymentList
                scope={
                  '080.' +
                  (contractId
                    ? 'contract'
                    : unitId
                      ? 'unit'
                      : tenantId
                        ? 'tenant'
                        : embedded
                          ? 'embedded'
                          : 'payments')
                }
                onReturn={canResume && !embedded && !unitId ? () => reload(n => n + 1) : undefined}
                onVisibleRows={limitRows}
                amounts={bills.filter((x) => x.confirmed && x.valid)}
                sums={{
                  total: 'total',
                  paid: 'paid',
                  balance: 'balance',
                  rent: 'rent',
                  services: 'services',
                }}
                toolbarRightSlot={ListActions ? undefined : tableActions}
                showArchived={archive}
                onShowArchivedChange={ListActions ? setArchive : undefined}
                showArchivedLabel="Zobrazit archivní"
                columns={columns.map((column) => ({
                  ...column,
                  sortable: true,
                }))}
                filterValue={query}
                onFilterChange={search}
                filterPlaceholder="Jednotka, nájemník, smlouva"
                selectedId={chosen?.id}
                onRowClick={(r) => select(r.raw!.id)}
                onRowDoubleClick={(r) => inspect(r.raw!.id)}
                sort={sort}
                onSortChange={sortBy}
                emptyText="Žádné předpisy ve výběru."
                tableWrapperMaxHeight={tenantId?"calc(var(--table-header-h) + var(--table-row-h) * 5 + 2px)":undefined}
                rows={rows.map((x) => ({
                  id: x.id,
                  raw: x,
                  missing: missingPaymentData(x),
                  data: {
                    unit_name: (
                      <button type="button" className="hb-open" onClick={() => inspect(x.id)}>
                        {x.unit_name}
                      </button>
                    ),
                    tenant_name: x.tenant_name,
                    period: x.period.slice(5, 7) + '/' + x.period.slice(0, 4),
                    due: fmt(x.due),
                    rent: money(x.rent),
                    services: money(x.services),
                    total: money(x.total),
                    paid: money(x.paid),resolved:fmt(x.resolved||null),direct_paid:money(x.direct_paid??x.paid),allocated:money(x.allocated||0),
                    balance: money(x.balance),
                    status: <strong className={x.balance ? 'pending' : ''}>{x.status}</strong>,
                    number: x.number,
                    approved_at: approvalTime(x),
                    deliveryMode: x.deliveryMode,
                    sheet_number: linkCells(x).EL,
                    property_name: x.property_name || '—',
                    owner_name: x.owner_name || '—',

                    phase: x.phase,
                  },
                }))}
              />
            )}
            {tenantId && !annual && chosen && <>
              <div className="hb-inline-detail"><BillForm key={chosen.id} bill={{...chosen,sheet:chosen.sheet_id,reason:chosen.reason??null}}
                approved={approvalTime(chosen)} links={linkCells(chosen)} readOnly onAction={()=>{}}/></div>
              {!chosen.archived && chosen.allocations && <AccountSummary items={accountRows(board,chosen)}/>}
            </>}
            {view === 'payments' && annual && <SettlementPreview bills={bills} year={year} />}
            {view === 'payments' && annual && (
              <div className="hb-scroll">
                <table aria-label="Měsíční přehled">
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
                                    {money(b.rent + b.services - (b.bonus?.earned || 0))}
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
  return planBill || embedded || unitId ? (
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

function PaymentFields({hasDebt,bill,correction}:{hasDebt:boolean;bill:Bill;correction?:Receipt}) {
  const [date,setDate]=useState(correction?.date || today())
  const [amount,setAmount]=useState(String(correction?.amount ?? (bill.balance>0?bill.balance:'')))
  const cents=(n:number)=>Math.round(n*100)
  const gross=cents(bill.rent)+cents(bill.services)
  const paid=cents(bill.paid)-cents(correction?.amount||0)
  const incoming=cents(Number(amount))
  const bonus=bill.bonus
  // Match hb_rent.bonus_value, excluding the original receipt during correction.
  const possible=bonus && !bonus.blocked && bonus.deadline<=bill.due &&
    bonus.amount<=bill.rent && (!bonus.debt_free || !bonus.debt) ? cents(bonus.amount) : 0
  const early=bonus ? (bill.history||[]).reduce((sum,r)=>
    r.id!==correction?.id && r.date<=bonus.deadline ? sum+cents(r.amount) : sum,0) + (bill.allocations||[]).reduce((sum,a)=>
    !a.reversed && a.date<=bonus.deadline ? sum+(a.incoming?1:-1)*cents(a.amount) : sum,0) : 0
  const timely=bonus && date<=bonus.deadline ? incoming : 0
  const earned=early+timely>=gross-possible ? possible : 0
  const remaining=gross-earned-paid-incoming
  const valid=date && date<=today() && incoming>0 && incoming<=99999999999999 && Math.abs(Number(amount)*100-incoming)<0.001
  return <>
    <h3 className="detail-form__section-title" style={{gridColumn:'1/-1'}}>Údaje předpisu</h3>
    {[
      ['Nájemník',bill.tenant_name],['Jednotka',bill.unit_name],
      ['Období',bill.period.slice(5,7)+'/'+bill.period.slice(0,4)],['Splatnost',fmt(bill.due)],
      ['Předepsáno',money(gross/100)],['Přiznaná sleva',money(bonus?.earned||0)],
      ['Již uhrazeno',money(bill.paid)],[bill.balance<0?'Stávající přeplatek':'Zbývá uhradit',money(Math.abs(bill.balance))]
    ].map(([label,value])=><label key={label} className="detail-form__field">{label}
      <input className="detail-form__input" value={value} readOnly />
    </label>)}
    <h3 className="detail-form__section-title" style={{gridColumn:'1/-1'}}>Údaje úhrady</h3>
    <label className="detail-form__field">
      Datum úhrady
      <input
        className="detail-form__input"
        name="date"
        type="date"
        value={date} onChange={e=>setDate(e.target.value)}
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
        max="999999999999.99"
        value={amount} onChange={e=>setAmount(e.target.value)}
        required
      />
    </label>

    <label className="detail-form__field">
      Způsob úhrady
      <select
        className="detail-form__input"
        name="method"
        defaultValue={correction?.method || ''}
      >
        <option value="">Neuvedeno</option>
        {Object.entries(methods).map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </select>
    </label>
    <label className="detail-form__field">
      Poznámka
      <input
        className="detail-form__input"
        name="note"
        maxLength={500}
        defaultValue={correction?.note || ''}
      />
    </label>
    {correction && (
      <label className="detail-form__field">
        Důvod opravy
        <input className="detail-form__input" name="reason" maxLength={500} />
      </label>
    )}
    {valid && remaining<0 && (hasDebt ?
      <label className="detail-form__field" style={{gridColumn:'1/-1'}}>
        Jak použít přeplatek?
        <select className="detail-form__input" name="reviewCredit" required defaultValue="">
          <option value="" disabled>Vyberte možnost</option>
          <option value="keep">Ponechat jako volný přeplatek</option>
          <option value="on">Po uložení vybrat předpis a částku</option>
        </select>
      </label> :
      <span style={{gridColumn:'1/-1'}}>Přeplatek zůstane volný. Až bude dostupný další schválený předpis, můžete ho použít v saldu.</span>)}

    <output style={{gridColumn:'1/-1'}} aria-live="polite">
      {valid ? <>
        {bonus && <div>Sleva po uložení {money(earned/100)} · termín {fmt(bonus.deadline)}</div>}
        <span style={{fontWeight:600,color:remaining<0?'#2563eb':remaining>0?'#b45309':'#047857'}}>
          {remaining<0?'Přeplatek '+money(-remaining/100):remaining>0?'Zbývá doplatit '+money(remaining/100):'Plně uhrazeno'}
        </span>
      </> : 'Zkontrolujte datum a částku úhrady.'}
    </output>
  </>
}


const deliveryLabels = {
  manual: 'Ručně',
  monthly: 'Automaticky každý měsíc',
  off: 'Nezasílat',
  legacy: 'Původní režim po dvou zpožděních ze tří',
}
function DeliveryForm({contract:c,editable,busy,saved,submit}:{
  contract:Contract;editable:boolean;busy:boolean;saved:boolean;submit:(p:Record<string,unknown>)=>void
}) {
  const [mode,setMode]=useState(c.mailMode || 'manual')
  const [warning,warn]=useState('')
  const [changed,dirty]=useState(false)
  const monthly=mode==='monthly'
  if(!c.mailMode) return <p role="status">Pro nastavení zasílání je potřeba SQL 142.</p>
  return <form className="detail-form__section detail-form__grid detail-form__grid--narrow"
    onChange={()=>{dirty(true);warn('')}}
    onSubmit={event=>{
      event.preventDefault()
      event.stopPropagation()
      if(!editable || mode==='legacy' || busy)return
      const data=new FormData(event.currentTarget)
      const raw=String(data.get('iban')||'').trim()
      const vs=String(data.get('vs')||'').trim()
      const iban=raw?czIban(raw):''
      if((raw||vs) && (!iban||!/^\d{1,10}$/.test(vs)))return warn('Pro QR zadejte ověřený IBAN i variabilní symbol.')
      submit({mode,tenant:c.tenantKey,iban,vs,contact:String(data.get('contact')||'').trim(),consent:data.has('consent')})
    }}>
    <div className="common-actions" style={{gridColumn:'1/-1'}}>
      <b style={{marginRight:'auto'}}>Zasílání předpisů</b>
      {editable && <RentIcon icon="save" label="Uložit nastavení zasílání" type="submit" disabled={busy || mode==='legacy'}/>}
    </div>
    <label className="detail-form__field">Způsob zasílání
      <select className="detail-form__input" value={mode} disabled={!editable||busy} onChange={e=>setMode(e.target.value as typeof mode)}>
        {Object.entries(deliveryLabels).filter(([id])=>id!=='legacy'||c.mailMode==='legacy').map(([id,label])=>
          <option value={id} key={id}>{label}</option>)}
      </select>
    </label>
    {monthly && <label className="detail-form__field">E-mail z karty nájemníka
      <input className="detail-form__input" type="email" name="contact" required readOnly={!editable} defaultValue={c.contact?.includes('@')?c.contact:''}/>
    </label>}
    {mode!=='off' && <>
      <label className="detail-form__field">IBAN pronajímatele pro QR
        <input className="detail-form__input" name="iban" readOnly={!editable||c.delegated} defaultValue={c.iban||''}/>
      </label>
      <label className="detail-form__field">Variabilní symbol
        <input className="detail-form__input" name="vs" readOnly={!editable||c.delegated} defaultValue={c.vs||''}/>
      </label>
    </>}
    {monthly && <small style={{gridColumn:'1/-1'}}>První den v měsíci odešle aktivní služba schválený předpis na další měsíc. Bez ověřeného účtu a VS odejde PDF bez platebního QR.</small>}
    {monthly && editable && <label style={{gridColumn:'1/-1'}}><input type="checkbox" required name="consent"/> Ověřil jsem e-mail a souhlas se zasíláním.</label>}
    {mode==='off' && <small>Potvrzení úhrad lze dál odesílat.</small>}
    {saved && !changed && <span role="status">Nastavení uloženo.</span>}
    {warning && <span role="alert">{warning}</span>}
  </form>
}
type Movement = {
  id: string
  receipt: string
  incoming: boolean
  date: string
  period: string
  created: string
  reversed: string | null
  amount: number
}
const monthLabel = (s: string) => s.slice(5, 7) + '/' + s.slice(0, 4)
function accountRows(board: Board, anchor: Bill) {
  return board.bills.filter(
    (x) =>
      anchor.tenant_id &&
      x.tenant_id === anchor.tenant_id &&
      x.owner_id === anchor.owner_id &&
      x.unit_id === anchor.unit_id &&
      !x.archived,
  )
}
const cents = (n: number) => Math.round(n * 100)
function resolved(x: Bill) {
  if (x.balance > 0 || !x.confirmed || !x.valid) return ''
  const moves = x.allocations?.filter((a) => !a.reversed) || []
  const entries = [
    ...(x.history || []).map((r) => ({
      date: r.date,
      amount:
        cents(r.amount) -
        moves.filter((a) => !a.incoming && a.receipt === r.id).reduce((s, a) => s + cents(a.amount), 0),
    })),
    ...moves.filter((a) => a.incoming).map((a) => ({ date: a.date, amount: cents(a.amount) })),
  ]
  let remaining = cents(x.paid + x.balance)
  for (const entry of entries.sort((a, b) => a.date.localeCompare(b.date))) {
    remaining -= entry.amount
    if (remaining <= 0) return entry.date
  }
  return x.last_paid || ''
}
function AccountSummary({ items, open }: { items: Bill[]; open?: () => void }) {
  const active = items.filter((x) => x.confirmed && x.valid)
  const overdue = active.filter((x) => x.due && x.due < today())
  const debt = overdue.reduce((s, x) => s + Math.max(0, x.balance), 0)
  const credit = active.reduce((s, x) => s + Math.max(0, -x.balance), 0)
  const late = overdue
    .map((x) => (resolved(x) > x.due ? resolved(x) : ''))
    .filter(Boolean)
    .sort()
  const uncertain = items.some((x) => !x.due || (x.due < today() && (!x.confirmed || !x.valid)))
  return (
    <section className="detail-form__section">
      <div className="hb-document-header">
        <strong>
          {items[0].unit_name} · {items[0].tenant_name}
        </strong>
        <strong className={debt || uncertain ? 'pending' : ''}>
          {debt
            ? 'Po splatnosti ' + money(debt)
            : uncertain
              ? 'Nutná kontrola předpisů'
              : 'Bez dluhu po splatnosti'}
        </strong>
        {open && <RentIcon icon="wallet" label="Saldo a započtení" onClick={open} />}
      </div>
      <div className="detail-form__grid detail-form__grid--narrow">
        {Object.entries({
          'Předepsáno do dneška': money(
            active.filter((x) => x.due && x.due <= today()).reduce((s, x) => s + x.paid + x.balance, 0),
          ),
          'Přijato celkem': money(active.reduce((s, x) => s + (x.direct_paid ?? x.paid), 0)),
          'Volný přeplatek': money(credit),
          'Zbývá do splatnosti': money(
            active.filter((x) => x.due >= today()).reduce((s, x) => s + Math.max(0, x.balance), 0),
          ),
          'Doplaceno po splatnosti': late.length,
          'Poslední doplacení': fmt(late.at(-1) || null),
        }).map(([k, v]) => (
          <label className="detail-form__field" key={k}>
            {k}
            <input className="detail-form__input" readOnly value={v} />
          </label>
        ))}
      </div>
    </section>
  )
}
function canApply(source: Bill, target: Bill) {
  return target.balance > 0 && !!target.due && (target.period > source.period ||
    (target.period < source.period && target.due <= today()))
}
function allocationChoices(items: Bill[]) {
  const active = items.filter((x) => x.confirmed && x.valid && !x.settled)
  const debts = active
    .filter((x) => x.balance > 0 && x.due)
    .sort((a, b) => a.due.localeCompare(b.due))
  const sources = active.filter(x=>x.balance<0).sort((a,b)=>a.period.localeCompare(b.period)).flatMap((x) => {
    let sum = 0
    return [...(x.history || [])].sort((a,b)=>a.date.localeCompare(b.date)).flatMap((r) => {
      sum += cents(r.amount)
      const used = (x.allocations || [])
        .filter((a) => !a.incoming && !a.reversed && a.receipt === r.id)
        .reduce((s, a) => s + cents(a.amount), 0)
      const left = Math.min(
        -cents(x.balance),
        Math.min(cents(r.amount), sum - cents(x.paid + x.balance)) - used,
      )
      return left > 0 && r.date <= today() && debts.some((d) => canApply(x,d)) ? [{ x, r, left }] : []
    })
  })
  return { debts, sources }
}

type Handover = {
  id: string
  source: string
  target: string
  amount: number
  created: string
  proof?: string
  allocation?: string
  cancelled?: string
}
function ContractHandover({
  board,
  anchor,
  refresh,
  close,
}: {
  board: Board
  anchor: Bill
  refresh: () => void
  close: () => void
}) {
  const [withCancelled, includeCancelled] = useState(false)
  const [entries, setEntries] = useState<Handover[]>()
  const [error, warn] = useState('')
  const [busy, lock] = useState(false)
  const [other, choose] = useState('')
  const [selected, select] = useState('')
  const [revision, reload] = useState(0)
  const [query, search] = useState('')
  const [receipt, pick] = useState('')
  const [proof, describe] = useState('')
  const [verified, verify] = useState(false)
  const [amount, edit] = useState('')
  const contracts = board.contracts
  const current = contracts.find((c) => c.id === anchor.contract_id)
  const bills = board.bills.filter((b) => b.owner_id === anchor.owner_id && b.unit_id === anchor.unit_id)
  const credit = anchor.balance < 0
  const following = bills.filter(
    (b) =>
      b.valid &&
      b.confirmed &&
      !b.settled &&
      !b.archived &&
      b.contract_id !== anchor.contract_id &&
      (!credit || b.balance > 0) &&
      contracts.some(
        (c) =>
          c.id === b.contract_id &&
          current?.end &&
          Date.parse(c.start) - Date.parse(current.end) === 86400000,
      ),
  )
  const linked = following.find((x) => x.id === other)
  const max = credit ? Math.min(-anchor.balance, linked?.balance || 0) : anchor.balance
  const entry = entries?.find((x) => x.id === selected)
  const src = bills.find((x) => x.id === entry?.source)
  const dst = bills.find((x) => x.id === entry?.target)
  const needsProof = src?.tenant_id !== dst?.tenant_id
  const label = (b?: Bill) =>
    b ? [b.tenant_name, b.cislo_smlouvy, monthLabel(b.period)].join(' · ') : 'Nedostupný předpis'
  const valid = !!entry && !!src && !!dst && -src.balance >= entry.amount && dst.balance >= entry.amount
  function reset(id = '') {
    select(id)
    pick('')
    describe('')
    verify(false)
    warn('')
  }
  useEffect(() => {
    let live = true
    async function read() {
      try {
        const { data, error } = await supabase.rpc('rent_handover', {
          p_op: 'list',
          p: { contract: anchor.contract_id },
        })
        if (error || !Array.isArray(data)) throw Error()
        if (live) setEntries(data)
      } catch {
        if (live) warn('Převody se nepodařilo načíst. Ověřte instalaci migrace 148.')
      }
    }
    void read()
    return () => {
      live = false
    }
  }, [anchor.contract_id, revision])
  async function send(op: 'plan' | 'apply' | 'cancel') {
    if (busy) return
    const p =
      op === 'plan'
        ? { source: credit ? anchor.id : other, target: credit ? other : anchor.id, amount: Number(amount) }
        : { id: selected, receipt, proof, verified }
    if (
      op !== 'plan' &&
      !window.confirm(
        (op === 'apply' ? 'Započíst ' : 'Zrušit převod ') +
          money(entry!.amount) +
          '? ' +
          label(src) +
          ' → ' +
          label(dst),
      )
    )
      return
    lock(true)
    warn('')
    try {
      const { data, error } = await supabase.rpc('rent_handover', { p_op: op, p })
      if (error) {
        warn(error.code === 'P0001' ? error.message : 'Převod se nezdařil. Ověřte existující návrhy.')
        return
      }
      if (op === 'plan') {
        reset(data)
        choose('')
        edit('')
        reload((n) => n + 1)
      } else if (op === 'cancel' && !entry?.allocation) {
        reset()
        reload((n) => n + 1)
      } else {
        close()
        refresh()
      }
    } catch {
      warn('Přerušeno spojení. Před opakováním zkontrolujte historii.')
    } finally {
      lock(false)
    }
  }
  return (
    <section className="detail-form__section">
      <div className="hb-document-header">
        <strong>Převody mezi smlouvami · {anchor.unit_name}</strong>
        <RentIcon icon="close" label="Zpět" disabled={busy} onClick={close} />
      </div>
      {error && (
        <p role="alert">
          {error}{' '}
          <button
            type="button"
            onClick={() => {
              warn('')
              reload((n) => n + 1)
            }}
          >
            Obnovit
          </button>
        </p>
      )}
      {entries && (
        <>
          <ListView
            settingsKey="RentTile.handover"
            showArchived={withCancelled}
            showArchivedLabel={`Zobrazit zrušené (${entries.filter(x => x.cancelled).length})`}
            onShowArchivedChange={entries.some(x => x.cancelled) ? value => {
              if (entry?.cancelled) reset()
              includeCancelled(value)
            } : undefined}
            filterValue={query}
            onFilterChange={search}
            selectedId={selected}
            onRowClick={(r) => {
              if (!busy) reset(String(r.id))
            }}
            columns={['Stav', 'Částka', 'Z úhrady', 'Na předpis', 'Podklad', 'Založeno'].map((key) => ({
              key,
              label: key,
              width: key === 'Částka' ? 125 : 230,
            }))}
            rows={entries.filter(x => withCancelled || !x.cancelled).map((x) => ({
              id: x.id,
              data: {
                Stav: x.cancelled ? 'Storno' : x.allocation ? 'Započteno' : 'Návrh bez vlivu na saldo',
                Částka: money(x.amount),
                'Z úhrady': label(bills.find((b) => b.id === x.source)),
                'Na předpis': label(bills.find((b) => b.id === x.target)),
                Podklad: x.proof || '—',
                Založeno: new Date(x.created).toLocaleString('cs-CZ'),
              },
            }))}
          />
          {entry ? (
            <fieldset className="detail-form__section" disabled={busy}>
              <div className="hb-document-header">
                <strong>{money(entry.amount)}</strong>
                {!entry.cancelled && !entry.allocation && (
                  <RentIcon
                    icon="save"
                    label="Započíst úhradu"
                    disabled={!valid || !receipt || (needsProof && (!verified || proof.trim().length < 5))}
                    onClick={() => send('apply')}
                  />
                )}
                {!entry.cancelled && (
                  <RentIcon
                    icon="history"
                    label={entry.allocation ? 'Vrátit započtení' : 'Zrušit návrh'}
                    onClick={() => send('cancel')}
                  />
                )}
                <RentIcon icon="close" label="Zavřít detail převodu" onClick={() => reset()} />
              </div>
              <p>
                {label(src)} → {label(dst)}
              </p>
              {!entry.cancelled &&
                !entry.allocation &&
                (valid ? (
                  <div className="detail-form__grid detail-form__grid--narrow">
                    <label>
                      Přijatá úhrada
                      <select
                        className="detail-form__input"
                        value={receipt}
                        onChange={(e) => pick(e.target.value)}
                      >
                        <option value="">Vyberte úhradu</option>
                        {src?.history?.map((r) => (
                          <option key={r.id} value={r.id}>
                            {fmt(r.date)} · {money(r.amount)}
                          </option>
                        ))}
                      </select>
                    </label>
                    {needsProof && (
                      <>
                        <label>
                          Odkaz nebo číslo dohody
                          <input
                            className="detail-form__input"
                            maxLength={300}
                            value={proof}
                            onChange={(e) => describe(e.target.value)}
                          />
                        </label>
                        <label>
                          <input
                            type="checkbox"
                            checked={verified}
                            onChange={(e) => verify(e.target.checked)}
                          />{' '}
                          Ověřil jsem doložený souhlas s použitím úhrady mezi nájemníky
                        </label>
                      </>
                    )}
                  </div>
                ) : (
                  <p role="status">
                    Zkontrolujte zbývající dluh a volný přeplatek. Do započtení zůstává dluh u původní
                    smlouvy.
                  </p>
                ))}
            </fieldset>
          ) : following.length &&
            anchor.balance !== 0 &&
            anchor.valid &&
            anchor.confirmed &&
            !anchor.settled ? (
            <fieldset disabled={busy} className="detail-form__section">
              <div className="hb-document-header">
                <strong>
                  {credit ? 'Přeplatek na další smlouvu' : 'Doplatek z navazující smlouvy'} · {label(anchor)}
                </strong>
                <RentIcon
                  icon="save"
                  label="Uložit návrh převodu"
                  disabled={!linked || !(Number(amount) > 0 && Number(amount) <= max)}
                  onClick={() => send('plan')}
                />
              </div>
              <div className="detail-form__grid detail-form__grid--narrow">
                <label>
                  {credit ? 'Cílový předpis' : 'Předpis pro přijetí doplatku'}
                  <select
                    className="detail-form__input"
                    value={other}
                    onChange={(e) => {
                      choose(e.target.value)
                      edit('')
                    }}
                  >
                    <option value="">Vyberte navazující smlouvu a měsíc</option>
                    {following.map((b) => (
                      <option key={b.id} value={b.id}>
                        {label(b)} · zbývá {money(b.balance)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Částka návrhu v Kč
                  <input
                    className="detail-form__input"
                    type="number"
                    step="0.01"
                    min="0.01"
                    max={max}
                    value={amount}
                    onChange={(e) => edit(e.target.value)}
                  />
                </label>
              </div>
              <small>Interní návrh nemění saldo ani předpisy a nikomu se neodesílá.</small>
            </fieldset>
          ) : (
            <p>Nový návrh založíte u nevyrovnaného předpisu předchozí smlouvy.</p>
          )}
        </>
      )}
    </section>
  )
}

function AccountPanel({
  board,
  preferredReceipt,
  items,
  anchor,
  close,
  refresh,
}: {
  board: Board
  items: Bill[]
  anchor: Bill
  preferredReceipt: string
  close: () => void
  refresh: () => void
}) {
  const [transfer, showTransfer] = useState(false)
  const [receipt, pick] = useState(preferredReceipt)
  const [target, select] = useState(anchor.balance > 0 ? anchor.id : '')
  const [amount, edit] = useState('')
  const [busy, lock] = useState(false)
  const [error, warn] = useState('')
  const [query, search] = useState('')
  const [withReversed, includeReversed] = useState(false)
  const [movementQuery, searchMovements] = useState('')
  const { debts, sources } = allocationChoices(items)
  const suggested = sources.find(s => canApply(s.x,anchor) && debts.some(d=>d.id===anchor.id))
  const source =
    receipt ? sources.find((s) => s.r.id === receipt) : sources.find((s) => s.x.id === anchor.id) || suggested
  const options = debts.filter((x) => source && canApply(source.x,x))
  const dst = options.find((x) => x.id === target) || options[0]
  const max = dst && source ? Math.min(source.left, cents(dst.balance)) / 100 : 0
  const value = amount === '' ? max : Number(amount)
  async function save(undo?: string) {
    if (!undo && (!source || !dst || !(value > 0 && value <= max))) return
    if (
      busy ||
      !window.confirm(
        undo
          ? 'Vrátit započtení a obnovit zůstatky obou měsíců?'
          : 'Započíst ' +
              money(value) +
              ' z ' +
              monthLabel(source!.x.period) +
              ' na ' +
              monthLabel(dst.period) +
              '?',
      )
    )
      return
    lock(true)
    warn('')
    try {
      const { error } = await supabase.rpc('rent_allocate', {
        p_source: undo ? null : source!.x.id,
        p_target: undo ? null : dst.id,
        p_receipt: undo ? null : source!.r.id,
        p_amount: undo ? null : value,
        p_undo: undo || null,
      })
      if (error)
        warn(
          error.code === 'P0001'
            ? error.message
            : 'Započtení se nepodařilo. Obnovte seznam a ověřte zůstatky.',
        )
      else refresh()
    } catch {
      warn('Přerušeno spojení. Před opakováním obnovte seznam.')
    } finally {
      lock(false)
    }
  }
  if (transfer) return <ContractHandover board={board} anchor={anchor} refresh={refresh} close={()=>showTransfer(false)}/>
  const events = items.flatMap((x) => (x.allocations || []).filter((a) => !a.incoming).map((a) => ({ x, a })))
  const reversedCount = events.filter(({ a }) => a.reversed).length
  const movementFilter = movementQuery.trim().toLocaleLowerCase('cs')
  return (
    <section className="detail-form__section">
      <div className="hb-document-header">
        <strong>Saldo a započtení · {anchor.tenant_name} · {anchor.unit_name}</strong>
        <RentIcon icon="link" label="Převody mezi smlouvami" disabled={busy} onClick={()=>showTransfer(true)} />
        <RentIcon icon="close" label="Zpět" disabled={busy} onClick={close} />
      </div>
      <AccountSummary items={items} />
      {error && <p role="alert">{error}</p>}
      {!source && anchor.balance<0 && <p role="status">Volný přeplatek za {monthLabel(anchor.period)} · {money(-anchor.balance)}. Bez započtení zůstává u původní platby.</p>}
      {!source && anchor.balance>0 && <p role="status">Pro {monthLabel(anchor.period)} není k dispozici úhrada s volným přeplatkem.</p>}
      {source && dst && (
        <fieldset disabled={busy} className="detail-form__section">
          <div className="hb-document-header">
            <strong>Započíst přeplatek</strong>
            <button type="button" onClick={close}>Ponechat přeplatek</button>
            <RentIcon
              icon="save"
              label="Potvrdit započtení"
              disabled={!(value > 0 && value <= max && Math.abs(value*100-cents(value))<0.0001)}
              onClick={() => save()}
            />
          </div>
          <div className="detail-form__grid detail-form__grid--narrow">
            <label>
              Původní úhrada
              <select
                value={source.r.id}
                onChange={(e) => {
                  pick(e.target.value)
                  select(anchor.balance>0 ? anchor.id : '')
                  edit('')
                }}
              >
                {sources.filter(s=>!suggested || canApply(s.x,anchor)).map(({ x, r, left }) => (
                  <option key={r.id} value={r.id}>
                    {monthLabel(x.period)} · {fmt(r.date)} · volné {money(left / 100)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Použít na období
              <select
                value={dst.id}
                onChange={(e) => {
                  select(e.target.value)
                  edit('')
                }}
              >
                {options.map((x) => (
                  <option key={x.id} value={x.id}>
                    {monthLabel(x.period)} · {money(x.balance)} · {x.cislo_smlouvy}{x.due>today()?' · před splatností':''}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Částka v Kč
              <input
                type="number"
                step="0.01"
                min="0.01"
                max={max}
                value={amount === '' ? max : amount}
                onChange={(e) => edit(e.target.value)}
              />
            </label>
          </div>
          {value>0 && value<=max && <output>Po započtení zbude doplatit {money((cents(dst.balance)-cents(value))/100)} · volný přeplatek za {monthLabel(source.x.period)} {money((-cents(source.x.balance)-cents(value))/100)}</output>}
        </fieldset>
      )}
      <ListView
        settingsKey="RentTile.account"
        filterValue={query}
        onFilterChange={search}
        columns={['Období', 'Stav', 'Doplaceno', 'Přijato', 'Započtení', 'Zbývá', 'Smlouva'].map((key) => ({
          key,
          label: key,
          width: key === 'Stav' || key === 'Smlouva' ? 230 : 130,
        }))}
        rows={items.map((x) => ({
          id: x.id,
          data: {
            Období: monthLabel(x.period),
            Stav: state(x),
            Doplaceno: fmt(resolved(x) || null),
            Přijato: money(x.direct_paid ?? x.paid),
            Započtení: money(x.allocated || 0),
            Zbývá: money(x.balance),
            Smlouva: x.cislo_smlouvy,
          },
        }))}
      />
      {!!events.length && (
        <ListView
          showArchived={withReversed}
          showArchivedLabel={`Zobrazit zrušené (${reversedCount})`}
          onShowArchivedChange={reversedCount ? includeReversed : undefined}
          settingsKey="RentTile.movements" filterValue={movementQuery} onFilterChange={searchMovements}
          columns={['Z období', 'Na období', 'Částka', 'Přijato dne', 'Zapsáno', 'Zrušeno', 'Akce'].map(
            (key) => ({ key, label: key, width: 165 }),
          )}
          rows={events.filter(({ a }) => withReversed || !a.reversed).map(({ x, a }) => ({
            id: a.id,
            data: {
              'Z období': monthLabel(x.period),
              'Na období': monthLabel(a.period),
              Částka: money(a.amount),
              'Přijato dne': fmt(a.date),
              Zapsáno: new Date(a.created).toLocaleString('cs-CZ'),
              Zrušeno: a.reversed ? new Date(a.reversed).toLocaleString('cs-CZ') : '—',
              Akce: !a.reversed && (
                <RentIcon
                  icon="history"
                  label="Vrátit započtení"
                  disabled={busy}
                  onClick={() => save(a.id)}
                />
              ),
            },
          })).filter(row => !movementFilter || Object.values(row.data).some(value =>
            typeof value === 'string' && value.toLocaleLowerCase('cs').includes(movementFilter)
          ))}
        />
      )}
    </section>
  )
}

function ContractBalance({items}:{items:Bill[]}){
 const valid=items.filter(x=>x.valid&&x.confirmed)
 const sum=(f:(x:Bill)=>number)=>money(valid.reduce((s,x)=>s+f(x),0))
 return <div className="hb-contract-balance" role="group" aria-label="Saldo smlouvy">
 <span>Dluh ke dnešku <b>{sum(x=>x.due&&x.due<=today()?Math.max(0,x.balance):0)}</b></span>
 <span>Po splatnosti <b>{sum(x=>x.due&&x.due<today()?Math.max(0,x.balance):0)}</b></span>
 <span>Přeplatek <b>{sum(x=>Math.max(0,-x.balance))}</b></span>
 {(!valid.length||items.some(x=>!x.valid||!x.confirmed||!x.due))&&<span>Jen platné schválené předpisy · zkontrolujte plán</span>}
 </div>
}

function BalanceReview({ pay,
  ListActions, selected, select, close,
  board,
  query,
  search,
  allocate,
  detail,
  includeSettled,
  showSettled,
}: import('@/app/UI/CommonActions').ListTools & {
  pay: (id: string) => void
  selected: string
  select: (id: string) => void
  close: () => void
  includeSettled: boolean
  showSettled: (v: boolean) => void
  board: Board
  query: string
  search: (value: string) => void
  allocate: (id: string) => void
  detail: (id: string) => void
}) {
  const [visible, limit] = useState<string[] | null>(null)
  const normalize = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  const term = normalize(query.trim())
  const now = today()
  const eligible = board.bills.filter(
    (b) =>
      !b.archived && !b.readOnly &&
      b.valid &&
      b.confirmed &&
      !b.settled &&
      board.contracts.some((c) => c.id === b.contract_id && !c.archived),
  )
  const entries = eligible
    .filter(b => !term || normalize([b.unit_name, b.tenant_name, b.cislo_smlouvy, monthLabel(b.period)].join(' ')).includes(term))
    .filter(
      (b) =>
        (includeSettled && b.allocations?.some((a) => !a.reversed)) ||
        b.balance < 0 ||
        (b.balance > 0 && b.due && b.due <= now),
    )
    .sort(
      (a, b) =>
        a.unit_name.localeCompare(b.unit_name, 'cs', { numeric: true }) ||
        a.tenant_name.localeCompare(b.tenant_name, 'cs') ||
        a.period.localeCompare(b.period),
    )
  const chosen = entries.find(b => b.id === selected && (!visible || visible.includes(String(b.id))))
  const columns = [
    'Jednotka', 'Nájemník', 'Období', 'Původní nedoplatek', 'Původní přeplatek',
    'Doplatit', 'Volný přeplatek', 'Započtení', 'Stav', 'Předepsáno', 'Přijato',
    'Možnosti', 'Splatnost', 'Doplaceno', 'Smlouva',
  ]
  return (
    <>
    {ListActions ? <ListActions actions={{
      rentPay: chosen && chosen.balance > 0 ? () => pay(chosen.id) : undefined,
      rentReceipts: chosen ? () => detail(chosen.id) : undefined,
      rentAccount: chosen ? () => allocate(chosen.id) : undefined,
      close,
    }}/> : <div className="common-actions">
      <RentIcon icon="payments" label="Přijmout platbu" disabled={!chosen || chosen.balance <= 0} onClick={() => chosen && pay(chosen.id)} />
      <RentIcon icon="eye" label="Zobrazit úhrady" disabled={!chosen} onClick={() => chosen && detail(chosen.id)} />
      <RentIcon icon="wallet" label="Saldo a započtení" disabled={!chosen} onClick={() => chosen && allocate(chosen.id)} />
      <RentIcon icon="close" label="Zavřít kontrolu" onClick={close} />
    </div>}
    <ListView
      selectedId={chosen?.id}
      onVisibleRows={limit}
      onRowClick={row => select(String(row.id))}
      settingsKey="RentTile.balanceReview"
      filterValue={query}
      onFilterChange={search}
      toolbarRightSlot={
        <label>
          <input type="checkbox" checked={includeSettled} onChange={(e) => showSettled(e.target.checked)} />{' '}
          Zobrazit i započtené
        </label>
      }
      filterPlaceholder="Jednotka, nájemník, období"
      emptyText="Žádné otevřené splatné předpisy ani přeplatky ve výběru."
      columns={columns.map((key) => ({
        key,
        label: key,
        sortable: true,
        width: key === 'Období' ? 96 : key === 'Jednotka' ? 136 : key === 'Doplatit' ? 118 :
          key === 'Volný přeplatek' ? 145 : ['Možnosti', 'Započtení'].includes(key) ? 245 : 170,
      }))}
      rows={entries.map((b) => {
        const items = accountRows({ ...board, bills: eligible }, b)
        const { sources } = allocationChoices(items)
        const possible =
          b.balance !== 0 && sources.some((s) => (b.balance < 0 ? s.x.id === b.id : canApply(s.x,b)))
        const action = !b.balance
          ? 'Započteno'
          : possible
            ? 'Započíst'
            : b.balance < 0
              ? 'Volný přeplatek'
              : 'Bez volného přeplatku'
        const total = cents(b.rent + b.services) - cents(b.bonus?.earned ?? 0)
        const received = b.direct_paid == null ? cents(b.paid) - cents(b.allocated ?? 0) : cents(b.direct_paid)
        const original = total - received
        const transfers = (b.allocations || []).filter(a => !a.reversed).map(a =>
          (a.incoming ? 'Z ' : 'Na ') + monthLabel(a.period) + ' · ' + money(a.amount)
        )
        return {
          id: b.id,
          data: {
            'Původní nedoplatek': money(Math.max(0, original) / 100),
            'Původní přeplatek': money(Math.max(0, -original) / 100),
            Předepsáno: money(total / 100),
            Přijato: money(received / 100),
            Započtení: transfers.join(', ') || '—',
            Jednotka: b.unit_name,
            Nájemník: b.tenant_name,
            Období: monthLabel(b.period),
            Doplaceno: fmt(resolved(b) || null),
            Stav: b.balance > 0 ? (b.paid ? 'Částečně uhrazeno' : 'Neuhrazeno') : state(b),
            Doplatit: money(Math.max(0, b.balance)),
            'Volný přeplatek': money(Math.max(0, -b.balance)),
            Možnosti: action,
            Splatnost: fmt(b.due),
            Smlouva: b.cislo_smlouvy,
          },
        }
      })}
      onRowDoubleClick={(row) => detail(String(row.id))}
    />
    </>
  )
}
