// FILE: app/UI/AddressAutocomplete.tsx
// PURPOSE: Autocomplete komponenta pro adresy přes zabezpečené adresní API

'use client'

import { supabase } from '@/app/lib/supabaseClient'
import React, { useEffect, useRef, useState } from 'react'

export type AddressSuggestion = {
  street: string
  city: string
  zip: string
  houseNumber: string
  ruianId?: string
  placeId?: string  // Google Places ID pro načtení detailů včetně PSČ
  fullAddress: string
}

export type AddressAutocompleteProps = {
  street: string
  city: string
  zip: string
  houseNumber: string
  country: string
  onAddressChange: (address: {
    street: string
    city: string
    zip: string
    houseNumber: string
    country: string
  }) => void
  disabled?: boolean
  className?: string
  placeholder?: string
}

async function addressPost(route: string, body: Record<string, string>) {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session) throw new Error('unauthorized')
  const response = await fetch(route, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + session.access_token,
    },
    body: JSON.stringify(body),
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(12000),
  })
  if (!response.ok) throw new Error('unavailable')
  return response.json()
}

export default function AddressAutocomplete({
  street,
  city,
  zip,
  houseNumber,
  country,
  onAddressChange,
  disabled = false,
  className = '',
  placeholder = 'Začněte psát adresu...',
}: AddressAutocompleteProps) {
  // Sestavit query z aktuálních hodnot ve formátu: "Ulice ČísloPopisné, PSČ Město"
  const buildQuery = () => {
    // Formát: "Čs. armády 514, 41108 Štětí"
    const streetPart = [street, houseNumber].filter(Boolean).join(' ')
    const cityPart = [zip, city].filter(Boolean).join(' ')
    
    if (streetPart && cityPart) {
      return `${streetPart}, ${cityPart}`
    }
    if (streetPart) return streetPart
    if (cityPart) return cityPart
    return ''
  }

  const [query, setQuery] = useState(buildQuery())
  const [typing, setTyping] = useState(false)
  const [suggestions, setSuggestions] = useState<AddressSuggestion[]>([])
  const [isOpen, setIsOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const suggestionsRef = useRef<HTMLDivElement>(null)

  // Aktualizovat query když se změní props (např. z ARES API)
  useEffect(() => {
    setTyping(false)
    const newQuery = buildQuery()
    if (newQuery && newQuery !== query) {
      setQuery(newQuery)
    }
  }, [street, city, zip, houseNumber])

  // Načíst návrhy při změně query
  useEffect(() => {
    if (!typing || disabled || !query || query.trim().length < 3 || country !== 'CZ') {
      setSuggestions([])
      setIsOpen(false)
      setLoading(false)
      return
    }

    let cancelled = false

    async function loadSuggestions() {
      setLoading(true)
      setIsOpen(false) // Skrýt předchozí výsledky během načítání
      try {
        const data = await addressPost('/api/address-search', { q: query.trim() })
        const results = Array.isArray(data) ? data : []
        if (!cancelled) {
          setSuggestions(results)
          setIsOpen(results.length > 0)
        }
      } catch {
        if (!cancelled) {
          setSuggestions([])
          setIsOpen(false)
        }
      } finally {
        if (!cancelled) {
          setLoading(false)
        }
      }
    }

    const timeoutId = setTimeout(loadSuggestions, 500) // Debounce 500ms (zvýšeno z 300ms)

    return () => {
      cancelled = true
      clearTimeout(timeoutId)
      setLoading(false)
    }
  }, [query, country, typing, disabled])

  // Zavřít dropdown při kliknutí mimo
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        suggestionsRef.current &&
        !suggestionsRef.current.contains(event.target as Node) &&
        inputRef.current &&
        !inputRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false)
      }
    }

    document.addEventListener('mousedown', handleClickOutside)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
    }
  }, [])

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value
    setTyping(true)
    setQuery(value)

    // Pokud uživatel ručně edituje, aktualizovat hodnoty
    if (value.trim().length < 3) {
      setIsOpen(false)
    }
  }

  const handleSuggestionClick = async (suggestion: AddressSuggestion) => {
    setTyping(false)
    // Pokud máme place_id, načíst kompletní detaily včetně PSČ
    if (suggestion.placeId) {
      try {
        const details = await addressPost('/api/place-details', { place_id: suggestion.placeId })

        onAddressChange({
          street: details.street || suggestion.street,
          city: details.city || suggestion.city,
          zip: details.zip || suggestion.zip,
          houseNumber: details.houseNumber || suggestion.houseNumber,
          country: details.country || country || 'CZ',
        })
        
        setQuery(details.fullAddress || suggestion.fullAddress)
        setIsOpen(false)
        return
      } catch (error) {
        // Fallback na původní data ze suggestion
      }
    }
    
    // Fallback: použít data ze suggestions (pokud place_id není nebo selhalo)
    onAddressChange({
      street: suggestion.street,
      city: suggestion.city,
      zip: suggestion.zip,
      houseNumber: suggestion.houseNumber,
      country: country || 'CZ',
    })

    setQuery(suggestion.fullAddress)
    setIsOpen(false)
  }

  return (
    <div className={`address-autocomplete ${className}`} style={{ position: 'relative', width: '100%' }}>
      <input
        ref={inputRef}
        type="text"
        className={className || 'detail-form__input'}
        value={query}
        onChange={handleInputChange}

        disabled={disabled}
        placeholder={placeholder}
        autoComplete="off"
        style={{ width: '100%' }}
      />

      {loading && (
        <div 
          className="address-autocomplete__loading" 
          style={{ 
            position: 'absolute', 
            right: country === 'CZ' ? '32px' : '8px', // Posunout doprava, pokud je tam tlačítko X
            top: '50%', 
            transform: 'translateY(-50%)',
            fontSize: '0.875rem',
            color: 'var(--color-text-soft, #6b7280)',
            pointerEvents: 'none',
          }}
        >
          Načítám...
        </div>
      )}

      {isOpen && suggestions.length > 0 && (
        <div
          ref={suggestionsRef}
          className="address-autocomplete__suggestions"
          style={{
            position: 'absolute',
            top: '100%',
            left: 0,
            right: 0,
            zIndex: 1000,
            backgroundColor: 'var(--color-surface, #fff)',
            border: '1px solid var(--color-border-soft, #e5e7eb)',
            borderRadius: '4px',
            maxHeight: '300px',
            overflowY: 'auto',
            boxShadow: '0 4px 6px rgba(0, 0, 0, 0.1)',
            marginTop: '4px',
          }}
        >
          {suggestions.map((suggestion, index) => (
            <button
              key={index}
              type="button"
              onClick={() => handleSuggestionClick(suggestion)}
              style={{
                display: 'block',
                width: '100%',
                padding: '8px 12px',
                textAlign: 'left',
                border: 'none',
                backgroundColor: 'transparent',
                cursor: 'pointer',
                fontSize: '0.875rem',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.backgroundColor = 'var(--color-primary-soft, #f3f4f6)'
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.backgroundColor = 'transparent'
              }}
            >
              <div style={{ fontWeight: 500 }}>{suggestion.fullAddress}</div>
              {suggestion.ruianId && (
                <div style={{ fontSize: '0.75rem', color: 'var(--color-text-soft, #6b7280)', marginTop: '2px' }}>
                  RÚIAN ID: {suggestion.ruianId}
                </div>
              )}
            </button>
          ))}
        </div>
      )}

      {/* Info zpráva pokud autocomplete nefunguje */}
      {typing && country === 'CZ' && !loading && query.trim().length >= 3 && suggestions.length === 0 && (
        <div
          style={{
            position: 'absolute',
            top: '100%',
            left: 0,
            right: 0,
            marginTop: '4px',
            padding: '8px 12px',
            backgroundColor: 'var(--color-surface, #fff)',
            border: '1px solid var(--color-border-soft, #e5e7eb)',
            borderRadius: '4px',
            fontSize: '0.875rem',
            color: 'var(--color-text-soft, #6b7280)',
            zIndex: 1000,
          }}
        >
          Autocomplete adres momentálně není k dispozici. Prosím vyplňte adresu ručně.
        </div>
      )}

      {/* Tlačítko pro ruční vyplnění (skrýt autocomplete) */}
      {country === 'CZ' && !loading && (
        <button
          type="button"
          onClick={() => {
            setIsOpen(false)
            setTyping(false)
            setQuery('')
            setSuggestions([])
          }}
          style={{
            position: 'absolute',
            right: '8px',
            top: '50%',
            transform: 'translateY(-50%)',
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            fontSize: '0.875rem',
            color: 'var(--color-text-soft, #6b7280)',
            zIndex: 1,
          }}
          title="Vyplnit ručně"
        >
          ✕
        </button>
      )}
    </div>
  )
}

