'use client'
import React, { useEffect, useState } from 'react'
import { listContracts, getContractDetail, type ContractsListRow } from '@/app/lib/services/contracts'
import { mapContractDetailToUi } from '@/app/lib/contractRelation'
import ContractDetailFrame, { type UiContract } from '@/app/modules/060-smlouva/forms/ContractDetailFrame'
import ListView from './ListView'

type Props = { unitId?: string; propertyId?: string; active: boolean; onCount: (n: number) => void }
const date = (v?: string | null) => (v ? v.split('-').reverse().join('.') : '—')
export default function RelationContracts({ unitId, propertyId, active, onCount }: Props) {
  const [rows, set] = useState<ContractsListRow[]>([])
  const [history, show] = useState(false)
  const [query, search] = useState('')
  const [id, select] = useState('')
  const [detail, view] = useState<UiContract>()
  const [error, warn] = useState('')
  useEffect(() => {
    let live = true
    set([])
    warn('')
    select('')
    if (unitId || propertyId)
      void listContracts({ unitId, propertyId, includeArchived: true })
        .then((data) => {
          if (live) set(data)
        })
        .catch(() => {
          if (live) warn('Smlouvy se nepodařilo načíst.')
        })
    return () => {
      live = false
    }
  }, [unitId, propertyId])
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Prague' })
  const available = rows.filter(
    (c) =>
      history ||
      (!c.is_archived &&
        (!c.datum_konec || c.datum_konec >= today) &&
        (!c.datum_zacatek || c.datum_zacatek <= today)),
  )
  useEffect(() => onCount(available.length), [available.length, onCount])
  const list = available
    .map((c) => ({
      id: c.id,
      data: {
        Smlouva: c.cislo_smlouvy,
        Jednotka: c.unit_name,
        Nájemník: c.tenant_name,
        Od: date(c.datum_zacatek),
        Do: date(c.datum_konec),
        Stav: c.is_archived ? 'Archivní' : c.stav,
      },
    }))
    .filter((r) => Object.values(r.data).join(' ').toLowerCase().includes(query.toLowerCase()))
  const current = list.find((x) => x.id === id)?.id || list[0]?.id
  useEffect(() => {
    let live = true
    view(undefined)
    if (active && current) {
      warn('')
      void getContractDetail(current)
        .then((result) => {
          if (live) view(mapContractDetailToUi(result.contract))
        })
        .catch(() => {
          if (live) warn('Detail smlouvy se nepodařilo načíst.')
        })
    }
    return () => {
      live = false
    }
  }, [active, current])
  if (!active) return null
  return (
    <div className="relation-pane">
      <div className="relation-pane__list">
        <ListView
          settingsKey="relations.contracts"
          columns={['Smlouva', ...(unitId ? [] : ['Jednotka']), 'Nájemník', 'Od', 'Do', 'Stav'].map(
            (key) => ({ key, label: key, width: key === 'Smlouva' ? 215 : key === 'Nájemník' ? 180 : 115 }),
          )}
          filterValue={query}
          onFilterChange={search}
          rows={list}
          selectedId={current}
          onRowClick={(r) => select(String(r.id))}
          showArchived={history}
          showArchivedLabel="Zobrazit historii"
          onShowArchivedChange={show}
          emptyText="Žádné smlouvy ve výběru."
          tableWrapperMaxHeight="calc(var(--table-row-h,40px)*5 + 44px)"
        />
      </div>
      <div className="relation-pane__detail">
        {error ? (
          <p role="alert">{error}</p>
        ) : current && detail?.id === current ? (
          <ContractDetailFrame key={current} contract={detail} viewMode="read" embedded />
        ) : current ? (
          'Načítám…'
        ) : null}
      </div>
    </div>
  )
}
