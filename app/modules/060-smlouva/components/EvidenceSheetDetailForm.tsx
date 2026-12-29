// FILE: app/modules/060-smlouva/components/EvidenceSheetDetailForm.tsx
// PURPOSE: Formulář detailu evidenčního listu smlouvy
// NOTES: Zobrazuje metadata listu a finanční souhrn

'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '@/app/lib/supabaseClient'
import { getIcon } from '@/app/UI/icons'
import type { EvidenceSheetRow } from '@/app/lib/services/contractEvidenceSheets'

export type EvidenceSheetFormValue = {
  sheetNumber: number
  validFrom: string
  validTo: string
  replacesSheetId: string
  rentAmount: number | null
  totalPersons: number
  servicesTotal: number
  totalAmount: number
  description: string
  notes: string
}

type SheetOption = { id: string; label: string }

export type BonusFields = { amount: string; day: string; debt_free: boolean; enabled: boolean }
export function useSheetBonus(sheetId:string,sheet:EvidenceSheetRow|null) {
  const [bonus, setBonus] = useState<BonusFields | null>(null)
  const [original, remember] = useState<BonusFields | null>(null)
  const [bonusError, setBonusError] = useState('')
  const changedBonus = !!bonus && JSON.stringify(bonus) !== JSON.stringify(original)
  useEffect(() => {
    let live = true
    setBonus(null)
    remember(null)
    setBonusError('')
    if (!sheet) return
    void supabase.rpc('sheet_plan', {p_sheet:sheetId,p_op:'read',p:{}}).then(({data,error})=>{
      if(!live) return
      if(error || !data || !('rule' in data)){
        setBonusError(error?.message || 'Nastavení bonusu není dostupné. Zkontrolujte SQL 133.')
        return
      }
      const r=data.rule
      const value={enabled:!!r?.amount,amount:r?.amount?String(r.amount):'',day:String(r?.day||17),debt_free:r?.debt_free??true}
      setBonus(value)
      remember(value)
    })
    return ()=>{live=false}
  },[sheetId,sheet?.id,sheet?.valid_from])

  function validate(rent:number|null){
    if (!bonus?.enabled) return
    const amount=Number(bonus.amount),day=Number(bonus.day)
    if (!(amount>0) || amount>Number(rent) || !Number.isInteger(day) || day<1 || day>31 || Number(amount.toFixed(2))!==amount)
      throw Error('Zkontrolujte částku bonusu a den v měsíci.')
  }
  async function saveBonus(otherSaved:boolean) {
    if(!changedBonus||!bonus)return
    const {error}=await supabase.rpc('bonus_settings',{target:sheetId,mode:'sheet',settings:{
      amount:bonus.enabled?Number(bonus.amount):0,day:bonus.enabled?Number(bonus.day):17,debt_free:bonus.debt_free}})
    if(error) throw Error((otherSaved?'Údaje EL byly uloženy, bonus se neuložil. ':'')+error.message)
    remember(bonus)
  }
  return {bonus,setBonus,bonusError,changedBonus,validate,saveBonus}
}

type Props = {
  bonus: BonusFields | null
  bonusLocked: boolean
  onBonus: (value: BonusFields) => void
  onPlan?: () => void
  savingRequired: boolean
  bonusError: string
  sheet: EvidenceSheetRow
  contractNumber: string | null
  contractSignedAt: string | null
  contractValidTo?: string | null
  landlordName?: string | null
  propertyName?: string | null
  unitName?: string | null
  tenantLabel?: string | null
  readOnly?: boolean
  replaceOptions: SheetOption[]
  onValueChange?: (val: EvidenceSheetFormValue) => void
}

function safeString(value: any): string {
  return (value ?? '').toString()
}

function safeNumber(value: any): number | null {
  if (value === null || value === undefined || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

export default function EvidenceSheetDetailForm({
  sheet, bonus, bonusLocked, onBonus, onPlan, savingRequired, bonusError,
  contractNumber,
  contractSignedAt,
  contractValidTo,
  landlordName,
  propertyName,
  unitName,
  tenantLabel,
  readOnly = false,
  replaceOptions,
  onValueChange,
}: Props) {
  const buildValue = useCallback(
    (row: EvidenceSheetRow): EvidenceSheetFormValue => ({
      sheetNumber: row.sheet_number,
      validFrom: safeString(row.valid_from),
      validTo: safeString(row.valid_to),
      replacesSheetId: safeString(row.replaces_sheet_id),
      rentAmount: safeNumber(row.rent_amount),
      totalPersons: row.total_persons ?? 1,
      servicesTotal: row.services_total ?? 0,
      totalAmount: row.total_amount ?? 0,
      description: safeString(row.description),
      notes: safeString(row.notes),
    }),
    []
  )

  const [formVal, setFormVal] = useState<EvidenceSheetFormValue>(() => buildValue(sheet))
  const [validToError, setValidToError] = useState('')
  const sheetRef = useRef(sheet)

  useEffect(() => {
    sheetRef.current = sheet
    setFormVal(buildValue(sheet))
  }, [sheet, buildValue])

  useEffect(() => {
    if (!contractValidTo || !formVal.validTo) {
      setValidToError('')
      return
    }

    if (formVal.validTo > contractValidTo) {
      setValidToError(`Platný do nesmí být později než konec smlouvy ${contractValidTo}.`)
      return
    }

    setValidToError('')
  }, [contractValidTo, formVal.validTo])

  const update = useCallback((patch: Partial<EvidenceSheetFormValue>) => {
    setFormVal((prev) => {
      const next = { ...prev, ...patch }
      onValueChange?.(next)
      return next
    })
  }, [onValueChange])

  const inputClass = readOnly ? 'detail-form__input detail-form__input--readonly' : 'detail-form__input'

  const contractLabel = useMemo(() => {
    if (!contractNumber) return '—'
    return contractSignedAt ? `${contractNumber} (ze dne ${contractSignedAt})` : contractNumber
  }, [contractNumber, contractSignedAt])

  return (
    <div className="detail-form detail-form--fill">
      <div className="detail-form__section">
        <h3 className="detail-form__section-title">Evidenční list</h3>

        <div className="detail-form__grid detail-form__grid--narrow">
          <div className="detail-form__field">
            <label className="detail-form__label">Ke smlouvě</label>
            <input className="detail-form__input detail-form__input--readonly" value={contractLabel} readOnly />
          </div>
          <div className="detail-form__field">
            <label className="detail-form__label">Číslo listu</label>
            <input className="detail-form__input detail-form__input--readonly" value={formVal.sheetNumber} readOnly />
          </div>
        </div>

        <div className="detail-form__grid detail-form__grid--narrow">
          <div className="detail-form__field">
            <label className="detail-form__label">Platný od *</label>
            <input
              className={inputClass}
              type="date"
              value={formVal.validFrom}
              onChange={(e) => update({ validFrom: e.target.value })}
              readOnly={readOnly}
            />
          </div>
          <div className="detail-form__field">
            <label className="detail-form__label">Platný do</label>
            <input
              className={inputClass}
              type="date"
              value={formVal.validTo}
              onChange={(e) => update({ validTo: e.target.value })}
              readOnly={readOnly}
            />
            {validToError ? <div className="detail-form__hint detail-form__hint--error">{validToError}</div> : null}
          </div>
        </div>

        <div className="detail-form__grid detail-form__grid--narrow">
          <div className="detail-form__field">
            <label className="detail-form__label">Nahrazuje list</label>
            <select
              className={inputClass}
              value={formVal.replacesSheetId}
              onChange={(e) => update({ replacesSheetId: e.target.value })}
              disabled={readOnly}
            >
              <option value="">— nevyplněno —</option>
              {replaceOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <div className="detail-form__field">
            <label className="detail-form__label">Počet osob</label>
            <input className="detail-form__input detail-form__input--readonly" value={formVal.totalPersons} readOnly />
          </div>
        </div>
      </div>

      <div className="detail-form__section">
        <h3 className="detail-form__section-title">Vazby</h3>

        <div className="detail-form__grid detail-form__grid--narrow">
          <div className="detail-form__field">
            <label className="detail-form__label">Pronajímatel</label>
            <input className="detail-form__input detail-form__input--readonly" value={landlordName || '—'} readOnly />
          </div>
          <div className="detail-form__field">
            <label className="detail-form__label">Nemovitost</label>
            <input className="detail-form__input detail-form__input--readonly" value={propertyName || '—'} readOnly />
          </div>
        </div>

        <div className="detail-form__grid detail-form__grid--narrow">
          <div className="detail-form__field">
            <label className="detail-form__label">Jednotka</label>
            <input className="detail-form__input detail-form__input--readonly" value={unitName || '—'} readOnly />
          </div>
          <div className="detail-form__field">
            <label className="detail-form__label">Nájemník</label>
            <input className="detail-form__input detail-form__input--readonly" value={tenantLabel || '—'} readOnly />
          </div>
        </div>
      </div>

      <div className="detail-form__section">
        <h3 className="detail-form__section-title">Finance</h3>

        <div className="detail-form__grid detail-form__grid--narrow">
          <div className="detail-form__field">
            <label className="detail-form__label">Nájemné (Kč)</label>
            <input
              className={inputClass}
              type="number"
              value={formVal.rentAmount ?? ''}
              onChange={(e) => update({ rentAmount: safeNumber(e.target.value) })}
              readOnly={readOnly}
            />
          </div>
          <div className="detail-form__field">
            <label className="detail-form__label">Služby celkem (Kč)</label>
            <input className="detail-form__input detail-form__input--readonly" value={formVal.servicesTotal} readOnly />
          </div>
        </div>

        <div className="detail-form__grid detail-form__grid--narrow">
          <div className="detail-form__field">
            <label className="detail-form__label">Celkem k úhradě (Kč)</label>
            <input className="detail-form__input detail-form__input--readonly" value={formVal.totalAmount} readOnly />
          </div>
        </div>
        {bonusError && <p role="status">{bonusError}</p>}
        {bonus && (
          <div className="detail-form__grid detail-form__grid--narrow">
            <label className="detail-form__field">
              <span className="detail-form__label">Sleva za včasnou úhradu</span>
              <span><input type="checkbox" checked={bonus.enabled} disabled={bonusLocked}
                onChange={e => onBonus({...bonus, enabled:e.target.checked})} /> Poskytovat bonus</span>
            </label>
            {bonus.enabled && <>
              <label className="detail-form__field">
                <span className="detail-form__label">Bonus v Kč</span>
                <input className="detail-form__input" type="number" step="0.01" min="0.01"
                  max={formVal.rentAmount ?? 0} value={bonus.amount} readOnly={bonusLocked}
                  onChange={e => onBonus({...bonus,amount:e.target.value})} />
              </label>
              <label className="detail-form__field">
                <span className="detail-form__label">Den bonusu v předchozím měsíci</span>
                <input className="detail-form__input" type="number" min="1" max="31" value={bonus.day} readOnly={bonusLocked}
                  onChange={e => onBonus({...bonus,day:e.target.value})} />
              </label>
              <label className="detail-form__field">
                <span className="detail-form__label">Po slevě (Kč)</span>
                <input className="detail-form__input detail-form__input--readonly" readOnly
                  value={((formVal.rentAmount ?? 0) + formVal.servicesTotal - Number(bonus.amount)).toFixed(2)} />
              </label>
              <label><input type="checkbox" checked={bonus.debt_free} disabled={bonusLocked}
                onChange={e=>onBonus({...bonus,debt_free:e.target.checked})} /> Vyžadovat bezdlužnost k termínu bonusu</label>
            </>}
          </div>
        )}
        {onPlan && <div className="detail-form__grid detail-form__grid--narrow">
          <label className="detail-form__field">
            <span className="detail-form__label">Platební plán</span>
            <button type="button" className="common-actions__btn" title={savingRequired?'Nejdříve uložte EL':'Připravit měsíční předpisy'}
              aria-label="Připravit měsíční předpisy" disabled={savingRequired} onClick={onPlan}>{getIcon('payments')}</button>
          </label>
          {!bonusLocked && <small>Změna bonusu se použije pro návrhy a nové měsíce. Schválené předpisy zůstanou beze změny.</small>}
        </div>}
      </div>

      <div className="detail-form__section">
        <h3 className="detail-form__section-title">Poznámky</h3>
        <div className="detail-form__grid detail-form__grid--narrow">
          <div className="detail-form__field detail-form__field--span-2">
            <label className="detail-form__label">Popis</label>
            <input
              className={inputClass}
              value={formVal.description}
              onChange={(e) => update({ description: e.target.value })}
              readOnly={readOnly}
            />
          </div>
          <div className="detail-form__field detail-form__field--span-2">
            <label className="detail-form__label">Poznámky</label>
            <textarea
              className={inputClass}
              rows={3}
              value={formVal.notes}
              onChange={(e) => update({ notes: e.target.value })}
              readOnly={readOnly}
            />
          </div>
        </div>
      </div>
    </div>
  )
}
