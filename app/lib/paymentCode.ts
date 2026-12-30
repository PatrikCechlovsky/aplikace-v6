export function mod97(digits: string) {
  let remainder = 0
  for (const digit of digits) remainder = (remainder * 10 + Number(digit)) % 97
  return remainder
}

export function czIban(account: string) {
  const value = account.replace(/\s/g, '').toUpperCase()
  if (/^CZ\d{22}$/.test(value) && mod97(value.slice(4) + '1235' + value.slice(2, 4)) === 1) return value
  const m = /^(?:(\d{1,6})-)?(\d{1,10})\/(\d{4})$/.exec(value)
  if (!m) return ''
  const prefix = (m[1] || '').padStart(6, '0'),
    base = m[2].padStart(10, '0')
  const valid = (n: string) =>
    n
      .split('')
      .reverse()
      .reduce((s, d, i) => s + Number(d) * 2 ** i, 0) %
      11 ===
    0
  if (!valid(prefix) || !valid(base) || !Number(base) || !Number(m[3])) return ''
  const bban = m[3] + prefix + base
  return 'CZ' + String(98 - mod97(bban + '123500')).padStart(2, '0') + bban
}
export type RentReference = { recipient?: string; unit?: string; period: string }

function qrField(value: string, max: number) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase()
    .replace(/[^A-Z0-9 .+/:$-]/g, ' ').replace(/ +/g, ' ').trim().slice(0, max).trim()
}

export function paymentCode(account: string, amount: number, vs = '', ss = '', ks = '', rent?: RentReference) {
  const name = qrField(rent?.recipient || '', 35)
  const unit = (rent?.unit || '').replace(/^Apartmán č\.\s*(\d+)$/i, 'A$1')
  const message = rent && qrField('NAJEM ' + rent.period.slice(5,7) + '/' + rent.period.slice(0,4) + ' ' + unit, 60)
  const iban = czIban(account)
  const cents = Math.round(amount * 100)
  if (
    !iban ||
    !Number.isSafeInteger(cents) ||
    cents <= 0 ||
    cents > 99999999999 ||
    Math.abs(cents - amount * 100) > 0.0001 ||
    !/^\d{0,10}$/.test(vs) ||
    !/^\d{0,10}$/.test(ss) ||
    !/^\d{0,4}$/.test(ks)
  )
    return ''
  return [
    'SPD',
    '1.0',
    'ACC:' + iban,
    'AM:' + (cents / 100).toFixed(2),
    'CC:CZK',
    name && 'RN:' + name,
    message && 'MSG:' + message,
    vs && 'X-VS:' + vs,
    ss && 'X-SS:' + ss,
    ks && 'X-KS:' + ks,
  ]
    .filter(Boolean)
    .join('*')
}
