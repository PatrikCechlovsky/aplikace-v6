// FILE: app/lib/services/subjectDuplicates.server.ts
// Jeden požadavek = jedna ověřená identita. Žádné sdílené relace ani privilegovaný klient.
import 'server-only'

type Criteria = { p_ic: string | null; p_email: string | null; p_exclude: string | null }
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i

export function criteria(body: unknown): Criteria | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  const fields = body as Record<string, unknown>
  for (const [name, value] of Object.entries(fields)) {
    if (!['ic', 'email', 'excludeSubjectId'].includes(name)) return null
    if (value != null && typeof value !== 'string') return null
  }
  const { ic, email, excludeSubjectId } = fields as Record<string, string | undefined>
  const p_ic = ic?.trim() || null
  const p_email = email?.trim().toLowerCase() || null
  const p_exclude = excludeSubjectId === 'new' ? null : excludeSubjectId ?? null
  if (!p_ic && !p_email) return null
  if (p_ic && !/^\d{8}$/.test(p_ic)) return null
  if (p_email && (p_email.length > 254 || !/^[^\s@\x00-\x1f]+@[^\s@\x00-\x1f]+\.[^\s@\x00-\x1f]+$/.test(p_email))) return null
  if (p_exclude !== null && !uuid.test(p_exclude)) return null
  return { p_ic, p_email, p_exclude }
}

// Krátkodobá lokální pojistka. Přímý přístup k RPC vždy filtruje databáze.
const counters = new Map<string, { until: number; count: number }>()
function allowed(id: string) {
  const now = Date.now()
  const current = counters.get(id)
  if (current && now < current.until) return ++current.count <= 15
  if (counters.size >= 1000) {
    counters.forEach((value, key) => { if (value.until <= now) counters.delete(key) })
    if (counters.size >= 1000) return false
  }
  counters.set(id, { until: now + 60_000, count: 1 })
  return true
}

export async function checkDuplicates(authorization: string, input: Criteria) {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL
  const apikey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!base || !apikey) return 503
  const call = (path: string, body?: Criteria) => fetch(new URL(path, base), {
    method: body ? 'POST' : 'GET',
    headers: { authorization, apikey, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(5000),
  })
  const auth = await call('/auth/v1/user')
  if (auth.status === 401 || auth.status === 403) return 401
  if (!auth.ok) return 503
  const user = await auth.json()
  if (typeof user?.id !== 'string' || !uuid.test(user.id) || user.is_anonymous) return 401

  if (!allowed(user.id)) return 429

  // Stejný token určuje auth.uid() a RLS v databázi, včetně přímého volání RPC.
  const result = await call('/rest/v1/rpc/check_subject_duplicates', input)
  if (result.status === 401 || result.status === 403) return result.status
  if (!result.ok) return 503
  const match = await result.json()
  if (match === null) return 403
  return typeof match === 'boolean' ? match : 503
}
