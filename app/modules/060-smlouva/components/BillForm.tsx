'use client'
import React, { useEffect, useState } from 'react'
import DetailTabs from '@/app/UI/DetailTabs'
import AttachmentsManagerFrame, {
  type AttachmentsManagerApi,
  type AttachmentsManagerUiState,
} from '@/app/UI/attachments/AttachmentsManagerFrame'
import ListView from '@/app/UI/ListView'
import { supabase } from '@/app/lib/supabaseClient'
import { listEvidenceSheetServices } from '@/app/lib/services/contractEvidenceSheets'
import { getIcon } from '@/app/UI/icons'

const tabs = ['Základní údaje', 'Rozpis služeb', 'Úhrady', 'Přílohy', 'Vazby', 'Systém']
const money = (n: number) => n.toLocaleString('cs-CZ', { style: 'currency', currency: 'CZK' })
const date = (v: string) => v?.split('-').reverse().join('.') || '—'
type Props = {
  bill: {
    paymentStatus?:string
    bonus?: import('@/app/lib/bonus').Bonus

    id: string
    cancelled?: string
    change_reason?: string
    sheet?: string
    period: string
    due: string | null
    rent: number
    services: number
    paid: number
    confirmed: boolean
    reason: string | null
    valid: boolean
    delivery?: string | null
  }
  startAttachments?: boolean
  startReceipts?: boolean
  actions?: React.ReactNode
  receipts?: React.ReactNode
  system?: React.ReactNode
  qr?: React.ReactNode
  links: Record<string, string>
  approved: string
  readOnly: boolean
  onAction: (op: string) => void
}
function Fields({ items }: { items: Record<string, string> }) {
  return (
    <div className="detail-form__grid detail-form__grid--narrow">
      {Object.entries(items).map(([label, value]) => (
        <label key={label} className="detail-form__field">
          {label}
          <input className="detail-form__input detail-form__input--readonly" readOnly value={value} />
        </label>
      ))}
    </div>
  )
}
function BillAttachments({ id, readOnly }: { id: string; readOnly: boolean }) {
  const ref = React.useRef<AttachmentsManagerApi | null>(null)
  const [state, set] = useState<AttachmentsManagerUiState>()
  const button = (key: keyof AttachmentsManagerApi, icon: Parameters<typeof getIcon>[0], label: string) => (
    <button
      type="button"
      className="common-actions__btn"
      title={label}
      aria-label={label}
      onClick={() => void ref.current?.[key]()}
    >
      {getIcon(icon)}
      <span className="common-actions__label">{label}</span>
    </button>
  )
  return (
    <>
      <div className="common-actions">
        {state?.mode === 'list' ? (
          <>
            {state.hasSelection && button('view', 'eye', 'Zobrazit přílohu')}
            {!readOnly && button('add', 'paperclip', 'Přidat přílohu')}
            {state.hasSelection && !readOnly && button('edit', 'edit', 'Upravit přílohu')}
          </>
        ) : (
          <>
            {state?.isDirty && button('save', 'save', 'Uložit přílohu')}
            {button('close', 'close', 'Zavřít přílohu')}
          </>
        )}
      </div>
      <AttachmentsManagerFrame
        entityType="rent_bill"
        entityId={id}
        canManage={!readOnly}
        onRegisterManagerApi={(api) => {
          ref.current = api
        }}
        onManagerStateChange={set}
      />
    </>
  )
}
export default function BillForm({
  bill: b,
  links,
  approved,
  readOnly,
  onAction,
  startAttachments,
  startReceipts,
  actions,
  receipts,
  system,
  qr,
}: Props) {
  const [tab, go] = useState(tabs[startAttachments ? 3 : startReceipts ? 2 : 0])
  const [actor, setActor] = useState('Nezjištěno')
  const [records, set] = useState<Record<string, string>[]>([])
  const [error, warn] = useState('')
  const [loading, wait] = useState(false)
  const customReceipts = !!receipts
  useEffect(() => {
    let live = true
    async function load() {
      warn('')
      set([])
      wait(true)
      try {
        if (tab === tabs[1] && b.sheet) {
          const services = await listEvidenceSheetServices(b.sheet)
          if (live)
            set(
              services
                .filter((x) => !x.is_archived)
                .map((x) => ({
                  Služba: x.service_name,
                  Množství: String(x.quantity),
                  Sazba: money(x.unit_price),
                  Celkem: money(x.total_amount),
                })),
            )
        } else if (b.cancelled) {
          return
        } else if ((tab === tabs[2] && !customReceipts) || (tab === tabs[0] && b.confirmed)) {
          const { data, error } = await supabase.rpc('bill_info', { p_bill: b.id })
          if (!live) return
          if (error) throw error
          if (!data) {
            setActor('Bez přístupu k úhradám')
            if(tab===tabs[2]) warn('Přístup k plánu nezahrnuje historii úhrad.')
            return
          }
          setActor(data.actor || 'Nezjištěno')
          if (tab === tabs[2])
            set(
              data.history.map((x: { date: string; amount: number; method: string; note: string }) => ({
                Datum: date(x.date),
                Částka: money(x.amount),
                Způsob:
                  (
                    { bank: 'Převod', cash: 'Hotovost', card: 'Karta', other: 'Jiné' } as Record<
                      string,
                      string
                    >
                  )[x.method] || 'Neuvedeno',
                Poznámka:
                  x.note === 'HB128 · Excel plateb 2026 · způsob neuveden'
                    ? 'Import z Excelu 2026'
                    : x.note || '—',
              })),
            )
        }
      } catch {
        if (live) warn('Další údaje se nepodařilo načíst. Ověřte přístup a migraci 127.')
      } finally {
        if (live) wait(false)
      }
    }
    void load()
    return () => {
      live = false
    }
  }, [tab, customReceipts, b.id, b.sheet, b.confirmed, b.cancelled])
  const balance = b.rent + b.services - (b.bonus?.earned || 0) - b.paid
  const fields = {
    ...links,
    'Stav úhrady':
      b.cancelled || !b.confirmed || !b.valid
        ? '—'
        : Math.round(balance*100) < 0
          ? 'Přeplatek'
          : Math.round(balance*100) === 0
            ? b.paymentStatus || 'Uhrazeno'
            : b.paid
              ? 'Částečně'
              : 'Neuhrazeno',
    Období: b.period.slice(5, 7) + '/' + b.period.slice(0, 4),
    Splatnost: date(b.due || ''),
    Nájemné: money(b.rent),
    ...(b.bonus
      ? {
          'Možný bonus': money(b.bonus.amount),
          'Termín bonusu': date(b.bonus.deadline),
          'Přiznaný bonus': money(b.bonus.earned),
          Podmínky: b.bonus.blocked
            ? 'Pozastaveno'
            : b.bonus.earned
              ? 'Splněno'
              : b.bonus.available
                ? 'Čeká na splnění'
                : 'Nesplněno',
        }
      : {}),
    Služby: money(b.services),
    Celkem: money(b.rent + b.services - (b.bonus?.earned || 0)),
    Uhrazeno: money(b.paid),
    [balance < 0 ? 'Přeplatek' : 'Zbývá']: money(b.cancelled ? 0 : Math.abs(balance)),
    ...(b.cancelled
      ? {
          'Zrušeno dne': new Date(b.cancelled).toLocaleString('cs-CZ', { timeZone: 'Europe/Prague' }),
          'Důvod zrušení': b.change_reason || '—',
        }
      : {}),
    'Stav předpisu': b.cancelled
      ? 'Zrušeno'
      : !b.valid
        ? 'Zkontrolovat EL'
        : b.confirmed
          ? 'Schváleno'
          : 'Návrh',
    'Schváleno dne': approved,
    Schválil: b.confirmed ? actor : '—',
    Důvod: b.reason || '—',
  }
  return (
    <section className="detail-form" aria-label="Formulář předpisu">
      {actions}
      <DetailTabs items={tabs.map((id) => ({ id, label: id }))} activeId={tab} onChange={go} />
      {error && <p role="alert">{error}</p>}
      {tab === tabs[0] && (
        <>
          {!actions && !readOnly && b.valid && !b.paid && !b.delivery && (
            <div className="common-actions">
              {[
                ...(b.confirmed
                  ? [['reopen', 'undo', 'Odschválit']]
                  : [
                      ['edit', 'edit', 'Upravit návrh'],
                      ['approve', 'check', 'Schválit'],
                    ]),
                ['cancel', 'close', 'Zrušit předpis'],
              ].map(([op, icon, title]) => (
                <button
                  type="button"
                  className="common-actions__btn"
                  key={op}
                  title={title}
                  aria-label={title}
                  onClick={() => onAction(op)}
                >
                  {getIcon(icon as Parameters<typeof getIcon>[0])}
                  <span className="common-actions__label">{title}</span>
                </button>
              ))}
            </div>
          )}
          <div className="detail-form__section">
            <Fields items={fields} />
            {qr}
          </div>
        </>
      )}
      {tab === tabs[2] && receipts}
      {(tab === tabs[1] || (tab === tabs[2] && !customReceipts)) &&
        (loading
          ? 'Načítám…'
          : !error && (
              <ListView settingsKey="BillForm.lines"
                filterValue=""
                onFilterChange={() => {}}
                toolbarLeftSlot={<b>{tab === tabs[1] ? 'Rozpis podle EL' : 'Přijaté úhrady'}</b>}
                columns={Object.keys(records[0] || { Položka: '' }).map((key) => ({
                  key,
                  label: key,
                  width: 180,
                }))}
                rows={records.map((data, id) => ({ id, data }))}
                emptyText="Žádné položky."
              />
            ))}
      {tab === tabs[3] && <BillAttachments id={b.id} readOnly={readOnly} />}
      {tab === tabs[4] && <Fields items={links} />}
      {tab === tabs[5] && system}
      {tab === tabs[5] && (
        <Fields
          items={{
            'ID předpisu': b.id,
            'ID EL': b.sheet || '—',
            Rozesílka: b.delivery || '—',
            'Schváleno dne': approved,
          }}
        />
      )}
    </section>
  )
}
