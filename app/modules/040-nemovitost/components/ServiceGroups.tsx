'use client'

import React, { useEffect, useRef, useState } from 'react'
import { supabase } from '@/app/lib/supabaseClient'
import type { PropertyServiceRow } from '@/app/lib/services/propertyServices'
import type { UnitServiceRow } from '@/app/lib/services/unitServices'
import './ServiceGroups.css'

type Service = PropertyServiceRow | UnitServiceRow
type Props = {
  scope: 'unit' | 'property'
  id: string
  serviceId?: string
  services: Service[]
  readOnly: boolean
}
type Group = {
  id: string
  revision: string
  name: string
  payee: string
  due_day: number
  service_group_members: { property_service_id: string | null; unit_service_id: string | null }[]
}
const money = new Intl.NumberFormat('cs-CZ', { style: 'currency', currency: 'CZK' })
const toggle = (ids: string[], id: string) => ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id]
const members = (g: Group) => g.service_group_members.map(m => m.property_service_id ?? m.unit_service_id ?? '')
const label = (s: Service) => s.service_name || s.name || s.catalog_service_name || 'Bez názvu'
const price = (s: Service) => s.amount ?? s.catalog_base_price
function validity(s: Service) {
  const format = (date: string) => date.slice(0, 10).split('-').reverse().join('.')
  const from = s.valid_from ? 'Od ' + format(s.valid_from) : 'Bez data od'
  const to = s.valid_to ? 'do ' + format(s.valid_to) : 'bez data do'
  return from + ' · ' + to
}

function sum(rows: Service[]) {
  return rows.reduce((n, s) => n + Math.round(Number(price(s)) * 100), 0) / 100
}

export default function ServiceGroups({ scope, id, services, readOnly, serviceId }: Props) {
  // Keep the existing services tab usable during a staged database rollout.
  const [enabled, setEnabled] = useState(false)
  useEffect(() => {
    let current = true
    async function checkOwner() {
      try {
        const { data, error } = await supabase.rpc('service_group_owner', {
          p_property: scope === 'property' ? id : null,
          p_unit: scope === 'unit' ? id : null,
        })
        if (current) setEnabled(!error && Boolean(data))
      } catch {
        if (current) setEnabled(false)
      }
    }
    if (id) void checkOwner()
    return () => { current = false }
  }, [scope, id])
  const dialog = useRef<HTMLDialogElement>(null)
  const [groups, setGroups] = useState<Group[]>([])
  const [selected, setSelected] = useState<string[]>([])
  const [edit, setEdit] = useState<Group | null>(null)
  const [copyOf, setCopyOf] = useState<Group | null>(null)
  const [ids, setIds] = useState<string[]>([])
  const [name, setName] = useState('')
  const [payee, setPayee] = useState('')
  const [day, setDay] = useState('15')
  const [month, setMonth] = useState(() => {
    const now = new Date()
    return now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0')
  })
  const [busy, setBusy] = useState(false)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const context = { p_property: scope === 'property' ? id : null, p_unit: scope === 'unit' ? id : null }
  if (!enabled) return null
  const active = services.filter(s => !s.is_archived && (scope === 'unit'
    ? !('property_id' in s) && s.unit_id === id : 'property_id' in s && s.property_id === id))
  const focus = active.find(s => s.id === serviceId)
  const assigned = groups.find(g => serviceId && members(g).includes(serviceId))
  const adding = focus && !assigned && !readOnly
  const chosen = groups.filter(g => selected.includes(g.id))
  const planned = chosen.flatMap(members)
  const lines = active.filter(s => planned.includes(s.id))
  const total = sum(lines)
  const incompatible = chosen.some(g => g.payee !== chosen[0].payee || g.due_day !== chosen[0].due_day)
    || lines.some(s => s.periodicity_id !== lines[0].periodicity_id)
  const incomplete = lines.length !== planned.length || lines.some(s => price(s) == null)
    || chosen.some(g => !members(g).length)
  const outside = lines.some(s => (s.valid_from && s.valid_from.slice(0,7) > month) || (s.valid_to && s.valid_to.slice(0,7) < month))
  const problem = incompatible ? 'Pro společný návrh musí souhlasit příjemce, den splatnosti i periodicita.'
    : incomplete ? 'Doplňte částky nebo upravte skupinu s nedostupnou službou.'
    : !month || outside ? 'Vyberte měsíc v době platnosti všech služeb.'
    : total <= 0 ? 'Celková částka musí být kladná.' : ''

  function reset() {
    setEdit(null)
    setCopyOf(null)
    setSelected([])
    setError('')
    setMessage('')
  }
  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError('')
    setMessage('')
    try { await action() }
    catch (e) {
      const code = (e as {code?: string})?.code
      setError(code === '23505' ? 'Duplicitní název, členství nebo již připravený návrh pro tento měsíc.'
        : code === '42501' ? 'Pro tuto akci nemáte oprávnění.'
        : code === 'PGRST205' || code === '42P01' ? 'Skupiny zatím nejsou v této databázi dostupné.'
        : 'Akce se nezdařila. Obnovte seznam a ověřte údaje i oprávnění.')
    } finally { setBusy(false) }
  }
  async function load() {
    setReady(false)
    const result = await supabase.from('service_groups')
      .select('id,revision,name,payee,due_day,service_group_members(property_service_id,unit_service_id)')
      .eq(scope + '_id', id).order('name')
    if (result.error) throw result.error
    setGroups(result.data ?? [])
    setReady(true)
  }
  function start(g: Group, extra: string[] = []) {
    reset()
    setEdit(g)
    setIds([...members(g).filter(x => active.some(s => s.id === x)), ...extra])
    setName(g.name)
    setPayee(g.payee)
    setDay(String(g.due_day))
  }
  function copyGroup(g: Group) {
    let n = 1
    let nextName: string
    do {
      const suffix = n === 1 ? ' (kopie)' : ' (kopie ' + n + ')'
      nextName = g.name.slice(0, 120 - suffix.length) + suffix
      n++
    } while (groups.some(row => row.name.toLowerCase() === nextName.toLowerCase()))

    const successors = members(g).flatMap(sourceId => {
      const source = active.find(s => s.id === sourceId)
      if (!source?.valid_to || !source.service_id) return []
      const date = new Date(source.valid_to + 'T00:00:00Z')
      if (!Number.isFinite(date.getTime())) return []
      date.setUTCDate(date.getUTCDate() + 1)
      const next = date.toISOString().slice(0, 10)
      const matches = available.filter(s => s.service_id === source.service_id && s.valid_from === next)
      return matches.length === 1 ? [matches[0].id] : []
    })
    start({ ...g, id: '', revision: '', name: nextName, service_group_members: [] },
      successors.filter(x => successors.indexOf(x) === successors.lastIndexOf(x)))
    setCopyOf(g)
  }
  async function save() {
    if (!edit || readOnly) return
    const result = await supabase.rpc('save_service_group', {
      ...context, p_id: edit.id || null, p_revision: edit.revision || null, p_name: name.trim(),
      p_payee: payee.trim(), p_day: Number(day), p_services: ids,
    })
    if (result.error) throw result.error
    reset()
    await load()
    setMessage('Skupina byla uložena.')
  }
  async function remove(g: Group) {
    if (readOnly || !window.confirm('Rozpustit skupinu „' + g.name + '“? Služby i dosavadní návrhy zůstanou zachované.')) return
    const result = await supabase.from('service_groups').delete().eq('id', g.id).eq('revision', g.revision).select('id').single()
    if (result.error) throw result.error
    reset()
    await load()
  }
  async function plan() {
    if (readOnly || problem || !chosen.length) return
    const result = await supabase.rpc('plan_service_payment', {
      ...context, p_groups: chosen.map(g => g.id), p_revisions: chosen.map(g => g.revision), p_month: month + '-01', p_total: total,
    })
    if (result.error) throw result.error
    reset()
    setMessage('Koncept najdete v modulu Platby → Přehled plateb pronajímatele. Žádné peníze nebyly odeslány.')
  }
  const available = active.filter(s => !groups.some(g => g.id !== edit?.id && members(g).includes(s.id)))
  const elsewhere = active.filter(s => !available.includes(s))
  function serviceInfo(s: Service) {
    const duplicate = active.some(other => other.id !== s.id && label(other).trim().toLowerCase() === label(s).trim().toLowerCase())
    return <span className="service-groups__info">
      <strong>{label(s)}</strong>
      <span>{validity(s)}</span>
      <small>{s.periodicity_name || 'Bez periodicity'}{duplicate && ' · ID ' + s.id.slice(0, 8)}</small>
    </span>
  }
  const picked = available.filter(s => ids.includes(s.id))
  return <>
    <button type="button" className="common-actions__btn" onClick={() => {
      reset()
      dialog.current?.showModal()
      void run(load)
    }}>{focus ? (readOnly || assigned ? 'Skupina služby' : 'Přidat do skupiny') : 'Skupiny služeb'}</button>
    <dialog className="service-groups" ref={dialog} aria-label="Skupiny služeb" onCancel={e => { if (busy) e.preventDefault() }}>
      <div className="service-groups__bar">
        <h3>{edit ? (edit.id ? 'Upravit skupinu' : copyOf ? 'Kopie skupiny' : 'Nová skupina') : 'Skupiny služeb'} · {scope === 'unit' ? 'jednotka' : 'nemovitost'}</h3>
        <button type="button" disabled={busy} onClick={() => dialog.current?.close()}>Zavřít</button>
      </div>
      {busy && <p role="status">Pracuji…</p>}
      {error && <p role="alert">{error} <button type="button" onClick={() => {reset(); void run(load)}}>Obnovit</button></p>}
      {message && <p role="status">{message}</p>}
      {ready && <fieldset disabled={busy}>
        {edit && !readOnly ? <>
          {copyOf && <small>Kopírujete nastavení skupiny „{copyOf.name}“. Původní služby zůstanou ve své skupině. Zkontrolujte navazující služby nebo vyberte jiné.</small>}
          <label>Název skupiny<input maxLength={120} placeholder="Např. Zálohy SVJ" value={name} onChange={e => setName(e.target.value)} /></label>
          <div className="service-groups__bar">
            <label>Příjemce<input maxLength={160} value={payee} onChange={e => setPayee(e.target.value)} /></label>
            <label>Den splatnosti<input type="number" min={1} max={31} value={day} onChange={e => setDay(e.target.value)} /></label>
          </div>
          <small>V kratším měsíci použijeme poslední den. Každá služba může být v jedné výdajové skupině.</small>
          {members(edit).some(x => !active.some(s => s.id === x)) && <p role="alert">Uložením odeberete nedostupné nebo archivované služby.</p>}
          {!available.length && <p>Nejdříve přidejte službu nebo ji uvolněte z jiné skupiny.</p>}
          {edit.id && <small>Pro přesun služby zrušte její výběr, uložte skupinu a zařaďte službu jinam. Pokud je ve skupině jediná, použijte v přehledu „Rozpustit“.</small>}
          {available.map(s => <label className="service-groups__line service-groups__choice" key={s.id}>
            <input type="checkbox" checked={ids.includes(s.id)} onChange={() => setIds(toggle(ids, s.id))} />
            {serviceInfo(s)}
            <strong>{price(s) == null ? 'Chybí částka' : money.format(Number(price(s)))}</strong>
          </label>)}
          {!!elsewhere.length && <details>
            <summary>V jiných skupinách ({elsewhere.length})</summary>
            {elsewhere.map(s => <div className="service-groups__item" key={s.id}>
              {serviceInfo(s)}
              <strong>{groups.find(g => members(g).includes(s.id))?.name}</strong>
            </div>)}
          </details>}
          <div className="service-groups__bar">
            <strong>{picked.length} položek · {picked.some(s => price(s) == null) ? 'neúplná cena' : money.format(sum(picked))}</strong>
            <button type="button" onClick={reset}>Zpět</button>
            <button type="button" className="service-groups__primary" disabled={!name.trim() || !payee.trim() || !picked.length || !Number.isInteger(+day) || +day < 1 || +day > 31} onClick={() => void run(save)}>Uložit skupinu</button>
          </div>
        </> : <>
          {focus && <strong>{label(focus)} · {assigned ? 'Skupina „' + assigned.name + '“' : 'Bez skupiny'}</strong>}
          {focus && <small>{validity(focus)} · ID {focus.id.slice(0, 8)}</small>}
          {adding && <small>Vyberte skupinu pro uloženou službu nebo založte novou. Změnu potvrďte uložením skupiny.</small>}
          <small>Výdaje pronajímatele. Úpravy skupin nemění evidenční listy ani uložené koncepty.</small>
          {!groups.length && <p>Pro tento objekt zatím nejsou dostupné žádné skupiny.</p>}
          {groups.filter(g => !assigned || g.id === assigned.id).map(g => {
            const rows = active.filter(s => members(g).includes(s.id))
            const missing = members(g).length - rows.length
            return <div key={g.id} className="service-groups__card">
              <label className="service-groups__line">
                {!focus && !readOnly && <input type="checkbox" checked={selected.includes(g.id)} onChange={() => {setMessage(''); setSelected(toggle(selected,g.id))}} />}
                <strong>{g.name}</strong>
                <strong>{missing || !rows.length || rows.some(s => price(s) == null) ? 'Neúplné' : money.format(sum(rows))}</strong>
              </label>
              <small>{g.payee} · splatnost {g.due_day}. den</small>
              {rows.map(s => <div className="service-groups__item" key={s.id}>
                {serviceInfo(s)}
                <strong>{price(s) == null ? 'Chybí částka' : money.format(Number(price(s)))}</strong>
              </div>)}
              {missing > 0 && <p>Nedostupné služby ({missing})</p>}
              {!readOnly && <div className="service-groups__bar">
                {adding ? <button type="button" className="service-groups__primary" onClick={() => start(g, [focus.id])}>Přidat do skupiny</button>
                  : <button type="button" onClick={() => start(g)}>Upravit</button>}
                <button type="button" onClick={() => copyGroup(g)}>Kopírovat skupinu</button>
                {!focus && <button type="button" onClick={() => void run(() => remove(g))}>Rozpustit</button>}
              </div>}
            </div>
          })}
          {!readOnly && <>
            {!assigned && <button type="button" onClick={() => start({ id: '', revision: '', name: '', payee: '', due_day: 15, service_group_members: [] }, adding ? [focus.id] : [])}>+ Nová skupina</button>}
            {!focus && !!groups.length && !chosen.length && <small>Pro návrh platby zaškrtněte jednu skupinu. Více vybraných skupin vytvoří společný koncept.</small>}
            {!!chosen.length && <>
              <label>Období<input type="month" value={month} onChange={e => setMonth(e.target.value)} /></label>
              {problem ? <p role="alert">{problem}</p> : <>
                <small>Počítáme celé uvedené částky v Kč bez krácení. Před úhradou ověřte účet a platební údaje.</small>
                <button type="button" className="service-groups__primary" onClick={() => void run(plan)}>
                  {chosen.length > 1 ? 'Společný návrh' : 'Připravit návrh'} · {money.format(total)}
                </button>
              </>}
            </>}
          </>}
        </>}
      </fieldset>}
    </dialog>
  </>
}
