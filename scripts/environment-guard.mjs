// Nezávislé přiřazení prostředí k originu. Žádné vypisování URL ani klíčů.
function origin(value, localAllowed = false) {
  let parsed
  try { parsed = new URL(value) } catch { throw new Error('Chybí platný cílový origin Supabase.') }
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname)
  if (parsed.username || parsed.password || parsed.search || parsed.hash || parsed.pathname !== '/' ||
      parsed.hostname.endsWith('.') || (local && !localAllowed) ||
      !(parsed.protocol === 'https:' || (local && parsed.protocol === 'http:'))) {
    throw new Error('Nepovolený formát cílového originu Supabase.')
  }
  return parsed.origin
}

export function checkEnvironment(env) {
  const stage = env.VERCEL_ENV || 'development'
  if (!['development','preview','production'].includes(stage) || (env.VERCEL && !env.VERCEL_ENV)) {
    throw new Error('Neurčené prostředí. Ověřte VERCEL_ENV.')
  }
  const current = origin(env.NEXT_PUBLIC_SUPABASE_URL, stage === 'development')
  const prod = origin(env.SUPABASE_PRODUCTION_ORIGIN)
  const expected = origin(env['SUPABASE_' + stage.toUpperCase() + '_ORIGIN'], stage === 'development')
  if (current !== expected || (stage !== 'production' && current === prod)) {
    throw new Error('Cíl Supabase neodpovídá prostředí nebo se shoduje s produkcí.')
  }
  const pins = [prod]
  if (env.SUPABASE_DEVELOPMENT_ORIGIN) pins.push(origin(env.SUPABASE_DEVELOPMENT_ORIGIN, true))
  if (env.SUPABASE_PREVIEW_ORIGIN) pins.push(origin(env.SUPABASE_PREVIEW_ORIGIN))
  if (new Set(pins).size !== pins.length) throw new Error('Prostředí musí mít různé cíle Supabase.')
  const publishable = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  const legacy = env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  const validPublic = value => /^sb_publishable_[A-Za-z0-9_-]+$/.test(value)
  if (publishable && !validPublic(publishable)) {
    throw new Error('Neplatný formát veřejného Publishable klíče Supabase.')
  }
  // Kontrolovat i záložní hodnotu, obě proměnné může Next vložit do JS.
  const key = legacy || publishable
  if (!key || (!key.startsWith('eyJ') && !validPublic(key))) throw new Error('Chybí bezpečný veřejný klíč.')
  if (key.startsWith('eyJ')) {
    let payload
    try { payload = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString()) }
    catch { throw new Error('Neplatný veřejný klíč Supabase.') }
    if (payload.role !== 'anon' ||
        (payload.ref && current.endsWith('.supabase.co') && new URL(current).hostname !== payload.ref + '.supabase.co')) {
      throw new Error('Veřejný klíč neodpovídá projektu nebo roli anon.')
    }
  }
  if (Object.keys(env).some(name => env[name] && /^NEXT_PUBLIC_.*(?:SERVICE_ROLE|SECRET|GOOGLE.*KEY|VISIDOO.*KEY|RUIAN.*KEY)/.test(name))) {
    throw new Error('Privilegované a serverové klíče nesmí být veřejné.')
  }
  return stage
}
