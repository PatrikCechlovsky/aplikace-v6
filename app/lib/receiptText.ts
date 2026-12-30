export type ReceiptSource = {
  payer: string
  recipient: string
  surname: string
  unit: string
  property: string
  date: string
  period: string
  amount: number
  method: string | null
  kind: string
  receipt: string
}
export const czAmount = (n: number) =>
  new Intl.NumberFormat('cs-CZ', { style: 'currency', currency: 'CZK' }).format(n)
export const czDate = (s: string) => s.split('-').reverse().join('.')
export const periodLabel = (s: string) =>
  new Intl.DateTimeFormat('cs-CZ', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(s))
export const methodLabel = (s: string | null) =>
  (
    ({ bank: 'Bankovní převod', cash: 'Hotově', card: 'Kartou', other: 'Jiný způsob' }) as Record<
      string,
      string
    >
  )[s || ''] || 'Neuvedeno'
export function receiptFile(r: ReceiptSource, number: string) {
  const slug = (v: string) =>
    (v || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 55)
  return (
    [r.period.slice(0, 7), 'Potvrzeni', slug(r.unit), slug(r.surname), number].filter(Boolean).join('_') +
    '.pdf'
  )
}
export function message(r: ReceiptSource) {
  const part =
    r.kind === 'Doplatek' ? 'doplatku' : r.kind === 'Částečná úhrada' ? 'částečné úhradě' : 'úhradě'
  return {
    subject: 'Potvrzení o ' + part + ' nájemného – ' + periodLabel(r.period),
    body: [
      'Dobrý den,',
      '',
      'dne ' +
        czDate(r.date) +
        ' byla přijata platba ve výši ' +
        czAmount(r.amount) +
        ' za nájemné a zálohy na služby za ' +
        periodLabel(r.period) +
        ' (' +
        r.unit +
        ').',
      r.kind + ' · ' + methodLabel(r.method) + '.',
    ].join('\n'),
  }
}

export type PaymentReply = { person: string; name: string; email: string | null; phone: string | null }
export function signedMessage(body: string, contact: PaymentReply, monthlyStatement = false) {
  return [
    body.trim(),
    contact.email
      ? 'V případě dotazů k platbě můžete odpovědět na tento e-mail.'
      : 'Na tento e-mail prosím neodpovídejte.',
    ...(monthlyStatement && contact.email?.trim()
      ? ['Pokud si již nepřejete dostávat měsíční předpisy e-mailem, odpovězte na tento e-mail slovem NEZASÍLAT.']
      : []),
    ['Kontakt pro platby', contact.name, contact.email, contact.phone].filter(Boolean).join('\n'),
    'Homeberry · Jednodušší správa pronájmů\n' + homeberryUrl,
  ].join('\n\n')
}

export const homeberryUrl = 'https://aplikace-v6.vercel.app/homeberry'
