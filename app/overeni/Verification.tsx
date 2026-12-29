'use client'
import React, { useEffect, useRef, useState } from 'react'
import { czAmount, czDate, periodLabel } from '../lib/receiptText'
import styles from './verification.module.css'
const labels = {
  issued: 'Vystavený dokument',
  idle: 'Ověření potvrzení',
  loading: 'Ověřuji potvrzení…',
  valid: 'Platné potvrzení',
  void: 'Zrušené potvrzení',
  replaced: 'Nahrazené potvrzení',
  unknown: 'Potvrzení se nepodařilo ověřit',
  limited: 'Příliš mnoho pokusů. Počkejte minutu.',
  unavailable: 'Ověření je dočasně nedostupné',
  invalid: 'Vyberte PDF do 3 MB',
}
type Result = {
  state: keyof typeof labels
  number?: string
  issued: string
  date: string
  period: string
  amount: number
  kind: string
  matches?: boolean | null
}
export default function Verification() {
  const [result, set] = useState<Partial<Result>>({ state: 'idle' })
  const [filename, name] = useState('')
  const sequence = useRef(0)
  async function check(file?: File) {
    const request = ++sequence.current
    const update = (value: Partial<Result>) => {
      if (request === sequence.current) set(value)
    }
    const token = location.hash.slice(1)
    name(file?.name || '')
    if (!token && !file) return update({ state: 'idle' })
    if (token && !/^[A-Za-z0-9_-]{43}$/.test(token)) return update({ state: 'unknown' })
    update({ state: 'loading' })
    try {
      let digest
      if (file) {
        if (!file.size || file.size > 3000000 || !file.name.toLowerCase().endsWith('.pdf'))
          return update({ state: 'invalid' })
        const hash = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
        digest = Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('')
      }
      const response = await fetch('/api/overeni', {
        method: 'POST',
        credentials: 'omit',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: token || undefined, file: digest }),
      })
      update(await response.json())
    } catch {
      update({ state: 'unavailable' })
    }
  }
  useEffect(() => {
    const refresh = () => void check()
    refresh()
    window.addEventListener('hashchange', refresh)
    return () => {
      window.removeEventListener('hashchange', refresh)
      sequence.current++
    }
  }, [])
  const state = result.state || 'idle'
  const mismatch = result.matches === false
  return (
    <main className={styles.page}>
      <article>
        <header>
          Homeberry <span>Ověření dokumentu</span>
        </header>
        <section aria-live="polite">
          <h1
            data-tone={
              mismatch || ['void', 'unknown', 'replaced', 'invalid'].includes(state)
                ? 'red'
                : state === 'valid'
                  ? 'green'
                  : ''
            }
          >
            {mismatch ? 'PDF se neshoduje s originálem' : labels[state]}
          </h1>
          {filename && <small>{filename}</small>}
          {result.number && (
            <>
              <p>
                {mismatch
                  ? 'Údaje níže patří k odkazu, nikoli k vybranému PDF.'
                  : result.matches
                    ? 'Vybrané PDF se přesně shoduje s vystaveným souborem.'
                    : 'Ověřen je odkaz. Porovnejte údaje s dokladem nebo zkontrolujte celé PDF.'}
              </p>
              <dl>
                {Object.entries({
                  'Stav dokladu': labels[state],
                  Číslo: result.number,
                  Vystaveno: czDate(result.issued!),
                  ...(result.date ? { 'Datum úhrady': czDate(result.date) } : {}),
                  Období: result.period?.length === 4 ? result.period : periodLabel(result.period!),
                  'Druh dokumentu': result.kind,
                  [state === 'issued' ? 'Částka při vystavení' : 'Částka']: czAmount(result.amount!),
                }).map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
            </>
          )}
          {state === 'unknown' && <p>Zkontrolujte odkaz nebo použijte původní PDF bez úprav.</p>}
          {state === 'idle' && <p>Naskenujte QR kód na potvrzení nebo vyberte původní PDF z e-mailu.</p>}
        </section>
        <footer>
          <label>
            Porovnat PDF s originálem
            <input
              type="file"
              accept=".pdf,application/pdf"
              disabled={state === 'loading'}
              onChange={(e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (f) void check(f)
              }}
            />
          </label>
          <small>Soubor zůstane ve vašem zařízení. K ověření odešleme pouze jeho digitální otisk.</small>
          {state !== 'idle' && (
            <button
              onClick={() => {
                history.replaceState(null, '', location.pathname)
                void check()
              }}
            >
              Ověřit jiný doklad
            </button>
          )}
        </footer>
      </article>
    </main>
  )
}
