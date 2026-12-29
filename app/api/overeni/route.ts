import { createHash, createHmac } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'

function respond(data: unknown, status = 200) {
  return Response.json(data, {
    status,
    headers: { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' },
  })
}
export async function POST(req: Request) {
  const env = process.env
  const url = env.NEXT_PUBLIC_SUPABASE_URL?.trim().replace(/\/$/, '')
  const key = env.SUPABASE_SECRET_KEY?.trim() || env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  const unavailable = () => respond({ state: 'unavailable' }, 503)
  if (
    !url ||
    url !== env.SUPABASE_PRODUCTION_ORIGIN?.trim().replace(/\/$/, '') ||
    !/^https:\/\/[a-z0-9.-]+$/i.test(url) ||
    !key ||
    key.startsWith('sb_publishable_') ||
    key === env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    env.VERCEL_ENV === 'preview'
  )
    return unavailable()
  const invalid = () => respond({ state: 'unknown' }, 400)
  if (
    !req.headers.get('content-type')?.startsWith('application/json') ||
    Number(req.headers.get('content-length')) > 512
  )
    return invalid()
  let input
  try {
    const raw = await req.text()
    if (raw.length > 512) return invalid()
    input = JSON.parse(raw)
  } catch {
    return invalid()
  }
  const token = input?.token,
    file = input?.file
  if (
    (!token && !file) ||
    (token != null && (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token))) ||
    (file != null && (typeof file !== 'string' || !/^[0-9a-f]{64}$/.test(file)))
  )
    return invalid()
  try {
    const ip = req.headers.get('x-vercel-forwarded-for')?.split(',')[0].trim() || 'shared'
    const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
    const { data, error } = await db.rpc('verify_receipt', {
      client_bucket: createHmac('sha256', key)
        .update('receipt-rate:' + ip)
        .digest('hex'),
      key_hash: token ? createHash('sha256').update(token).digest('hex') : null,
      file_hash: file || null,
    })
    if (error || !data) return unavailable()
    if (data.state === 'limited') return respond({ state: 'limited' }, 429)
    if (!['valid', 'void', 'replaced', 'issued'].includes(data.state)) return respond({ state: 'unknown' })
    const { state, number, issued, date, period, amount, kind, matches } = data
    return respond({ state, number, issued, date, period, amount, kind, matches })
  } catch {
    return unavailable()
  }
}
