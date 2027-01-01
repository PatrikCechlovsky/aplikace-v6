import type { Bonus } from './bonus'
import { czAmount as money, czDate, periodLabel, type PaymentReply } from './receiptText'
export type Item = {
  extra?: boolean
  parts?: { label: string; amount: string }[]
  start?: string
  end?: string
  unit?: string
  name: string
  include: boolean
  quantity: string
  price: string
  cost: string
}
export type Monthly = {
  id: string
  period: string
  rent: number
  services: number
  balance: number
  paid: number
  bonus: Bonus | null
  valid: boolean
  due: string
  last: string | null
  contract: string
  lines: { name: string; amount: number; settlement?: string | null }[]
}
export type Source = {
  previous?: { overdue: number; credit: number; applied?: number; incomplete: boolean; count: number }
  mailMode?: 'off' | 'monthly' | 'manual'
  today: string
  year: number
  target: string
  unit: string
  tenant: string
  owner: string
  email: string
  reply: PaymentReply
  bank: { iban: string; vs: string } | null
  rows: Monthly[]
  items: Item[]
}
export const round = (n: number) => Math.round(n * 100) / 100
const television = 'Televize a internet'
export function annualServiceName(name: string) {
  if (/^čerpadlo (užitkové|průmyslové) vody$/i.test(name.trim())) return 'Čerpadlo průmyslové vody'
  if (/^pojištění$/i.test(name.trim())) return 'Pojištění'
  return /^televize(?:\s*,\s*|\s+a\s+)internet$/i.test(name.trim()) ? television : name
}
// Preserve separately recorded costs and choices in older settlements.
function serviceKey(name: string, saved: Item[]) {
  const key = annualServiceName(name)
  if (key !== television) return key
  const previous = saved.filter((i) => annualServiceName(i.name) === television)
  if (
    previous.length > 1 &&
    previous.some(
      (i) => i.include !== previous[0].include || i.cost || i.price || i.quantity || i.start || i.end,
    )
  )
    return name
  return key
}
export function advances(row: Monthly, name: string, saved: Item[] = []) {
  return round(
    row.lines.filter((l) => serviceKey(l.name, saved) === name).reduce((s, l) => s + Number(l.amount), 0),
  )
}
export function hneviceAdvance(name: string) {
  return /^(elektrická energie|elektřina|vodné a stočné|studená voda|voda)$/i.test(name.trim())
}
function savedItem(items: Item[], name: string) {
  const item = items.find((i) => serviceKey(i.name, items) === name)
  return item && item.name !== name ? { ...item, name } : item
}
export function annualPolicy(s: Source) {
  if (s.rows.length && s.rows.every((r) => r.contract?.startsWith('HNE-'))) return 'hne'
  if (s.rows.length && s.rows.every((r) => /^(CSA|ČSA|MAN|MÁN|OST|RAD)-/i.test(r.contract))) return 'svj'
  return 'el'
}
export function serviceItems(s: Source): Item[] {
  const policy = annualPolicy(s)
  const names = Array.from(
    new Set(
      s.rows.flatMap((r) =>
        r.lines
          .filter((l) => policy !== 'hne' || Number(l.amount) !== 0)
          .map((l) => serviceKey(l.name, s.items)),
      ),
    ),
  ).sort()
  const base = names.map((name) => {
    const saved = savedItem(
      s.items.filter((i) => !i.extra),
      name,
    )
    const include =
      policy === 'hne'
        ? hneviceAdvance(name)
        : policy === 'svj'
          ? true
          : (saved?.include ??
            s.rows.some((r) => r.lines.some((l) => l.name === name && l.settlement === 'rocne')))
    return { ...(saved || { quantity: '', price: '', cost: '' }), name, include }
  })
  return policy === 'svj' ? [...base, ...s.items.filter((i) => i.extra)] : base
}
export function validCosts(s: Source, items: Item[]) {
  const base = serviceItems(s).filter((i) => !i.extra)
  if (items.length < base.length || items.length > base.length + 50) return false
  const seen = new Set<string>()
  return items.every((i, k) => {
    if (!i || typeof i.name !== 'string' || typeof i.include !== 'boolean') return false
    const key = annualServiceName(i.name).trim().toLowerCase()
    if (k < base.length) {
      if (i.extra || i.name !== base[k].name || (annualPolicy(s) !== 'el' && i.include !== base[k].include))
        return false
    } else if (
      annualPolicy(s) !== 'svj' ||
      i.extra !== true ||
      !i.include ||
      !key ||
      seen.has(key) ||
      i.name.length > 64 ||
      /[\x00-\x1f]/.test(i.name)
    )
      return false
    seen.add(key)
    if (
      i.parts !== undefined &&
      (!Array.isArray(i.parts) ||
        i.parts.length > 40 ||
        i.parts.some(
          (p) =>
            !p ||
            typeof p.label !== 'string' ||
            p.label.length > 60 ||
            typeof p.amount !== 'string' ||
            !/^(?:[0-9]{1,9}(?:[.][0-9]{1,2})?)?$/.test(p.amount),
        ))
    )
      return false
    if (i.parts?.length && (i.cost || i.quantity || i.price || i.start || i.end)) return false
    return true
  })
}
export function cost(item: Item) {
  if (item.parts?.length)
    return item.parts.some((p) => !p.label.trim() || p.amount === '')
      ? null
      : round(item.parts.reduce((sum, p) => sum + Number(p.amount), 0))
  return item.cost !== ''
    ? Number(item.cost)
    : item.price !== '' && item.quantity !== ''
      ? round(Number(item.price) * Number(item.quantity))
      : null
}
export function annualResult(s: Source, items = serviceItems(s)) {
  const rows = s.rows.filter((r) => r.valid)
  const charges = items
    .filter((i) => i.include)
    .map((i) => {
      const advance = i.extra ? 0 : round(rows.reduce((a, r) => a + advances(r, i.name, s.items), 0))
      const actual = cost(i)
      return { ...i, advance, actual, difference: actual === null ? null : round(advance - actual) }
    })
  const paymentBalance = round(rows.reduce((a, r) => a - r.balance, 0))
  const adjustment = round(charges.reduce((a, c) => a + (c.difference ?? 0), 0))
  const incomplete =
    rows.length !== s.rows.length ||
    !rows.length ||
    charges.some((c) => c.actual === null) ||
    !charges.length ||
    rows.some((r) => round(r.lines.reduce((a, l) => a + Number(l.amount), 0)) !== r.services)
  return { charges, paymentBalance, adjustment, incomplete, total: round(paymentBalance + adjustment) }
}
export function requestAmounts(row: Monthly) {
  const b = row.bonus
  const due = round(Math.max(0, row.balance))
  const reduced = b?.available ? round(Math.max(0, due - b.amount)) : null
  return { due, reduced }
}
export function domesticAccount(iban: string) {
  const match = /^CZ[0-9]{2}([0-9]{4})([0-9]{6})([0-9]{10})$/.exec(iban.replace(/\s/g, '').toUpperCase())
  if (!match || !Number(match[3])) throw Error('Ověřte číslo účtu příjemce.')
  const prefix = Number(match[2])
  return (prefix ? prefix + '-' : '') + Number(match[3]) + '/' + match[1]
}

function previousDebt(s: Source, row: Monthly) {
  const b = row.bonus
  const external = b && (!b.cleared || b.cleared > s.today) ? b.external || 0 : 0
  return round((s.previous?.overdue || 0) + external)
}

export function debtInstruction(s: Source, row: Monthly) {
  if (!s.previous || s.previous.incomplete) return ''
  if (previousDebt(s, row) <= 0)
    return s.previous.credit > 0 ? 'Volný přeplatek si prosím neodečítejte. Započtené částky už předpis zohledňuje.' : ''
  if (s.previous.credit > 0) return 'Před doplacením si prosím ověřte započtení přeplatku.'
  const b = row.bonus
  return b?.available && b.debt_free
    ? 'Do ' + czDate(b.deadline) + ' uhraďte evidovaný dluh samostatně.'
    : 'Nedoplatek prosím uhraďte samostatně. V částce tohoto předpisu není zahrnut.'
}

export function debtNotice(s: Source, row: Monthly) {
  const prefix = 'Ke dni ' + czDate(s.today)
  const prior = s.previous
  if (!prior || prior.incomplete || !Number.isFinite(prior.overdue) || !Number.isFinite(prior.credit))
    return prefix + ' nemáme kompletní údaje o předchozích platbách.'
  const overdue = previousDebt(s, row)
  if (overdue && prior.credit)
    return (
      prefix +
      ' evidujeme dluh po splatnosti ' +
      money(overdue) +
      ' a samostatný přeplatek ' +
      money(prior.credit) +
      '.'
    )
  if (overdue) return prefix + ' evidujeme dluh po splatnosti ' + money(overdue) + '.'
  if (prior.credit) return prefix + ' evidujeme volný přeplatek ' + money(prior.credit) + '.'
  if (!prior.count) return prefix + ' nemáme žádné předchozí schválené předpisy k porovnání.'
  return prefix + ' neevidujeme žádný dluh po splatnosti.'
}
export function describeStatement(s: Source, annual: boolean) {
  const row = s.rows.find((r) => r.id === s.target)!
  const year = annualResult(s)
  const b = row.bonus
  const { due, reduced } = requestAmounts(row)
  const kind = annual ? 'Vyúčtování služeb a nájemného' : 'Předpis platby'
  const period = annual ? String(s.year) : row.period
  const title = kind + ' · ' + (annual ? period : periodLabel(period))
  const result = year.total
  const messages = annual
    ? [
        'Období podle evidovaných předpisů ' +
          s.rows[0].period.slice(0, 7) +
          ' až ' +
          s.rows[s.rows.length - 1].period.slice(0, 7),
        'Rozdíl mezi předepsanými zálohami a náklady ' + money(year.adjustment),
        'Saldo úhrad po bonusech ' + money(year.paymentBalance),
        result === 0 ? 'Vyrovnáno' : (result > 0 ? 'Přeplatek ' : 'Nedoplatek ') + money(Math.abs(result)),
      ]
    : [
        debtNotice(s, row),
        debtInstruction(s, row),
        s.previous?.applied ? 'Na tento předpis jsme z přeplatku započetli ' + money(s.previous.applied) + '.' : '',
        row.paid ? 'Předepsáno ' + money(row.rent + row.services) + ' · Uhrazeno ' + money(row.paid) : '',
        b?.earned ? 'Přiznaný bonus ' + money(b.earned) : '',
        b?.blocked ? 'Bonus byl pozastaven. V případě dotazů nás kontaktujte.' : '',
        reduced !== null && b
          ? '\nSe slevou ' +
            money(b.amount) +
            ' zaplaťte ' +
            money(reduced) +
            ' do ' +
            czDate(b.deadline) +
            ' včetně.'
          : '',
        (reduced !== null ? 'Bez slevy zaplaťte ' : '\nK úhradě ') +
          money(due) +
          ' do ' +
          czDate(row.due) +
          '.',
        reduced !== null && b ? 'Pro slevu rozhoduje datum připsání celé zvýhodněné částky na účet.' : '',
        '\nPříjemce platby – ' + s.owner,
        s.bank
          ? 'Číslo účtu ' +
            domesticAccount(s.bank.iban) +
            ' · VS ' +
            s.bank.vs +
            ' · SS ' +
            row.period.slice(5, 7) +
            row.period.slice(0, 4)
          : 'Platbu prosím proveďte způsobem sjednaným ve smlouvě. Platební QR není přiložen.',
      ]
  return { kind, period, title, messages: messages.filter(Boolean), amount: annual ? result : due, row, year }
}
