import type { Bonus } from './bonus'
import { czAmount as money, czDate, periodLabel, type PaymentReply } from './receiptText'
export type Item = { name: string; include: boolean; quantity: string; price: string; cost: string }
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
export function advances(row: Monthly, name: string) {
  return round(
    row.lines
      .filter((l) => l.name === name && l.settlement !== 'pausalni')
      .reduce((s, l) => s + Number(l.amount), 0),
  )
}
export function hneviceAdvance(name: string) {
  return /^(elektrická energie|elektřina|vodné a stočné|studená voda|voda)$/i.test(name.trim())
}
export function serviceItems(s: Source): Item[] {
  return Array.from(
    new Set(s.rows.flatMap((r) => r.lines.filter((l) => l.settlement !== 'pausalni').map((l) => l.name))),
  )
    .sort()
    .map(
      (name) =>
        s.items.find((i) => i.name === name) || {
          name,
          include: s.rows.some((r) =>
            r.lines.some(
              (l) =>
                l.name === name &&
                (l.settlement === 'rocne' ||
                  (l.settlement === undefined && r.contract?.startsWith('HNE-') && hneviceAdvance(name))),
            ),
          ),
          quantity: '',
          price: '',
          cost: '',
        },
    )
}
export function cost(item: Item) {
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
      const advance = round(rows.reduce((a, r) => a + advances(r, i.name), 0))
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

export function debtNotice(s: Source, row: Monthly) {
  const b = row.bonus
  const prefix = 'Ke dni ' + czDate(s.today)
  const prior = s.rows.filter((r) => r.period < row.period)
  if (prior.some((r) => !r.valid || !r.due || !Number.isFinite(r.balance)))
    return prefix + ' nemáme kompletní údaje o předchozích platbách.'
  // Výpočet bonusu sleduje starší předpisy jen do termínu slevy.
  if (b && s.today <= b.deadline && Number.isFinite(b.debt)) {
    if (b.debt > 0) return prefix + ' evidujeme dluh z předchozích plateb ' + money(b.debt) + '.'
    if (prior.some((r) => r.due < s.today && r.balance > 0))
      return prefix + ' je třeba ověřit stav předchozích plateb.'
    if (!prior.some((r) => r.balance < 0)) return prefix + ' neevidujeme žádný dluh po splatnosti.'
  }
  if (!prior.length) return prefix + ' nemáme v tomto roce starší předpis k porovnání.'
  const overdue = prior.filter((r) => r.due < s.today).reduce((sum, r) => sum + Math.max(0, r.balance), 0)
  const credit = prior.reduce((sum, r) => sum + Math.max(0, -r.balance), 0)
  const scope = prefix + ' u této jednotky za rok ' + s.year
  if (overdue) return scope + ' evidujeme dluh po splatnosti ' + money(round(overdue)) + '.'
  if (credit) return scope + ' evidujeme přeplatek ' + money(round(credit)) + '.'
  return scope + ' neevidujeme dluh po splatnosti.'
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
        row.paid ? 'Předepsáno ' + money(row.rent + row.services) + ' · Uhrazeno ' + money(row.paid) : '',
        b?.earned ? 'Přiznaný bonus ' + money(b.earned) : '',
        b?.blocked ? 'Bonus byl pozastaven. V případě dotazů nás kontaktujte.' : '',
        reduced !== null && b
          ? '\nSe slevou ' + money(b.amount) + ' zaplaťte ' + money(reduced) + ' do ' + czDate(b.deadline) + ' včetně.'
          : '',
        (reduced !== null ? 'Bez slevy zaplaťte ' : '\nK úhradě ') + money(due) + ' do ' + czDate(row.due) + '.',
        reduced !== null && b ? 'Pro slevu rozhoduje datum připsání celé zvýhodněné částky na účet.' +
          (b.debt_free && b.debt > 0 ? ' Do ' + czDate(b.deadline) + ' uhraďte evidovaný dluh samostatně.' : '') : '',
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
