// FILE: app/modules/040-nemovitost/components/UnitServicesTab.tsx
// PURPOSE: Záložka služeb na jednotce – seznam + detail + přílohy
// NOTES: Umožňuje přidat službu z katalogu i vlastní položku

'use client'

import { useServiceGroups, groupColumns } from './ServiceGroups'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { listUnitServices, saveUnitService, setUnitServiceArchived, type UnitServiceRow } from '@/app/lib/services/unitServices'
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
  SERVICE_CATALOG_VIEW_KEY,
  buildServiceCatalogListRow,
  getServiceCatalogSortValue,
  type ServiceCatalogListItem,
} from '@/app/modules/070-sluzby/serviceCatalogListConfig'

import '@/app/styles/components/DetailForm.css'

const logger = createLogger('UnitServicesTab')

type DetailMode = 'read' | 'edit' | 'create'

type Props = {
  unitId: string
  readOnly?: boolean
  onCountChange?: (count: number) => void
  onAttachmentsChanged?: () => void
}

type ServiceFormValue = {
  serviceId: string
  name: string
  categoryId: string | null
  billingTypeId: string | null
  unitId: string | null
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
    unitId: null,
    vatRateId: null,
    amount: null,
    periodicityId: null,
    billingPeriodicityId: null,
    payerSide: 'landlord',
    isRebillable: true,
    splitToUnits: false,
    splitBasis: '',
    note: '',
    validFrom: null,
    validTo: null,
  }
}

function addDaysToDateString(dateString: string | null, days: number): string | null {
  if (!dateString) return null
  const parts = dateString.split('-').map(Number)
  if (parts.length !== 3 || parts.some((p) => Number.isNaN(p))) return dateString
  const [year, month, day] = parts
  const date = new Date(Date.UTC(year, month - 1, day))
  if (Number.isNaN(date.getTime())) return dateString
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

function resolveServiceName(...candidates: Array<string | null | undefined>): string {
  for (const candidate of candidates) {
    const value = (candidate ?? '').trim()
    if (value) return value
  }
  return ''
}

function buildFormValueFromRow(row: UnitServiceRow): ServiceFormValue {
  const resolvedCategoryId = row.resolved_category_id ?? row.category_id ?? null
  const resolvedBillingTypeId = row.resolved_billing_type_id ?? row.billing_type_id ?? null
  const resolvedUnitId = row.resolved_unit_id ?? row.service_unit_id ?? null
  const resolvedVatId = row.resolved_vat_rate_id ?? row.vat_rate_id ?? null

  return {
    serviceId: row.service_id ?? '',
    name: resolveServiceName(row.name, row.service_name, row.catalog_service_name),
    categoryId: resolvedCategoryId,
    billingTypeId: resolvedBillingTypeId,
    unitId: resolvedUnitId,
    vatRateId: resolvedVatId,
    amount: row.amount ?? row.catalog_base_price ?? null,
    periodicityId: row.periodicity_id ?? null,
    billingPeriodicityId: row.billing_periodicity_id ?? null,
    payerSide: (row.payer_side as 'tenant' | 'landlord') ?? 'tenant',
    isRebillable: row.is_rebillable ?? true,
    splitToUnits: row.split_to_units ?? false,
    splitBasis: row.split_basis ?? '',
    note: row.note ?? '',
    validFrom: row.valid_from ?? null,
    validTo: row.valid_to ?? null,
  }
}

function normalizeServiceName(value: string | null | undefined): string {
  return (value ?? '').trim()
}

function hasDuplicateServiceName(
  services: UnitServiceRow[],
  currentId: string | null,
  name: string | null | undefined
): boolean {
  const normalized = normalizeServiceName(name)
  if (!normalized) return false
  return services.some((s) => {
    if (currentId && s.id === currentId) return false
    const serviceName = resolveServiceName(s.name, s.service_name, s.catalog_service_name)
    return normalizeServiceName(serviceName) === normalized
  })
}

function isServiceActive(today: Date, validFrom: string | null, validTo: string | null): boolean {
  if (!validFrom && !validTo) return true // Bez omezení
  if (validFrom) {
    const fromDate = new Date(validFrom + 'T00:00:00')
    if (today < fromDate) return false // Ještě nezačala
  }
  if (validTo) {
    const toDate = new Date(validTo + 'T23:59:59.999')
    if (today > toDate) return false // Již skončila
  }
  return true
}

function getServiceStatus(
  today: Date,
  validFrom: string | null,
  validTo: string | null,
  isArchived: boolean
): string {
  if (isArchived) return 'Archivováno'
  if (validFrom) {
    const fromDate = new Date(validFrom + 'T00:00:00')
    if (today < fromDate) return 'Čekající'
  }
  if (validTo) {
    const toDate = new Date(validTo + 'T23:59:59.999')
    if (today > toDate) return 'Neaktivní'
  }
  return 'Aktivní'
}

export default function UnitServicesTab({ unitId, readOnly = false, onCountChange, onAttachmentsChanged }: Props) {
  const toast = useToast()

  const [services, setServices] = useState<UnitServiceRow[]>([])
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
  const [showArchived, setShowArchived] = useState(false)
  const [colsOpen, setColsOpen] = useState(false)

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [detailMode, setDetailMode] = useState<DetailMode>('read')
  const [viewMode, setViewMode] = useState<'list' | 'detail' | 'attachments'>('list')
  const [activeTab, setActiveTab] = useState<'form' | 'attachments'>('form')
  const [attachmentsReturnView, setAttachmentsReturnView] = useState<'list' | 'detail'>('list')
  const [copySource, setCopySource] = useState<{ id: string; name: string } | null>(null)
  const [copyValidFrom, setCopyValidFrom] = useState<string | null>(null)

  const [formValue, setFormValue] = useState<ServiceFormValue>(() => buildEmptyFormValue())
  const [isCustomService, setIsCustomService] = useState(false)
  const [saving, setSaving] = useState(false)

  const attachmentsApiRef = useRef<AttachmentsManagerApi | null>(null)
  const [attachmentsUiState, setAttachmentsUiState] = useState<AttachmentsManagerUiState>({
    hasSelection: false,
    isDirty: false,
    mode: 'list',
  })

  const reloadServices = useCallback(async () => {
    try {
      setLoading(true)
      const data = await listUnitServices(unitId, showArchived)
      setServices(data)
    } catch (e: any) {
      logger.error('listUnitServices failed', e)
      toast.showError(e?.message ?? 'Chyba při načítání služeb')
    } finally {
      setLoading(false)
    }
  }, [showArchived, toast, unitId])

  useEffect(() => {
    if (!unitId || unitId === 'new') {
      setServices([])
      setLoading(false)
      return
    }
    void reloadServices()
  }, [unitId, reloadServices])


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
      payerSide: prev.payerSide ?? 'landlord',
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
          supabase.from('generic_types').select('id, name').eq('category', 'service_periodicities').eq('active', true).order('order_index'),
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
      setFormValue(buildFormValueFromRow(row))
      setIsCustomService(!row.service_id)
    },
    [services]
  )

  const openDetailRead = useCallback(() => {
    if (!selectedId) return
    selectService(selectedId)
    setCopySource(null)
    setCopyValidFrom(null)
    setDetailMode('read')
    setViewMode('detail')
    setActiveTab('form')
  }, [selectedId, selectService])

  const openDetailEdit = useCallback(() => {
    if (!selectedId || readOnly) {
      toast.showSuccess('Nejprve vyberte službu')
      return
    }
    selectService(selectedId)
    setCopySource(null)
    setCopyValidFrom(null)
    setDetailMode('edit')
    setViewMode('detail')
    setActiveTab('form')
  }, [selectedId, selectService, readOnly, toast])

  const openCreate = useCallback(() => {
    if (readOnly) return
    setDetailMode('create')
    setViewMode('detail')
    setActiveTab('form')
    setFormValue(buildEmptyFormValue())
    setIsCustomService(false)
    setCopySource(null)
    setCopyValidFrom(null)
  }, [readOnly])

  const handleDuplicate = useCallback(() => {
    if (!selectedId) {
      toast.showSuccess('Nejprve vyberte službu')
      return
    }
    if (readOnly) return
    const row = services.find((s) => s.id === selectedId)
    if (!row) return
    if (!row.valid_to) {
      toast.showSuccess('Nejprve vyplňte „Platí do“ u původní služby.')
      setSelectedId(row.id)
      selectService(row.id)
      setDetailMode('edit')
      setViewMode('detail')
      setActiveTab('form')
      return
    }
    const nextValidFrom = addDaysToDateString(row.valid_to, 1)
    if (!nextValidFrom) {
      toast.showSuccess('Nelze určit datum platnosti kopie. Zkontrolujte „Platí do“ u původní služby.')
      return
    }
    const baseForm = buildFormValueFromRow(row)
    setSelectedId(null)
    setCopySource({ id: row.id, name: baseForm.name })
    setCopyValidFrom(nextValidFrom)
    setDetailMode('create')
    setViewMode('detail')
    setActiveTab('form')
    setFormValue({
      ...baseForm,
      name: baseForm.name ? `${baseForm.name} (kopie)` : baseForm.name,
      validFrom: nextValidFrom,
      validTo: null,
    })
    setIsCustomService(!row.service_id)
    toast.showSuccess(`Nová služba platí od ukončení původní, tj. od: ${nextValidFrom}.`)
  }, [readOnly, selectedId, selectService, services, toast])

  const closeDetail = useCallback(() => {
    if (viewMode !== 'detail') return
    setViewMode('list')
    setDetailMode('read')
    setCopySource(null)
    setCopyValidFrom(null)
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

  const groupView = useServiceGroups({
    scope: 'unit', id: unitId, services, readOnly, catalog, periodicities, search: searchText, showArchived, sort,
    onAttachmentsChanged, listing: viewMode === 'list', refresh: reloadServices, back: () => { setSelectedId(null); setViewMode('list') },
  })
  const { grouped } = groupView
  const orderedServices = useMemo(() => {
    const items = services.filter(s => !grouped.has(s.id))
    return items.sort((a, b) => {
      const aDate = a.valid_from ? new Date(a.valid_from).getTime() : Number.NEGATIVE_INFINITY
      const bDate = b.valid_from ? new Date(b.valid_from).getTime() : Number.NEGATIVE_INFINITY
      if (aDate !== bDate) return bDate - aDate
      const aTo = a.valid_to ? new Date(a.valid_to).getTime() : Number.NEGATIVE_INFINITY
      const bTo = b.valid_to ? new Date(b.valid_to).getTime() : Number.NEGATIVE_INFINITY
      if (aTo !== bTo) return bTo - aTo
      const aName = normalizeServiceName(a.service_name ?? a.name ?? a.catalog_service_name ?? '')
      const bName = normalizeServiceName(b.service_name ?? b.name ?? b.catalog_service_name ?? '')
      return aName.localeCompare(bName, 'cs')
    })
  }, [services, grouped])

  const handlePrevious = useCallback(() => {
    if (!selectedId) return
    const index = orderedServices.findIndex((s) => s.id === selectedId)
    if (index > 0) {
      const prevService = orderedServices[index - 1]
      if (prevService) {
        selectService(prevService.id)
      }
    }
  }, [orderedServices, selectService, selectedId])

  const handleNext = useCallback(() => {
    if (!selectedId) return
    const index = orderedServices.findIndex((s) => s.id === selectedId)
    if (index >= 0 && index < orderedServices.length - 1) {
      const nextService = orderedServices[index + 1]
      if (nextService) {
        selectService(nextService.id)
      }
    }
  }, [orderedServices, selectService, selectedId])

  const isCopyMode = detailMode === 'create' && !!copySource

  const handleSave = useCallback(async () => {
    if (detailMode === 'read') return

    if (!isCustomService && !formValue.serviceId) {
      toast.showSuccess('Vyberte službu z katalogu nebo zapněte režim "Vlastní služba".')
      return
    }

    if (isCustomService && !formValue.name?.trim()) {
      toast.showSuccess('Vyplňte název vlastní služby.')
      return
    }

    if (isCopyMode) {
      if (!copyValidFrom) {
        toast.showSuccess('Platnost kopie musí začínat dnem po ukončení původní služby.')
        return
      }
      if (!formValue.validFrom) {
        toast.showSuccess('Platí od u kopie je povinné.')
        return
      }
      if (formValue.validFrom !== copyValidFrom) {
        setFormValue((prev) => ({ ...prev, validFrom: copyValidFrom }))
        toast.showSuccess(`Platí od u kopie je pevně nastaveno na ${copyValidFrom}.`)
        return
      }
    } else {
      if (!normalizeServiceName(formValue.name)) {
        toast.showSuccess('Vyplňte název služby.')
        return
      }
      if (hasDuplicateServiceName(services, selectedId, formValue.name)) {
        toast.showSuccess('Služba se stejným názvem už v jednotce existuje. Upravte název.')
        return
      }
    }

    try {
      setSaving(true)

      const saved = await saveUnitService({
        id: selectedId || undefined,
        unit_id: unitId,
        service_id: formValue.serviceId || null,
        name: formValue.name || null,
        category_id: formValue.categoryId || null,
        billing_type_id: formValue.billingTypeId || null,
        service_unit_id: formValue.unitId || null,
        vat_rate_id: formValue.vatRateId || null,
        amount: formValue.amount ?? null,
        periodicity_id: formValue.periodicityId || null,
        billing_periodicity_id: formValue.billingPeriodicityId || null,
        payer_side: formValue.payerSide,
        is_rebillable: formValue.isRebillable,
        split_to_units: formValue.splitToUnits,
        split_basis: formValue.splitBasis || null,
        note: formValue.note || null,
        valid_from: formValue.validFrom || null,
        valid_to: formValue.validTo || null,
      })

      await reloadServices()
      toast.showSuccess('Služba uložena')

      setSelectedId(saved.id)
      setFormValue(buildFormValueFromRow(saved))

      setDetailMode('read')
      setViewMode('detail')
      setCopySource(null)
      setCopyValidFrom(null)
    } catch (e: any) {
      logger.error('saveUnitService failed', e)
      toast.showError(e?.message ?? 'Chyba při ukládání služby')
    } finally {
      setSaving(false)
    }
  }, [copySource?.name, copyValidFrom, detailMode, formValue, isCopyMode, isCustomService, reloadServices, selectedId, services, toast, unitId])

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
    async (serviceId: string, nextArchived: boolean) => {
      if (readOnly) return
      try {
        await setUnitServiceArchived(serviceId, nextArchived)
        if (nextArchived && selectedId === serviceId) {
          setSelectedId(null)
        }
        await reloadServices()
      } catch (e: any) {
        logger.error('setUnitServiceArchived failed', e)
        toast.showError(e?.message ?? 'Chyba při archivaci služby')
      }
    },
    [readOnly, reloadServices, selectedId, toast]
  )

  const listItems = useMemo<ServiceCatalogListItem[]>(() => {
    const today = new Date()
    return orderedServices.map((row) => ({
      id: row.id,
      name: row.service_name ?? row.name ?? '—',
      categoryId: row.resolved_category_id ?? row.category_id ?? null,
      categoryName: row.category_name ?? '—',
      categoryColor: row.category_color ?? null,
      billingTypeName: row.billing_type_name ?? '—',
      billingTypeColor: row.billing_type_color ?? null,
      unitName: row.unit_name ?? '—',
      basePrice: row.amount ?? row.catalog_base_price ?? null,
      vatRateName: row.vat_rate_name ?? '—',
      active: !(row.is_archived ?? false) && isServiceActive(today, row.valid_from ?? null, row.valid_to ?? null),
      isArchived: !!row.is_archived,
    }))
  }, [orderedServices])

  const filteredItems = useMemo(() => {
    const q = searchText.trim().toLowerCase()
    const base = showArchived ? listItems : listItems.filter((item) => !item.isArchived)
    if (!q) return base
    return base.filter((item) => (
      item.name.toLowerCase().includes(q) ||
      item.categoryName.toLowerCase().includes(q) ||
      item.billingTypeName.toLowerCase().includes(q) ||
      item.unitName.toLowerCase().includes(q) ||
      item.vatRateName.toLowerCase().includes(q)
    ))
  }, [listItems, searchText, showArchived])

  useEffect(() => {
    onCountChange?.(filteredItems.length + groupView.count)
  }, [filteredItems.length, groupView.count, onCountChange])

  const preparedColumns = useMemo(() => applyColumnPrefs(SERVICE_CATALOG_BASE_COLUMNS, colPrefs), [colPrefs])

  const sortedRows = useMemo(() => {
    const rows = filteredItems.map((item) => {
      const row = buildServiceCatalogListRow(item)
      const archived = !!item.isArchived
      return {
        ...row,
        data: {
          ...row.data,
          active: (
            <input
              type="checkbox"
              checked={archived}
              disabled={readOnly}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => handleArchiveToggle(String(row.id), e.target.checked)}
              aria-label={archived ? 'Obnovit z archivu' : 'Archivovat službu'}
              title={archived ? 'Obnovit' : 'Archivovat'}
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
  }, [filteredItems, handleArchiveToggle, readOnly, sort])

  const selectedRow = useMemo(() => services.find((s) => s.id === selectedId) ?? null, [services, selectedId])
  const selectedIndex = useMemo(
    () => (selectedId ? orderedServices.findIndex((s) => s.id === selectedId) : -1),
    [orderedServices, selectedId]
  )
  const isFormReadOnly = readOnly || detailMode === 'read'
  const canGoPrevious = selectedIndex > 0
  const canGoNext = selectedIndex >= 0 && selectedIndex < orderedServices.length - 1
  const positionLabel = selectedIndex >= 0 ? `${selectedIndex + 1}/${orderedServices.length}` : null

  if (groupView.screen) return groupView.screen
  if (!unitId || unitId === 'new') {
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
    <div className="detail-form detail-form--fill">
      {viewMode === 'list' && (
        <>
          <section className="detail-form__section detail-form__section--scroll detail-form__section--fit sg-list">
            <div style={{ flexWrap: 'wrap', gap: 8, display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 className="detail-form__section-title">Seznam služeb</h3>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {groupView.toolbar}
                {!readOnly && (
                  <button title="Nová" aria-label="Nová" type="button" className="common-actions__btn" onClick={openCreate}>
                    <span className="common-actions__icon">{getIcon('add' as IconKey)}</span>
                    <span className="common-actions__label">Nová</span>
                  </button>
                )}
                {!readOnly && selectedId && (
                  <button
                    type="button"
                    className="common-actions__btn"
                    onClick={handleDuplicate}
                    title="Vytvořit kopii vybrané služby"
                  >
                    <span className="common-actions__icon">{getIcon('duplicate' as IconKey)}</span>
                    <span className="common-actions__label">Kopie</span>
                  </button>
                )}

                {selectedId && (
                  <>
                    <button title="Detail" aria-label="Detail" type="button" className="common-actions__btn" onClick={openDetailRead}>
                      <span className="common-actions__icon">{getIcon('eye' as IconKey)}</span>
                      <span className="common-actions__label">Detail</span>
                    </button>
                    {!readOnly && (
                      <button title="Upravit" aria-label="Upravit" type="button" className="common-actions__btn" onClick={openDetailEdit}>
                        <span className="common-actions__icon">{getIcon('edit' as IconKey)}</span>
                        <span className="common-actions__label">Upravit</span>
                      </button>
                    )}
                    <button title="Přílohy" aria-label="Přílohy" type="button" className="common-actions__btn" onClick={() => openAttachmentsManager('list')}>
                      <span className="common-actions__icon">{getIcon('paperclip' as IconKey)}</span>
                      <span className="common-actions__label">Přílohy</span>
                    </button>
                  </>
                )}

              </div>
            </div>

            {(loading || groupView.loading) && <div className="detail-form__hint">Načítám služby...</div>}

            {!loading && !groupView.loading && (
              <ListView
                columns={groupColumns(preparedColumns)}
                rows={groupView.combine(sortedRows)}
                filterValue={searchText}
                onFilterChange={setSearchText}
                showArchived={showArchived}
                onShowArchivedChange={setShowArchived}
                showArchivedLabel="Zobrazit archivní"
                selectedId={selectedId}
                onRowClick={(row) => row.raw?.group ? groupView.open(row.raw.group,row.raw.memberId) : setSelectedId(String(row.id))}
                onRowDoubleClick={(row) => {
                  if (row.raw?.group) return groupView.open(row.raw.group,row.raw.memberId)
                  selectService(String(row.id))
                  setDetailMode('read')
                  setActiveTab('form')
                  setViewMode('detail')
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
            columns={SERVICE_CATALOG_BASE_COLUMNS}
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
            <div className="detail-subdetail__header" style={{ flexWrap: 'wrap', gap: 8, display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 className="detail-form__section-title" style={{ marginBottom: 0 }}>
                {detailMode === 'create' ? 'Nová služba' : 'Detail služby'}
              </h3>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
              {detailMode !== 'create' && selectedRow && !selectedRow.is_archived && (
                detailMode === 'read' && groupView.assign(selectedRow)
              )}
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
              {detailMode === 'read' && !readOnly && selectedId && (
                <button title="Upravit" aria-label="Upravit" type="button" className="common-actions__btn" onClick={openDetailEdit}>
                  <span className="common-actions__icon">{getIcon('edit' as IconKey)}</span>
                  <span className="common-actions__label">Upravit</span>
                </button>
              )}

              {(detailMode === 'edit' || detailMode === 'create') && (
                <button title="Uložit" aria-label="Uložit" type="button" className="common-actions__btn" onClick={() => void handleSave()} disabled={saving}>
                  <span className="common-actions__icon">{getIcon('save' as IconKey)}</span>
                  <span className="common-actions__label">Uložit</span>
                </button>
              )}

              <button title="Zavřít" aria-label="Zavřít" type="button" className="common-actions__btn" onClick={closeDetail}>
                <span className="common-actions__icon">{getIcon('close' as IconKey)}</span>
                <span className="common-actions__label">Zavřít</span>
              </button>

              {selectedId && (
                <button title="Přílohy" aria-label="Přílohy" type="button" className="common-actions__btn" onClick={() => openAttachmentsManager('detail')}>
                  <span className="common-actions__icon">{getIcon('paperclip' as IconKey)}</span>
                  <span className="common-actions__label">Přílohy</span>
                </button>
              )}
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
                      disabled={isFormReadOnly}
                    />
                    <span>Služba z katalogu</span>
                  </label>

                  <label style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                    <input
                      type="radio"
                      name="service-type"
                      checked={isCustomService}
                      onChange={() => setIsCustomService(true)}
                      disabled={isFormReadOnly}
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
                      disabled={isFormReadOnly}
                    />
                    <select
                      className="detail-form__input"
                      value={catalogCategoryId || ''}
                      onChange={(e) => setCatalogCategoryId(e.target.value || null)}
                      disabled={isFormReadOnly}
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
                        unitId: svc?.unit_id ?? null,
                        vatRateId: svc?.vat_rate_id ?? null,
                        amount: svc?.base_price ?? null,
                      }))
                    }}
                    disabled={isFormReadOnly}
                  >
                    <option value="">{loadingCatalog ? 'Načítám katalog...' : '— vyberte službu —'}</option>
                    {!!formValue.serviceId && !catalog.some((c) => c.id === formValue.serviceId) && (
                      <option value={formValue.serviceId}>{formValue.name || 'Vybraná služba'}</option>
                    )}
                    {!loadingCatalog && catalog.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {isCustomService && (
                <div className="detail-form__field detail-form__field--span-2">
                  <label className="detail-form__label">Název služby</label>
                  <input
                    className="detail-form__input"
                    value={formValue.name}
                    onChange={(e) => setFormValue((prev) => ({ ...prev, name: e.target.value }))}
                    readOnly={isFormReadOnly}
                  />
                </div>
              )}

              {isCopyMode && (
                <div className="detail-form__field detail-form__field--span-2">
                  <div className="detail-form__hint">Kopie služby: název můžete upravit v režimu „Vlastní služba“.</div>
                </div>
              )}

              <div className="detail-form__field">
                <label className="detail-form__label">
                  Kategorie
                  {formValue.validFrom || formValue.validTo ? (
                    <span
                      style={{
                        marginLeft: 12,
                        padding: '2px 8px',
                        borderRadius: 4,
                        fontSize: 12,
                        fontWeight: 500,
                        backgroundColor: isServiceActive(new Date(), formValue.validFrom, formValue.validTo)
                          ? 'var(--color-success-light)'
                          : 'var(--color-warning-light)',
                        color: isServiceActive(new Date(), formValue.validFrom, formValue.validTo)
                          ? 'var(--color-success)'
                          : 'var(--color-warning)',
                      }}
                    >
                      {isServiceActive(new Date(), formValue.validFrom, formValue.validTo) ? '✓ Aktivní' : '⚠ Neaktivní'}
                    </span>
                  ) : null}
                </label>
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
                  value={formValue.unitId ?? ''}
                  onChange={(e) => setFormValue((prev) => ({ ...prev, unitId: e.target.value || null }))}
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
                <label className="detail-form__label">Periodicita</label>
                <select
                  className="detail-form__input"
                  value={formValue.periodicityId ?? ''}
                  onChange={(e) => setFormValue((prev) => ({ ...prev, periodicityId: e.target.value || null }))}
                  disabled={isFormReadOnly}
                >
                  <option value="">—</option>
                  {periodicities.map((c) => (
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
                  {periodicities.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="detail-form__field">
                <label className="detail-form__label">Kdo hradí</label>
                <select
                  className="detail-form__input"
                  value={formValue.payerSide}
                  onChange={(e) => setFormValue((prev) => ({ ...prev, payerSide: e.target.value as 'tenant' | 'landlord' }))}
                  disabled={isFormReadOnly}
                >
                  <option value="tenant">Nájemník</option>
                  <option value="landlord">Pronajímatel</option>
                </select>
              </div>

              <div className="detail-form__field">
                <label style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 22 }}>
                  <input
                    type="checkbox"
                    checked={formValue.isRebillable}
                    onChange={(e) => setFormValue((prev) => ({ ...prev, isRebillable: e.target.checked }))}
                    disabled={isFormReadOnly}
                  />
                  <span>Lze přeúčtovat</span>
                </label>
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
                <label className="detail-form__label">Platnost služby: od — do</label>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  <div>
                    <label style={{ display: 'block', fontSize: 12, marginBottom: 4, color: 'var(--color-text-subtle)' }}>Platí od</label>
                    <input
                      type="date"
                      className="detail-form__input"
                      value={formValue.validFrom ?? ''}
                      onChange={(e) => setFormValue((prev) => ({ ...prev, validFrom: e.target.value || null }))}
                      disabled={isFormReadOnly || isCopyMode}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 12, marginBottom: 4, color: 'var(--color-text-subtle)' }}>Platí do</label>
                    <input
                      type="date"
                      className="detail-form__input"
                      value={formValue.validTo ?? ''}
                      onChange={(e) => setFormValue((prev) => ({ ...prev, validTo: e.target.value || null }))}
                      readOnly={isFormReadOnly}
                    />
                  </div>
                </div>
              </div>

              <div className="detail-form__field detail-form__field--span-2">
                <label className="detail-form__label">Stav</label>
                <input
                  className="detail-form__input"
                  value={getServiceStatus(new Date(), formValue.validFrom, formValue.validTo, !!selectedRow?.is_archived)}
                  readOnly
                />
              </div>

              <div className="detail-form__field detail-form__field--span-2">
                <label className="detail-form__label">
                  Poznámka
                  {formValue.validFrom || formValue.validTo ? (
                    <span
                      style={{
                        marginLeft: 12,
                        padding: '2px 8px',
                        borderRadius: 4,
                        fontSize: 12,
                        fontWeight: 500,
                        backgroundColor: isServiceActive(new Date(), formValue.validFrom, formValue.validTo)
                          ? 'var(--color-success-light)'
                          : 'var(--color-warning-light)',
                        color: isServiceActive(new Date(), formValue.validFrom, formValue.validTo)
                          ? 'var(--color-success)'
                          : 'var(--color-warning)',
                      }}
                    >
                      {isServiceActive(new Date(), formValue.validFrom, formValue.validTo) ? '✓ Aktivní' : '⚠ Neaktivní'}
                    </span>
                  ) : null}
                </label>
                <textarea
                  className="detail-form__input"
                  value={formValue.note}
                  onChange={(e) => setFormValue((prev) => ({ ...prev, note: e.target.value }))}
                  readOnly={isFormReadOnly}
                />
              </div>
            </div>
              )}

              {activeTab === 'attachments' && selectedId && (
                <DetailAttachmentsSection
                  entityType="unit_service_binding"
                  entityId={selectedId}
                  entityLabel={selectedRow?.service_name ?? selectedRow?.name ?? 'Služba'}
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
            <div style={{ display: 'flex', flexWrap:'wrap', gap: 8 }}>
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
            entityType="unit_service_binding"
            entityId={selectedId}
            entityLabel={selectedRow?.service_name ?? selectedRow?.name ?? 'Služba'}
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
