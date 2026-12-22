const test = require('node:test')
const assert = require('node:assert/strict')
const fixture = {
  SUPABASE_DEVELOPMENT_ORIGIN: 'http://127.0.0.1:54321',
  SUPABASE_PREVIEW_ORIGIN: 'https://preview.invalid',
  SUPABASE_PRODUCTION_ORIGIN: 'https://production.invalid',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'sb_publishable_synthetic',
}

test('SEC-08 tři oddělené cíle a zákaz záměny', async () => {
  const {checkEnvironment} = await import('../scripts/environment-guard.mjs')
  for (const stage of ['development', 'preview', 'production']) {
    const env = {...fixture, VERCEL_ENV: stage, NEXT_PUBLIC_SUPABASE_URL: fixture['SUPABASE_' + stage.toUpperCase() + '_ORIGIN']}
    assert.equal(checkEnvironment(env), stage)
    for (const other of Object.values(fixture).filter(v => v.startsWith('http') && v !== env.NEXT_PUBLIC_SUPABASE_URL)) {
      assert.throws(() => checkEnvironment({...env, NEXT_PUBLIC_SUPABASE_URL:other}))
    }
  }
})

test('SEC-08 nezadané prostředí, sdílený cíl a veřejná tajemství zastaví build', async () => {
  const {checkEnvironment} = await import('../scripts/environment-guard.mjs')
  const env = {...fixture, NEXT_PUBLIC_SUPABASE_URL: fixture.SUPABASE_DEVELOPMENT_ORIGIN}
  assert.equal(checkEnvironment(env),'development')
  const jwt = role => 'eyJ.' + Buffer.from(JSON.stringify({role})).toString('base64url') + '.fake'
  for (const variant of [
    {NEXT_PUBLIC_SUPABASE_ANON_KEY:'unknown'}, {NEXT_PUBLIC_GOOGLE_API_KEY:'synthetic'},
    {VERCEL: '1'}, {VERCEL_ENV:'unknown'}, {SUPABASE_PRODUCTION_ORIGIN: ''},
    {SUPABASE_PREVIEW_ORIGIN:fixture.SUPABASE_PRODUCTION_ORIGIN},
    {NEXT_PUBLIC_SUPABASE_ANON_KEY:jwt('service_role')},
    {NEXT_PUBLIC_SUPABASE_ANON_KEY:'sb_secret_synthetic'},
    {NEXT_PUBLIC_GOOGLE_PLACES_API_KEY:'synthetic'}, {NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY:'synthetic'},
    {NEXT_PUBLIC_SUPABASE_URL:'https://test.invalid/?q=1'},
  ]) assert.throws(() => checkEnvironment({...env,...variant}))
})

test('SEC-11.1 Publishable, přechodné překrytí a původní anon v produkci', async () => {
  const {checkEnvironment} = await import('../scripts/environment-guard.mjs')
  const env = {...fixture, VERCEL_ENV:'production', NEXT_PUBLIC_SUPABASE_URL:fixture.SUPABASE_PRODUCTION_ORIGIN}
  const anon = 'eyJ.'+Buffer.from(JSON.stringify({role:'anon'})).toString('base64url')+'.fake'
  const pub = fixture.NEXT_PUBLIC_SUPABASE_ANON_KEY
  for (const [current, old] of [[pub,undefined],[pub,anon],['',anon],[undefined,anon]]) {
    assert.equal(checkEnvironment({...env,NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:current,NEXT_PUBLIC_SUPABASE_ANON_KEY:old}),'production')
  }
  for (const [current,old] of [[anon,anon],['sb_secret_fake',anon],['wrong',anon],[pub,'sb_secret_fake'],['','']]) {
    assert.throws(()=>checkEnvironment({...env,NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:current,NEXT_PUBLIC_SUPABASE_ANON_KEY:old}))
  }
})

test('SEC-11.1 nainstalovaný klient Supabase odděluje publishable a uživatelský JWT',async () => {
  const {createClient} = require('@supabase/supabase-js')
  const key = fixture.NEXT_PUBLIC_SUPABASE_ANON_KEY
  const headers = []
  const client = createClient('https://test.invalid', key, {
    auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
    global:{fetch:async (_url,opts)=>{
      headers.push(new Headers(opts.headers))
      return Response.json({id:'synthetic'})
    }}
  })
  const {error} = await client.auth.getUser('synthetic-session')
  assert.equal(error,null)
  assert.equal(headers.length,1)
  assert.equal(headers[0].get('apikey'),key)
  assert.equal(headers[0].get('authorization'),'Bearer synthetic-session')
})
