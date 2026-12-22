// FILE: app/lib/services/addressApi.server.ts
// Serverová ochrana adresních tras a ARES. Do logů nepatří požadavek ani chyba poskytovatele.
import 'server-only'
import { get } from 'node:https'

const windows = new Map<string, { count: number; until: number }>()
const minute = 60_000

// Limit je lokální pro instanci. Sdílený limit napříč instancemi patří na firewall.
function allow(id: string, limit: number) {
  const now = Date.now()
  const slot = windows.get(id)
  if (slot && slot.until > now) return ++slot.count <= limit
  if (windows.size >= 1000) {
    windows.forEach((value, key) => { if (value.until <= now) windows.delete(key) })
    if (windows.size >= 1000) return false
  }
  windows.set(id, { count: 1, until: now + minute })
  return true
}

function reply(data: unknown, status = 200) {
  const headers = new Headers({ 'Cache-Control': 'private, no-store' })
  if (status === 429) headers.set('Retry-After', '60')
  return Response.json(data, { status, headers })
}

export async function addressRequest(
  request: Request,
  field: 'q' | 'place_id' | 'ico',
  lookup: (input: string) => Promise<unknown>
) {
  const authorization = request.headers.get('authorization')
  if (!authorization || !/^Bearer [^\s,]{1,8192}$/.test(authorization)) {
    return reply({ error: 'unauthorized' }, 401)
  }
  if (!allow('requests', 300)) return reply({ error: 'rate_limit' }, 429)
  if (!request.headers.get('content-type')?.match(/^application\/json(?:;|$)/i)) {
    return reply({ error: 'invalid_request' }, 415)
  }
  const size = Number(request.headers.get('content-length'))
  if (size > 4096) return reply({ error: 'invalid_request' }, 413)
  let input: string
  try {
    const reader = request.body?.getReader()
    if (!reader) throw new Error()
    const decoder = new TextDecoder()
    let raw = ''
    let bytes = 0
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > 4096) {
        await reader.cancel()
        return reply({ error: 'invalid_request' }, 413)
      }
      raw += decoder.decode(value, { stream: true })
    }
    raw += decoder.decode()
    const value = JSON.parse(raw)?.[field]
    if (typeof value !== 'string') throw new Error()
    input = value.trim()
    if (field === 'ico') {
      input = input.replace(/\s+/g, '')
      if (!/^\d{8}$/.test(input)) throw new Error()
    } else if (field === 'q' ? input.length < 3 || input.length > 200 || /[\x00-\x1f]/.test(input)
      : !/^[a-zA-Z0-9_-]{1,512}$/.test(input)) throw new Error()
  } catch {
    return reply({ error: 'invalid_request' }, 400)
  }

  try {
    const base = process.env.NEXT_PUBLIC_SUPABASE_URL
    const apikey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    if (!base || !apikey) return reply({ error: 'unavailable' }, 503)
    // Identitu potvrzuje Supabase Auth. ID z těla požadavku není důvěryhodné.
    const auth = await fetch(new URL('/auth/v1/user', base), {
      headers: { authorization, apikey }, redirect: 'error', cache: 'no-store',
      signal: AbortSignal.timeout(5000),
    })
    if (auth.status === 401 || auth.status === 403) return reply({ error: 'unauthorized' }, 401)
    if (!auth.ok) return reply({ error: 'unavailable' }, 503)
    const user = await auth.json()
    if (typeof user?.id !== 'string' || !user.id || user.is_anonymous) return reply({ error: 'unauthorized' }, 401)
    const permitted = field === 'ico'
      ? allow('ares:' + user.id, 10)
      : allow('user:' + user.id, 30)
    if (!permitted) return reply({ error: 'rate_limit' }, 429)
    const result = await lookup(input)
    if (result instanceof Response) return result
    if (result == null) return reply({ error: 'unavailable' }, 503)
    return reply(result)
  } catch {
    return reply({ error: 'unavailable' }, 502)
  }
}

// Pevné cíle, bez přesměrování a bez Next.js fetch cache a její diagnostiky URL.
export function providerJson(url: URL, headers: Record<string, string> = {}): Promise<any> {
  return new Promise((resolve, reject) => {
    const req = get(url, { headers, signal: AbortSignal.timeout(5000) }, res => {
      res.on('error', reject)
      if (res.statusCode !== 200 || !res.headers['content-type']?.includes('application/json')) {
        res.destroy()
        return reject(new Error('provider'))
      }
      res.setEncoding('utf8')
      let body = ''
      res.on('data', chunk => {
        body += chunk
        if (body.length > 512000) res.destroy(new Error('size'))
      })
      res.on('end', () => {
        try { resolve(JSON.parse(body)) } catch { reject(new Error('json')) }
      })
    })
    req.on('error', reject)
  })
}
