// FILE: app/modules/060-smlouva/forms/ContractDetailFrame.tsx
// PURPOSE: Detail view pro smlouvu (read/edit) s DetailView a vazbami
// NOTES: Využívá service layer pro data a číselníky

'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import DetailView, { type DetailSectionId, type DetailViewMode } from '@/app/UI/DetailView'
import type { ViewMode } from '@/app/UI/CommonActions'
import { useToast } from '@/app/UI/Toast'
import createLogger from '@/app/lib/logger'
import { formatDateTime } from '@/app/lib/formatters/formatDateTime'
import { listAttachments } from '@/app/lib/attachments'
import { listUnits } from '@/app/lib/services/units'
import {ContractChain,type Continuation} from '../components/ContinueContract'
import { useContractDelivery } from './ContractDelivery'
import RentTile from '@/app/modules/080-platby/tiles/RentTile'
import { listProperties, listContractPrefixes } from '@/app/lib/services/properties'
import { listLandlords } from '@/app/lib/services/landlords'
import { listTenants } from '@/app/lib/services/tenants'
import { listEvidenceSheets } from '@/app/lib/services/contractEvidenceSheets'
import { listSubjects } from '@/app/lib/services/subjects'
import { listActiveByCategory } from '@/app/modules/900-nastaveni/services/genericTypes'
import { visibleOverlapDays, saveContract, type SaveContractInput } from '@/app/lib/services/contracts'
import ContractDetailForm, {
  type ContractFormValue,
  type LookupOption,
  type UnitLookupOption,
  type PropertyLookupOption,
} from './ContractDetailForm'
import ContractDelegatesTab from '../components/ContractDelegatesTab'
import ContractAccountsTab from '../components/ContractAccountsTab'
import ContractEvidenceSheetsTab from '../components/ContractEvidenceSheetsTab'

import '@/app/styles/components/TileLayout.css'
import '@/app/styles/components/DetailForm.css'

const logger = createLogger('ContractDetailFrame')

export type UiContract = {
  id: string
  cisloSmlouvy: string | null
  stav: string | null
  landlordId: string | null
  tenantId: string | null
  landlordAccountId: string | null
  tenantAccountId: string | null
  preferredPaymentMethod?: string | null
  landlordDelegateId: string | null
  tenantDelegateId: string | null
  pocetUzivatelu: number | null
  propertyId: string | null
  unitId: string | null
  pomerPlochyKNemovitosti: string | null
  datumPodpisu: string | null
  datumZacatek: string | null
  datumKonec: string | null
  dobaNeurcita: boolean | null
  najemVyse: number | null
  periodicitaNajmu: string | null
  denPlatby: string | null
  kaucePotreba: boolean | null
  kauceCastka: number | null
  pozadovanyDatumKauce: string | null
  stavKauce: string | null
  stavNajmu: string | null
  stavPlatebSmlouvy: string | null
  poznamky: string | null
  isArchived: boolean | null
  createdAt: string | null
  createdBy: string | null
  updatedAt: string | null
  updatedBy: string | null
  landlord_name?: string | null
  tenant_name?: string | null
  property_name?: string | null
  unit_name?: string | null
}

type Props = {
  contract: UiContract
  continuation?:Continuation
  viewMode: ViewMode
  embedded?: boolean
  initialSectionId?: DetailSectionId
  onActiveSectionChange?: (id: DetailSectionId) => void
  onRegisterSubmit?: (fn: () => Promise<UiContract | null>) => void
  onDirtyChange?: (dirty: boolean) => void
  onSaved?: (contract: UiContract) => void
  onNavigateToEvidenceSheet?: (sheetId: string, mode?: 'read' | 'edit') => void
}

function buildInitialFormValue(c: UiContract): ContractFormValue {
  return {
    cisloSmlouvy: c.cisloSmlouvy || '',
    stav: c.stav || (c.isArchived ? 'archivovana' : ''),
    landlordId: c.landlordId || '',
    tenantId: c.tenantId || '',
    landlordAccountId: c.landlordAccountId || '',
    tenantAccountId: c.tenantAccountId || '',
    preferredPaymentMethod: c.preferredPaymentMethod || '',
    landlordDelegateId: c.landlordDelegateId || '',
    tenantDelegateId: c.tenantDelegateId || '',
    pocetUzivatelu: c.pocetUzivatelu ?? null,
    propertyId: c.propertyId || '',
    unitId: c.unitId || '',
    pomerPlochyKNemovitosti: c.pomerPlochyKNemovitosti || '',
    datumPodpisu: c.datumPodpisu || '',
    datumZacatek: c.datumZacatek || '',
    datumKonec: c.datumKonec || '',
    dobaNeurcita: !!c.dobaNeurcita,
    najemVyse: c.najemVyse ?? null,
    periodicitaNajmu: c.periodicitaNajmu || '',
    denPlatby: c.denPlatby || '',
    kaucePotreba: !!c.kaucePotreba,
    kauceCastka: c.kauceCastka ?? null,
    pozadovanyDatumKauce: c.pozadovanyDatumKauce || '',
    stavKauce: c.stavKauce || '',
    stavNajmu: c.stavNajmu || '',
    stavPlatebSmlouvy: c.stavPlatebSmlouvy || '',
    poznamky: c.poznamky || '',
    isArchived: !!c.isArchived,
  }
}

function isNewId(id: string | null | undefined) {
  const s = String(id ?? '').trim()
  return !s || s === 'new'
}

function normalizeName(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, '')
}

function resolveMonthlyRentPeriodId(items: Array<{ id: string; label: string }>): string | null {
  const preferred = ['měsíčně', 'mesicne', 'měsíční', 'mesicni']
  const normalized = preferred.map(normalizeName)
  const found = items.find((item) => normalized.includes(normalizeName(item.label)))
  return found?.id ?? null
}

export default function ContractDetailFrame({
  contract,continuation,
  viewMode,
  embedded = false,
  initialSectionId,
  onActiveSectionChange,
  onRegisterSubmit,
  onDirtyChange,
  onSaved,
  onNavigateToEvidenceSheet,
}: Props) {
  const [resolvedContract, setResolvedContract] = useState<UiContract>(contract)
  const [formValue, setFormValue] = useState<ContractFormValue>(() => buildInitialFormValue(contract))
  const formValueRef = useRef<ContractFormValue>(formValue)
  const initialSnapshotRef = useRef<string>('')
  const firstRenderRef = useRef(true)
  const toast = useToast()

  const [attachmentsCount, setAttachmentsCount] = useState(0)
  const [formResetToken, setFormResetToken] = useState(0)
  const [evidenceSheetsCount, setEvidenceSheetsCount] = useState(0)

  const [units, setUnits] = useState<UnitLookupOption[]>([])
  const [properties, setProperties] = useState<PropertyLookupOption[]>([])
  const [landlords, setLandlords] = useState<LookupOption[]>([])
  const [tenants, setTenants] = useState<Array<LookupOption & { birthDate?: string | null }>>([])
  const [tenantFallbackActive, setTenantFallbackActive] = useState(false)
  const [statusOptions, setStatusOptions] = useState<LookupOption[]>([])
  const [rentPeriodOptions, setRentPeriodOptions] = useState<LookupOption[]>([])
  const [servicesTotalOverride, setServicesTotalOverride] = useState<number | null>(null)
  const [monthlyPaymentTotalOverride, setMonthlyPaymentTotalOverride] = useState<number | null>(null)

  const paymentDayOptions = useMemo<LookupOption[]>(() => {
    return Array.from({ length: 28 }, (_, i) => ({ id: String(i + 1), label: String(i + 1) })).concat([
      { id: 'last_day', label: 'Poslední den v měsíci' },
    ])
  }, [])

  useEffect(() => {
    formValueRef.current = formValue
  }, [formValue])

  useEffect(() => {
    if (firstRenderRef.current) {
      initialSnapshotRef.current = JSON.stringify(formValue)
      firstRenderRef.current = false
    }
  }, [formValue])

  const delivery = useContractDelivery(isNewId(resolvedContract.id) ? null : resolvedContract.id, resolvedContract.unitId)
  const changedParty = formValue.tenantId !== resolvedContract.tenantId ||
    formValue.unitId !== resolvedContract.unitId || formValue.landlordId !== resolvedContract.landlordId
  const deliveryRef = useRef(delivery)
  const contractDirty = useRef(false)
  useEffect(() => { deliveryRef.current = delivery }, [delivery])
  useEffect(() => {
    onDirtyChange?.(contractDirty.current || delivery.dirty)
  }, [delivery.dirty, onDirtyChange])

  const markDirtyIfChanged = useCallback(
    (next: ContractFormValue) => {
      const isDirty = JSON.stringify(next) !== initialSnapshotRef.current
      contractDirty.current = isDirty
      onDirtyChange?.(isDirty || deliveryRef.current.dirty)
    },
    [onDirtyChange]
  )

  const handleFormDirtyChange = useCallback(
    (dirty: boolean) => {
      contractDirty.current = dirty
      onDirtyChange?.(dirty || deliveryRef.current.dirty)
    },
    [onDirtyChange]
  )

  const handleFormValueChange = useCallback(
    (val: ContractFormValue) => {
      setFormValue(val)
      formValueRef.current = val
      markDirtyIfChanged(val)
    },
    [markDirtyIfChanged]
  )

  const refreshAttachmentsCount = useCallback(async () => {
    if (isNewId(resolvedContract.id)) {
      setAttachmentsCount(0)
      return
    }

    try {
      const rows = await listAttachments({ entityType: 'contracts', entityId: resolvedContract.id, includeArchived: false, includeGroupLinks:true })
      setAttachmentsCount(rows.length)
    } catch (err) {
      logger.error('Failed to load contract attachments count', err)
    }
  }, [resolvedContract.id])

  useEffect(() => {
    void refreshAttachmentsCount()
  }, [refreshAttachmentsCount])


  useEffect(() => {
    let mounted = true

    async function loadEvidenceCount() {
      const contractId = resolvedContract.id
      if (!contractId || contractId === 'new') {
        if (mounted) setEvidenceSheetsCount(0)
        return
      }

      try {
        const rows = await listEvidenceSheets(contractId, false)
        if (!mounted) return
        setEvidenceSheetsCount(rows.length)
      } catch (err) {
        logger.error('Failed to load evidence sheets count', err)
      }
    }

    void loadEvidenceCount()
    return () => {
      mounted = false
    }
  }, [resolvedContract.id])

  useEffect(() => {
    let mounted = true

    async function loadMonthlyPaymentTotal() {
      const contractId = resolvedContract.id
      if (!contractId || contractId === 'new') {
        if (mounted) {
          setServicesTotalOverride(null)
          setMonthlyPaymentTotalOverride(formValue.najemVyse ?? null)
        }
        return
      }

      try {
        const rows = await listEvidenceSheets(contractId, false)
        const today = new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Prague'})

        const published = rows
          .filter(row => row.status==='active' && !row.is_archived)
          .sort((a, b) => b.sheet_number - a.sheet_number)

        const active = published
          .filter((row) => !!row.valid_from && row.valid_from <= today && (!row.valid_to || row.valid_to >= today))[0]

        const selected = active

        const servicesTotal = selected?.services_total ?? null
        const total = formValue.najemVyse==null ? null :
          (Math.round(Number(formValue.najemVyse)*100)+Math.round(Number(servicesTotal??0)*100))/100

        if (mounted) {
          setServicesTotalOverride(servicesTotal !== null ? Number(servicesTotal) : null)
          setMonthlyPaymentTotalOverride(total !== null ? Number(total) : null)
        }
      } catch (err) {
        logger.error('Failed to load monthly payment total from evidence sheets', err)
        if (mounted) {
          setServicesTotalOverride(null)
          setMonthlyPaymentTotalOverride(null)
        }
      }
    }

    void loadMonthlyPaymentTotal()
    return () => {
      mounted = false
    }
  }, [resolvedContract.id, formValue.najemVyse])

  useEffect(() => {
    let mounted = true

    async function loadLookups() {
      try {
        const [unitsRows, propertyRows, landlordRows, tenantRows, prefixes] = await Promise.all([
          listUnits({ includeArchived: false, limit: 1000 }),
          listProperties({ includeArchived: false, limit: 1000 }),
          listLandlords({ includeArchived: false, limit: 1000 }),
          listTenants({ includeArchived: false, limit: 1000 }),
          listContractPrefixes(),
        ])

        if (!mounted) return

        setUnits(
          unitsRows.map((u) => ({
            id: u.id,
            door: u.door_number,
            label: u.display_name || '—',
            propertyId: u.property_id ?? null,
            landlordId: u.landlord_id ?? null,
            tenantId: u.tenant_id ?? null,
            area: u.area ?? null,
          }))
        )

        setProperties(
          propertyRows.map((p) => ({
            id: p.id,
            house: p.house_number,
            short: prefixes.data?.find(row => row.id === p.id)?.contract_prefix ?? null,
            label: p.display_name || '—',
            buildingArea: p.building_area ?? null,
            landlordId: p.landlord_id ?? null,
          }))
        )

        setLandlords(landlordRows.map((l) => ({ id: l.id, label: l.display_name || '—', subjectType: l.subject_type ?? null })))

        let resolvedTenants = tenantRows
        let fallbackUsed = false

        if (!tenantRows.length) {
          try {
            resolvedTenants = await listSubjects({ includeArchived: false, limit: 1000 })
            fallbackUsed = true
          } catch (fallbackErr) {
            logger.error('Failed to load tenant fallback subjects', fallbackErr)
          }
        }

        if (!mounted) return

        setTenantFallbackActive(fallbackUsed)
        setTenants(resolvedTenants.map((t) => ({
          id: t.id,
          label: t.display_name || '—',
          subjectType: (t as any).subject_type ?? null,
          birthDate: (t as any).birth_date ?? null,
        })))
      } catch (err) {
        logger.error('Failed to load contract lookups', err)
      }
    }

    void loadLookups()
    return () => {
      mounted = false
    }
  }, [])

  useEffect(() => {
    let mounted = true

    async function loadGenericOptions() {
      try {
        const [statusRows, rentPeriodRows] = await Promise.all([
          listActiveByCategory('contract_statuses'),
          listActiveByCategory('service_periodicities'),
        ])

        if (!mounted) return

        setStatusOptions(statusRows.map((r) => ({ id: r.code, label: r.name })))
        setRentPeriodOptions(rentPeriodRows.map((r) => ({ id: r.code, label: r.name })))
      } catch (err) {
        logger.error('Failed to load contract generic types', err)
      }
    }

    void loadGenericOptions()
    return () => {
      mounted = false
    }
  }, [])

  useEffect(() => {
    if (!isNewId(contract.id)) return
    if (!rentPeriodOptions.length) return
    if (formValue.periodicitaNajmu?.trim()) return

    const monthlyId = resolveMonthlyRentPeriodId(rentPeriodOptions)
    if (!monthlyId) return

    setFormValue((prev) => ({
      ...prev,
      periodicitaNajmu: monthlyId,
    }))
  }, [contract.id, rentPeriodOptions, formValue.periodicitaNajmu])

  const tenantSubjectType = useMemo(
    () => tenants.find((t) => t.id === formValue.tenantId)?.subjectType ?? null,
    [tenants, formValue.tenantId]
  )
  const landlordSubjectType = useMemo(
    () => landlords.find((l) => l.id === formValue.landlordId)?.subjectType ?? null,
    [landlords, formValue.landlordId]
  )

  const [overlap,setOverlap]=useState('')
  const [explanation,explain]=useState('')
  const [agreed,agree]=useState(false)
  const intervalKey=[formValue.unitId,formValue.datumZacatek,formValue.datumKonec,formValue.dobaNeurcita].join('|')
  useEffect(()=>{setOverlap('');explain('');agree(false)},[intervalKey,resolvedContract.id])
  const handleSubmit = useCallback(async (): Promise<UiContract | null> => {
    const current = formValueRef.current

    const prefs = deliveryRef.current
    if (prefs.dirty) {
      const problem = changedParty ? 'Před změnou účastníků nebo jednotky vraťte nastavení zasílání na původní hodnoty.' : prefs.validate()
      if (problem) {
        toast.showWarning(problem)
        return null
      }
      if (!contractDirty.current) {
        try {
          await prefs.save()
        } catch (error) {
          toast.showError(error instanceof Error ? error.message : 'Zasílání se nepodařilo uložit.')
          return null
        }
        onDirtyChange?.(false)
        toast.showSuccess('Zasílání dokumentů uloženo')
        onSaved?.(resolvedContract)
        return resolvedContract
      }
    }

    if (!current.cisloSmlouvy?.trim()) {
      toast.showWarning('Číslo smlouvy je povinné.')
      return null
    }

    if (!current.stav?.trim()) {
      toast.showWarning('Stav smlouvy je povinný.')
      return null
    }

    if (!current.unitId?.trim()) {
      toast.showWarning('Jednotka je povinná.')
      return null
    }

    if (!current.propertyId?.trim()) {
      toast.showWarning('Nemovitost je povinná.')
      return null
    }

    if (!current.landlordId?.trim()) {
      toast.showWarning('Pronajímatel je povinný.')
      return null
    }

    if (!current.tenantId?.trim()) {
      toast.showWarning('Nájemník je povinný.')
      return null
    }

    if (current.stav === 'aktivni') {
      const tenantRequiresDelegate = ['firma', 'spolek'].includes(String(tenantSubjectType || ''))
      const landlordRequiresDelegate = ['firma', 'spolek'].includes(String(landlordSubjectType || ''))

      if (tenantRequiresDelegate && !current.tenantDelegateId?.trim()) {
        toast.showWarning('Zástupce nájemníka je povinný pro aktivní smlouvu.')
        return null
      }

      if (landlordRequiresDelegate && !current.landlordDelegateId?.trim()) {
        toast.showWarning('Zástupce pronajímatele je povinný pro aktivní smlouvu.')
        return null
      }
    }

    if (!current.datumZacatek?.trim()) {
      toast.showWarning('Datum začátku je povinné.')
      return null
    }

    if (!current.periodicitaNajmu?.trim()) {
      toast.showWarning('Periodicita nájmu je povinná.')
      return null
    }

    if (!current.denPlatby?.trim()) {
      toast.showWarning('Den platby je povinný.')
      return null
    }

    try {
      let notes=current.poznamky
      if(current.stav!=='archivovana' && current.unitId && current.datumZacatek &&
          (isNewId(resolvedContract.id) || current.unitId!==resolvedContract.unitId ||
            current.datumZacatek!==resolvedContract.datumZacatek || (current.datumKonec||'')!==(resolvedContract.datumKonec||'') || current.dobaNeurcita!==resolvedContract.dobaNeurcita)){
        const days=await visibleOverlapDays(current.unitId,isNewId(resolvedContract.id)?undefined:resolvedContract.id,current.datumZacatek,current.dobaNeurcita?'':current.datumKonec)
        if(days.length){
          const message='Souběh smluv na jednotce. Délka ve dnech: '+days.sort().join(', ')
          if(overlap!==message||!agreed||!explanation.trim()){
            setOverlap(message)
            toast.showWarning('V detailu smlouvy potvrďte souběh a uveďte důvod.')
            return null
          }
          notes=[notes,message+' • '+explanation.trim()+' • '+new Date().toISOString()].filter(Boolean).join('\n')
        }
      }
      const input: SaveContractInput = {
        id: isNewId(resolvedContract.id) ? null : resolvedContract.id,
        cislo_smlouvy: current.cisloSmlouvy,
        stav: current.stav,
        landlord_id: current.landlordId || null,
        tenant_id: current.tenantId || null,
        landlord_account_id: current.landlordAccountId || null,
        tenant_account_id: current.tenantAccountId || null,
        preferred_payment_method: current.preferredPaymentMethod || (contract?.preferredPaymentMethod ? null : undefined),
        landlord_delegate_id: current.landlordDelegateId || null,
        tenant_delegate_id: current.tenantDelegateId || null,
        pocet_uzivatelu: current.pocetUzivatelu ?? null,
        property_id: current.propertyId || null,
        unit_id: current.unitId || null,
        pomer_plochy_k_nemovitosti: current.pomerPlochyKNemovitosti || null,
        datum_podpisu: current.datumPodpisu || null,
        datum_zacatek: current.datumZacatek,
        datum_konec: current.dobaNeurcita ? null : current.datumKonec || null,
        doba_neurcita: current.dobaNeurcita,
        najem_vyse: current.najemVyse ?? null,
        periodicita_najmu: current.periodicitaNajmu,
        den_platby: current.denPlatby,
        kauce_potreba: current.kaucePotreba,
        kauce_castka: current.kauceCastka ?? null,
        pozadovany_datum_kauce: current.kaucePotreba ? current.pozadovanyDatumKauce || null : null,
        stav_kauce: current.stavKauce || null,
        stav_najmu: current.stavNajmu || null,
        stav_plateb_smlouvy: current.stavPlatebSmlouvy || null,
        poznamky: notes || null,
        is_archived: current.stav === 'archivovana',
      }

      if(continuation&&isNewId(resolvedContract.id)){
        if(!input.datum_podpisu){toast.showWarning('Doplňte datum podpisu.');return null}
        if(input.unit_id!==contract.unitId||input.tenant_id!==contract.tenantId||input.landlord_id!==contract.landlordId||input.property_id!==contract.propertyId){
          toast.showWarning('Pokračování vyžaduje stejnou jednotku a smluvní strany.');return null
        }
      }
      const savedRow = await saveContract(input,continuation)

      const saved: UiContract = {
        id: savedRow.id,
        cisloSmlouvy: savedRow.cislo_smlouvy,
        stav: savedRow.stav,
        landlordId: savedRow.landlord_id,
        tenantId: savedRow.tenant_id,
        landlordAccountId: (savedRow as any).landlord_account_id,
        tenantAccountId: (savedRow as any).tenant_account_id,
        preferredPaymentMethod: savedRow.preferred_payment_method,
        landlordDelegateId: (savedRow as any).landlord_delegate_id,
        tenantDelegateId: (savedRow as any).tenant_delegate_id,
        pocetUzivatelu: savedRow.pocet_uzivatelu,
        propertyId: savedRow.property_id,
        unitId: savedRow.unit_id,
        pomerPlochyKNemovitosti: savedRow.pomer_plochy_k_nemovitosti,
        datumPodpisu: savedRow.datum_podpisu,
        datumZacatek: savedRow.datum_zacatek,
        datumKonec: savedRow.datum_konec,
        dobaNeurcita: savedRow.doba_neurcita,
        najemVyse: savedRow.najem_vyse,
        periodicitaNajmu: savedRow.periodicita_najmu,
        denPlatby: savedRow.den_platby,
        kaucePotreba: savedRow.kauce_potreba,
        kauceCastka: savedRow.kauce_castka,
        pozadovanyDatumKauce: savedRow.pozadovany_datum_kauce,
        stavKauce: savedRow.stav_kauce,
        stavNajmu: savedRow.stav_najmu,
        stavPlatebSmlouvy: savedRow.stav_plateb_smlouvy,
        poznamky: savedRow.poznamky,
        isArchived: savedRow.is_archived,
        createdAt: savedRow.created_at,
        createdBy: savedRow.created_by,
        updatedAt: savedRow.updated_at,
        updatedBy: savedRow.updated_by,
      }

      if (prefs.dirty) {
        try {
          await prefs.save()
        } catch (error) {
          toast.showError('Smlouva uložena, zasílání se neuložilo. ' + (error instanceof Error ? error.message : 'Zkuste to znovu.'))
          contractDirty.current = false
          initialSnapshotRef.current = JSON.stringify(current)
          setResolvedContract(saved)
          return null
        }
      }
      contractDirty.current = false
      setResolvedContract(saved)
      const newInitial = buildInitialFormValue(saved)
      setFormValue(newInitial)
      initialSnapshotRef.current = JSON.stringify(newInitial)
      onDirtyChange?.(false)
      setFormResetToken((prev) => prev + 1)

      toast.showSuccess(isNewId(contract.id) ? 'Smlouva vytvořena' : 'Smlouva uložena')
      onSaved?.(saved)

      return saved
    } catch (err) {
      logger.error('Failed to save contract', err)
      toast.showError(err instanceof Error ? err.message : 'Chyba při ukládání smlouvy')
      return null
    }
  }, [changedParty,contract,continuation, resolvedContract, toast, onDirtyChange, onSaved, tenantSubjectType, landlordSubjectType,overlap,agreed,explanation])

  useEffect(() => {
    onRegisterSubmit?.(handleSubmit)
  }, [handleSubmit, onRegisterSubmit])

  const detailViewMode: DetailViewMode = useMemo(() => {
    if (viewMode === 'create') return 'create'
    if (viewMode === 'edit') return 'edit'
    return 'view'
  }, [viewMode])

  const readOnly = detailViewMode === 'view'
  const title = useMemo(() => {
    if (detailViewMode === 'create') return 'Nová smlouva'
    if (detailViewMode === 'edit') return `Editace: ${formValue.cisloSmlouvy || 'smlouva'}`
    return formValue.cisloSmlouvy || 'Smlouva'
  }, [detailViewMode, formValue.cisloSmlouvy])
  const systemBlocks = useMemo(() => {
    return [
      {
        title: 'Metadata',
        visible: true,
        content: (
          <div className="detail-form">
            <div className="detail-form__grid detail-form__grid--narrow">
              <div className="detail-form__field">
                <label className="detail-form__label">Vytvořeno</label>
                <input
                  className="detail-form__input detail-form__input--readonly"
                  value={resolvedContract.createdAt ? formatDateTime(resolvedContract.createdAt) : '—'}
                  readOnly
                />
              </div>
              <div className="detail-form__field">
                <label className="detail-form__label">Aktualizováno</label>
                <input
                  className="detail-form__input detail-form__input--readonly"
                  value={resolvedContract.updatedAt ? formatDateTime(resolvedContract.updatedAt) : '—'}
                  readOnly
                />
              </div>
            </div>
          </div>
        ),
      },
    ]
  }, [resolvedContract.createdAt, resolvedContract.updatedAt])

  const content = (
    <DetailView
      mode={detailViewMode}
      sectionIds={['detail', 'relations', 'evidence', 'delegates', 'accounts', 'attachments', 'system']}
      initialActiveId={initialSectionId ?? 'detail'}
      onActiveSectionChange={onActiveSectionChange}
      ctx={{
        entityType: 'contracts',
        entityId: resolvedContract.id === 'new' ? 'new' : resolvedContract.id || undefined,
        entityLabel: formValue.cisloSmlouvy || null,
        showSystemEntityHeader: false,
        mode: detailViewMode,
        onAttachmentsCountChange: setAttachmentsCount,
        sectionCounts: {
          attachments: attachmentsCount,
          evidence: evidenceSheetsCount,
        },
        detailContent: (
          <>
          {continuation&&<p>Pokračování smlouvy. Po uložení zkontrolujte účty, termíny a případný koncept EL1.</p>}
          {overlap && !readOnly && <div role="alert" className="detail-form__section">
            <b>{overlap}</b>
            <label>Důvod souběhu<input className="detail-form__input" value={explanation} onChange={e=>explain(e.target.value)}/></label>
            <label><input type="checkbox" checked={agreed} onChange={e=>agree(e.target.checked)}/> Potvrzuji souběh smluv</label>
          </div>}
          <ContractDetailForm
            contractId={resolvedContract.id}
            delivery={delivery.fields(readOnly, changedParty)}
            contract={formValue}
            readOnly={readOnly}
            units={units}
            properties={properties}
            landlords={landlords}
            tenants={tenants}
            tenantFallbackActive={tenantFallbackActive}
            statusOptions={statusOptions}
            rentPeriodOptions={rentPeriodOptions}
            paymentDayOptions={paymentDayOptions}
            resetToken={formResetToken}
            servicesTotalOverride={servicesTotalOverride}
            monthlyPaymentTotalOverride={monthlyPaymentTotalOverride}
            onDirtyChange={handleFormDirtyChange}
            onValueChange={handleFormValueChange}
          /></>
        ),
        evidenceContent: (
          <ContractEvidenceSheetsTab
            contractId={resolvedContract.id}
            contractNumber={formValue.cisloSmlouvy || null}
            contractSignedAt={formValue.datumPodpisu || null}
            tenantId={formValue.tenantId || null}
            tenantLabel={tenants.find((t) => t.id === formValue.tenantId)?.label ?? null}
            tenantSubjectType={tenantSubjectType}
            tenantBirthDate={tenants.find((t) => t.id === formValue.tenantId)?.birthDate ?? null}
            landlordName={resolvedContract.landlord_name || null}
            propertyName={resolvedContract.property_name || null}
            unitName={resolvedContract.unit_name || null}
            rentAmount={formValue.najemVyse ?? null}
            readOnly={readOnly}
            onCountChange={(count) => setEvidenceSheetsCount(count)}
            onNavigateToSheet={onNavigateToEvidenceSheet}
          />
        ),
        delegatesContent: (
          <ContractDelegatesTab
            tenantId={formValue.tenantId || null}
            landlordId={formValue.landlordId || null}
            tenantSubjectType={tenantSubjectType}
            landlordSubjectType={landlordSubjectType}
            tenantDelegateId={formValue.tenantDelegateId || null}
            landlordDelegateId={formValue.landlordDelegateId || null}
            readOnly={readOnly}
            onChangeTenantDelegate={(id) => {
              setFormValue((prev) => ({ ...prev, tenantDelegateId: id || '' }))
              formValueRef.current = { ...formValueRef.current, tenantDelegateId: id || '' }
              markDirtyIfChanged(formValueRef.current)
            }}
            onChangeLandlordDelegate={(id) => {
              setFormValue((prev) => ({ ...prev, landlordDelegateId: id || '' }))
              formValueRef.current = { ...formValueRef.current, landlordDelegateId: id || '' }
              markDirtyIfChanged(formValueRef.current)
            }}
          />
        ),
        relationsContent: !isNewId(resolvedContract.id) && <><ContractChain key={resolvedContract.id} id={resolvedContract.id}/><h3>Platby smlouvy</h3><RentTile key={resolvedContract.id} contractId={resolvedContract.id} embedded /></>,
        accountsContent: (

          <ContractAccountsTab
            tenantId={formValue.tenantId || null}
            landlordId={formValue.landlordId || null}
            tenantAccountId={formValue.tenantAccountId || null}
            method={formValue.preferredPaymentMethod || ''}
            onMethod={(preferredPaymentMethod) => {
              formValueRef.current = { ...formValueRef.current, preferredPaymentMethod }
              setFormValue(formValueRef.current)
              markDirtyIfChanged(formValueRef.current)
            }}
            landlordAccountId={formValue.landlordAccountId || null}
            readOnly={readOnly}
            onChangeTenantAccount={(id) => {
              setFormValue((prev) => ({ ...prev, tenantAccountId: id || '' }))
              formValueRef.current = { ...formValueRef.current, tenantAccountId: id || '' }
              markDirtyIfChanged(formValueRef.current)
            }}
            onChangeLandlordAccount={(id) => {
              setFormValue((prev) => ({ ...prev, landlordAccountId: id || '' }))
              formValueRef.current = { ...formValueRef.current, landlordAccountId: id || '' }
              markDirtyIfChanged(formValueRef.current)
            }}
          />
        ),
        systemBlocks,
      }}
    />
  )

  if (embedded) {
    return <div className="tile-layout__content">{content}</div>
  }

  return (
    <div className="tile-layout">
      <div className="tile-layout__header">
        <h1 className="tile-layout__title">{title}</h1>
      </div>
      <div className="tile-layout__content">{content}</div>
    </div>
  )
}
