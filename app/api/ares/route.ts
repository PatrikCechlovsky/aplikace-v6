// FILE: app/api/ares/route.ts
// Autorizovaná proxy pro formuláře 030 a 050. Bez sdílené cache či surového záznamu.
import { addressRequest } from '../../lib/services/addressApi.server'

export const runtime = 'nodejs'

export function POST(request: Request) {
  return addressRequest(request, 'ico', async trimmedIco => {
    const response = await fetch(
      `https://ares.gov.cz/ekonomicke-subjekty-v-be/rest/ekonomicke-subjekty/${trimmedIco}`,
      {
        headers: { Accept: 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
        cache: 'no-store',
      }
    )
    if (response.status === 404) {
      return Response.json({ error: 'Firma s tímto IČO nebyla nalezena v ARES' }, {
        status: 404, headers: { 'Cache-Control': 'private, no-store' },
      })
    }
    if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) return null
    const data = await response.json()
    if (!data || data.ico !== trimmedIco || !(data.obchodniJmeno || data.nazev)) return null
    return {
      companyName: data.obchodniJmeno || data.nazev || '',
      ic: data.ico || trimmedIco,
      dic: data.dic || '',
      icValid: true, // Pokud ARES vrátil data, IČO je validní
      dicValid: !!data.dic,
      // Adresa
      street: data.sidlo?.nazevUlice || data.sidlo?.ulice || '',
      houseNumber: data.sidlo?.cisloDomovni ? String(data.sidlo.cisloDomovni) : (data.sidlo?.cisloPopisne ? String(data.sidlo.cisloPopisne) : ''),
      city: data.sidlo?.nazevObce || data.sidlo?.obec || '',
      zip: data.sidlo?.psc ? String(data.sidlo.psc) : '',
      country: data.sidlo?.kodStatu || 'CZ', // Použít kód státu (CZ, SK, ...)
    }
  })
}
