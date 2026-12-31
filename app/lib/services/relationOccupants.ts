import { supabase } from '@/app/lib/supabaseClient'

// Read through the signed-in client. Do not copy contract links onto units.
export async function relationOccupants(
  column: 'landlord_id' | 'property_id',
  id: string,
  units: Array<{ tenant_id?: string | null }>,
) {
  const ids = new Set(units.map((u) => u.tenant_id).filter((v): v is string => !!v))
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Prague' })
  const { data, error } = await supabase
    .from('contracts')
    .select('tenant_id,datum_zacatek,datum_konec')
    .eq(column, id)
    .eq('stav', 'aktivni')
    .or('is_archived.is.null,is_archived.eq.false')
  if (error) throw new Error(error.message)
  for (const c of data || []) {
    if (c.tenant_id && c.datum_zacatek <= today && (!c.datum_konec || c.datum_konec >= today))
      ids.add(c.tenant_id)
  }
  return Array.from(ids)
}
