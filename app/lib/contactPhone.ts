// Confirm a country code only for a newly entered local number.
export function contactPhone(value: string, previous?: string | null, ask = (message: string) => window.confirm(message)) {
  const raw = value.trim()
  const compact = raw.replace(/[\s().-]/g, '')
  if (!compact || raw === previous?.trim()) return raw
  if (/^00[1-9]\d{6,14}$/.test(compact)) return '+' + compact.slice(2)
  if (/^420\d{9}$/.test(compact)) return '+' + compact
  if (/^\+[1-9]\d{6,14}$/.test(compact)) return compact
  if (/^[1-9]\d{8}$/.test(compact)) {
    const formatted = compact.match(/.{3}/g)?.join(' ')
    return ask('Doplnit českou předvolbu +420 k číslu ' + formatted + '?\nPři zrušení se číslo uloží bez předvolby.')
      ? '+420' + compact : compact
  }
  return raw
}
