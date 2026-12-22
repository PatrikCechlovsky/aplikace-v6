// FILE: app/api/place-details/route.ts
import { addressRequest, providerJson } from '../../lib/services/addressApi.server'

export const runtime = 'nodejs'

export function POST(request: Request) {
  return addressRequest(request, 'place_id', async placeId => {
    const key = process.env.GOOGLE_PLACES_API_KEY?.trim()
    if (!key) return null
    const url = new URL('https://maps.googleapis.com/maps/api/place/details/json')
    url.search = new URLSearchParams({
      place_id: placeId, fields: 'address_components,formatted_address', key, language: 'cs',
    }).toString()
    const data = await providerJson(url)
    const result = data.result
    if (data.status !== 'OK' || !Array.isArray(result?.address_components)) return null
    const addressComponents = result.address_components

    // Parsování address_components
    let street = ''
    let houseNumber = ''
    let city = ''
    let zip = ''
    let country = 'CZ'

    for (const component of addressComponents) {
      const types = component.types || []
      
      if (types.includes('route')) {
        street = component.long_name
      }
      if (types.includes('street_number')) {
        houseNumber = component.long_name
      }
      if (types.includes('locality')) {
        city = component.long_name
      }
      if (types.includes('postal_code')) {
        zip = component.long_name
      }
      if (types.includes('country')) {
        country = component.short_name
      }
    }

    // Formát fullAddress: "Ulice ČísloPopisné, PSČ Město"
    const streetPart = [street, houseNumber].filter(Boolean).join(' ')
    const cityPart = [zip, city].filter(Boolean).join(' ')
    const fullAddress = streetPart && cityPart 
      ? `${streetPart}, ${cityPart}` 
      : result?.formatted_address || ''

    return {
      street,
      houseNumber,
      city,
      zip,
      country,
      fullAddress,
      placeId,
    }
  })
}
