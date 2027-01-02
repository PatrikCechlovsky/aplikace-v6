import React, { useEffect, useState } from 'react'
import { supabase } from '@/app/lib/supabaseClient'
import { czIban } from '@/app/lib/paymentCode'

type Preference = {
  id: string
  tenantKey: string
  mailMode: 'manual' | 'off' | 'monthly' | 'legacy'
  receiptMode?: 'ask' | 'auto' | 'off'
  contact?: string
  iban?: string
  vs?: string
  delegated?: boolean
  readOnly?: boolean
  archived?: boolean
}
type Draft = Pick<Preference,'mailMode'|'iban'|'vs'|'receiptMode'> & { consent: boolean; receiptConsent: boolean }

export function useContractDelivery(id: string | null, unit?: string | null) {
  const [source, load] = useState<Preference | null>()
  const [draft, edit] = useState<Draft>()
  useEffect(() => {
    let live = true
    load(undefined)
    edit(undefined)
    if (!id || !unit) return
    async function read() {
      try {
        const { data, error } = await supabase.rpc('rent_board', { p_unit: unit })
        const row = !error && data?.contracts?.find((c: Preference) => c.id === id)
        if (live) load(row?.mailMode ? row : null)
      } catch {
        if (live) load(null)
      }
    }
    void read()
    return () => { live = false }
  }, [id, unit])
  const c = source?.id === id ? source : null
  const value = draft ?? c
  const saveStatements = !!(c && draft && (draft.mailMode !== c.mailMode || draft.consent ||
    (draft.mailMode !== 'off' && (draft.iban !== c.iban || draft.vs !== c.vs))))
  const saveReceipts = !!(c?.receiptMode && draft && draft.receiptMode !== c.receiptMode)
  const dirty = saveStatements || saveReceipts
  const email = c?.contact?.trim() || ''
  const raw = value?.iban?.trim() || ''
  const vs = value?.vs?.trim() || ''
  const iban = raw ? czIban(raw) : ''
  function validate() {
    if (!dirty || !draft || !c) return
    if (saveReceipts && draft.receiptMode === 'auto' && (!draft.receiptConsent || !email.includes('@')))
      return 'Ověřte e-mail a potvrďte souhlas se zasíláním potvrzení.'
    if (!saveStatements) return
    if (draft.mailMode === 'legacy') return 'Vyberte způsob zasílání.'
    if (draft.mailMode === 'off') return
    if ((raw || vs || c.iban || c.vs) && (!iban || !/^\d{1,10}$/.test(vs)))
      return 'Pro QR zadejte platný IBAN a variabilní symbol.'
    if (draft.mailMode === 'monthly' && (!draft.consent || !email.includes('@')))
      return 'Ověřte e-mail na kartě nájemníka a potvrďte souhlas se zasíláním.'
    return undefined
  }
  async function save() {
    if (!dirty || !c || !draft) return
    const p = { mode: draft.mailMode, tenant: c.tenantKey, iban, vs, contact: email, consent: draft.consent }
    const { error } = await supabase.rpc(saveReceipts ? 'rent_document_preference' : 'rent_preference', {
      p_id: c.id, p: saveReceipts ? { ...p, saveStatements, receiptMode: draft.receiptMode, receiptConsent: draft.receiptConsent } : p
    })
    if (error) throw new Error(error.code === 'P0001' ? error.message : 'Zasílání se nepodařilo uložit.')
    load({ ...c, receiptMode: draft.receiptMode, mailMode: draft.mailMode, ...(draft.mailMode === 'off' ? {} : { iban, vs }) })
    edit(undefined)
  }
  function fields(readOnly: boolean, changedParty: boolean) {
    if (!id || !unit || source === undefined || c?.archived) return null
    const locked = readOnly || !!c?.readOnly
    function update(patch: Partial<Draft>) {
      if (!c || locked) return
      edit({ receiptMode: c.receiptMode, receiptConsent: false, mailMode: c.mailMode, iban: c.iban, vs: c.vs, consent: false, ...draft, ...patch })
    }
    return <div className="detail-form__section">
      <h3 className="detail-form__section-title">Zasílání platebních dokumentů</h3>
      {!c || !value || changedParty ? <span role="status">{changedParty
        ? 'Po změně účastníků nebo jednotky smlouvu nejprve uložte.'
        : 'Nastavení zasílání není dostupné.'}</span> :
      <div className="detail-form__grid detail-form__grid--narrow">
        <label className="detail-form__field"><span className="detail-form__label">Zasílání předpisů</span>
          <select className="detail-form__input" value={value.mailMode} disabled={locked}
            onChange={e => update({ mailMode: e.target.value as Draft['mailMode'], consent: false })}>
            <option value="manual">Ručně</option>
            <option value="monthly">Automaticky každý měsíc</option>
            <option value="off">Nezasílat</option>
            {c.mailMode === 'legacy' && <option value="legacy">Po dvou zpožděních ze tří</option>}
          </select>
        </label>
        {c.receiptMode && <label className="detail-form__field"><span className="detail-form__label">Zasílání potvrzení o úhradě</span>
          <select className="detail-form__input" value={value.receiptMode} disabled={locked}
            onChange={e => update({ receiptMode: e.target.value as Draft['receiptMode'], receiptConsent: false })}>
            <option value="ask">Zeptat se</option>
            <option value="auto">Automaticky</option>
            <option value="off">Nezasílat</option>
          </select>
        </label>}
        <label className="detail-form__field"><span className="detail-form__label">E-mail z karty nájemníka</span>
          <input className="detail-form__input" readOnly value={email} placeholder="Neuvedeno"/>
        </label>
        {value.mailMode !== 'off' && <>
          <label className="detail-form__field"><span className="detail-form__label">IBAN pronajímatele pro QR</span>
            <input className="detail-form__input" readOnly={locked || c.delegated} value={value.iban || ''} onChange={e => update({ iban: e.target.value })}/>
          </label>
          <label className="detail-form__field"><span className="detail-form__label">Variabilní symbol</span>
            <input className="detail-form__input" readOnly={locked || c.delegated} value={value.vs || ''} onChange={e => update({ vs: e.target.value })}/>
          </label>
        </>}
        {saveReceipts && value.receiptMode === 'auto' && !locked && <label style={{ gridColumn: '1/-1' }}>
          <input type="checkbox" checked={!!draft?.receiptConsent} onChange={e => update({ receiptConsent: e.target.checked })}/> Ověřil jsem e-mail a souhlas se zasíláním potvrzení.
        </label>}
        {value.mailMode === 'monthly' && !locked && <label style={{ gridColumn: '1/-1' }}>
          <input type="checkbox" checked={!!draft?.consent} onChange={e => update({ consent: e.target.checked })}/> Ověřil jsem e-mail a souhlas se zasíláním předpisů.
        </label>}
      </div>}
    </div>
  }
  return { fields, save, validate, dirty }
}
