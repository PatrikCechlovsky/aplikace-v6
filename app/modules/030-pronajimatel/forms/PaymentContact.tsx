'use client'
import React, { useEffect, useState } from 'react'
import { supabase } from '@/app/lib/supabaseClient'
import { getIcon } from '@/app/UI/icons'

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
export default function PaymentContact({ owner }: { owner: string }) {
  const [data, setData] = useState<Data>()
  const [draft, setDraft] = useState<Settings>({ person: owner, email: '', phone: '' })
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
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
  }, [owner])
  if (!data) return status ? <p role="status">{status}</p> : null
  const choice = data.choices.find((c) => c.person === draft.person)
  async function save() {
    setBusy(true)
    try {
      const result = await supabase.rpc('payment_contact', { p_owner: owner, settings: draft })
      if (result.error) throw result.error
      setData(result.data)
      setDraft(defaults(result.data, owner))
      setStatus('Kontakt pro platby byl uložen.')
    } catch {
      setStatus('Kontakt se nepodařilo uložit. Zkontrolujte zástupce, e-mail a telefon.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <section style={{ padding: '1rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <strong>Kontakt pro platby</strong>
        <button
          type="button"
          className="common-actions__btn"
          title="Uložit kontakt pro platby"
          aria-label="Uložit kontakt pro platby"
          disabled={busy || JSON.stringify(draft) === JSON.stringify(defaults(data, owner))}
          onClick={save}
        >
          {getIcon('save')}
        </button>
      </div>
      <div className="detail-form__grid" onChange={() => setStatus('')}>
        <label className="detail-form__field">
          Kontaktní osoba
          <select
            className="detail-form__input"
            disabled={busy}
            value={draft.person}
            onChange={(e) => setDraft({ person: e.target.value, email: '', phone: '' })}
          >
            {data.choices.map((c) => (
              <option key={c.person} value={c.person}>
                {c.label} · {c.person === owner ? 'Pronajímatel' : 'Zástupce'}
              </option>
            ))}
          </select>
        </label>
        <label className="detail-form__field">
          E-mail pro odpovědi
          <input
            className="detail-form__input"
            disabled={busy}
            type="email"
            maxLength={254}
            value={draft.email}
            placeholder={choice?.email || 'Bez adresy pro odpovědi'}
            onChange={(e) => setDraft({ ...draft, email: e.target.value })}
          />
        </label>
        <label className="detail-form__field">
          Telefon
          <input
            className="detail-form__input"
            disabled={busy}
            type="tel"
            maxLength={40}
            value={draft.phone}
            placeholder={choice?.phone || 'Neuveden'}
            onChange={(e) => setDraft({ ...draft, phone: e.target.value })}
          />
        </label>
      </div>
      <small role="status">
        {status || 'Prázdná pole přebírají údaje z karty osoby. Kontakt se ukládá samostatně.'}
      </small>
    </section>
  )
}
