// FILE: app/modules/060-smlouva/tiles/ContractsTile.tsx
// PURPOSE: List + detail smluv (060) s vazbami na jednotky a nájemníky
// URL state:
// - t=contracts-list (list + detail)
// - id + vm (detail: read/edit/create)
// - am=1 (attachments manager)

'use client'

import UnitRelationsHub from '../../040-nemovitost/components/UnitRelationsHub'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import ListView, { type ListViewRow, type ListViewSortState } from '@/app/UI/ListView'
import type { CommonActionId, ViewMode } from '@/app/UI/CommonActions'
import type { DetailSectionId } from '@/app/UI/DetailView'
import ListViewColumnsDrawer from '@/app/UI/ListViewColumnsDrawer'
import { SkeletonTable } from '@/app/UI/SkeletonLoader'
import { useToast } from '@/app/UI/Toast'
import createLogger from '@/app/lib/logger'
import { applyColumnPrefs, loadViewPrefs, saveViewPrefs, type ViewPrefs } from '@/app/lib/services/viewPrefs'
import AttachmentsManagerFrame, { type AttachmentsManagerApi, type AttachmentsManagerUiState } from '@/app/UI/attachments/AttachmentsManagerFrame'
import { getContractDetail, listContracts, type ContractsListRow } from '@/app/lib/services/contracts'
import { listTenants } from '@/app/lib/services/tenants'
import { formatDate } from '@/app/lib/formatters/formatDateTime'
import ContinueContract,{type Continuation} from '../components/ContinueContract'
import ContractDetailFrame, { type UiContract as DetailUiContract } from '../forms/ContractDetailFrame'
import EvidenceSheetModal from '../components/EvidenceSheetModal'
import { CONTRACTS_BASE_COLUMNS } from '../contractsColumns'
import {
  getAttachmentsManagerActions,
  mapAttachmentsViewMode,
  getHasSelection,
  getIsDirty,
  shouldCloseAttachmentsPanel,
} from '@/app/lib/attachments/attachmentsManagerUtils'

import '@/app/styles/components/TileLayout.css'

const logger = createLogger('060 ContractsTile')

type ContractsTileProps = {
  onRegisterCommonActions?: (actions: CommonActionId[]) => void
  onRegisterCommonActionsState?: (state: { viewMode: ViewMode; hasSelection: boolean; isDirty: boolean }) => void
  onRegisterCommonActionHandler?: (fn: ((id: CommonActionId) => void) | null) => void
}

type LocalViewMode = ViewMode | 'list' | 'attachments-manager'

const additionalColumns = [
  {key:'datum_podpisu',label:'Podpis',width:165},
  {key:'najem_vyse',label:'Nájemné',width:165},
  {key:'den_platby',label:'Den splatnosti',width:165},
  {key:'periodicita_najmu',label:'Periodicita nájmu',width:165},
  {key:'pocet_uzivatelu',label:'Počet osob',width:165},
  {key:'kauce_castka',label:'Kauce',width:165},
  {key:'stav_kauce',label:'Stav kauce',width:165},
  {key:'pozadovany_datum_kauce',label:'Kauce do',width:165},
  {key:'stav_najmu',label:'Stav nájmu',width:165},
  {key:'poznamky',label:'Poznámky',width:165},
  {key:'landlord_name',label:'Pronajímatel',width:165},
]
const contractColumns=[...CONTRACTS_BASE_COLUMNS,...additionalColumns]
const VIEW_KEY = '060.contracts.list'

type UiContractRow = {
  details: Record<string,string | number>
  id: string
  unitId: string | null
  contractNumber: string
  status: string
  isExpired: boolean
  expiryKind: 'contract' | 'evidence' | 'both' | null
  missing?: string[]
  tenantFullName?: string
  tenantName: string
  unitName: string
  propertyName: string
  validFrom: string | null
  validTo: string | null
  paymentState: string
  isArchived: boolean
}

function parseDateOnly(value: string | null | undefined): Date | null {
  if (!value) return null
  const parsed = new Date(`${value}T00:00:00`)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

function normalizeStatusCode(value: string | null | undefined): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
}

function isSettlementStatus(value: string | null | undefined): boolean {
  const code = normalizeStatusCode(value)
  return code === 'vyporadani' || code === 'k-vyporadani' || code === 'kvyporadani'
}

function getManualStatusLabel(value: string | null | undefined): string {
  const code = normalizeStatusCode(value)
  if (code === 'koncept') return 'Koncept'
  if (code === 'aktivni') return 'Aktivní'
  if (code === 'vyporadani' || code === 'k-vyporadani' || code === 'kvyporadani') return 'K vypořádání'
  if (code === 'ukoncena') return 'Ukončená'
  if (code === 'archivovana') return 'Archivovaná'
  return value?.trim() || '—'
}

function isEvidenceSheetActiveOnDate(row: { valid_from: string | null; valid_to: string | null }, today: string): boolean {
  return !!row.valid_from && row.valid_from <= today && (!row.valid_to || row.valid_to >= today)
}

function isEvidenceSheetExpired(row: ContractsListRow): boolean {
  if (row.is_archived) return false

  const sheets = (row.evidence_sheets ?? []).filter((sheet) => {
    if (!sheet) return false
    if (sheet.is_archived) return false
    if (sheet.status === 'archived') return false
    if (sheet.status === 'draft') return false
    return true
  })

  if (!sheets.length) return false

  const today = new Date().toISOString().split('T')[0]
  const hasActive = sheets.some((sheet) => isEvidenceSheetActiveOnDate(sheet, today))
  if (hasActive) return false

  const hasFuture = sheets.some((sheet) => !!sheet.valid_from && sheet.valid_from > today)
  if (hasFuture) return false

  return sheets.every((sheet) => !!sheet.valid_to && sheet.valid_to < today)
}

function resolveExpiryKind(row: ContractsListRow): 'contract' | 'evidence' | 'both' | null {
  const contractExpired = isContractExpired(row)
  const evidenceExpired = isEvidenceSheetExpired(row)

  if (contractExpired && evidenceExpired) return 'both'
  if (contractExpired) return 'contract'
  if (evidenceExpired) return 'evidence'
  return null
}

function getExpiredStatusLabel(kind: 'contract' | 'evidence' | 'both' | null, fallbackStatus: string | null): string {
  if (kind === 'both') return 'Po termínu: smlouva + EL'
  if (kind === 'contract') return 'Po termínu: smlouva'
  if (kind === 'evidence') return 'Po termínu: evidenční list'
  return fallbackStatus || '—'
}

function isContractExpired(row: ContractsListRow): boolean {
  if (row.is_archived) return false
  if (row.doba_neurcita) return false

  const endDate = parseDateOnly(row.datum_konec)
  if (!endDate) return false

  const today = new Date()
  today.setHours(0, 0, 0, 0)
  return endDate.getTime() < today.getTime()
}

function mapRowToUi(row: ContractsListRow): UiContractRow {
  const manualStatusLabel = getManualStatusLabel(row.stav)
  const settlement = isSettlementStatus(row.stav)
  const expiryKind = resolveExpiryKind(row)
  const effectiveExpiryKind = settlement ? null : expiryKind

  return {
    id: row.id,
    details: {
      datum_podpisu: formatDate(row.datum_podpisu ?? null),
      najem_vyse: row.najem_vyse ?? '—',
      den_platby: row.den_platby ?? '—',
      periodicita_najmu: row.periodicita_najmu ?? '—',
      pocet_uzivatelu: row.pocet_uzivatelu ?? '—',
      kauce_castka: row.kauce_castka ?? '—',
      stav_kauce: row.stav_kauce ?? '—',
      pozadovany_datum_kauce: formatDate(row.pozadovany_datum_kauce ?? null),
      stav_najmu: row.stav_najmu ?? '—',
      poznamky: row.poznamky ?? '—',
      landlord_name: row.landlord_name ?? '—',
    },
    unitId: row.unit_id,
    contractNumber: row.cislo_smlouvy || '—',
    status: getExpiredStatusLabel(effectiveExpiryKind, manualStatusLabel),
    isExpired: !!effectiveExpiryKind,
    expiryKind: effectiveExpiryKind,
    missing: [!row.tenant_email?.trim() ? 'e-mail nájemníka pro odesílání' : '',
      !row.landlord_account_id ? 'účet pronajímatele ve smlouvě' : ''].filter(Boolean),
    tenantFullName: row.tenant_full_name,
    tenantName: row.tenant_name || '—',
    unitName: row.unit_name || '—',
    propertyName: row.property_name || '—',
    validFrom: row.datum_zacatek || null,
    validTo: row.doba_neurcita ? null : row.datum_konec || null,
    paymentState: row.stav_plateb_smlouvy || '—',
    isArchived: !!row.is_archived,
  }
}

function toRow(c: UiContractRow): ListViewRow<UiContractRow> {
  const badgeClass = c.expiryKind === 'both'
    ? 'contract-status-badge contract-status-badge--expired-both'
    : c.expiryKind === 'evidence'
      ? 'contract-status-badge contract-status-badge--expired-evidence'
      : 'contract-status-badge contract-status-badge--expired-contract'

  const statusTitle = c.expiryKind === 'both'
    ? 'Po termínu je smlouva i evidenční list'
    : c.expiryKind === 'evidence'
      ? 'Po termínu je evidenční list smlouvy'
      : 'Smlouva je po datu konce'

  const rowClassName = c.isArchived
    ? 'row--archived'
    : c.expiryKind === 'both'
      ? 'row--expired-both'
      : c.expiryKind === 'evidence'
        ? 'row--expired-evidence'
        : c.isExpired
          ? 'row--expired-contract'
          : undefined

  return {
    id: c.id,
    missing: c.missing,
    data: {
      ...c.details,
      contractNumber: c.contractNumber,
      status: c.isExpired ? (
        <span className={badgeClass} title={statusTitle}>
          {c.status}
        </span>
      ) : (
        c.status
      ),
      tenantName: c.tenantName,
      unitName: c.unitName,
      propertyName: c.propertyName,
      validFrom: formatDate(c.validFrom),
      validTo: c.validTo ? formatDate(c.validTo) : '—',
      paymentState: c.paymentState,
    },
    className: rowClassName,
    raw: c,
  }
}

function normalizeString(v: any): string {
  return String(v ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
}

function getSortValue(c: UiContractRow, key: string): string | number {
  switch (key) {
    case 'contractNumber':
      return normalizeString(c.contractNumber)
    case 'status':
      return normalizeString(c.status)
    case 'tenantName':
      return normalizeString(c.tenantName)
    case 'unitName':
      return normalizeString(c.unitName)
    case 'propertyName':
      return normalizeString(c.propertyName)
    case 'validFrom':
      return c.validFrom ? new Date(c.validFrom).getTime() : 0
    case 'validTo':
      return c.validTo ? new Date(c.validTo).getTime() : 0
    case 'paymentState':
      return normalizeString(c.paymentState)
    default:
      return ''
  }
}

function createEmptyContract(): DetailUiContract {
  return {
    id: 'new',
    cisloSmlouvy: '',
    stav: '',
    landlordId: null,
    tenantId: null,
    landlordAccountId: null,
    tenantAccountId: null,
    landlordDelegateId: null,
    tenantDelegateId: null,
    pocetUzivatelu: null,
    propertyId: null,
    unitId: null,
    pomerPlochyKNemovitosti: null,
    datumPodpisu: null,
    datumZacatek: '',
    datumKonec: null,
    dobaNeurcita: false,
    najemVyse: null,
    periodicitaNajmu: '',
    denPlatby: '25',
    kaucePotreba: false,
    kauceCastka: null,
    pozadovanyDatumKauce: null,
    stavKauce: '',
    stavNajmu: '',
    stavPlatebSmlouvy: '',
    poznamky: '',
    isArchived: false,
    createdAt: null,
    createdBy: null,
    updatedAt: null,
    updatedBy: null,
  }
}

export default function ContractsTile({
  onRegisterCommonActions,
  onRegisterCommonActionsState,
  onRegisterCommonActionHandler,
}: ContractsTileProps) {
  const toast = useToast()
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const searchKey = searchParams?.toString() ?? ''

  const [contracts, setContracts] = useState<UiContractRow[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [filterInput, setFilterInput] = useState('')
  const [filterText, setFilterText] = useState('')

  useEffect(() => {
    const timer = setTimeout(() => setFilterText(filterInput), 400)
    return () => clearTimeout(timer)
  }, [filterInput])

  const [showArchived, setShowArchived] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const [viewMode, setViewMode] = useState<LocalViewMode>('list')
  const [copySource,prepareCopy]=useState<DetailUiContract|null>(null)
  const [continuation,link]=useState<Continuation>()
  const saving=useRef(false)
  const [revision,reload]=useState(0)
  const [relations,showRelations]=useState<{id:string;label:string}|null>(null)
  const [detailContract, setDetailContract] = useState<DetailUiContract | null>(null)
  const [detailInitialSectionId, setDetailInitialSectionId] = useState<any>('detail')
  const [isDirty, setIsDirty] = useState(false)
  const [evidenceSheetId, setEvidenceSheetId] = useState<string | null>(null)
  const [tenants, setTenants] = useState<Array<{ id: string; label: string; subjectType?: string | null; birthDate?: string | null }>>([]) // For tenant label resolution
  const submitRef = useRef<null | (() => Promise<DetailUiContract | null>)>(null)

  const [attachmentsManagerContractId, setAttachmentsManagerContractId] = useState<string | null>(null)
  const [attachmentsManagerUi, setAttachmentsManagerUi] = useState<AttachmentsManagerUiState>({
    hasSelection: false,
    isDirty: false,
    mode: 'list',
  })
  const attachmentsManagerApiRef = useRef<AttachmentsManagerApi | null>(null)

  const [colPrefs, setColPrefs] = useState<Pick<ViewPrefs, 'colWidths' | 'colOrder' | 'colHidden'>>({
    colWidths: {},
    colOrder: [],
    colHidden: additionalColumns.map(c=>c.key),
  })
  const [colsOpen, setColsOpen] = useState(false)
  const DEFAULT_SORT: ListViewSortState = useMemo(() => ({ key: 'validFrom', dir: 'desc' }), [])
  const [sort, setSort] = useState<ListViewSortState>(DEFAULT_SORT)

  const columns = useMemo(() => applyColumnPrefs(contractColumns, colPrefs), [colPrefs])

  useEffect(() => {
    async function loadPrefs() {
      const prefs = await loadViewPrefs(VIEW_KEY, {
        colWidths: {},
        colOrder: [],
        colHidden: additionalColumns.map(c=>c.key),
        sort: DEFAULT_SORT,
      })
      if (prefs) {
        setColPrefs({
          colWidths: prefs.colWidths || {},
          colOrder: prefs.colOrder || [],
          colHidden: prefs.colHidden || [],
        })
        if (prefs.sort) setSort(prefs.sort)
      }
    }
    void loadPrefs()
  }, [DEFAULT_SORT])

  useEffect(() => {
    async function persist() {
      await saveViewPrefs(VIEW_KEY, {
        colWidths: colPrefs.colWidths ?? {},
        colOrder: colPrefs.colOrder ?? [],
        colHidden: colPrefs.colHidden ?? [],
        sort,
      })
    }
    void persist()
  }, [sort, colPrefs])

  useEffect(() => {
    let mounted = true

    async function load() {
      setLoading(true)
      setError(null)
      try {
        const rows = await listContracts({ includeArchived: showArchived })
        if (!mounted) return
        setContracts(rows.map(mapRowToUi))
      } catch (err: any) {
        if (!mounted) return
        setError(err?.message ?? 'Chyba při načítání smluv')
        logger.error('listContracts failed', err)
      } finally {
        if (mounted) setLoading(false)
      }
    }

    void load()
    return () => {
      mounted = false
    }
  }, [showArchived, revision])

  const filteredContracts = useMemo(() => {
    const q = normalizeString(filterText)
    if (!q) return contracts

    return contracts.filter((c) => {
      const hay = [c.contractNumber, c.status, c.tenantName, c.tenantFullName, c.unitName, c.propertyName, c.paymentState]
        .join(' ')
      return normalizeString(hay).includes(q)
    })
  }, [contracts, filterText])

  const sortedContracts = useMemo(() => {
    if (!sort) return filteredContracts
    const { key, dir } = sort
    const sorted = [...filteredContracts].sort((a, b) => {
      const va = getSortValue(a, key)
      const vb = getSortValue(b, key)
      if (va < vb) return dir === 'asc' ? -1 : 1
      if (va > vb) return dir === 'asc' ? 1 : -1
      return 0
    })
    return sorted
  }, [filteredContracts, sort])

  const rows = useMemo(() => sortedContracts.map(toRow), [sortedContracts])

  useEffect(() => {
    if (!searchParams) return

    const id = searchParams.get('id')?.trim() ?? null
    const vm = (searchParams.get('vm')?.trim() || 'list') as LocalViewMode
    const am = searchParams.get('am')
    const es = searchParams.get('es')?.trim() ?? null

    // If evidence sheet is open, show it instead of contract detail
    if (es && id && detailContract?.id === id) {
      setSelectedId(id)
      setViewMode(vm === 'edit' ? 'edit' : 'read')
      setEvidenceSheetId(es)
      return
    }

    setEvidenceSheetId(null)

    if (am === '1' && id) {
      setViewMode('attachments-manager')
      setAttachmentsManagerContractId(id)
      return
    }

    if (!id) return

    setSelectedId(id)
    setViewMode(vm)
  }, [searchKey, searchParams, searchParams?.get('es') ? detailContract?.id : null])

  useEffect(() => {
    if (evidenceSheetId || !onRegisterCommonActions || !onRegisterCommonActionsState) return

    const actions: CommonActionId[] = []

    if (relations || copySource) actions.push('close')
    else if (viewMode === 'attachments-manager') {
      const mode = attachmentsManagerUi.mode ?? 'list'
      actions.push(...getAttachmentsManagerActions(mode, !!attachmentsManagerUi.hasSelection))
    } else if (viewMode === 'list') {
      actions.push('add')
      if (selectedId) actions.push('view', 'edit', 'duplicate', 'relations', 'attachments')
      actions.push('close')
    } else if (viewMode === 'edit' || viewMode === 'create') {
      actions.push('save')
      if (viewMode === 'edit') actions.push('attachments')
      actions.push('close')
    } else if (viewMode === 'read') {
      actions.push('edit', 'duplicate', 'relations', 'attachments', 'close')
    }

    onRegisterCommonActions(actions)

    const mappedViewMode = mapAttachmentsViewMode(viewMode as any, attachmentsManagerUi.mode ?? 'list')
    const mappedHasSelection = getHasSelection(viewMode as any, selectedId, attachmentsManagerUi)
    const mappedIsDirty = getIsDirty(viewMode as any, isDirty, attachmentsManagerUi)

    onRegisterCommonActionsState({
      viewMode: mappedViewMode,
      hasSelection: mappedHasSelection,
      isDirty: mappedIsDirty,
    })
  }, [relations,copySource,evidenceSheetId, viewMode, selectedId, isDirty, attachmentsManagerUi.mode, attachmentsManagerUi.hasSelection, attachmentsManagerUi.isDirty])

  const closeToList = useCallback(() => {
    prepareCopy(null);link(undefined)
    setDetailContract(null)
    setDetailInitialSectionId('detail')
    submitRef.current = null
    setIsDirty(false)
    setViewMode('list')
    setSelectedId(null)
    setAttachmentsManagerContractId(null)
    router.push(`${pathname}?t=contracts-list`)
  }, [router, pathname])

  const closeListToModule = useCallback(() => {
    router.push('/')
  }, [router])

  const openDetail = useCallback(
    async (c: Pick<UiContractRow,'id'>, vm: 'read' | 'edit', sectionId: DetailSectionId = 'detail',copy=false) => {
      try {
        const [detail, tenantsData] = await Promise.all([
          getContractDetail(c.id),
          listTenants(),
        ])
        const d = detail.contract
        const resolved: DetailUiContract = {
          id: d.id,
          cisloSmlouvy: d.cislo_smlouvy,
          stav: d.stav,
          landlordId: d.landlord_id,
          tenantId: d.tenant_id,
          landlordAccountId: (d as any).landlord_account_id,
          tenantAccountId: (d as any).tenant_account_id,
          preferredPaymentMethod: d.preferred_payment_method,
          landlordDelegateId: (d as any).landlord_delegate_id,
          tenantDelegateId: (d as any).tenant_delegate_id,
          pocetUzivatelu: d.pocet_uzivatelu,
          propertyId: d.property_id,
          unitId: d.unit_id,
          pomerPlochyKNemovitosti: d.pomer_plochy_k_nemovitosti,
          datumPodpisu: d.datum_podpisu,
          datumZacatek: d.datum_zacatek,
          datumKonec: d.datum_konec,
          dobaNeurcita: d.doba_neurcita,
          najemVyse: d.najem_vyse,
          periodicitaNajmu: d.periodicita_najmu,
          denPlatby: d.den_platby,
          kaucePotreba: d.kauce_potreba,
          kauceCastka: d.kauce_castka,
          pozadovanyDatumKauce: d.pozadovany_datum_kauce,
          stavKauce: d.stav_kauce,
          stavNajmu: d.stav_najmu,
          stavPlatebSmlouvy: d.stav_plateb_smlouvy,
          poznamky: d.poznamky,
          isArchived: d.is_archived,
          createdAt: d.created_at,
          createdBy: d.created_by,
          updatedAt: d.updated_at,
          updatedBy: d.updated_by,
          landlord_name: d.landlord_name || null,
          tenant_name: d.tenant_name || null,
          property_name: d.property_name || null,
          unit_name: d.unit_name || null,
        }

        if(copy){
          if(resolved.isArchived){toast.showWarning('Archivovanou smlouvu nelze kopírovat.');return}
          prepareCopy(resolved)
          return
        }
        setSelectedId(resolved.id)
        setDetailContract(resolved)
        setTenants(tenantsData.map((t) => ({
          id: t.id,
          label: t.display_name || 'Bez jména',
          subjectType: t.subject_type ?? null,
          birthDate: t.birth_date ?? null,
        })))
        setDetailInitialSectionId(sectionId)
        setViewMode(vm)
      } catch (err: any) {
        logger.error('getContractDetail failed', err)
        toast.showError(err?.message ?? 'Chyba při načítání smlouvy')
      }
    },
    [toast]
  )

  // Reloading a link to an EL must load its parent contract before mounting the sheet.
  useEffect(() => {
    const id = searchParams?.get('id')
    if (!id || viewMode==='list' || detailContract || loading || !['read','edit'].includes(searchParams?.get('vm')||'')) return
    void openDetail({id}, searchParams.get('vm') === 'edit' ? 'edit' : 'read', searchParams?.get('es')?'evidence':'detail')
  }, [searchParams, viewMode, detailContract, loading, openDetail])

  const openCreate = useCallback(() => {
    setDetailContract(createEmptyContract())
    setDetailInitialSectionId('detail')
    setViewMode('create')
    setIsDirty(false)
  }, [])

  useEffect(() => {
    if (!onRegisterCommonActionHandler) return
    // Když je evidenční list otevřen, jeho handler (EvidenceSheetModal) má přednost
    if (evidenceSheetId) return

    onRegisterCommonActionHandler(async (id: CommonActionId) => {
      if(relations){if(id==='close')showRelations(null);return}
      if(id==='relations'){
        const current=contracts.find(c=>c.id===selectedId)
        const unit=detailContract?.unitId || current?.unitId
        if(unit)showRelations({id:unit,label:detailContract?.unit_name||current?.unitName||'Jednotka'})
        return
      }
      if (viewMode === 'attachments-manager') {
        const api = attachmentsManagerApiRef.current

        if (id === 'add') {
          api?.add?.()
          return
        }
        if (id === 'view' || id === 'detail') {
          api?.view?.()
          return
        }
        if (id === 'edit') {
          api?.edit?.()
          return
        }
        if (id === 'save') {
          api?.save?.()
          return
        }
        if (id === 'attachmentsNewVersion') {
          api?.newVersion?.()
          return
        }
        if (id === 'close') {
          const mode = attachmentsManagerUi.mode ?? 'list'
          if (shouldCloseAttachmentsPanel(mode)) {
            api?.close?.()
            return
          }

          const backId = attachmentsManagerContractId ?? detailContract?.id ?? selectedId
          if (!backId) {
            closeToList()
            return
          }

          setDetailInitialSectionId('attachments')
          const backRow = contracts.find((c) => c.id === backId)
          if (backRow) {
            await openDetail(backRow, 'read', 'attachments')
            return
          }

          setViewMode('read')
          setSelectedId(backId)
          router.push(`${pathname}?t=contracts-list&id=${backId}&vm=read`)
          return
        }

        return
      }

      if(copySource){if(id==='close')prepareCopy(null);return}
      if(id==='duplicate'&&selectedId){
        await openDetail({id:selectedId},'read','detail',true)
        return
      }
      if (id === 'close') {
        if (viewMode === 'list') {
          closeListToModule()
          return
        }
        if (isDirty) {
          const ok = confirm('Máš neuložené změny. Opravdu chceš zavřít?')
          if (!ok) return
        }
        closeToList()
        return
      }

      if (id === 'add') {
        openCreate()
        return
      }

      if (id === 'view' && selectedId) {
        const row = contracts.find((c) => c.id === selectedId)
        if (row) await openDetail(row, 'read')
        return
      }

      if (id === 'edit' && selectedId) {
        await openDetail({id:selectedId}, 'edit',viewMode==='list'?'detail':detailInitialSectionId)
        return
      }

      if (id === 'attachments' && selectedId) {
        setAttachmentsManagerContractId(selectedId)
        setViewMode('attachments-manager')
        return
      }

      if (id === 'save') {
        if (submitRef.current&&!saving.current) {
          saving.current=true
          try{
          const saved = await submitRef.current()
          if (saved) {
            reload(n=>n+1)
            if(continuation){
              link(undefined);setViewMode('edit');setDetailInitialSectionId('evidence')
              router.replace(pathname+'?t=contracts-list&id='+saved.id+'&vm=edit')
            }else closeToList()
          }
          }finally{saving.current=false}
        }
      }
    })
  }, [
    onRegisterCommonActionHandler,
    relations,detailContract,copySource,continuation,detailInitialSectionId,
    evidenceSheetId,
    viewMode,
    isDirty,
    selectedId,
    contracts,
    closeListToModule,
    closeToList,
    openCreate,
    openDetail,
    attachmentsManagerUi,
    toast,
  ])

  if (relations) return <UnitRelationsHub unitId={relations.id} unitLabel={relations.label}/>
  if (loading && viewMode === 'list') {
    return <SkeletonTable />
  }

  if (error && viewMode === 'list') {
    return <div className="tile-layout__error">{error} <button type="button" onClick={()=>reload(n=>n+1)}>Zkusit znovu</button></div>
  }

  if (viewMode === 'attachments-manager' && attachmentsManagerContractId) {
    return (
      <AttachmentsManagerFrame
        entityType="contracts"
        entityId={attachmentsManagerContractId}
        entityLabel={detailContract?.cisloSmlouvy ?? null}
        canManage={true}
        onRegisterManagerApi={(api) => (attachmentsManagerApiRef.current = api)}
        onManagerStateChange={setAttachmentsManagerUi}
      />
    )
  }

  if(copySource)return <ContinueContract source={copySource} onStart={(value,options)=>{
    prepareCopy(null);link(options);setDetailContract(value);setDetailInitialSectionId('detail')
    setViewMode('create');setIsDirty(true)
  }}/>
  // Evidence sheet view
  if (evidenceSheetId && selectedId && detailContract) {
    const tenantLabel = tenants.find((t) => t.id === detailContract.tenantId)?.label ?? null
    const tenantSubjectType = tenants.find((t) => t.id === detailContract.tenantId)?.subjectType ?? null
    const tenantBirthDate = tenants.find((t) => t.id === detailContract.tenantId)?.birthDate ?? null
    const archived = !!detailContract.isArchived || detailContract.stav === 'archivní'
    const evidenceReadOnly = viewMode !== 'edit' || archived
    return (
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
        <EvidenceSheetModal
          key={evidenceSheetId}
          sheetId={evidenceSheetId}
          contractValidTo={detailContract.datumKonec}
          archived={archived}
          onEdit={() => setViewMode('edit')}
          contractId={selectedId}
          tenantId={detailContract.tenantId || null}
          tenantLabel={tenantLabel}
          tenantSubjectType={tenantSubjectType}
          tenantBirthDate={tenantBirthDate}
          contractNumber={detailContract.cisloSmlouvy || null}
          contractSignedAt={detailContract.datumPodpisu || null}
          landlordName={detailContract.landlord_name || null}
          propertyName={detailContract.property_name || null}
          unitName={detailContract.unit_name || null}
          readOnly={evidenceReadOnly}
          onRegisterCommonActions={onRegisterCommonActions}
          onRegisterCommonActionsState={onRegisterCommonActionsState}
          onRegisterCommonActionHandler={onRegisterCommonActionHandler}
          onClose={() => {
            setDetailInitialSectionId('evidence')
            setEvidenceSheetId(null)
            setIsDirty(false)
            const params = new URLSearchParams(searchKey)
            params.delete('es')
            params.set('vm', viewMode)
            router.replace(pathname + '?' + params)
          }}
          onSheetCreated={(newSheetId) => {
            setViewMode('edit')
            setEvidenceSheetId(newSheetId)
            const params = new URLSearchParams(searchKey)
            params.set('es', newSheetId)
            params.set('vm', 'edit')
            router.replace(pathname + '?' + params)
          }}
        />
      </div>
    )
  }

  if (viewMode === 'attachments-manager' && attachmentsManagerContractId) {
    return (
      <AttachmentsManagerFrame
        entityType="contracts"
        entityId={attachmentsManagerContractId}
        entityLabel={detailContract?.cisloSmlouvy ?? null}
        canManage={true}
        onRegisterManagerApi={(api) => (attachmentsManagerApiRef.current = api)}
        onManagerStateChange={setAttachmentsManagerUi}
      />
    )
  }

  if (detailContract && (viewMode === 'read' || viewMode === 'edit' || viewMode === 'create')) {
    return (
      <ContractDetailFrame
        key={`${detailContract.id}-${viewMode}`}
        contract={detailContract}
        continuation={continuation}
        viewMode={viewMode}
        initialSectionId={detailInitialSectionId}
        onActiveSectionChange={setDetailInitialSectionId}
        onRegisterSubmit={(fn) => (submitRef.current = fn)}
        onDirtyChange={setIsDirty}
        onSaved={(saved) => {
          setDetailContract(saved)
          setIsDirty(false)
          setSelectedId(saved.id)
          if(!continuation)router.push(`${pathname}?t=contracts-list&id=${saved.id}&vm=read`)
        }}
        onNavigateToEvidenceSheet={(sheetId, mode = 'read') => {
          const params = new URLSearchParams(searchKey)
          params.set('t', 'contracts-list')
          params.set('id', detailContract.id)
          params.set('vm', mode)
          params.set('es', sheetId)
          setViewMode(mode)
          setEvidenceSheetId(sheetId)
          router.push(pathname + '?' + params)
        }}
      />
    )
  }

  return (
    <div className="tile-layout">
      <div className="tile-layout__header">
        <h1 className="tile-layout__title">Smlouvy</h1>
        <p className="tile-layout__description">Přehled nájemních smluv a jejich vazeb na jednotky.</p>
      </div>

      <div className="tile-layout__content">
        <ListView onReturn={() => reload(n => n + 1)}
          columns={columns}
          rows={rows}
          filterValue={filterInput}
          onFilterChange={setFilterInput}
          filterPlaceholder="Hledat podle čísla smlouvy, nájemníka, jednotky..."
          showArchived={showArchived}
          onShowArchivedChange={setShowArchived}
          emptyText="Žádné smlouvy nejsou k dispozici."
          selectedId={selectedId}
          onRowClick={(row) => setSelectedId(String(row.id))}
          onRowDoubleClick={(row) => {
            const found = contracts.find((c) => c.id === row.id)
            if (found) {
              void openDetail(found, 'read')
            }
          }}
          sort={sort}
          onSortChange={setSort}
          onColumnResize={(key, widthPx) =>
            setColPrefs((prev) => ({
              ...prev,
              colWidths: { ...prev.colWidths, [key]: widthPx },
            }))
          }
          onColumnSettings={() => setColsOpen(true)}
        />

        <ListViewColumnsDrawer
          open={colsOpen}
          onClose={() => setColsOpen(false)}
          columns={contractColumns}
          fixedFirstKey="contractNumber"
          requiredKeys={['contractNumber']}
          value={{
            order: colPrefs.colOrder ?? [],
            hidden: colPrefs.colHidden ?? [],
          }}
          sortBy={sort ?? undefined}
          onChange={(next) =>
            setColPrefs((p) => ({
              ...p,
              colOrder: next.order,
              colHidden: next.hidden,
            }))
          }
          onSortChange={(newSort) => setSort(newSort)}
          onReset={() => {
            setColPrefs({ colWidths: {}, colOrder: [], colHidden: [] })
            setSort(DEFAULT_SORT)
          }}
        />
      </div>
    </div>
  )
}
