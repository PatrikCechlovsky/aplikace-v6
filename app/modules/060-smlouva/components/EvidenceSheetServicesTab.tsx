// FILE: app/modules/060-smlouva/components/EvidenceSheetServicesTab.tsx
// PURPOSE: Záložka služeb v evidenčním listu – seznam + detail + přílohy
// NOTES: Umožňuje přidat službu z katalogu i vlastní položku

'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { listEvidenceSheetServices, saveEvidenceSheetServices, setEvidenceSheetServiceArchived, type EvidenceSheetServiceRow } from '@/app/lib/services/contractEvidenceSheets'
import { listServiceCatalog, type ServiceCatalogRow } from '@/app/lib/services/serviceCatalog'
import { supabase } from '@/app/lib/supabaseClient'
import { useToast } from '@/app/UI/Toast'
import createLogger from '@/app/lib/logger'
import AttachmentsManagerFrame, { type AttachmentsManagerApi, type AttachmentsManagerUiState } from '@/app/UI/attachments/AttachmentsManagerFrame'
import DetailAttachmentsSection from '@/app/UI/detail-sections/DetailAttachmentsSection'
import { getIcon, type IconKey } from '@/app/UI/icons'
import ListView, { type ListViewSortState } from '@/app/UI/ListView'
import ListViewColumnsDrawer from '@/app/UI/ListViewColumnsDrawer'
import { applyColumnPrefs, loadViewPrefs, saveViewPrefs, type ViewPrefs } from '@/app/lib/services/viewPrefs'
import {
  SERVICE_CATALOG_BASE_COLUMNS,
  SERVICE_CATALOG_DEFAULT_SORT,

  buildServiceCatalogListRow,
  getServiceCatalogSortValue,
  type ServiceCatalogListItem,
} from '@/app/modules/070-sluzby/serviceCatalogListConfig'

import '@/app/styles/components/DetailForm.css'

const logger = createLogger('EvidenceSheetServicesTab')



const SERVICE_CATALOG_VIEW_KEY='060.el.monthly.services'
const columns = [
  ...SERVICE_CATALOG_BASE_COLUMNS.slice(0,2),
  {key:'monthly',label:'Měsíčně',width:130,align:'right' as const},
  {key:'settle',label:'Periodicita vyúčtování',width:190},
  {key:'payment',label:'Periodicita platby',width:165},
  {key:'start',label:'Platí od',width:125},
  {key:'end',label:'Platí do',width:125},
  {key:'quantity',label:'Počet',width:80,align:'right' as const},
  ...SERVICE_CATALOG_BASE_COLUMNS.slice(3,5),
  SERVICE_CATALOG_BASE_COLUMNS[2],
  ...SERVICE_CATALOG_BASE_COLUMNS.slice(5),
  {key:'payer',label:'Kdo hradí',width:140},
  {key:'rebill',label:'Lze přeúčtovat',width:135},
  {key:'split',label:'Rozpočítat',width:130},
  {key:'basis',label:'Základ rozpočtu',width:165},
  {key:'note',label:'Poznámka',width:240}
]
const money = new Intl.NumberFormat('cs-CZ',{style:'currency',currency:'CZK'})
function category(name:string) {
  if (/^(teplo|elektrická energie|elektřina)$/i.test(name)) return ['Energie','#2563eb']
  if (/^(vodné a stočné|teplá voda|studená voda|voda|voda pro tuv)$/i.test(name)) return ['Voda','#0ea5e9']
  if (/^(administrativní poplatky|správa)$/i.test(name)) return ['Správní poplatky','#7c3aed']
  if (/^(osvětlení|užívání společných prostor|úklid|televize a internet)$/i.test(name)) return ['Doplňkové služby','#16a34a']
  return ['Jiné služby','#6b7280']
}

type DetailMode = 'read' | 'edit' | 'create'

type Props = {
  sheetId: string
  validFrom?: string | null
  validTo?: string | null
  allowCorrection?: boolean
  allowText?: boolean
  readOnly?: boolean
  onSaved?: () => Promise<void>
  onCountChange?: (count: number) => void
  onAttachmentsChanged?: () => void
}

type ServiceFormValue = {
  serviceId: string
  name: string
  categoryId: string | null
  billingTypeId: string | null
  sheetId: string | null
  vatRateId: string | null
  amount: number | null
  periodicityId: string | null
  billingPeriodicityId: string | null
  payerSide: 'tenant' | 'landlord'
  isRebillable: boolean
  splitToUnits: boolean
  splitBasis: string
  note: string
  validFrom: string | null
  validTo: string | null
}

function normalizeName(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, '')
}

function resolvePeriodicityId(
  items: Array<{ id: string; name: string }>,
  preferredNames: string[]
): string | null {
  if (!items.length) return null
  const normalizedPreferred = preferredNames.map((n) => normalizeName(n))
  const found = items.find((i) => normalizedPreferred.includes(normalizeName(i.name)))
  return found?.id ?? null
}

function buildEmptyFormValue(): ServiceFormValue {
  return {
    serviceId: '',
    name: '',
    categoryId: null,
    billingTypeId: null,
    sheetId: null,
    vatRateId: null,
    amount: null,
    periodicityId: null,
    billingPeriodicityId: null,
    payerSide: 'tenant',
    isRebillable: true,
    splitToUnits: false,
    splitBasis: '',
    note: '',
    validFrom: null,
    validTo: null,
  }
}

export default function EvidenceSheetServicesTab({ sheetId, allowText=false, allowCorrection=false, onSaved, validFrom, validTo, readOnly = false, onCountChange, onAttachmentsChanged }: Props) {
  const toast = useToast()

  const [services, setServices] = useState<EvidenceSheetServiceRow[]>([])
  const [loading, setLoading] = useState(true)

  const [catalog, setCatalog] = useState<ServiceCatalogRow[]>([])
  const [loadingCatalog, setLoadingCatalog] = useState(true)
  const [catalogSearchText, setCatalogSearchText] = useState('')
  const [catalogCategoryId, setCatalogCategoryId] = useState<string | null>(null)

  const [categories, setCategories] = useState<Array<{ id: string; name: string; color?: string | null }>>([])
  const [billingTypes, setBillingTypes] = useState<Array<{ id: string; name: string; color?: string | null }>>([])
  const [units, setUnits] = useState<Array<{ id: string; name: string }>>([])
  const [vatRates, setVatRates] = useState<Array<{ id: string; name: string }>>([])
  const [periodicities, setPeriodicities] = useState<Array<{ id: string; name: string }>>([])

  const [searchText, setSearchText] = useState('')
  const [sort, setSort] = useState<ListViewSortState>(SERVICE_CATALOG_DEFAULT_SORT)
  const [colPrefs, setColPrefs] = useState<Pick<ViewPrefs, 'colWidths' | 'colOrder' | 'colHidden'>>({
    colWidths: {},
    colOrder: [],
    colHidden: [],
  })
  const [colsOpen, setColsOpen] = useState(false)

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [detailMode, setDetailMode] = useState<DetailMode>('read')
  const [viewMode, setViewMode] = useState<'list' | 'detail' | 'attachments'>('list')
  const [activeTab, setActiveTab] = useState<'form' | 'attachments'>('form')
  const [attachmentsReturnView, setAttachmentsReturnView] = useState<'list' | 'detail'>('list')

  const [correction,setCorrection]=useState(false)
  const [blocked,setBlocked]=useState('')
  useEffect(()=>{
    let live=true
    setCorrection(false)
    setBlocked('')
    if(allowCorrection) void supabase.rpc('correct_el_line',{target:sheetId,change:null}).then(({error,data})=>{
      if(!live)return
      if(error)setBlocked(error.code==='PGRST202'?'Pro opravy aktivního EL je třeba spustit SQL 137.':error.message)
      else setCorrection(data===sheetId)
    })
    return ()=>{live=false}
  },[allowCorrection,sheetId])
  const [textSheet,setTextSheet]=useState<string|null>(null)
  useEffect(()=>{
    let live=true
    setTextSheet(null)
    if(allowText) void supabase.rpc('edit_el_text',{target:sheetId}).then(({data,error})=>{
      if(live && !error && data===sheetId)setTextSheet(sheetId)
    })
    return ()=>{live=false}
  },[allowText,sheetId])
  const textAccess=allowText && textSheet===sheetId
  const [onlyText,setOnlyText]=useState(false)
  const textOnly=readOnly && textAccess && (!correction || onlyText)
  const mayEdit=!readOnly || (allowCorrection && correction) || textAccess
  const [formValue, setFormValue] = useState<ServiceFormValue>(() => buildEmptyFormValue())
  const [isCustomService, setIsCustomService] = useState(false)
  const [saving, setSaving] = useState(false)

  // Track if component was "away" to reset viewMode when returning
  const wasHiddenRef = useRef(false)
  const containerRef = useRef<HTMLDivElement>(null)

  const attachmentsApiRef = useRef<AttachmentsManagerApi | null>(null)
  const [attachmentsUiState, setAttachmentsUiState] = useState<AttachmentsManagerUiState>({
    hasSelection: false,
    isDirty: false,
    mode: 'list',
  })

  const reloadServices = useCallback(async () => {
    try {
      setLoading(true)
      const data = await listEvidenceSheetServices(sheetId)
      setServices(data)
      onCountChange?.(data.length)
    } catch (e: any) {
      logger.error('listEvidenceSheetServices failed', e)
      toast.showError(e?.message ?? 'Chyba při načítání služeb')
    } finally {
      setLoading(false)
    }
  }, [toast, sheetId, onCountChange])

  useEffect(() => {
    if (!sheetId || sheetId === 'new') {
      setServices([])
      setLoading(false)
      onCountChange?.(0)
      return
    }
    void reloadServices()
  }, [sheetId, reloadServices, onCountChange])

  // Detect when tab becomes visible again and reset to list view
  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting && wasHiddenRef.current && viewMode === 'detail') {
          // Tab became visible again and we were in detail mode - reset to list
          setViewMode('list')
          setSelectedId(null)
        }
        wasHiddenRef.current = !entry.isIntersecting
      },
      { threshold: 0.1 }
    )

    observer.observe(container)

    return () => {
      observer.disconnect()
    }
  }, [viewMode])

  // Reset viewMode na list když není vybraná služba
  useEffect(() => {
    if (!selectedId && viewMode === 'detail') {
      setViewMode('list')
    }
  }, [selectedId, viewMode])

  useEffect(() => {
    let cancelled = false

    ;(async () => {
      try {
        setLoadingCatalog(true)
        const data = await listServiceCatalog({
          includeArchived: false,
          searchText: catalogSearchText,
          categoryId: catalogCategoryId,
        })
        if (cancelled) return
        setCatalog(data)
      } catch (e: any) {
        if (!cancelled) {
          logger.error('listServiceCatalog failed', e)
          toast.showError('Chyba při načítání katalogu služeb')
        }
      } finally {
        if (!cancelled) setLoadingCatalog(false)
      }
    })()

    return () => {
      cancelled = true
    }
  }, [catalogSearchText, catalogCategoryId, toast])

  useEffect(() => {
    if (detailMode !== 'create') return
    if (periodicities.length === 0) return

    const monthlyId = resolvePeriodicityId(periodicities, ['Měsíčně', 'Mesicne'])
    const yearlyId = resolvePeriodicityId(periodicities, ['Ročně', 'Rocne', 'Roční', 'Rocni'])

    setFormValue((prev) => ({
      ...prev,
      periodicityId: prev.periodicityId ?? monthlyId,
      billingPeriodicityId: prev.billingPeriodicityId ?? yearlyId,
      payerSide: 'tenant',
    }))
  }, [detailMode, periodicities])

  useEffect(() => {
    let cancelled = false

    async function loadGenericTypes() {
      try {
        const [cats, bills, unitsRes, vats, periods] = await Promise.all([
          supabase.from('generic_types').select('id, name, color').eq('category', 'service_types').eq('active', true).order('order_index'),
          supabase.from('generic_types').select('id, name, color').eq('category', 'service_billing_types').eq('active', true).order('order_index'),
          supabase.from('generic_types').select('id, name').eq('category', 'service_units').eq('active', true).order('order_index'),
          supabase.from('generic_types').select('id, name').eq('category', 'vat_rates').eq('active', true).order('order_index'),
          supabase.from('generic_types').select('id:code, name').eq('category', 'service_periodicities').eq('active', true).order('order_index'),
        ])

        if (cats.error) throw cats.error
        if (bills.error) throw bills.error
        if (unitsRes.error) throw unitsRes.error
        if (vats.error) throw vats.error
        if (periods.error) throw periods.error

        if (cancelled) return
        setCategories((cats.data ?? []) as any)
        setBillingTypes((bills.data ?? []) as any)
        setUnits((unitsRes.data ?? []) as any)
        setVatRates((vats.data ?? []) as any)
        setPeriodicities((periods.data ?? []) as any)
      } catch (e: any) {
        if (!cancelled) {
          logger.error('loadGenericTypes failed', e)
          toast.showError('Chyba při načítání číselníků')
        }
      }
    }

    void loadGenericTypes()

    return () => {
      cancelled = true
    }
  }, [toast])

  useEffect(() => {
    let cancelled = false

    ;(async () => {
      try {
        const prefs = await loadViewPrefs(SERVICE_CATALOG_VIEW_KEY, {
          colWidths: {},
          colOrder: [],
          colHidden: [],
          sort: SERVICE_CATALOG_DEFAULT_SORT,
        })
        if (cancelled) return
        if (prefs) {
          setColPrefs({
            colWidths: prefs.colWidths ?? {},
            colOrder: prefs.colOrder ?? [],
            colHidden: prefs.colHidden ?? [],
          })
          if (prefs.sort) setSort(prefs.sort)
        }
      } catch (e: any) {
        if (!cancelled) logger.error('loadViewPrefs failed', e)
      }
    })()

    return () => {
      cancelled = true
    }
  }, [])

  const selectService = useCallback(
    (id: string) => {
      const row = services.find((s) => s.id === id)
      if (!row) return
      setSelectedId(row.id)

      setFormValue({
        serviceId: row.service_id ?? '',
        name: row.service_name ?? '',
        billingTypeId: null,
        vatRateId: null,
        amount: row.unit_price ?? null,
        periodicityId: row.payment_period ?? null,
        billingPeriodicityId: row.settlement_period ?? null,
        payerSide: 'tenant',
        isRebillable: true,
        splitToUnits: false,
        splitBasis: '',
        note: '',
        ...row.catalog,
        categoryId:row.catalog?.categoryId ?? categories.find(c=>c.name===category(row.service_name)[0])?.id ?? null,
        sheetId:row.catalog?.sheetId ?? (row.unit_type==='person'?units.find(c=>/osob/i.test(c.name))?.id??null:null),
        ...row.el_options,
        validFrom: row.valid_from ?? null,
        validTo: row.valid_to ?? null,
      })
      setIsCustomService(!row.service_id)
    },
    [services,categories,units]
  )

  const openDetailRead = useCallback((id=selectedId) => {
    if (!id) return
    selectService(id)
    setDetailMode('read')
    setViewMode('detail')
    setActiveTab('form')
  }, [selectedId, selectService])

  const openDetailEdit = useCallback(() => {
    if (!selectedId || !mayEdit) {
      toast.showWarning('Nejprve vyberte službu')
      return
    }
    setOnlyText(false)
    selectService(selectedId)
    setDetailMode('edit')
    setViewMode('detail')
    setActiveTab('form')
  }, [selectedId, selectService, mayEdit, toast])

  const openCreate = useCallback(() => {
    if (readOnly) return
    setDetailMode('create')
    setViewMode('detail')
    setActiveTab('form')
    setFormValue(buildEmptyFormValue())
    setIsCustomService(false)
  }, [readOnly])

  const closeDetail = useCallback(() => {
    if (viewMode !== 'detail') return
    setViewMode('list')
    setDetailMode('read')
  }, [viewMode])

  const openAttachmentsManager = useCallback(
    (returnView: 'list' | 'detail') => {
      if (!selectedId) return
      setAttachmentsReturnView(returnView)
      setViewMode('attachments')
    },
    [selectedId]
  )

  const closeAttachmentsManager = useCallback(() => {
    setViewMode(attachmentsReturnView)
    onAttachmentsChanged?.()
  }, [attachmentsReturnView, onAttachmentsChanged])

  const handlePrevious = useCallback(() => {
    if (!selectedId) return
    const index = services.findIndex((s) => s.id === selectedId)
    if (index > 0) {
      const prevService = services[index - 1]
      if (prevService) {
        selectService(prevService.id)
      }
    }
  }, [services, selectService, selectedId])

  const handleNext = useCallback(() => {
    if (!selectedId) return
    const index = services.findIndex((s) => s.id === selectedId)
    if (index >= 0 && index < services.length - 1) {
      const nextService = services[index + 1]
      if (nextService) {
        selectService(nextService.id)
      }
    }
  }, [services, selectService, selectedId])

  const handleSave = useCallback(async () => {
    if (detailMode === 'read' || !mayEdit || saving) return

    if (!textOnly && !isCustomService && !formValue.serviceId) {
      toast.showWarning('Vyberte službu z katalogu nebo zapněte režim "Vlastní služba".')
      return
    }

    if (isCustomService && !formValue.name?.trim()) {
      toast.showWarning('Vyplňte název vlastní služby.')
      return
    }

    try {
      setSaving(true)

      const current = detailMode==='edit' ? services.find(item=>item.id===selectedId) : undefined
      if(detailMode==='edit' && !current) throw Error('Obnovte seznam služeb.')
      if(textOnly && current){
        const {error}=await supabase.rpc('edit_el_text',{target:sheetId,item:current.id,stamp:current.updated_at,label:formValue.name.trim(),memo:formValue.note})
        if(error)throw Error(error.message)
        await reloadServices()
        await onSaved?.()
        toast.showSuccess('Text služby uložen')
        setViewMode('list')
        setDetailMode('read')
        return
      }
      const {categoryId,billingTypeId,sheetId:unitId,vatRateId,splitToUnits,splitBasis,note}=formValue
      const perPerson=/osob|person/i.test([units.find(c=>c.id===unitId)?.name,billingTypes.find(c=>c.id===billingTypeId)?.name].join(' '))
      if(allowCorrection && !window.confirm('Opravit službu na aktivním EL? Při změně částky se přepočítají dosud neschválené měsíční návrhy tohoto EL.'))return
      const id=await saveEvidenceSheetServices(sheetId,[{
        id:current?.id, updated_at:current?.updated_at,
        el_options:{categoryId,billingTypeId,sheetId:unitId,vatRateId,payerSide:'tenant',isRebillable:false,splitToUnits,splitBasis,note},
        service_id:isCustomService?null:formValue.serviceId||null, service_name:formValue.name.trim(),
        payment_period:formValue.periodicityId, settlement_period:formValue.billingPeriodicityId,
        unit_type:perPerson?'person':unitId?'flat':current?.unit_type??'flat',
        quantity:current?.unit_type==='person'&&!perPerson&&unitId?1:current?.quantity??1, unit_price:formValue.amount??0,total_amount:0,
        order_index:current?.order_index??Math.max(-1,...services.map(s=>s.order_index))+1,
        valid_from:validFrom??null,valid_to:validTo??null,
      }],allowCorrection)
      setSelectedId(id)
      await reloadServices()
      await onSaved?.()
      toast.showSuccess('Služba uložena')
      setDetailMode('read')
      setViewMode('detail')
    } catch (e: any) {
      logger.error('saveEvidenceSheetServices failed', e)
      toast.showError(e?.message ?? 'Chyba při ukládání služby')
    } finally {
      setSaving(false)
    }
  }, [detailMode, formValue, isCustomService, reloadServices, selectedId, services, toast, sheetId, validFrom, validTo, onSaved, units,billingTypes,mayEdit,saving,allowCorrection,textOnly])

  const handleSortChange = useCallback(
    (nextSort: ListViewSortState) => {
      setSort(nextSort)
      void saveViewPrefs(SERVICE_CATALOG_VIEW_KEY, {
        colWidths: colPrefs.colWidths,
        colOrder: colPrefs.colOrder,
        colHidden: colPrefs.colHidden,
        sort: nextSort,
      })
    },
    [colPrefs]
  )

  const handleColumnResize = useCallback(
    (key: string, width: number) => {
      setColPrefs((prev) => {
        const next = { ...prev, colWidths: { ...prev.colWidths, [key]: width } }
        void saveViewPrefs(SERVICE_CATALOG_VIEW_KEY, { ...next, sort })
        return next
      })
    },
    [sort]
  )

  const handleArchiveToggle = useCallback(
    async (serviceId: string, nextActive: boolean) => {
      if (readOnly) return
      try {
        await setEvidenceSheetServiceArchived(sheetId,serviceId, !nextActive)
        await onSaved?.()
        if (!nextActive && selectedId === serviceId) {
          setSelectedId(null)
        }
        await reloadServices()
      } catch (e: any) {
        logger.error('setEvidenceSheetServiceArchived failed', e)
        toast.showError(e?.message ?? 'Chyba při archivaci služby')
      }
    },
    [readOnly, reloadServices, selectedId, toast,sheetId,onSaved]
  )

  const listItems = useMemo<ServiceCatalogListItem[]>(() => {
    return services.map((row) => {
      const [fallback,color]=category(row.service_name??'')
      const options=row.el_options
      const cat=categories.find(c=>c.id===options?.categoryId)
      const billing=billingTypes.find(c=>c.id===options?.billingTypeId)
      const name=cat?.name||row.category_name||fallback
      return ({
      id: row.id,
      name: row.service_name ?? '—',
      categoryId: null,
      categoryName: name,
      categoryColor: cat?.color || row.category_color || categories.find(c=>c.name===name)?.color || color,
      billingTypeName: billing?.name ?? row.billing_type_name ?? '—',
      billingTypeColor: billing?.color ?? row.billing_type_color ?? null,
      unitName: units.find(c=>c.id===options?.sheetId)?.name || row.unit_name || (row.unit_type==='person'?'osoba':'—'),
      basePrice: row.unit_price ?? null,
      vatRateName: vatRates.find(c=>c.id===options?.vatRateId)?.name ?? row.vat_rate_name ?? '—',
      active: !(row.is_archived ?? false),
      isArchived: !!row.is_archived,
    })})
  }, [services,categories,billingTypes,units,vatRates])

  const filteredItems = useMemo(() => {
    const q = searchText.trim().toLowerCase()
    if (!q) return listItems
    return listItems.filter((item) => (
      item.name.toLowerCase().includes(q) ||
      item.categoryName.toLowerCase().includes(q) ||
      item.billingTypeName.toLowerCase().includes(q) ||
      item.unitName.toLowerCase().includes(q) ||
      item.vatRateName.toLowerCase().includes(q)
    ))
  }, [listItems, searchText])

  const preparedColumns = useMemo(() => applyColumnPrefs(columns, colPrefs), [colPrefs])

  const sortedRows = useMemo(() => {
    const rows = filteredItems.map((item) => {
      const row = buildServiceCatalogListRow(item)
      const line=services.find(s=>s.id===item.id)!
      const isActive = !!item.active
      return {
        ...row,
        missing: [!line.payment_period ? 'periodicita plateb' : '',
          !line.settlement_period ? 'periodicita vyúčtování' : ''].filter(Boolean),
        data: {
          ...row.data,
          payer:'Nájemník',
          rebill:'—',
          split:line.el_options?.splitToUnits==null?'—':line.el_options.splitToUnits?'Ano':'Ne',
          basis:line.el_options?.splitToUnits?line.el_options.splitBasis:'—',
          note:line.el_options?.note||'—',
          quantity:line.quantity,
          start:validFrom?.split('-').reverse().join('.')??'—',
          end:validTo?.split('-').reverse().join('.')??'—',
          monthly:money.format(line.total_amount),
          payment:periodicities.find(p=>p.id===line.payment_period)?.name??'—',
          settle:line.settlement_period==='pausalni'?'Paušální':periodicities.find(p=>p.id===line.settlement_period)?.name??'—',
          active: (
            <input
              type="checkbox"
              checked={isActive}
              disabled={readOnly}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => handleArchiveToggle(String(row.id), e.target.checked)}
              aria-label={isActive ? 'Označit jako archivované' : 'Označit jako aktivní'}
              title={isActive ? 'Archivovat' : 'Obnovit'}
            />
          ),
        },
      }
    })
    if (!sort?.key) return rows
    const dir = sort.dir === 'desc' ? -1 : 1
    return [...rows].sort((a, b) => {
      const aVal = getServiceCatalogSortValue(a.raw as ServiceCatalogListItem, sort.key)
      const bVal = getServiceCatalogSortValue(b.raw as ServiceCatalogListItem, sort.key)
      if (aVal < bVal) return -1 * dir
      if (aVal > bVal) return 1 * dir
      return 0
    })
  }, [filteredItems, handleArchiveToggle, readOnly, sort,services,periodicities,validFrom,validTo])

  const selectedRow = useMemo(() => services.find((s) => s.id === selectedId) ?? null, [services, selectedId])
  const selectedIndex = useMemo(() => (selectedId ? services.findIndex((s) => s.id === selectedId) : -1), [services, selectedId])
  const isFormReadOnly = textOnly || !mayEdit || saving || detailMode === 'read'
  const canGoPrevious = selectedIndex > 0
  const canGoNext = selectedIndex >= 0 && selectedIndex < services.length - 1
  const positionLabel = selectedIndex >= 0 ? `${selectedIndex + 1}/${services.length}` : null

  if (!sheetId || sheetId === 'new') {
    return (
      <div className="detail-form">
        <section className="detail-form__section">
          <h3 className="detail-form__section-title">Služby</h3>
          <p style={{ color: 'var(--color-text-muted)', padding: '1rem 0' }}>
            Služby budou dostupné po uložení jednotky.
          </p>
        </section>
      </div>
    )
  }

  return (
    <div className="detail-form detail-form--fill" ref={containerRef}>
      {viewMode === 'list' && (
        <>
          <section className="detail-form__section">
            {blocked && !textAccess && <div role="status" className="detail-form__hint">{blocked}</div>}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 className="detail-form__section-title">Služby měsíčně · {money.format(services.reduce((sum,s)=>sum+(s.is_archived?0:Number(s.total_amount)),0))}</h3>
            </div>

            {loading && <div className="detail-form__hint">Načítám služby...</div>}

            {!loading && (
              <ListView
                toolbarRightSlot={
              <div className="common-actions">
                {!readOnly && (
                  <button type="button" className="common-actions__btn" title="Nová" aria-label="Nová" onClick={openCreate}>
                    <span className="common-actions__icon">{getIcon('add' as IconKey)}</span>
                    <span className="common-actions__label">Nová</span>
                  </button>
                )}

                {selectedId && (
                  <>
                    <button type="button" className="common-actions__btn" title="Detail" aria-label="Detail" onClick={()=>openDetailRead()}>
                      <span className="common-actions__icon">{getIcon('eye' as IconKey)}</span>
                      <span className="common-actions__label">Detail</span>
                    </button>
                    {mayEdit && !selectedRow?.is_archived && (
                      <button type="button" className="common-actions__btn" title="Upravit" aria-label="Upravit" onClick={openDetailEdit}>
                        <span className="common-actions__icon">{getIcon('edit' as IconKey)}</span>
                        <span className="common-actions__label">Upravit</span>
                      </button>
                    )}
                    <button type="button" className="common-actions__btn" title="Přílohy" aria-label="Přílohy" onClick={() => openAttachmentsManager('list')}>
                      <span className="common-actions__icon">{getIcon('paperclip' as IconKey)}</span>
                      <span className="common-actions__label">Přílohy</span>
                    </button>
                  </>
                )}

              </div>
                }
                columns={preparedColumns}
                rows={sortedRows}
                filterValue={searchText}
                onFilterChange={setSearchText}
                selectedId={selectedId}
                onRowClick={(row) => setSelectedId(String(row.id))}
                onRowDoubleClick={(row) => {
                  setSelectedId(String(row.id))
                  openDetailRead(String(row.id))
                }}
                sort={sort}
                onSortChange={handleSortChange}
                onColumnSettings={() => setColsOpen(true)}
                onColumnResize={handleColumnResize}
                emptyText="Zatím nejsou přiřazeny žádné služby."
              />
            )}
          </section>

          <ListViewColumnsDrawer
            open={colsOpen}
            onClose={() => setColsOpen(false)}
            columns={columns}
            fixedFirstKey="category"
            requiredKeys={['name']}
            value={{
              order: colPrefs.colOrder ?? [],
              hidden: colPrefs.colHidden ?? [],
            }}
            sortBy={sort ?? undefined}
            onChange={(next) => {
              setColPrefs((prev) => {
                const updated = {
                  ...prev,
                  colOrder: next.order,
                  colHidden: next.hidden,
                }
                void saveViewPrefs(SERVICE_CATALOG_VIEW_KEY, {
                  colWidths: updated.colWidths ?? {},
                  colOrder: updated.colOrder ?? [],
                  colHidden: updated.colHidden ?? [],
                  sort: sort,
                })
                return updated
              })
            }}
            onSortChange={(nextSort) => handleSortChange(nextSort)}
            onReset={() => {
              const resetPrefs = {
                colWidths: {},
                colOrder: [],
                colHidden: [],
              }
              setColPrefs(resetPrefs)
              setSort(SERVICE_CATALOG_DEFAULT_SORT)
              void saveViewPrefs(SERVICE_CATALOG_VIEW_KEY, {
                ...resetPrefs,
                sort: SERVICE_CATALOG_DEFAULT_SORT,
              })
            }}
          />
        </>
      )}

      {viewMode === 'detail' && (
        <section className="detail-form__section detail-form__section--scroll">
          <div className="detail-subdetail">
            {/* Toolbar fixní nahoře */}
            <div className="detail-subdetail__header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 className="detail-form__section-title" style={{ marginBottom: 0 }}>
                {detailMode === 'create' ? 'Nová služba' : 'Detail služby'}
              </h3>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              {detailMode !== 'create' && selectedId && positionLabel && (
                <span className="common-actions__counter">{positionLabel}</span>
              )}
              {detailMode !== 'create' && selectedId && (
                <>
                  <button
                    type="button"
                    onClick={handlePrevious}
                    disabled={!canGoPrevious}
                    className="common-actions__btn"
                    title="Předchozí"
                  >
                    <span className="common-actions__icon">{getIcon('chevron-left' as IconKey)}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleNext}
                    disabled={!canGoNext}
                    className="common-actions__btn"
                    title="Další"
                  >
                    <span className="common-actions__icon">{getIcon('chevron-right' as IconKey)}</span>
                  </button>
                </>
              )}
              {detailMode === 'read' && !readOnly && (
                <button type="button" className="common-actions__btn" title="Přidat" aria-label="Přidat" onClick={openCreate}>
                  <span className="common-actions__icon">{getIcon('add' as IconKey)}</span>
                  <span className="common-actions__label">Přidat</span>
                </button>
              )}
              {detailMode !== 'read' && selectedId && (
                <button type="button" className="common-actions__btn" title="Číst" aria-label="Číst" onClick={()=>openDetailRead()}>
                  <span className="common-actions__icon">{getIcon('eye' as IconKey)}</span>
                  <span className="common-actions__label">Číst</span>
                </button>
              )}
              {detailMode === 'read' && mayEdit && !selectedRow?.is_archived && selectedId && (
                <button type="button" className="common-actions__btn" title="Upravit" aria-label="Upravit" onClick={openDetailEdit}>
                  <span className="common-actions__icon">{getIcon('edit' as IconKey)}</span>
                  <span className="common-actions__label">Upravit</span>
                </button>
              )}

              {(detailMode === 'edit' || detailMode === 'create') && (
                <button type="button" className="common-actions__btn" title="Uložit" aria-label="Uložit" onClick={() => void handleSave()} disabled={saving}>
                  <span className="common-actions__icon">{getIcon('save' as IconKey)}</span>
                  <span className="common-actions__label">Uložit</span>
                </button>
              )}

              {selectedId && (
                <button type="button" className="common-actions__btn" title="Přílohy" aria-label="Přílohy" onClick={() => openAttachmentsManager('detail')}>
                  <span className="common-actions__icon">{getIcon('paperclip' as IconKey)}</span>
                  <span className="common-actions__label">Přílohy</span>
                </button>
              )}

              <button type="button" className="common-actions__btn" title="Zavřít" aria-label="Zavřít" onClick={closeDetail}>
                <span className="common-actions__icon">{getIcon('close' as IconKey)}</span>
                <span className="common-actions__label">Zavřít</span>
              </button>
            </div>
            </div>

            <div className="detail-subdetail__tabs" style={{ display: 'flex', gap: 10, marginBottom: 14 }}>
              <button
                type="button"
                className={activeTab === 'form' ? 'common-actions__btn common-actions__btn--active' : 'common-actions__btn'}
                onClick={() => setActiveTab('form')}
              >
                Formulář
              </button>

              <button
                type="button"
                className={activeTab === 'attachments' ? 'common-actions__btn common-actions__btn--active' : 'common-actions__btn'}
                onClick={() => setActiveTab('attachments')}
                disabled={!selectedId}
                style={{
                  opacity: selectedId ? 1 : 0.5,
                }}
              >
                📎 Přílohy
              </button>
            </div>

            {/* Scrollovací oblast pro obsah */}
            <div className="detail-subdetail__content">
              {activeTab === 'form' && (
                <div className="detail-form__grid detail-form__grid--narrow">
                {textAccess && detailMode==='edit' && <div className="detail-form__field detail-form__field--span-2">
                  {correction && <label><input type="checkbox" checked={onlyText} disabled={saving} onChange={ev=>{if(selectedId)selectService(selectedId);setOnlyText(ev.target.checked)}} /> Opravit pouze text</label>}
                  {textOnly && <span role="status"> Oprava názvu a poznámky bez změny částek a úhrad</span>}
                </div>}
                <div className="detail-form__field detail-form__field--span-2" style={{ padding: 12, background: 'var(--color-bg-secondary)', borderRadius: 4 }}>
                <label className="detail-form__label" style={{ marginBottom: 8 }}>
                  Typ služby
                </label>
                <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
                  <label style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                    <input
                      type="radio"
                      name="service-type"
                      checked={!isCustomService}
                      onChange={() => setIsCustomService(false)}
                      disabled={isFormReadOnly || allowCorrection}
                    />
                    <span>Služba z katalogu</span>
                  </label>

                  <label style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                    <input
                      type="radio"
                      name="service-type"
                      checked={isCustomService}
                      onChange={() => setIsCustomService(true)}
                      disabled={isFormReadOnly || allowCorrection}
                    />
                    <span>Vlastní služba</span>
                  </label>
                </div>
              </div>

              {!isCustomService && (
                <div className="detail-form__field detail-form__field--span-2">
                  <label className="detail-form__label">Katalogová služba</label>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 8 }}>
                    <input
                      type="text"
                      className="detail-form__input"
                      placeholder="Hledat název, kód nebo popis..."
                      value={catalogSearchText}
                      onChange={(e) => setCatalogSearchText(e.target.value)}
                      disabled={isFormReadOnly || allowCorrection}
                    />
                    <select
                      className="detail-form__input"
                      value={catalogCategoryId || ''}
                      onChange={(e) => setCatalogCategoryId(e.target.value || null)}
                      disabled={isFormReadOnly || allowCorrection}
                    >
                      <option value="">— všechny kategorie —</option>
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <select
                    className="detail-form__input"
                    value={formValue.serviceId}
                    onChange={(e) => {
                      const id = e.target.value
                      const svc = catalog.find((c) => c.id === id)

                      setFormValue((prev) => ({
                        ...prev,
                        serviceId: id,
                        name: svc?.name ?? '',
                        categoryId: svc?.category_id ?? null,
                        billingTypeId: svc?.billing_type_id ?? null,
                        sheetId: svc?.unit_id ?? null,
                        vatRateId: svc?.vat_rate_id ?? null,
                        amount: svc?.base_price ?? null,
                      }))
                    }}
                    disabled={isFormReadOnly || allowCorrection}
                  >
                    <option value="">{loadingCatalog ? 'Načítám katalog...' : '— vyberte službu —'}</option>
                    {!loadingCatalog && catalog.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {(isCustomService || textOnly) && (
                <div className="detail-form__field detail-form__field--span-2">
                  <label className="detail-form__label">Název služby</label>
                  <input
                    className="detail-form__input"
                    value={formValue.name}
                    onChange={(e) => setFormValue((prev) => ({ ...prev, name: e.target.value }))}
                    readOnly={textOnly ? saving || detailMode==='read' : isFormReadOnly || allowCorrection}
                  />
                </div>
              )}

              <div className="detail-form__field">
                <label className="detail-form__label">Kategorie</label>
                <select
                  className="detail-form__input"
                  value={formValue.categoryId ?? ''}
                  onChange={(e) => setFormValue((prev) => ({ ...prev, categoryId: e.target.value || null }))}
                  disabled={isFormReadOnly}
                >
                  <option value="">—</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="detail-form__field">
                <label className="detail-form__label">Účtování</label>
                <select
                  className="detail-form__input"
                  value={formValue.billingTypeId ?? ''}
                  onChange={(e) => setFormValue((prev) => ({ ...prev, billingTypeId: e.target.value || null }))}
                  disabled={isFormReadOnly}
                >
                  <option value="">—</option>
                  {billingTypes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="detail-form__field">
                <label className="detail-form__label">Jednotka</label>
                <select
                  className="detail-form__input"
                  value={formValue.sheetId ?? ''}
                  onChange={(e) => setFormValue((prev) => ({ ...prev, sheetId: e.target.value || null }))}
                  disabled={isFormReadOnly}
                >
                  <option value="">—</option>
                  {units.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="detail-form__field">
                <label className="detail-form__label">DPH</label>
                <select
                  className="detail-form__input"
                  value={formValue.vatRateId ?? ''}
                  onChange={(e) => setFormValue((prev) => ({ ...prev, vatRateId: e.target.value || null }))}
                  disabled={isFormReadOnly}
                >
                  <option value="">—</option>
                  {vatRates.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="detail-form__field">
                <label className="detail-form__label">Částka</label>
                <input
                  className="detail-form__input"
                  type="number"
                  value={formValue.amount ?? ''}
                  onChange={(e) => setFormValue((prev) => ({ ...prev, amount: e.target.value ? Number(e.target.value) : null }))}
                  readOnly={isFormReadOnly}
                />
              </div>

              <div className="detail-form__field">
                <label className="detail-form__label">Periodicita platby</label>
                <select
                  className="detail-form__input"
                  value={formValue.periodicityId ?? ''}
                  onChange={(e) => setFormValue((prev) => ({ ...prev, periodicityId: e.target.value || null }))}
                  disabled={isFormReadOnly}
                >
                  <option value="">—</option>
                  {periodicities.filter(c=>!allowCorrection || c.id==="mesicne" || c.id===formValue.periodicityId).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="detail-form__field">
                <label className="detail-form__label">Periodicita vyúčtování</label>
                <select
                  className="detail-form__input"
                  value={formValue.billingPeriodicityId ?? ''}
                  onChange={(e) => setFormValue((prev) => ({ ...prev, billingPeriodicityId: e.target.value || null }))}
                  disabled={isFormReadOnly}
                >
                  <option value="">—</option>
                  <option value="pausalni">Paušální</option>
                  {periodicities.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="detail-form__field">
                <label className="detail-form__label">Kdo hradí</label>
                <input className="detail-form__input" readOnly value="Nájemník" />
              </div>

              <div className="detail-form__field">
                <label style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 22 }}>
                  <input
                    type="checkbox"
                    checked={formValue.splitToUnits}
                    onChange={(e) => setFormValue((prev) => ({ ...prev, splitToUnits: e.target.checked }))}
                    disabled={isFormReadOnly}
                  />
                  <span>Rozpočítat na jednotky</span>
                </label>
              </div>

              {formValue.splitToUnits && (
                <div className="detail-form__field detail-form__field--span-2">
                  <label className="detail-form__label">Základ rozpočtu</label>
                  <input
                    className="detail-form__input"
                    value={formValue.splitBasis}
                    onChange={(e) => setFormValue((prev) => ({ ...prev, splitBasis: e.target.value }))}
                    readOnly={isFormReadOnly}
                    placeholder="např. m2, osoby, jednotky"
                  />
                </div>
              )}

              <div className="detail-form__field detail-form__field--span-2">
                <label className="detail-form__label">Platnost služby podle EL</label>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  <div>
                    <label style={{ display: 'block', fontSize: 12, marginBottom: 4, color: 'var(--color-text-subtle)' }}>Platí od</label>
                    <input
                      type="date"
                      className="detail-form__input"
                      value={validFrom ?? ''}
                      disabled={true}
                      style={{ backgroundColor: 'var(--color-bg-secondary)', cursor: 'not-allowed' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 12, marginBottom: 4, color: 'var(--color-text-subtle)' }}>Platí do</label>
                    <input
                      type="date"
                      className="detail-form__input"
                      value={validTo ?? ''}
                      disabled={true}
                      style={{ backgroundColor: 'var(--color-bg-secondary)', cursor: 'not-allowed' }}
                    />
                  </div>
                </div>
              </div>

              <div className="detail-form__field detail-form__field--span-2">
                <label className="detail-form__label">Poznámka</label>
                <textarea
                  className="detail-form__input"
                  value={formValue.note}
                  onChange={(e) => setFormValue((prev) => ({ ...prev, note: e.target.value }))}
                  readOnly={!mayEdit || saving || detailMode==='read'}
                />
              </div>
            </div>
              )}

              {activeTab === 'attachments' && selectedId && (
                <DetailAttachmentsSection
                  entityType="evidence_sheet_service_binding"
                  entityId={selectedId}
                  entityLabel={selectedRow?.service_name ?? 'Služba'}
                  mode="view"
                />
              )}
            </div>
          </div>
        </section>
      )}

      {viewMode === 'attachments' && selectedId && (
        <section className="detail-form__section">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <h3 className="detail-form__section-title">Správa příloh</h3>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                onClick={() => void attachmentsApiRef.current?.add()}
                className="common-actions__btn"
                title="Přidat přílohu"
              >
                <span className="common-actions__icon">{getIcon('add' as IconKey)}</span>
                <span className="common-actions__label">Přidat</span>
              </button>
              {(attachmentsUiState.mode === 'edit' || attachmentsUiState.mode === 'new') && (
                <button
                  type="button"
                  onClick={() => void attachmentsApiRef.current?.save()}
                  disabled={!attachmentsUiState.isDirty}
                  className="common-actions__btn"
                  title="Uložit"
                >
                  <span className="common-actions__icon">{getIcon('save' as IconKey)}</span>
                  <span className="common-actions__label">Uložit</span>
                </button>
              )}

              <button type="button" onClick={closeAttachmentsManager} className="common-actions__btn" title="Zavřít správu příloh">
                <span className="common-actions__icon">{getIcon('close' as IconKey)}</span>
                <span className="common-actions__label">Zavřít</span>
              </button>
            </div>
          </div>

          <AttachmentsManagerFrame
            entityType="evidence_sheet_service_binding"
            entityId={selectedId}
            entityLabel={selectedRow?.service_name ?? 'Služba'}
            canManage={true}
            onRegisterManagerApi={(api) => {
              attachmentsApiRef.current = api
            }}
            onManagerStateChange={(state) => {
              setAttachmentsUiState(state)
            }}
          />
        </section>
      )}
    </div>
  )
}
