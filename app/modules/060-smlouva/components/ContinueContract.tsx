'use client'
import React, { useEffect, useState } from 'react'
import type { UiContract } from '../forms/ContractDetailFrame'
import ListView from '@/app/UI/ListView'
import { getIcon } from '@/app/UI/icons'
import { listAttachments } from '@/app/lib/attachments'
import { listEvidenceSheets, type EvidenceSheetRow } from '@/app/lib/services/contractEvidenceSheets'
import { supabase } from '@/app/lib/supabaseClient'

export type Continuation = {
  previous_contract_id: string
  continuation_options: {
    sheet: boolean
    sourceSheet: string | null
    people: boolean
    services: boolean
    payments: boolean
    documents: string[]
  }
}
export function nextDay(date?: string | null) {
  if (!date) return ''
  const day = new Date(date + 'T00:00:00Z')
  day.setUTCDate(day.getUTCDate() + 1)
  return day.toISOString().slice(0, 10)
}
export default function ContinueContract({
  source,
  onStart,
}: {
  source: UiContract
  onStart: (value: UiContract, options?: Continuation) => void
}) {
  const [sheet, set] = useState<EvidenceSheetRow | null>()
  const [error, warn] = useState('')
  const [busy, lock] = useState(false)
  const [place, location] = useState(true)
  const [parties, persons] = useState(true)
  const [accounts, pay] = useState(true)
  const [el, copy] = useState(true)
  const [people, users] = useState(true)
  const [services, items] = useState(true)
  const [documents, attach] = useState(false)
  const start = nextDay(source.datumKonec)
  useEffect(() => {
    let live = true
    listEvidenceSheets(source.id, false)
      .then((rows) => {
        if (live)
          set(
            rows
              .filter(
                (e) =>
                  e.status !== 'draft' &&
                  e.valid_from &&
                  (!start || e.valid_from <= start) &&
                  (!e.valid_to || e.valid_from <= e.valid_to),
              )
              .sort(
                (a, b) => b.valid_from!.localeCompare(a.valid_from!) || b.sheet_number - a.sheet_number,
              )[0] || null,
          )
      })
      .catch(() => {
        if (live) warn('Nelze načíst výchozí EL.')
      })
    return () => {
      live = false
    }
  }, [source.id, start])
  const linked = place && parties
  const withEL = linked && !!sheet && el
  async function prepare() {
    if (busy || sheet === undefined) return
    lock(true)
    try {
      const docs =
        documents && linked
          ? await listAttachments({ entityType: 'contracts', entityId: source.id, includeArchived: false })
          : []
      const next: UiContract = {
        ...source,
        id: 'new',
        cisloSmlouvy: '',
        stav: '',
        datumPodpisu: null,
        datumZacatek: start,
        datumKonec: null,
        dobaNeurcita: false,
        landlordId: parties ? source.landlordId : null,
        tenantId: parties ? source.tenantId : null,
        unitId: place ? source.unitId : null,
        propertyId: place ? source.propertyId : null,
        tenantDelegateId: parties ? source.tenantDelegateId : null,
        landlordDelegateId: parties ? source.landlordDelegateId : null,
        tenantAccountId: parties && accounts ? source.tenantAccountId : null,
        landlordAccountId: parties && accounts ? source.landlordAccountId : null,
        najemVyse: withEL ? (sheet?.rent_amount ?? source.najemVyse) : source.najemVyse,
        pocetUzivatelu: withEL && people ? (sheet?.total_persons ?? 1) : 1,
        stavKauce: '',
        stavNajmu: '',
        stavPlatebSmlouvy: '',
        pozadovanyDatumKauce: null,
        poznamky: '',
        isArchived: false,
        createdAt: null,
        createdBy: null,
        updatedAt: null,
        updatedBy: null,
        landlord_name: parties ? source.landlord_name : null,
        tenant_name: parties ? source.tenant_name : null,
        property_name: place ? source.property_name : null,
        unit_name: place ? source.unit_name : null,
      }
      onStart(
        next,
        linked
          ? {
              previous_contract_id: source.id,
              continuation_options: {
                sheet: withEL,
                sourceSheet: withEL ? sheet!.id : null,
                people: withEL && people,
                services: withEL && services,
                payments: accounts,
                documents: docs.filter((d) => d.entity_id === source.id).map((d) => d.id),
              },
            }
          : undefined,
      )
    } catch {
      warn('Přílohy se nepodařilo načíst. Ověřte oprávnění.')
    } finally {
      lock(false)
    }
  }
  const option = (label: string, value: boolean, toggle: (v: boolean) => void, disabled = false) => (
    <label className="detail-form__field">
      <span>
        <input
          type="checkbox"
          checked={!disabled && value}
          disabled={disabled}
          onChange={(e) => toggle(e.target.checked)}
        />{' '}
        {label}
      </span>
    </label>
  )
  return (
    <section className="detail-form">
      <h2>Kopírovat smlouvu {source.cisloSmlouvy}</h2>
      <p>
        {source.unit_name} · {source.tenant_name} ·{' '}
        {start ? 'Začátek ' + start.split('-').reverse().join('.') : 'Začátek doplňte v nové smlouvě.'}
      </p>
      <div className="detail-form__grid detail-form__grid--narrow">
        {option('Nemovitost a jednotka', place, location)}
        {option('Pronajímatel a nájemník', parties, persons)}
        {option('Platební údaje bez rozesílky', accounts, pay, !parties)}
        {option(
          sheet
            ? 'Převzít EL' + sheet.sheet_number + ' jako koncept EL1'
            : sheet === undefined
              ? 'Načítám EL…'
              : 'Bez vydaného EL',
          el,
          copy,
          !linked || !sheet,
        )}
        {option('Uživatelé bytu z EL', people, users, !withEL)}
        {option('Služby z EL', services, items, !withEL)}
        {option('Odkazy na přílohy původní smlouvy', documents, attach, !linked)}
      </div>
      <p>
        {linked
          ? 'Vznikne navazující smlouva se stejnou jednotkou a nájemníkem.'
          : 'Vznikne samostatná smlouva bez vazby na předchozí.'}{' '}
        Číslo, podpis, stav a konec zkontrolujte v novém formuláři. Úhrady ani schválení se nepřenášejí.
      </p>
      {error && <p role="alert">{error}</p>}
      <div className="common-actions">
        <button
          type="button"
          className="common-actions__btn"
          title="Připravit smlouvu"
          aria-label="Připravit smlouvu"
          disabled={sheet === undefined || busy}
          onClick={prepare}
        >
          {getIcon('check')}
          <span className="common-actions__label">Připravit smlouvu</span>
        </button>
      </div>
    </section>
  )
}

export function ContractChain({ id }: { id: string }) {
  const [rows, set] = useState<
    {
      id: string
      cislo_smlouvy: string
      datum_zacatek: string
      datum_konec: string
      previous_contract_id: string | null
    }[]
  >([])
  useEffect(() => {
    let live = true
    async function load() {
      const columns = 'id,cislo_smlouvy,datum_zacatek,datum_konec,previous_contract_id'
      const { data: current } = await supabase.from('contracts').select(columns).eq('id', id).maybeSingle()
      if (!current || !live) return
      const { data } = await supabase
        .from('contracts')
        .select(columns)
        .or(
          'previous_contract_id.eq.' +
            id +
            (current.previous_contract_id ? ',id.eq.' + current.previous_contract_id : ''),
        )
        .order('datum_zacatek')
      if (live) set(data || [])
    }
    void load()
    return () => {
      live = false
    }
  }, [id])
  if (!rows.length) return null
  return (
    <section>
      <ListView settingsKey="ContinueContract.lines"
        filterValue=""
        onFilterChange={() => {}}
        toolbarLeftSlot={<b>Navazující smlouvy</b>}
        columns={['Vazba', 'Smlouva', 'Platí od', 'Platí do'].map((key) => ({
          key,
          label: key,
          width: key === 'Smlouva' ? 235 : 155,
        }))}
        rows={rows.map((r) => ({
          id: r.id,
          data: {
            Vazba: r.previous_contract_id === id ? 'Následující' : 'Předchozí',
            Smlouva: <a href={'/060-smlouva?t=contracts-list&id=' + r.id + '&vm=read'}>{r.cislo_smlouvy}</a>,
            'Platí od': r.datum_zacatek?.split('-').reverse().join('.'),
            'Platí do': r.datum_konec?.split('-').reverse().join('.') || 'bez konce',
          },
        }))}
        tableWrapperMaxHeight="24vh"
      />
    </section>
  )
}
