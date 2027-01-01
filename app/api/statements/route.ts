import { createClient } from '@supabase/supabase-js'
import { processStatement } from './process'
const headers = { 'Cache-Control': 'private, no-store' }
const fail = (error: string, status = 400) => Response.json({ error }, { status, headers })
export async function POST(req: Request) {
  const token = req.headers.get('authorization')?.match(/^Bearer (\S+)$/)?.[1]
  if (!token) return fail('Přihlaste se.', 401)
  const env = process.env,
    url = env.NEXT_PUBLIC_SUPABASE_URL?.trim().replace(/\/$/, '')
  const key = env.SUPABASE_SECRET_KEY?.trim() || env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  if (
    !key ||
    !url ||
    !/^https:\/\/[a-z0-9.-]+$/i.test(url) ||
    url !== env.SUPABASE_PRODUCTION_ORIGIN?.trim().replace(/\/$/, '') ||
    env.VERCEL_ENV === 'preview'
  )
    return fail('Zkontrolujte produkční databázi.', 503)
  try {
    const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
    const {
      data: { user },
      error,
    } = await db.auth.getUser(token)
    if (error || !user || user.is_anonymous) return fail('Přihlaste se.', 401)
    const x = await req.json()
    if (x.batch === true && (x.annual || !['read','send','preview'].includes(x.op))) return fail('Neplatná operace.')
    const call = async (op: string, p: Record<string, unknown> = {}) => {
      const result = await db.rpc(x.batch === true && (op==='read'||op==='send') ? 'statement_batch' : op.startsWith('annual') ? 'annual_action' : op === 'test' || op === 'test_finish' ? 'statement_test' : 'statement_command', { who: user.id, target: x.id, op, p })
      if (result.error) throw Error(result.error.code === 'PGRST202' ? 'migration' : 'db')
      return result.data
    }
    return await processStatement(call,x,undefined,user.email_confirmed_at ? user.email : undefined)
  } catch (e) {
    return fail(
      e instanceof Error && e.message === 'migration'
        ? 'Ověřte instalaci databázových funkcí pro dokumenty a vyúčtování.'
        : 'Zkontrolujte oprávnění a obnovte podklady.',
      409,
    )
  }
}
