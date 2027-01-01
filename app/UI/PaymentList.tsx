'use client'
import React, { useEffect, useState } from 'react'
import ListView, { type ListViewProps } from '@/app/UI/ListView'
import ColumnsDrawer from '@/app/UI/ListViewColumnsDrawer'
import { applyColumnPrefs, loadViewPrefs, saveViewPrefs, type ViewPrefs } from '@/app/lib/services/viewPrefs'
import { supabase } from '@/app/lib/supabaseClient'

type Bill = { id?:string; bonus?: { earned: number }; rent: number; services: number; paid: number }
type Props<T> = ListViewProps<T> & {
  scope: string
  amounts: Bill[]
  checked?: Bill[]
  sums: Record<string, 'rent' | 'services' | 'paid' | 'balance' | 'total'>
}
type Settings = ViewPrefs & { mode?: string; totals?: string[] }
const money = new Intl.NumberFormat('cs-CZ', { style: 'currency', currency: 'CZK' })
export default function PaymentList<T>({
  scope,
  amounts,
  checked,
  sums,
  columns,
  toolbarRightSlot,
  onVisibleRows,
  ...props
}: Props<T>) {
  const [key, setKey] = useState('')
  const [prefs, set] = useState<Settings>({})
  const [drawer, open] = useState(false)
  const [panel, show] = useState(false)
  useEffect(() => {
    let live = true
    setKey('')
    set({})
    async function load() {
      const session = await supabase.auth.getSession()
      const user = session.data.session?.user.id
      if (!user || !live) return
      const id =
        scope + '.' + (window.matchMedia('(max-width: 700px)').matches ? 'mobile' : 'desktop') + '.' + user
      const data = await loadViewPrefs(id, {})
      if (live) {
        setKey(id)
        set(data || {})
      }
    }
    void load().catch(() => {})
    return () => {
      live = false
    }
  }, [scope])
  function save(value: Settings) {
    set(value)
    if (key) void saveViewPrefs(key, value).catch(() => {})
  }
  const [shown,limit]=useState<string[]|null>(null)
  const included=(b:Bill,i:number)=>!shown||shown.includes(String(b.id??props.rows[i]?.id))
  const checkedVisible=checked?.filter(included)
  const mode = prefs.mode || 'auto'
  const selection = !!checkedVisible?.length && (mode === 'auto' || mode === 'checked')
  const group = selection ? checkedVisible! : amounts.filter(included)
  const visible = mode !== 'off' && (mode !== 'checked' || selection)
  const keys = prefs.totals || Object.keys(sums).filter((k) => !['rent', 'services'].includes(sums[k]))
  const sumsFor = group.reduce<Bill & { total: number; balance: number }>(
    (a, b) => {
      a.rent += b.rent
      a.services += b.services
      a.paid += b.paid
      a.total += b.rent + b.services - (b.bonus?.earned || 0)
      a.balance += b.rent + b.services - (b.bonus?.earned || 0) - b.paid
      return a
    },
    { rent: 0, services: 0, paid: 0, total: 0, balance: 0 },
  )
  const base = columns.filter((c) => c.key !== 'select')
  const fixed = base[0].key
  const options = applyColumnPrefs(base, prefs)
  const visibleColumns = [...columns.filter((c) => c.key === 'select'), ...options]
  return (
    <>
      <ListView
        {...props}
        filterScope={scope}
        onVisibleRows={React.useCallback((ids:string[]|null)=>{limit(ids);onVisibleRows?.(ids)},[onVisibleRows])}
        columns={visibleColumns.map((c) => {
          const metric = sums[c.key]
          if (!visible || !metric || !keys.includes(c.key)) return c
          const amount = money.format(sumsFor[metric])
          return {
            ...c,
            headerContent: (
              <>
                <span style={{ display: 'block', fontSize: 13 }} title={amount}>
                  {amount}
                </span>
                {c.label}
              </>
            ),
          }
        })}
        onColumnSettings={() => open(true)}
        onColumnResize={(k, width) => save({ ...prefs, colWidths: { ...prefs.colWidths, [k]: width } })}
        toolbarRightSlot={
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              className="common-actions__btn"
              aria-expanded={panel}
              title="Nastavit součty"
              aria-label="Nastavit součty"
              onClick={() => show(!panel)}
            >
              Σ
            </button>
            {visible && (
              <small>
                {selection
                  ? 'Vybráno'
                  : checked || scope === '080.receipts'
                    ? 'Ve výběru'
                    : 'Platné schválené'}{' '}
                {group.length}
              </small>
            )}
            {toolbarRightSlot}
            {panel && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, flexBasis: '100%' }}>
                <select
                  aria-label="Součty"
                  value={mode}
                  onChange={(e) => save({ ...prefs, mode: e.target.value })}
                >
                  <option value="off">Vypnuto</option>
                  <option value="all">Filtrované</option>
                  {checked && <option value="checked">Pouze označené</option>}
                  {checked && <option value="auto">Automaticky</option>}
                  {!checked && mode === 'auto' && (
                    <option value="auto">
                      {scope === '080.receipts' ? 'Ve výběru' : 'Platné schválené'}
                    </option>
                  )}
                </select>
                {options
                  .filter((c) => sums[c.key])
                  .map((c) => (
                    <label key={c.key}>
                      <input
                        type="checkbox"
                        checked={keys.includes(c.key)}
                        onChange={(e) =>
                          save({
                            ...prefs,
                            totals: e.target.checked ? [...keys, c.key] : keys.filter((k) => k !== c.key),
                          })
                        }
                      />
                      {c.label}
                    </label>
                  ))}
              </div>
            )}
          </div>
        }
      />
      {drawer && (
        <ColumnsDrawer
          open
          columns={base}
          fixedFirstKey={fixed}
          requiredKeys={[fixed]}
          onClose={() => open(false)}
          value={{ order: prefs.colOrder || [], hidden: prefs.colHidden || [] }}
          onChange={(v) => save({ ...prefs, colOrder: v.order, colHidden: v.hidden })}
          onReset={() => save({})}
        />
      )}
    </>
  )
}
