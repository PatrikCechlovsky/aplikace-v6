// FILE: app/modules/060-smlouva/components/EvidenceSheetModal.tsx
// PURPOSE: Full-screen modal pro editaci evidenčního listu se samostatnými CommonActions
// NOTES: Otevírá se jako nový content, registruje CommonActions, zavírá se callbackem

'use client'

import ElTextHistory from './ElTextHistory'
import {supabase} from '@/app/lib/supabaseClient'
import {evidenceStatus} from '@/app/lib/evidenceStatus'
import React, { useEffect, useState } from 'react'
import SheetPlan from './SheetPlan'
import DetailView, { type DetailSectionId, type DetailViewMode } from '@/app/UI/DetailView'
import EvidenceSheetDetailForm, { type EvidenceSheetFormValue } from './EvidenceSheetDetailForm'
import EvidenceSheetUsersTab, { usePeople } from './EvidenceSheetUsersTab'
import EvidenceSheetServicesTab from './EvidenceSheetServicesTab'
import { useToast } from '@/app/UI/Toast'
import type { CommonActionId, ViewMode } from '@/app/UI/CommonActions'
import { getIcon, type IconKey } from '@/app/UI/icons'
import { useSheetBonus } from './EvidenceSheetDetailForm'
import createLogger from '@/app/lib/logger'
import { formatDateTime } from '@/app/lib/formatters/formatDateTime'
import {
  getEvidenceSheet,
  listEvidenceSheets,
  listEvidenceSheetServices,
  listEvidenceSheetUsers,
  createEvidenceSheetDraft,
  updateEvidenceSheet,
  type EvidenceSheetRow,
} from '@/app/lib/services/contractEvidenceSheets'

const logger = createLogger('EvidenceSheetModal')

type Props = {
  inline?:boolean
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
  archived: boolean
  onEdit: () => void
  readOnly?: boolean
  onClose: () => void
  onUpdated?: () => void
  onSheetCreated?: (newSheetId: string) => void
  onRegisterCommonActions?: (actions: CommonActionId[]) => void
  onRegisterCommonActionsState?: (state: { viewMode: ViewMode; hasSelection: boolean; isDirty: boolean }) => void
  onRegisterCommonActionHandler?: (fn: ((id: CommonActionId) => void) | null) => void
}

export default function EvidenceSheetModal({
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
  archived, onEdit, inline,
  readOnly = false,
  onRegisterCommonActions,
  onRegisterCommonActionsState,
  onRegisterCommonActionHandler,
  onClose,
  onSheetCreated,
}: Props) {
  const toast = useToast()
  const [sheet, setSheet] = useState<EvidenceSheetRow | null>(null)
  const [replaceOptions, setReplaceOptions] = useState<{ id: string; label: string }[]>([])
  const [attachmentsCount, setAttachmentsCount] = useState(0)
  const [usersCount, setUsersCount] = useState(0)
  const [planCount,countPlan]=useState<number>()
  useEffect(()=>{
    let live=true
    countPlan(undefined)
    if(sheetId&&sheetId!=='new')void supabase.rpc('sheet_plan',{p_sheet:sheetId,p_op:'read',p:{}}).then(({data,error})=>{
      if(live&&!error&&Array.isArray(data?.rows))countPlan(data.rows.length)
    })
    return ()=>{live=false}
  },[sheetId])
  const [servicesCount, setServicesCount] = useState(0)
  const [pendingValue, setPendingValue] = useState<EvidenceSheetFormValue | null>(null)
  const {bonus,setBonus,bonusError,changedBonus,validate,saveBonus,generation,setGeneration,generate} = useSheetBonus(sheetId,sheet)
  const people=usePeople(sheetId)
  const dirty = generation.enabled || changedBonus || !!pendingValue || !!people.pending
  const canEdit = !readOnly && !archived && !!sheet && !sheet.is_archived && ['active','draft'].includes(sheet.status)
  const [isProcessing, setIsProcessing] = useState(false)

  useEffect(() => {
    let mounted = true

    async function load() {
      try {
        const [current, all] = await Promise.all([
          getEvidenceSheet(sheetId),
          listEvidenceSheets(contractId, true),
        ])

        if (!mounted) return

        if (!current || current.contract_id !== contractId) throw new Error('List nepatří k vybrané smlouvě.')
        setSheet(current)
        setPendingValue(null)

        setReplaceOptions(
          all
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

  // Load counts for services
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

  const createDraft = async (copy: boolean) => {
    if (!sheet || sheet.is_archived || isProcessing || archived || sheet.status !== 'active') return

    if (pendingValue || changedBonus || generation.enabled || (!copy && people.pending)) {
      toast.showWarning('Nejdříve uložte nebo zrušte rozpracované změny EL.')
      return
    }
    if (copy && contractValidTo && sheet.valid_to && sheet.valid_to > contractValidTo) {
      toast.showWarning(`Platný do nesmí být později než konec smlouvy ${contractValidTo}.`)
      return
    }

    try {
      setIsProcessing(true)
      const draft = (await listEvidenceSheets(contractId, false)).find(row => row.status === 'draft')
      if (draft) {
        toast.showWarning('Otevírám již rozpracovaný evidenční list.')
        onSheetCreated?.(draft.id)
        return
      }
      const newSheet = await createEvidenceSheetDraft({
        contractId,
        rentAmount: sheet.rent_amount,
        copyFromId: copy ? sheet.id : undefined,
        validFrom: copy ? sheet.valid_from : null,
        validTo: copy ? sheet.valid_to : contractValidTo ?? null,
        contractValidTo: contractValidTo ?? null,
      })
      if(copy && people.pending){
        const previous=(await listEvidenceSheetUsers(newSheet.id)).map(u=>u.tenant_user_id).filter(Boolean)
        const {error}=await supabase.rpc('sheet_people',{target:newSheet.id,selected:people.pending.ids,previous_ids:previous,expected_status:'draft'})
        if(error){
          toast.showWarning('Kopie existuje. Zkontrolujte výběr osob v konceptu. '+error.message)
          onSheetCreated?.(newSheet.id)
          return
        }
      }
      toast.showSuccess(copy ? 'Evidenční list zkopírován.' : 'Nový koncept vytvořen.')
      if (onSheetCreated) {
        onSheetCreated(newSheet.id)
      }
    } catch (err: any) {
      logger.error('handleCopySheet failed', err)
      toast.showError(err?.message ?? 'Nepodařilo se kopírovat evidenční list')
    } finally {
      setIsProcessing(false)
    }
  }

  const [section, setSection] = useState<DetailSectionId>('detail')
  const handleRelease = () => setSection('paymentPlan')

  const handler = React.useRef<(id: CommonActionId) => void>(() => {})
  useEffect(() => {


    const isLocked = readOnly || archived || !!sheet?.is_archived || sheet?.status !== 'draft'
    const actions: CommonActionId[] = ['close']
    if (sheet && !archived && !sheet.is_archived && sheet.status !== 'archived') {
      if (readOnly) actions.unshift('edit')
      if (sheet.status === 'active' && !isProcessing) actions.unshift('add', 'duplicate')
    }
    if (canEdit && dirty) actions.unshift('save')
    if (sheet?.status === 'draft' && !isLocked) actions.unshift('release')

    onRegisterCommonActions?.(actions)
    onRegisterCommonActionsState?.({
      viewMode: canEdit ? 'edit' : 'read',
      hasSelection: !!sheet?.id,
      isDirty: dirty,
    })

    // Register global handler for common actions (save, close, release)
    {
      handler.current = async (id: string) => {
        try {
          if (id === 'edit' && !archived && sheet && !sheet.is_archived && sheet.status !== 'archived') {
            onEdit()
            return
          }
          if (id === 'add' || id === 'duplicate') {
            await createDraft(id === 'duplicate')
            return
          }
          if (id === 'save' && canEdit && sheet && !isProcessing && dirty) {
            if(sheet.status==='active' && people.pending && people.pending.ids.length+1!==sheet.total_persons){
              if(window.confirm('Počet osob se změní. Vytvořit koncept navazujícího EL s vybranými osobami a přepočítat služby? Před aktivací zkontrolujte platnost.')) await createDraft(true)
              return
            }
            validate(pendingValue?.rentAmount ?? sheet.rent_amount)
            setIsProcessing(true)
            try {
            if(pendingValue && !isLocked) {
            const patch: any = {
              valid_from: pendingValue.validFrom || null,
              valid_to: pendingValue.validTo || null,
              replaces_sheet_id: pendingValue.replacesSheetId || null,
              rent_amount: pendingValue.rentAmount ?? null,
              description: pendingValue.description || null,
              notes: pendingValue.notes || null,
            }
            await updateEvidenceSheet(sheet.id, patch)
            setSheet(await getEvidenceSheet(sheet.id))
            setPendingValue(null)
            }
            if(people.pending){
              await people.save(sheet.status)
              setSheet(await getEvidenceSheet(sheet.id))
            }
            await saveBonus(!!pendingValue)
            const count=await generate()
            toast.showSuccess(count===null?'Evidenční list uložen':count?'Vytvořeno návrhů: '+count:'Všechny měsíce už mají předpis.')
            } finally {setIsProcessing(false)}
            return
          }

          if (id === 'release') {
            if (!sheet || sheet.status !== 'draft') return
            await handleRelease()
            return
          }

          if (id === 'close') {
            if (!dirty || window.confirm('Zavřít EL bez uložení změn?')) onClose()
            return
          }
        } catch (err: any) {
          logger.error('common action handler failed', err)
          toast.showError(err?.message ?? 'Akce selhala')
        }
      }
    }
  }, [people.pending, generation, bonus, changedBonus, canEdit, dirty, sheet, section, pendingValue, archived, onEdit, isProcessing, readOnly, onClose, onRegisterCommonActions, onRegisterCommonActionsState, onRegisterCommonActionHandler])

  useEffect(() => {
    onRegisterCommonActionHandler?.((id) => handler.current(id))
    return () => {
      if (onRegisterCommonActionHandler) onRegisterCommonActionHandler(null)
    }
  }, [onRegisterCommonActionHandler])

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

  const isLocked = readOnly || archived || !!sheet?.is_archived || sheet?.status !== 'draft'
  const detailViewMode: DetailViewMode = isLocked ? 'view' : 'edit'

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: inline?'auto':'100%' }}>
      {/* Modal Header */}
      <div style={{ 
        padding: '1rem', 
        borderBottom: '1px solid var(--color-border)',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center'
      }}>
        <div>
          <h2 style={{ margin: 0 }}>Evidenční list č. {sheet.sheet_number}</h2>
          <div style={{ fontSize: '0.85rem', color: 'var(--color-text-secondary)', marginTop: '0.25rem' }}>
            Stav: <strong>{evidenceStatus(sheet)}</strong>
          </div>
        </div>
        {!inline && (!onRegisterCommonActions || !onRegisterCommonActionHandler) && <div className="common-actions">
          {!archived && !sheet.is_archived && sheet.status !== 'archived' && readOnly && (
            <button type="button" className="common-actions__btn" title="Upravit" aria-label="Upravit"
              onClick={onEdit}>
              {getIcon('edit')}<span className="common-actions__label">Upravit</span>
            </button>
          )}
          {canEdit && dirty && (
            <button type="button" className="common-actions__btn" title="Uložit" disabled={isProcessing}
              onClick={() => handler.current('save')}>{getIcon('save')}</button>
          )}
          {!archived && !sheet.is_archived && sheet.status === 'active' && (
            <><button type="button" className="common-actions__btn" title="Přidat nový EL"  aria-label="Přidat nový EL"
              disabled={isProcessing} onClick={() => createDraft(false)}>
              {getIcon('add')}<span className="common-actions__label">Přidat nový EL</span>
            </button>
            <button type="button" className="common-actions__btn" title="Kopírovat EL" aria-label="Kopírovat EL" disabled={isProcessing} onClick={()=>createDraft(true)}>
              {getIcon('duplicate')}<span className="common-actions__label">Kopírovat EL</span>
            </button></>
          )}
          <button
            type="button"
            className="common-actions__btn common-actions__btn--icon-only common-actions__btn--close"
            onClick={() => {
              if (!dirty || window.confirm('Zavřít EL bez uložení změn?')) onClose()
            }}
            title="Zavřít"
          >
            <span className="common-actions__icon">{getIcon('close' as IconKey)}</span>
            <span className="common-actions__label">Zavřít</span>
          </button>
        </div>}
      </div>


      {/* Modal Content */}
      <div style={{ flex: 1, overflow: 'auto' }}>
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
              services: servicesCount, paymentPlan:planCount,
              attachments: attachmentsCount,
            },
            detailContent: (
              <EvidenceSheetDetailForm
                onTextSaved={async()=>setSheet(await getEvidenceSheet(sheet.id))}
                allowTextEdit={!archived && !dirty && !isProcessing && (sheet.status==='archived' || (sheet.status==='active' && !!sheet.valid_to && sheet.valid_to < new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Prague'})))}
                selectedCount={people.pending ? people.pending.ids.length+1 : undefined}
                sheet={sheet}
                bonus={bonus}
                bonusError={bonusError}
                bonusLocked={!canEdit || isProcessing}
                onBonus={setBonus}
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
                onValueChange={(val) => setPendingValue(val)}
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
            paymentPlanContent: dirty ? <p role="alert">Nejdříve uložte změny evidenčního listu ikonou Uložit. Potom zkontrolujte plán.</p> : <SheetPlan onCount={countPlan} links={{sheet_number:sheet.sheet_number,tenant_name:tenantLabel ?? undefined,unit_name:unitName ?? undefined,property_name:propertyName ?? undefined,owner_name:landlordName ?? undefined}} key={sheet.id} id={sheet.id} readOnly={archived || sheet.is_archived || (readOnly && sheet.status !== 'archived')} onActivated={()=>{
                setSheet({...sheet,status:'active'})
                setPendingValue(null)
                onSheetCreated?.(sheet.id)
              }} />,
            servicesContent: (
              <EvidenceSheetServicesTab key={sheet.id+"-"+sheet.total_persons} onSaved={async()=>setSheet(await getEvidenceSheet(sheet.id))}
                validFrom={sheet.valid_from} validTo={sheet.valid_to}
                allowText={(sheet.status==='archived' || (sheet.status==='active' && (!readOnly || sheet.is_archived || (!!sheet.valid_to && sheet.valid_to < new Date().toISOString().slice(0,10))))) && !dirty && !isProcessing}
                allowCorrection={((canEdit && sheet.status==='active') || (!archived && sheet.status==='archived' && !sheet.is_archived)) && !dirty && !isProcessing}
              sheetId={sheet.id}
                readOnly={isLocked || dirty}
                onCountChange={setServicesCount}
              />
            ),
            systemBlocks,
          }}
        />
      </div>
    </div>
  )
}
