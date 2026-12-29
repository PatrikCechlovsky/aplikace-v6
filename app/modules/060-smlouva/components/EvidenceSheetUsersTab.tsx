// FILE: app/modules/060-smlouva/components/EvidenceSheetUsersTab.tsx
// PURPOSE: Záložka osob evidenčního listu (spolubydlící)
// NOTES: Výběr z tenant_users, nájemník je vždy započítán

'use client'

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
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--color-border)' }}>
                  <th style={{ padding: '8px', textAlign: 'left', fontWeight: 600 }}>Vybrat</th>
                  <th style={{ padding: '8px', textAlign: 'left', fontWeight: 600 }}>Jméno</th>
                  <th style={{ padding: '8px', textAlign: 'left', fontWeight: 600 }}>Příjmení</th>
                  <th style={{ padding: '8px', textAlign: 'left', fontWeight: 600 }}>Název firmy</th>
                  <th style={{ padding: '8px', textAlign: 'left', fontWeight: 600 }}>Datum narození</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  style={{
                    borderBottom: '1px solid var(--color-border-soft)',
                    background: 'var(--color-bg-subtle)',
                  }}
                >
                  <td style={{ padding: '8px' }}>
                    <input type="checkbox" checked disabled />
                  </td>
                  <td style={{ padding: '8px' }}>{tenantFirstName}</td>
                  <td style={{ padding: '8px' }}>{tenantLastName}</td>
                  <td style={{ padding: '8px' }}>{tenantCompanyName}</td>
                  <td style={{ padding: '8px' }}>{tenantBirthLabel}</td>
                </tr>
                {users.map((user) => (
                  <tr key={user.id} style={{ borderBottom: '1px solid var(--color-border-soft)' }}>
                    <td style={{ padding: '8px' }}>
                      <input
                        type="checkbox"
                        aria-label={user.first_name + ' ' + user.last_name}
                        checked={ids.includes(user.id)}
                        onChange={() => toggleUser(user.id)}
                        disabled={readOnly || incomplete}
                      />
                    </td>
                    <td style={{ padding: '8px' }}>{user.first_name}</td>
                    <td style={{ padding: '8px' }}>{user.last_name}</td>
                    <td style={{ padding: '8px' }}>—</td>
                    <td style={{ padding: '8px' }}>
                      {user.birth_date ? new Date(user.birth_date).toLocaleDateString('cs-CZ') : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}
