// FILE: app/api/address-search/route.ts
import { addressRequest, providerJson } from '../../lib/services/addressApi.server'

export const runtime = 'nodejs'

function googleSuggestion(prediction: any) {
  const format = prediction.structured_formatting
  const main = format?.main_text || ''
  const houseNumber = main.match(/ (\d+[a-zA-Z]?)$/)?.[1] || ''
  const street = houseNumber ? main.slice(0, -houseNumber.length).trim() : main
  const city = format?.secondary_text?.split(',')[0].trim() || ''
  return {
    street, houseNumber, city, zip: '',
    ruianId: prediction.place_id || '',
    placeId: prediction.place_id || '',
    fullAddress: main && city ? main + ', ' + city : prediction.description || '',
  }
}

async function search(input: string) {
  const key = process.env.GOOGLE_PLACES_API_KEY?.trim()
  const visidoo = process.env.VISIDOO_API_KEY?.trim()
  let empty = false
  if (key) {
    try {
      const url = new URL('https://maps.googleapis.com/maps/api/place/autocomplete/json')
      url.search = new URLSearchParams({ input, components: 'country:cz', language: 'cs', key }).toString()
      const data = await providerJson(url)
      if (data.status === 'OK' && Array.isArray(data.predictions)) {
        const items = data.predictions.slice(0, 10).map(googleSuggestion)
          .filter((item: ReturnType<typeof googleSuggestion>) => item.fullAddress.trim())
        if (items.length) return items
      }
      empty = data.status === 'ZERO_RESULTS'
    } catch {
      // Druhý poskytovatel je volitelný.
    }
  }
  if (visidoo) {
    const url = new URL('https://api.visidoo.cz/v1/address/autocomplete')
    url.search = new URLSearchParams({ q: input, limit: '10' }).toString()
    const data = await providerJson(url, { 'X-API-Key': visidoo })
    const results = Array.isArray(data) ? data : data.data ?? data.results
    if (!Array.isArray(results)) return null
    return results.slice(0, 10).map((item: any) => ({
      street: item.streetName || item.street || item.nazev_ulice || item.ulice || item.main_text || '',
      city: item.cityName || item.city || item.nazev_obce || item.mesto || item.secondary_text || '',
      zip: item.zipCode || item.zip || item.psc || '',
      houseNumber: item.houseNumber || item.house_number || item.cislo_domovni || item.cislo_popisne || '',
      ruianId: item.id?.toString() || item.ruianId?.toString() || item.id_adm || item.place_id || '',
      fullAddress: item.fullAddress || item.description || [
        item.streetName || item.street || item.nazev_ulice || item.ulice || item.main_text,
        item.houseNumber || item.house_number || item.cislo_domovni || item.cislo_popisne,
        item.cityName || item.city || item.nazev_obce || item.mesto || item.secondary_text,
        item.zipCode || item.zip || item.psc,
      ]
        .filter(Boolean)
        .join(', '),
    })).filter(item => typeof item.fullAddress === 'string' && item.fullAddress.trim())
  }
  return empty ? [] : null
}

export function POST(request: Request) {
  return addressRequest(request, 'q', search)
}
