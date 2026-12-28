export function evidenceStatus(row: {
  status: string
  is_archived: boolean
  valid_from: string | null
  valid_to: string | null
}) {
  if (row.is_archived) return 'Archivovaný'
  if (row.status === 'draft') return 'Koncept'
  if (row.status === 'archived') return 'Nahrazený'
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Prague' })
  if (row.valid_to && row.valid_to < today) return 'Ukončený'
  if (row.valid_from && row.valid_from > today) return 'Budoucí'
  return row.valid_from ? 'Aktivní' : 'Bez data'
}
