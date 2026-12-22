// Izolované HTTP testy bez Supabase a síťových požadavků.
const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { runInNewContext } = require('node:vm')
const ts = require('typescript')

const id = '00000000-0000-4000-8000-000000000001'
const payload = { ic: '00000001', email: '  Test@Example.invalid ', excludeSubjectId: 'new' }
function setup(publishable) {
  const state = { calls: [], logs: 0, auth: { id }, match: true }
  function load(file, imports) {
    const source = ts.transpileModule(readFileSync(file, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
    }).outputText
    const exports = {}
    runInNewContext(source, {
      exports, require(name) { assert.ok(Object.hasOwn(imports, name)); return imports[name] },
      process: { env: { NEXT_PUBLIC_SUPABASE_URL: 'https://test.invalid', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'public', NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: publishable } },
      Response, Headers, URL, AbortSignal, TextDecoder,
      console: new Proxy({}, { get: () => () => state.logs++ }),
      fetch: async (url, opts) => {
        state.calls.push({ path: url.pathname + url.search, ...opts })
        if (url.pathname === '/auth/v1/user') return Response.json(state.auth, { status: state.authStatus || 200 })
        if (state.failure) throw Error('private')
        return Response.json(state.match, { status: state.status || 200 })
      },
    })
    return exports
  }
  const api = load('app/lib/services/subjectDuplicates.server.ts', { 'server-only': {} })
  const route = load('app/api/subjects/check-duplicates/route.ts', {
    '../../../lib/services/subjectDuplicates.server': api,
  })
  state.send = async (data = payload, auth = 'Bearer synthetic', type = 'application/json') => {
    const response = await route.POST(new Request('https://test.invalid', {
      method: 'POST', headers: { authorization: auth, 'content-type': type },
      body: typeof data === 'string' ? data : JSON.stringify(data),
    }))
    assert.equal(response.headers.get('cache-control'), 'private, no-store')
    if (response.status === 429) assert.equal(response.headers.get('retry-after'), '60')
    assert.equal(state.logs, 0)
    const text = await response.text()
    assert.doesNotMatch(text, /private|synthetic|@|00000001/)
    return [response.status, JSON.parse(text)]
  }
  return state
}

test('bez identity ani s neplatným či anonymním účtem se RPC nespustí', async () => {
  const s = setup()
  assert.equal((await s.send(payload, ''))[0], 401)
  s.authStatus = 401
  assert.equal((await s.send())[0], 401)
  s.authStatus = 200
  s.auth.is_anonymous = true
  assert.equal((await s.send())[0], 401)
  assert.ok(s.calls.every(call => call.path === '/auth/v1/user'))
})

test('odmítnutí podvrženého vlastníka, oprávnění a neplatných vstupů', async () => {
  const s = setup()
  for (const body of [null, [], {}, '{', { ...payload, landlord_id: id }, { ...payload, role: 'admin' },
    { ic: 'invalid' }, { email: 3 }, { email: 'abc' }, { ...payload, excludeSubjectId: 'bad' }]) {
    assert.equal((await s.send(body))[0], 400)
  }
  assert.equal((await s.send('x'.repeat(4097)))[0], 413)
  assert.equal((await s.send(payload, 'Bearer synthetic', 'text/plain'))[0], 415)
  assert.equal(s.calls.length, 0)
})

test('shoda neobsahuje osobní pole a filtry nejsou součástí URL', async () => {
  const s = setup()
  assert.deepEqual(await s.send(), [200, { duplicates: [{ match: true }] }])
  assert.deepEqual(s.calls.map(c => c.path), ['/auth/v1/user', '/rest/v1/rpc/check_subject_duplicates'])
  for (const c of s.calls) {
    assert.equal(c.cache, 'no-store')
    assert.equal(c.redirect, 'error')
    assert.equal(c.headers.authorization, 'Bearer synthetic')
    assert.equal(c.headers.apikey, 'public')
  }
  assert.deepEqual(JSON.parse(s.calls[1].body), { p_ic: payload.ic, p_email: 'test@example.invalid', p_exclude: null })
  s.match = false
  assert.deepEqual(await s.send({ ic: payload.ic, excludeSubjectId: id }), [200, { duplicates: [] }])
  assert.equal(JSON.parse(s.calls.at(-1).body).p_exclude, id)
})

test('zamítnutí, nedostupná funkce a neočekávaná data nepředstírají výsledek', async () => {
  const s = setup()
  s.match = null
  assert.equal((await s.send())[0], 403)
  s.match = { error: 'private' }
  assert.equal((await s.send())[0], 503)
  for (const status of [401, 403, 404, 500]) {
    s.status = status
    assert.equal((await s.send())[0], status >= 404 ? 503 : status)
  }
  s.failure = true
  assert.equal((await s.send())[0], 503)
})

test('souběžné relace zachovají vlastní token', async () => {
  const s = setup()
  await Promise.all(['A', 'B'].map(user => s.send({ email: user + '@example.invalid' }, 'Bearer ' + user)))
  const rpc = s.calls.filter(c => c.method === 'POST')
  assert.equal(rpc.length, 2)
  for (const c of rpc) assert.equal(c.headers.authorization.slice(-1).toLowerCase(), JSON.parse(c.body).p_email[0])
})

test('limit SEC-03 zastaví šestnáctý dotaz před RPC, nový účet má vlastní limit', async () => {
  const s = setup()
  for (let i = 0; i < 15; i++) assert.equal((await s.send())[0], 200)
  assert.equal((await s.send())[0], 429)
  assert.equal(s.calls.filter(c => c.method === 'POST').length, 15)
  s.auth.id = id.slice(0, -1) + '2'
  assert.equal((await s.send())[0], 200)
})

test('SEC-11.1 Auth i RPC používají publishable a relaci zvlášť', async () => {
  const s = setup('sb_publishable_synthetic')
  assert.equal((await s.send())[0],200)
  assert.equal(s.calls.length,2)
  for (const c of s.calls) {
    assert.equal(c.headers.apikey,'sb_publishable_synthetic')
    assert.equal(c.headers.authorization,'Bearer synthetic')
  }
})
