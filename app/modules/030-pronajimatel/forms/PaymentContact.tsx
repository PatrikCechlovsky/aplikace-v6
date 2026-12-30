'use client'
import { contactPhone } from '@/app/lib/contactPhone'
import React, { useEffect, useState } from 'react'
import { supabase } from '@/app/lib/supabaseClient'

type Choice = { person: string; label: string; email: string | null; phone: string | null }
type Settings = { person: string; email: string; phone: string }
type Data = { choices: Choice[]; settings: Settings | null }
function defaults(data: Data, owner: string) {
  return {
    person: data.settings?.person || owner,
    email: data.settings?.email || '',
    phone: data.settings?.phone || '',
  }
}
export function usePaymentContact(owner: string, readOnly: boolean, onChange: (changed: boolean) => void) {
  const [data, setData] = useState<Data>()
  const [draft, setDraft] = useState<Settings>({ person: owner, email: '', phone: '' })
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    setData(undefined)
    setStatus('')
    if (!owner) return
    let active = true
    void supabase.rpc('payment_contact', { p_owner: owner }).then(({ data, error }) => {
      if (!active) return
      if (error) {
        if (error.code === 'PGRST202') setStatus('Pro kontakt k platbám spusťte SQL 131.')
        else if (error.code !== 'P0001') setStatus('Kontakt pro platby se nepodařilo načíst.')
        return
      }
      setData(data)
      setDraft(defaults(data, owner))
    })
    return () => {
      active = false
    }
  }, [owner, readOnly])

  const changed = !!data && !readOnly && JSON.stringify(draft) !== JSON.stringify(defaults(data, owner))
  function change(next: Settings) {
    if (!data || readOnly) return
    setDraft(next)
    onChange(JSON.stringify(next) !== JSON.stringify(defaults(data, owner)))
  }
  function validate() {
    if (!changed) return
    if (
      (draft.email.trim() && !/^[^\s,;<>@]+@[^\s,;<>@]+\.[^\s,;<>@]+$/.test(draft.email.trim())) ||
      (draft.phone.trim() && !/^[+0-9 ().-]{3,40}$/.test(draft.phone.trim()))
    )
      throw new Error('Zkontrolujte e-mail a telefon kontaktu pro platby.')
  }
  async function save() {
    if (!changed) return
    setBusy(true)
    try {
      const result = await supabase.rpc('payment_contact', { p_owner: owner, settings: {
        ...draft, phone: contactPhone(draft.phone, data?.settings?.phone)
      } })
      if (result.error) throw result.error
      setData(result.data)
      setDraft(defaults(result.data, owner))
    } finally {
      setBusy(false)
    }
  }
  const choice = data?.choices.find((c) => c.person === draft.person)
  const section = !data ? (
    status ? (
      <p role="status">{status}</p>
    ) : null
  ) : (
    <div className="detail-form__section">
      <div className="detail-form__section-title">Kontaktní údaje pro platby</div>
      <div className="detail-form__grid detail-form__grid--narrow">
        <label className="detail-form__field">
          <span className="detail-form__label">Kontaktní osoba</span>
          <select
            className="detail-form__input"
            disabled={busy || readOnly}
            value={draft.person}
            onChange={(e) => change({ person: e.target.value, email: '', phone: '' })}
          >
            {data.choices.map((c) => (
              <option key={c.person} value={c.person}>
                {c.label} · {c.person === owner ? 'Pronajímatel' : 'Zástupce'}
              </option>
            ))}
          </select>
        </label>
        <label className="detail-form__field">
          <span className="detail-form__label">E-mail pro odpovědi</span>
          <input
            className="detail-form__input"
            disabled={busy || readOnly}
            type="email"
            maxLength={254}
            value={draft.email}
            placeholder={choice?.email || 'Bez adresy pro odpovědi'}
            onChange={(e) => change({ ...draft, email: e.target.value })}
          />
        </label>
        <label className="detail-form__field">
          <span className="detail-form__label">Telefon</span>
          <input
            className="detail-form__input"
            disabled={busy || readOnly}
            type="tel"
            maxLength={40}
            inputMode="tel" value={draft.phone}
            placeholder={choice?.phone || 'Neuveden'}
            onChange={(e) => change({ ...draft, phone: e.target.value })}
          />
        </label>
      </div>
    </div>
  )
  return { section, changed, validate, save }
}
