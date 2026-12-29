// FILE: app/modules/060-smlouva/components/EvidenceSheetDetailForm.tsx
// PURPOSE: Formulář detailu evidenčního listu smlouvy
// NOTES: Zobrazuje metadata listu a finanční souhrn

'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '@/app/lib/supabaseClient'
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

type Generation = { enabled: boolean; from: string; to: string; day: string }
export type BonusFields = { amount: string; day: string; debt_free: boolean; enabled: boolean }
export function useSheetBonus(sheetId: string, sheet: EvidenceSheetRow | null) {
  const [generation, setGeneration] = useState<Generation>({ enabled: false, from: '', to: '', day: '' })
  const [bonus, setBonus] = useState<BonusFields | null>(null)
  const [original, remember] = useState<BonusFields | null>(null)
  const [bonusError, setBonusError] = useState('')
  const changedBonus = !!bonus && JSON.stringify(bonus) !== JSON.stringify(original)
  useEffect(() => {
    let live = true
    setGeneration({ enabled: false, from: '', to: '', day: '' })
    setBonus(null)
    remember(null)
    setBonusError('')
    if (!sheet) return
    void supabase.rpc('sheet_plan', { p_sheet: sheetId, p_op: 'read', p: {} }).then(({ data, error }) => {
      if (!live) return
      if (error || !data || !('rule' in data)) {
        setBonusError(
          error?.message?.includes('Plán není pro tento účet')
            ? 'Přístup k financím EL se nepodařilo ověřit. Zkontrolujte účet pronajímatele, vazbu jednotky na smlouvu a archivaci.'
            : error?.message || 'Nastavení bonusu není dostupné. Zkontrolujte SQL 133.',
        )
        return
      }
      const from = data.start.slice(0, 7)
      const last = new Date(Date.UTC(Number(from.slice(0, 4)), Number(from.slice(5)) + 10, 1))
        .toISOString()
        .slice(0, 7)
      setGeneration({ enabled: false, from, to: data.end?.slice(0, 7) || last, day: String(data.day || 25) })
      const r = data.rule
      const value = {
        enabled: !!r?.amount,
        amount: r?.amount ? String(r.amount) : '',
        day: String(r?.day || 17),
        debt_free: r?.debt_free ?? true,
      }
      setBonus(value)
      remember(value)
    })
    return () => {
      live = false
    }
  }, [sheetId, sheet?.id, sheet?.valid_from])

  function validate(rent: number | null) {
    if (
      generation.enabled &&
      (!generation.from ||
        !generation.to ||
        generation.from > generation.to ||
        !Number.isInteger(+generation.day) ||
        +generation.day < 1 ||
        +generation.day > 31 ||
        (bonus?.enabled && +bonus.day > +generation.day))
    )
      throw Error('Zkontrolujte rozsah, den splatnosti a termín bonusu.')
    if (!bonus?.enabled) return
    const amount = Number(bonus.amount),
      day = Number(bonus.day)
    if (
      !(amount > 0) ||
      amount > Number(rent) ||
      !Number.isInteger(day) ||
      day < 1 ||
      day > 31 ||
      Number(amount.toFixed(2)) !== amount
    )
      throw Error('Zkontrolujte částku bonusu a den v měsíci.')
  }
  async function saveBonus(otherSaved: boolean) {
    if (!changedBonus || !bonus) return
    const { error } = await supabase.rpc('bonus_settings', {
      target: sheetId,
      mode: 'sheet',
      settings: {
        amount: bonus.enabled ? Number(bonus.amount) : 0,
        day: bonus.enabled ? Number(bonus.day) : 17,
        debt_free: bonus.debt_free,
      },
    })
    if (error) throw Error((otherSaved ? 'Údaje EL byly uloženy, bonus se neuložil. ' : '') + error.message)
    remember(bonus)
  }
  async function generate() {
    if (!generation.enabled || sheet?.status !== 'active') return null
    const base = { p_sheet: sheetId, p_op: 'read', p: {} }
    const { data, error } = await supabase.rpc('sheet_plan', base)
    if (error || !data || data.status !== 'active') throw Error(error?.message || 'Obnovte EL.')
    const result = await supabase.rpc('sheet_plan', {
      ...base,
      p_op: 'generate',
      p: { expected: data, from: generation.from, to: generation.to, day: +generation.day },
    })
    if (result.error) throw Error((changedBonus ? 'Bonus byl uložen. ' : '') + result.error.message)
    setGeneration({ ...generation, enabled: false })
    return Number(result.data)
  }
  return {
    bonus,
    setBonus,
    bonusError,
    changedBonus,
    validate,
    saveBonus,
    generation,
    setGeneration,
    generate,
  }
}

type Props = {
  bonus: BonusFields | null
  bonusLocked: boolean
  onBonus: (value: BonusFields) => void
  generation: Generation
  onGeneration: (value: Generation) => void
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
  sheet,
  bonus: loaded,
  bonusLocked,
  onBonus,
  generation,
  onGeneration,
  bonusError,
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
  const bonus = loaded ?? { enabled: false, day: '', amount: '', debt_free: false }
  const locked = bonusLocked || !loaded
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
    [],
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

  const update = useCallback(
    (patch: Partial<EvidenceSheetFormValue>) => {
      setFormVal((prev) => {
        const next = { ...prev, ...patch }
        onValueChange?.(next)
        return next
      })
    },
    [onValueChange],
  )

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
            <input
              className="detail-form__input detail-form__input--readonly"
              value={contractLabel}
              readOnly
            />
          </div>
          <div className="detail-form__field">
            <label className="detail-form__label">Číslo listu</label>
            <input
              className="detail-form__input detail-form__input--readonly"
              value={formVal.sheetNumber}
              readOnly
            />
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
            {validToError ? (
              <div className="detail-form__hint detail-form__hint--error">{validToError}</div>
            ) : null}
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
            <input
              className="detail-form__input detail-form__input--readonly"
              value={formVal.totalPersons}
              readOnly
            />
          </div>
        </div>
      </div>

      <div className="detail-form__section">
        <h3 className="detail-form__section-title">Vazby</h3>

        <div className="detail-form__grid detail-form__grid--narrow">
          <div className="detail-form__field">
            <label className="detail-form__label">Pronajímatel</label>
            <input
              className="detail-form__input detail-form__input--readonly"
              value={landlordName || '—'}
              readOnly
            />
          </div>
          <div className="detail-form__field">
            <label className="detail-form__label">Nemovitost</label>
            <input
              className="detail-form__input detail-form__input--readonly"
              value={propertyName || '—'}
              readOnly
            />
          </div>
        </div>

        <div className="detail-form__grid detail-form__grid--narrow">
          <div className="detail-form__field">
            <label className="detail-form__label">Jednotka</label>
            <input
              className="detail-form__input detail-form__input--readonly"
              value={unitName || '—'}
              readOnly
            />
          </div>
          <div className="detail-form__field">
            <label className="detail-form__label">Nájemník</label>
            <input
              className="detail-form__input detail-form__input--readonly"
              value={tenantLabel || '—'}
              readOnly
            />
          </div>
        </div>
      </div>

      <div className="detail-form__section">
        <h3 className="detail-form__section-title">Finance</h3>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,210px),1fr))',
            gap: 16,
            alignItems: 'end',
          }}
        >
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
            <input
              className="detail-form__input detail-form__input--readonly"
              value={formVal.servicesTotal}
              readOnly
            />
          </div>

          <div className="detail-form__field">
            <label className="detail-form__label">Celkem k úhradě (Kč)</label>
            <input
              className="detail-form__input detail-form__input--readonly"
              value={formVal.totalAmount}
              readOnly
            />
          </div>
        </div>
        {bonusError && <p role="status">{bonusError}</p>}
        {
          <div style={{ marginTop: 20, paddingTop: 16, borderTop: '1px solid var(--color-border)' }}>
            <label style={{ display: 'inline-block', marginRight: 24 }}>
              <span>
                <input
                  type="checkbox"
                  checked={bonus.enabled}
                  disabled={locked}
                  onChange={(e) => onBonus({ ...bonus, enabled: e.target.checked })}
                />{' '}
                Poskytovat bonus
              </span>
            </label>
            <div style={{ height: 8 }} />
            {bonus.enabled && (
              <>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,210px),1fr))',
                    gap: 16,
                    alignItems: 'end',
                  }}
                >
                  {' '}
                  <label className="detail-form__field">
                    <span className="detail-form__label">Bonus v Kč</span>
                    <input
                      className="detail-form__input"
                      type="number"
                      step="0.01"
                      min="0.01"
                      max={formVal.rentAmount ?? 0}
                      value={bonus.amount}
                      readOnly={locked || !bonus.enabled}
                      onChange={(e) => onBonus({ ...bonus, amount: e.target.value })}
                    />
                  </label>
                  <label className="detail-form__field">
                    <span className="detail-form__label">Den bonusu v předchozím měsíci</span>
                    <input
                      className="detail-form__input"
                      type="number"
                      min="1"
                      max="31"
                      value={bonus.day}
                      readOnly={locked || !bonus.enabled}
                      onChange={(e) => onBonus({ ...bonus, day: e.target.value })}
                    />
                  </label>
                  <label className="detail-form__field">
                    <span className="detail-form__label">Po slevě (Kč)</span>
                    <input
                      className="detail-form__input detail-form__input--readonly"
                      readOnly
                      value={
                        loaded && bonus.enabled
                          ? (
                              (formVal.rentAmount ?? 0) +
                              Number(formVal.servicesTotal) -
                              Number(bonus.amount)
                            ).toFixed(2)
                          : ''
                      }
                    />
                  </label>
                </div>
                <label style={{ display: 'block', marginTop: 12 }}>
                  <input
                    type="checkbox"
                    checked={bonus.debt_free}
                    disabled={locked || !bonus.enabled}
                    onChange={(e) => onBonus({ ...bonus, debt_free: e.target.checked })}
                  />{' '}
                  Vyžadovat bezdlužnost k termínu bonusu
                </label>
              </>
            )}
          </div>
        }
        {sheet.status === 'active' && (
          <>
            <div style={{ marginTop: 20, paddingTop: 16, borderTop: '1px solid var(--color-border)' }}>
              <label>
                <input
                  type="checkbox"
                  checked={generation.enabled}
                  disabled={locked}
                  onChange={(e) => onGeneration({ ...generation, enabled: e.target.checked })}
                />{' '}
                Při uložení vytvořit chybějící předpisy
              </label>
              <div style={{ height: 8 }} />
              {generation.enabled && (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,210px),1fr))',
                    gap: 16,
                    alignItems: 'end',
                  }}
                >
                  {' '}
                  <label className="detail-form__field">
                    Od měsíce
                    <input
                      className="detail-form__input"
                      type="month"
                      value={generation.from}
                      readOnly={locked || !generation.enabled}
                      onChange={(e) => onGeneration({ ...generation, from: e.target.value })}
                    />
                  </label>
                  <label className="detail-form__field">
                    Do měsíce
                    <input
                      className="detail-form__input"
                      type="month"
                      value={generation.to}
                      readOnly={locked || !generation.enabled}
                      onChange={(e) => onGeneration({ ...generation, to: e.target.value })}
                    />
                  </label>
                  <label className="detail-form__field">
                    Den splatnosti v předchozím měsíci
                    <input
                      className="detail-form__input"
                      type="number"
                      min="1"
                      max="31"
                      value={generation.day}
                      readOnly={locked || !generation.enabled}
                      onChange={(e) => onGeneration({ ...generation, day: e.target.value })}
                    />
                  </label>
                </div>
              )}
            </div>
          </>
        )}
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
