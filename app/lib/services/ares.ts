// FILE: app/lib/services/ares.ts
import { supabase } from '../supabaseClient'

export async function fetchAres(ico: string) {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session) throw new Error('Pro načtení ARES se přihlaste.')
  return fetch('/api/ares', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + session.access_token,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ ico }),
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(16000),
  })
}
