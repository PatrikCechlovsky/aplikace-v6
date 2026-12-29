// FILE: app/modules/060-smlouva/components/EvidenceSheetUsersTab.tsx
// PURPOSE: Záložka osob evidenčního listu (spolubydlící)
// NOTES: Výběr z tenant_users, nájemník je vždy započítán

'use client'

import ListView from '@/app/UI/ListView'
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { listTenantUsers, type TenantUser } from '@/app/lib/services/tenantUsers'
import { listEvidenceSheetUsers } from '@/app/lib/services/contractEvidenceSheets'
import { useToast } from '@/app/UI/Toast'
import { supabase } from '@/app/lib/supabaseClient'
import createLogger from '@/app/lib/logger'

const logger = createLogger('EvidenceSheetUsersTab')

type Selection = { sheet: string; ids: string[]; previous: string[] }
export function usePeople(sheetId: string) {
  const [version, bump] = useState(0)
  const [change, setChange] = useState<Selection | null>(null)
  const pending = change?.sheet === sheetId ? change : null
  useEffect(() => setChange(null), [sheetId])
  async function save(status: string) {
    if (!pending) return
    const { error } = await supabase.rpc('sheet_people', {
      target: sheetId,
      selected: pending.ids,
      previous_ids: pending.previous,
      expected_status: status,
    })
    if (error) throw Error(error.message)
    setChange(null)
    bump((v) => v + 1)
  }
  return { pending, setChange, save, version }
}

type Props = {
  sheetId: string
  tenantId: string | null
  tenantLabel?: string | null
  tenantSubjectType?: string | null
  tenantBirthDate?: string | null
  people: ReturnType<typeof usePeople>
  expected?: number
  readOnly?: boolean
  onCountChange?: (count: number) => void
}

type SelectableUser = TenantUser & { selected: boolean }

const COMPANY_SUBJECT_TYPES = new Set(['firma', 'spolek', 'statni'])
const PERSON_SUBJECT_TYPES = new Set(['osoba', 'osvc'])

function splitPersonLabel(label: string | null): { firstName: string; lastName: string } {
  const safe = (label || '').trim()
  if (!safe) return { firstName: '—', lastName: '—' }
  const parts = safe.split(/\s+/)
  if (parts.length === 1) return { firstName: parts[0], lastName: '—' }
  return { firstName: parts[0], lastName: parts.slice(1).join(' ') || '—' }
}

export default function EvidenceSheetUsersTab({
  sheetId,
  tenantId,
  tenantLabel = null,
  tenantSubjectType = null,
  tenantBirthDate = null,
  people,
  expected,
  readOnly = false,
  onCountChange,
}: Props) {
  const toast = useToast()
  const [filter, setFilter] = useState('')
  const [loading, setLoading] = useState(true)
  const [users, setUsers] = useState<SelectableUser[]>([])
  const [incomplete, setIncomplete] = useState(false)
  const [initialSelected, setInitialSelected] = useState<string[]>([])

  const tenantIsCompany = useMemo(
    () => COMPANY_SUBJECT_TYPES.has(String(tenantSubjectType || '')),
    [tenantSubjectType],
  )
  const tenantIsPerson = useMemo(
    () => PERSON_SUBJECT_TYPES.has(String(tenantSubjectType || '')),
    [tenantSubjectType],
  )
  const tenantPersonName = useMemo(() => splitPersonLabel(tenantLabel), [tenantLabel])
  const tenantFirstName = tenantIsCompany ? '—' : tenantPersonName.firstName
  const tenantLastName = tenantIsCompany ? '—' : tenantPersonName.lastName
  const tenantCompanyName = tenantIsCompany ? tenantLabel || '—' : '—'
  const tenantBirthLabel =
    tenantIsPerson && tenantBirthDate ? new Date(tenantBirthDate).toLocaleDateString('cs-CZ') : '—'

  const loadUsers = useCallback(async () => {
    if (!tenantId) {
      setUsers([])
      setLoading(false)

      onCountChange?.(0)
      return
    }

    try {
      setLoading(true)
      const [tenantUsers, selectedRows] = await Promise.all([
        listTenantUsers(tenantId, false),
        listEvidenceSheetUsers(sheetId),
      ])

      const selectedIds = selectedRows.map((r) => r.tenant_user_id).filter((id): id is string => !!id)

      setIncomplete(
        selectedRows.length !== selectedIds.length ||
          selectedIds.some((id) => !tenantUsers.some((u) => u.id === id)),
      )
      setInitialSelected(selectedIds)

      const mapped = tenantUsers.map((u) => ({
        ...u,
        selected: selectedIds.includes(u.id),
      }))

      setUsers(mapped)
      // Vyvolej callback s aktualizovaným počtem
      const count = (tenantId ? 1 : 0) + selectedIds.length
      onCountChange?.(count)
    } catch (err: any) {
      logger.error('loadUsers failed', err)
      toast.showError(err?.message ?? 'Nepodařilo se načíst osoby evidenčního listu')
    } finally {
      setLoading(false)
    }
  }, [sheetId, tenantId, toast, onCountChange])

  useEffect(() => {
    void loadUsers()
  }, [loadUsers, people.version])

  const ids = people.pending?.ids ?? initialSelected
  const count = 1 + ids.length
  function toggleUser(id: string) {
    if (readOnly || incomplete) return
    const next = ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]
    const previous = people.pending?.previous ?? initialSelected
    people.setChange(
      next.length === previous.length && next.every((x) => previous.includes(x))
        ? null
        : { sheet: sheetId, ids: next, previous },
    )
  }

  if (!tenantId) {
    return (
      <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--color-text-muted)' }}>
        Nejprve vyber nájemníka ve smlouvě.
      </div>
    )
  }

  return (
    <div className="detail-form">
      <section className="detail-form__section">
        <div
          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}
        >
          <h3 className="detail-form__section-title">
            Osoby
            <span
              style={{ marginLeft: 12, fontWeight: 400, fontSize: 13, color: 'var(--color-text-subtle)' }}
            >
              Počet celkem: {count} osob
            </span>
          </h3>
        </div>
        {incomplete && (
          <p role="alert">Některá osoba už není v seznamu nájemníka. Ověřte přiřazení před úpravou.</p>
        )}
        {expected != null && count !== expected && (
          <p role="status">
            Na EL je {expected} osob včetně nájemníka.{' '}
            {count < expected ? 'Doplňte zbývající osoby.' : 'Pro změnu počtu vytvořte kopii EL.'}
          </p>
        )}

        {loading && <div className="detail-form__hint">Načítám osoby…</div>}

        {!loading && users.length === 0 && <div className="detail-form__hint">Zatím žádní spolubydlící.</div>}

        {!loading && (
          <ListView
            settingsKey="060.EvidenceSheet.people"
            filterValue={filter}
            onFilterChange={setFilter}
            filterPlaceholder="Hledat osobu"
            tableWrapperMaxHeight={360}
            columns={[
              { key: 'selected', label: 'Vybrat', width: 80 },
              { key: 'first', label: 'Jméno', width: 130 },
              { key: 'last', label: 'Příjmení', width: 155 },
              { key: 'company', label: 'Název firmy', width: 150 },
              { key: 'birth', label: 'Datum narození', width: 155 },
            ]}
            rows={[
              {
                id: 'tenant',
                data: {
                  selected: <input type="checkbox" aria-label="Hlavní nájemník" checked disabled />,
                  first: tenantFirstName,
                  last: tenantLastName,
                  company: tenantCompanyName,
                  birth: tenantBirthLabel,
                },
              },
              ...users
                .filter((u) =>
                  (u.first_name + ' ' + u.last_name)
                    .toLocaleLowerCase('cs')
                    .includes(filter.trim().toLocaleLowerCase('cs')),
                )
                .map((user) => ({
                  id: user.id,
                  data: {
                    selected: (
                      <input
                        type="checkbox"
                        aria-label={user.first_name + ' ' + user.last_name}
                        checked={ids.includes(user.id)}
                        onChange={() => toggleUser(user.id)}
                        disabled={readOnly || incomplete}
                      />
                    ),
                    first: user.first_name,
                    last: user.last_name,
                    company: '—',
                    birth: user.birth_date ? new Date(user.birth_date).toLocaleDateString('cs-CZ') : '—',
                  },
                })),
            ]}
          />
        )}
      </section>
    </div>
  )
}
