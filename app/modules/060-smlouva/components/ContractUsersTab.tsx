// FILE: app/modules/060-smlouva/components/ContractUsersTab.tsx
// PURPOSE: Záložka uživatelů ve smlouvě – výběr z uživatelů nájemníka
// NOTES: Umožňuje vyloučit uživatele ze smlouvy, nájemník je vždy zahrnut

'use client'

import { getIcon } from '@/app/UI/icons'
import ListView from '@/app/UI/ListView'
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { listTenantUsers, type TenantUser } from '@/app/lib/services/tenantUsers'
import { listContractUsers, setContractUsers } from '@/app/lib/services/contractUsers'
import { useToast } from '@/app/UI/Toast'
import createLogger from '@/app/lib/logger'

const logger = createLogger('ContractUsersTab')

type Props = {
  contractId: string | null
  tenantId: string | null
  tenantLabel?: string | null
  readOnly?: boolean
  onSelectionCountChange?: (count: number) => void
}

type SelectableUser = TenantUser & { selected: boolean }

export default function ContractUsersTab({
  contractId,
  tenantId,
  tenantLabel = null,
  readOnly = false,
  onSelectionCountChange,
}: Props) {
  const toast = useToast()
  const [filter, setFilter] = useState('')
  const [loading, setLoading] = useState(true)
  const [users, setUsers] = useState<SelectableUser[]>([])
  const [dirty, setDirty] = useState(false)
  const [initialSelected, setInitialSelected] = useState<string[]>([])

  const canLoad = !!contractId && contractId !== 'new' && !!tenantId

  const selectedCount = useMemo(() => {
    const selected = users.filter((u) => u.selected).length
    return (tenantId ? 1 : 0) + selected
  }, [users, tenantId])

  useEffect(() => {
    onSelectionCountChange?.(selectedCount)
  }, [selectedCount, onSelectionCountChange])

  const loadUsers = useCallback(async () => {
    if (!canLoad) {
      setUsers([])
      setLoading(false)
      setDirty(false)
      return
    }

    try {
      setLoading(true)
      const [tenantUsers, contractUsers] = await Promise.all([
        listTenantUsers(tenantId as string, false),
        listContractUsers(contractId as string, false),
      ])

      const selectedIds = contractUsers.map((r) => r.tenant_user_id)
      setInitialSelected(selectedIds)

      const mapped = tenantUsers.map((u) => ({
        ...u,
        selected: selectedIds.includes(u.id),
      }))

      setUsers(mapped)
      setDirty(false)
    } catch (err: any) {
      logger.error('loadUsers failed', err)
      toast.showError(err?.message ?? 'Nepodařilo se načíst uživatele nájemníka')
    } finally {
      setLoading(false)
    }
  }, [canLoad, contractId, tenantId, toast])

  useEffect(() => {
    void loadUsers()
  }, [loadUsers])

  const toggleUser = useCallback(
    (id: string) => {
      if (readOnly) return
      setUsers((prev) => {
        const next = prev.map((u) => (u.id === id ? { ...u, selected: !u.selected } : u))
        const selectedIds = next.filter((u) => u.selected).map((u) => u.id)
        setDirty(JSON.stringify(selectedIds) !== JSON.stringify(initialSelected))
        return next
      })
    },
    [initialSelected, readOnly],
  )

  const selectAll = useCallback(() => {
    if (readOnly) return
    setUsers((prev) => {
      const next = prev.map((u) => ({ ...u, selected: true }))
      const selectedIds = next.map((u) => u.id)
      setDirty(JSON.stringify(selectedIds) !== JSON.stringify(initialSelected))
      return next
    })
  }, [initialSelected, readOnly])

  const clearAll = useCallback(() => {
    if (readOnly) return
    setUsers((prev) => {
      const next = prev.map((u) => ({ ...u, selected: false }))
      const selectedIds: string[] = []
      setDirty(JSON.stringify(selectedIds) !== JSON.stringify(initialSelected))
      return next
    })
  }, [initialSelected, readOnly])

  const handleSave = useCallback(async () => {
    if (!contractId || contractId === 'new') return
    try {
      const selectedIds = users.filter((u) => u.selected).map((u) => u.id)
      await setContractUsers(contractId, selectedIds)
      setInitialSelected(selectedIds)
      setDirty(false)
      toast.showSuccess('Uživatelé smlouvy uloženi')
    } catch (err: any) {
      logger.error('save contract users failed', err)
      toast.showError(err?.message ?? 'Nepodařilo se uložit uživatele smlouvy')
    }
  }, [contractId, users, toast])

  if (!tenantId) {
    return (
      <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--color-text-muted)' }}>
        Nejprve vyber nájemníka.
      </div>
    )
  }

  if (!canLoad) {
    return (
      <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--color-text-muted)' }}>
        Uživatelé smlouvy budou dostupní po uložení smlouvy.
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
            Seznam uživatelů
            <span
              style={{ marginLeft: 12, fontWeight: 400, fontSize: 13, color: 'var(--color-text-subtle)' }}
            >
              Počet celkem: {selectedCount} uživatelů
            </span>
          </h3>
        </div>

        <div className="detail-form__hint" style={{ marginBottom: 12 }}>
          Hlavní nájemník ({tenantLabel || '—'}) je vždy zahrnut.
        </div>

        {loading && <div className="detail-form__hint">Načítám uživatele…</div>}

        {!loading && users.length === 0 && (
          <div className="detail-form__hint">Zatím žádní uživatelé nájemníka.</div>
        )}

        {!loading && users.length > 0 && (
          <ListView
            settingsKey="060.Contract.people"
            filterValue={filter}
            onFilterChange={setFilter}
            filterPlaceholder="Hledat osobu"
            tableWrapperMaxHeight={360}
            columns={[
              { key: 'selected', label: 'Vybrat', width: 80 },
              { key: 'first', label: 'Jméno', width: 130 },
              { key: 'last', label: 'Příjmení', width: 155 },

              { key: 'birth', label: 'Datum narození', width: 155 },
            ]}
            toolbarRightSlot={
              !readOnly && (
                <div className="common-actions">
                  <button
                    type="button"
                    className="common-actions__btn"
                    title="Vybrat všechny osoby"
                    aria-label="Vybrat všechny osoby"
                    onClick={selectAll}
                  >
                    {getIcon('check')}
                  </button>
                  <button
                    type="button"
                    className="common-actions__btn"
                    title="Vyčistit výběr"
                    aria-label="Vyčistit výběr"
                    onClick={clearAll}
                  >
                    {getIcon('minus')}
                  </button>
                  <button
                    type="button"
                    className="common-actions__btn"
                    title="Uložit výběr"
                    aria-label="Uložit výběr"
                    onClick={handleSave}
                    disabled={!dirty}
                  >
                    {getIcon('save')}
                  </button>
                </div>
              )
            }
            rows={[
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
                        checked={user.selected}
                        onChange={() => toggleUser(user.id)}
                        disabled={readOnly}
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
