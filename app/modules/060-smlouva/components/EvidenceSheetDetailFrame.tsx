// FILE: app/modules/060-smlouva/components/EvidenceSheetDetailFrame.tsx
// PURPOSE: Detail evidenčního listu smlouvy (tabs: detail, osoby, služby, přílohy, systém)
// NOTES: Napojeno na contract_evidence_sheets a podřízené tabulky

'use client'

import ElTextHistory from './ElTextHistory'
import React, { useCallback, useEffect, useState } from 'react'
import {getIcon} from '@/app/UI/icons'
import {useSheetBonus} from './EvidenceSheetDetailForm'
import SheetPlan from './SheetPlan'
import DetailView, { type DetailSectionId, type DetailViewMode } from '@/app/UI/DetailView'
import EvidenceSheetDetailForm, { type EvidenceSheetFormValue } from './EvidenceSheetDetailForm'
import EvidenceSheetUsersTab, { usePeople } from './EvidenceSheetUsersTab'
import EvidenceSheetServicesTab from './EvidenceSheetServicesTab'
import { useToast } from '@/app/UI/Toast'
import createLogger from '@/app/lib/logger'
import { formatDateTime } from '@/app/lib/formatters/formatDateTime'
import {
  getEvidenceSheet,
  listEvidenceSheets,
  listEvidenceSheetServices,
  listEvidenceSheetUsers,
  updateEvidenceSheet,
  type EvidenceSheetRow,
} from '@/app/lib/services/contractEvidenceSheets'

const logger = createLogger('EvidenceSheetDetailFrame')

type Props = {
  sheetId: string
  contractId: string
  tenantId: string | null
  tenantLabel?: string | null
  tenantSubjectType?: string | null
  tenantBirthDate?: string | null
  contractNumber: string | null
  contractSignedAt: string | null
  contractValidTo?: string | null
  landlordName?: string | null
  propertyName?: string | null
  unitName?: string | null
  readOnly?: boolean
  onSheetUpdated?: () => Promise<void> | void
}

export default function EvidenceSheetDetailFrame({
  sheetId,
  contractId,
  tenantId,
  tenantLabel,
  tenantSubjectType,
  tenantBirthDate,
  contractNumber,
  contractSignedAt,
  contractValidTo,
  landlordName,
  propertyName,
  unitName,
  readOnly = false,
  onSheetUpdated,
}: Props) {
  const toast = useToast()
  const [sheet, setSheet] = useState<EvidenceSheetRow | null>(null)
  const [replaceOptions, setReplaceOptions] = useState<{ id: string; label: string }[]>([])
  const [attachmentsCount, setAttachmentsCount] = useState(0)
  const [usersCount, setUsersCount] = useState(0)
  const [servicesCount, setServicesCount] = useState(0)
  const [pendingValue, setPendingValue] = useState<EvidenceSheetFormValue | null>(null)
  const [isProcessing, setIsProcessing] = useState(false)

  const {bonus,setBonus,bonusError,changedBonus,validate,saveBonus,generation,setGeneration,generate}=useSheetBonus(sheetId,sheet)
  const people=usePeople(sheetId)
  const dirty=!!pendingValue||changedBonus||generation.enabled||!!people.pending
  const canEdit=!readOnly && !!sheet && !sheet.is_archived && ['draft','active'].includes(sheet.status)
  const handleSave = useCallback(async () => {
    if (!sheet || !canEdit || !dirty) return

    setIsProcessing(true)
    try {
      validate(pendingValue?.rentAmount ?? sheet.rent_amount)
      if(pendingValue && sheet.status==='draft'){
      const patch: Partial<EvidenceSheetRow> = {
        valid_from: pendingValue.validFrom || null,
        valid_to: pendingValue.validTo || null,
        replaces_sheet_id: pendingValue.replacesSheetId || null,
        rent_amount: pendingValue.rentAmount ?? null,
        description: pendingValue.description || null,
        notes: pendingValue.notes || null,
      }
      const updated = await updateEvidenceSheet(sheet.id, patch)
      setSheet(updated)
      setPendingValue(null)
      }
      if(people.pending){
              await people.save(sheet.status)
              setSheet(await getEvidenceSheet(sheet.id))
            }
            await saveBonus(!!pendingValue)
      const count=await generate()
            toast.showSuccess(count===null?'Evidenční list uložen':count?'Vytvořeno návrhů: '+count:'Všechny měsíce už mají předpis.')
      await onSheetUpdated?.()
    } catch (err: any) {
      logger.error('save evidence sheet failed', err)
      toast.showError(err?.message ?? 'Nepodařilo se uložit evidenční list')
    } finally {
      setIsProcessing(false)
    }
  }, [people.pending, sheet, pendingValue, toast, onSheetUpdated, canEdit,dirty,validate,saveBonus,generate])

  const [section, setSection] = useState<DetailSectionId>('detail')
  const handleRelease = () => setSection('paymentPlan')

  useEffect(() => {
    let mounted = true

    async function load() {
      try {
        const [current, allSheets] = await Promise.all([
          getEvidenceSheet(sheetId),
          listEvidenceSheets(contractId, true),
        ])

        if (!mounted) return

        setSheet(current)
        setReplaceOptions(
          allSheets
            .filter((s) => s.id !== sheetId)
            .map((s) => ({
              id: s.id,
              label: `Evidenční list č. ${s.sheet_number}`,
            }))
        )
      } catch (err: any) {
        logger.error('load evidence sheet failed', err)
        toast.showError(err?.message ?? 'Nepodařilo se načíst evidenční list')
      }
    }

    void load()
    return () => {
      mounted = false
    }
  }, [sheetId, contractId, toast])

  // Load counts for services and attachments
  useEffect(() => {
    let mounted = true

    ;(async () => {
      try {
        const servicesRows = await listEvidenceSheetServices(sheetId)
        if (mounted) {
          setServicesCount(servicesRows.length)
        }
      } catch (err: any) {
        logger.error('Failed to load evidence sheet services count', err)
      }
    })()

    return () => {
      mounted = false
    }
  }, [sheetId])

  // Load count for users
  useEffect(() => {
    let mounted = true

    ;(async () => {
      try {
        const usersRows = await listEvidenceSheetUsers(sheetId)
        if (mounted) {
          const baseCount = tenantId ? 1 : 0
          const finalCount = baseCount + usersRows.length
          setUsersCount(finalCount)
        }
      } catch (err: any) {
        logger.error('Failed to load evidence sheet users count', err)
      }
    })()

    return () => {
      mounted = false
    }
  }, [sheetId, tenantId])

  if (!sheet) {
    return <div className="detail-form__hint">Načítám evidenční list…</div>
  }

  const systemBlocks = [
    {title:'Opravy textů EL a služeb',visible:!!sheet && sheet.status!=='draft',content:sheet && <ElTextHistory key={sheet.id} id={sheet.id} />},
    {
      title: 'Metadata',
      visible: true,
      content: (
        <div className="detail-form">
          <div className="detail-form__grid detail-form__grid--narrow">
              <div className="detail-form__field">
                <label className="detail-form__label">Stav</label>
                <input className="detail-form__input detail-form__input--readonly" value={sheet.status} readOnly />
              </div>
            <div className="detail-form__field">
              <label className="detail-form__label">Vytvořeno</label>
              <input className="detail-form__input detail-form__input--readonly" value={formatDateTime(sheet.created_at)} readOnly />
            </div>
            <div className="detail-form__field">
              <label className="detail-form__label">Aktualizováno</label>
              <input className="detail-form__input detail-form__input--readonly" value={formatDateTime(sheet.updated_at)} readOnly />
            </div>
          </div>
        </div>
      ),
    },
  ]

  const isLocked = readOnly || sheet?.status !== 'draft'
  const detailViewMode: DetailViewMode = isLocked ? 'view' : 'edit'

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      {canEdit && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginBottom: 12, flexShrink: 0 }}>
          <button
            type="button"
            className="common-actions__btn"
            onClick={handleSave}
            title="Uložit" disabled={isProcessing || !dirty}
          >
            {getIcon("save")}<span className="common-actions__label">Uložit</span>
          </button>
          {!isLocked && <button
            type="button"
            className="common-actions__btn"
            title="Uvolnit"
            onClick={handleRelease}
            disabled={isProcessing}
          >
            {getIcon("check")}<span className="common-actions__label">Uvolnit</span>
          </button>}
        </div>
      )}
      <div style={{ flex: '1 1 0', minHeight: 0, overflow: 'hidden' }}>
        <DetailView initialActiveId={section} onActiveSectionChange={setSection}
        mode={detailViewMode}
        sectionIds={['detail', 'users', 'services', 'paymentPlan', 'attachments', 'system'] as DetailSectionId[]}
        ctx={{
          entityType: 'contract_evidence_sheets',
          entityId: sheet.id,
          entityLabel: `Evidenční list č. ${sheet.sheet_number}`,
          mode: detailViewMode,
          onAttachmentsCountChange: setAttachmentsCount,
          sectionCounts: {
            users: people.pending ? people.pending.ids.length+1 : usersCount,
            services: servicesCount,
            attachments: attachmentsCount,
          },
          detailContent: (
            <EvidenceSheetDetailForm
                onTextSaved={async()=>setSheet(await getEvidenceSheet(sheet.id))}
                allowTextEdit={!dirty && !isProcessing && (sheet.status==='archived' || (sheet.status==='active' && !!sheet.valid_to && sheet.valid_to < new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Prague'})))}
                selectedCount={people.pending ? people.pending.ids.length+1 : undefined}
              sheet={sheet}
              bonus={bonus} onBonus={setBonus} bonusLocked={!canEdit||isProcessing} bonusError={bonusError}
              generation={generation} onGeneration={setGeneration}
              contractNumber={contractNumber}
              contractSignedAt={contractSignedAt}
              contractValidTo={contractValidTo}
              landlordName={landlordName}
              propertyName={propertyName}
              unitName={unitName}
              tenantLabel={tenantLabel}
              readOnly={isLocked}
              replaceOptions={replaceOptions}
              onValueChange={setPendingValue}
            />
          ),
          usersContent: (
            <EvidenceSheetUsersTab
              sheetId={sheet.id}
              tenantId={tenantId}
              tenantLabel={tenantLabel}
              tenantSubjectType={tenantSubjectType}
              tenantBirthDate={tenantBirthDate}
              people={people}
              expected={sheet.status==='active'?sheet.total_persons:undefined}
              readOnly={!canEdit || isProcessing}
              onCountChange={setUsersCount}
            />
          ),
          paymentPlanContent: dirty ? <p role="alert">Nejdříve uložte změny evidenčního listu ikonou Uložit. Potom zkontrolujte plán.</p> : <SheetPlan links={{sheet_number:sheet.sheet_number,tenant_name:tenantLabel ?? undefined,unit_name:unitName ?? undefined,property_name:propertyName ?? undefined,owner_name:landlordName ?? undefined}} key={sheet.id} id={sheet.id} readOnly={sheet.is_archived || (readOnly && sheet.status!=='archived')} onActivated={()=>{
                setSheet({...sheet,status:'active'})
                setPendingValue(null)
                void onSheetUpdated?.()
              }} />,
            servicesContent: (
            <EvidenceSheetServicesTab key={sheet.id+"-"+sheet.total_persons} onSaved={async()=>setSheet(await getEvidenceSheet(sheet.id))}
              allowText={(sheet.status==='archived' || (sheet.status==='active' && (!readOnly || sheet.is_archived || (!!sheet.valid_to && sheet.valid_to < new Date().toISOString().slice(0,10))))) && !dirty && !isProcessing}
              allowCorrection={((canEdit && sheet.status==='active') || (sheet.status==='archived' && !sheet.is_archived)) && !dirty && !isProcessing}
              sheetId={sheet.id}
              validFrom={sheet.valid_from}
              validTo={sheet.valid_to}
              onCountChange={setServicesCount}
              readOnly={isLocked || dirty}
            />
          ),
          systemBlocks,
        }}
      />
      </div>
    </div>
  )
}
