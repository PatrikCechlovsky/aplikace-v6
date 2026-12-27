export type BillLinks = {
  approved_at?: string | null
  sheet_number?: number
  sheet_id?: string
  contract_id?: string
  cislo_smlouvy?: string
  tenant_id?: string
  tenant_name?: string
  unit_id?: string
  unit_name?: string
  property_id?: string
  property_name?: string
  owner_id?: string
  owner_name?: string
}

const stamp = new Intl.DateTimeFormat('cs-CZ', {
  dateStyle: 'medium',
  timeStyle: 'medium',
  timeZone: 'Europe/Prague',
})
export function approvalTime(b: BillLinks & { confirmed: boolean }, fallback?: string) {
  const value = b.approved_at || fallback
  return !b.confirmed ? '—' : value ? stamp.format(new Date(value)) : 'Nezjištěno'
}

export function linkCells(b: BillLinks) {
  return {
    Smlouva: b.cislo_smlouvy || '—',
    EL: b.sheet_number == null ? '—' : 'EL' + b.sheet_number,
    Nájemník: b.tenant_name || '—',
    Jednotka: b.unit_name || '—',
    Nemovitost: b.property_name || '—',
    Pronajímatel: b.owner_name || '—',
  }
}
