// node --test tests/address-security.test.cjs
// Skutečné handlery v izolovaném kontextu bez přístupu k síti a prostředí aplikace.
const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { runInNewContext } = require('node:vm')
const { PassThrough } = require('node:stream')
const { EventEmitter } = require('node:events')
const ts = require('typescript')

const marker = 'synthetic-only-123'
const read = file => readFileSync(file, 'utf8')
function compile(file) {
  return ts.transpileModule(read(file), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  }).outputText
}
const shared = compile('app/lib/services/addressApi.server.ts')
const search = compile('app/api/address-search/route.ts')
const details = compile('app/api/place-details/route.ts')

function fixture() {
  const env = {
    NEXT_PUBLIC_SUPABASE_URL: 'https://auth.invalid',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: 'synthetic-public',
    GOOGLE_PLACES_API_KEY: marker, NODE_ENV: 'production',
  }
  const state = { env, user: { id: 'one' }, status: 200, calls: [], logs: [], auth: 0 }
  const context = {
    URL, URLSearchParams, AbortSignal, TextDecoder, Headers, Response, process: { env },
    console: new Proxy({}, { get: () => () => state.logs.push(true) }),
    fetch: async (url, opts) => {
      state.auth++
      state.apiKey = opts.headers.apikey
      assert.equal(url.href, 'https://auth.invalid/auth/v1/user')
      assert.equal(opts.headers.authorization, 'Bearer synthetic')
      assert.equal(opts.cache, 'no-store')
      return Response.json(state.user, { status: state.status })
    },
  }
  function get(url, opts, callback) {
    state.calls.push(url)
    const req = new EventEmitter()
    queueMicrotask(() => {
      if (state.failure) return req.emit('error', new Error(marker))
      const res = new PassThrough()
      res.statusCode = state.http || 200
      res.headers = { 'content-type': 'application/json' }
      callback(res)
      res.end(state.raw ?? JSON.stringify(state.data))
    })
    return req
  }
  function load(code, modules) {
    const exports = {}
    runInNewContext(code, { ...context, exports, require(name) {
      assert.ok(Object.hasOwn(modules, name))
      return modules[name]
    } })
    return exports
  }
  const api = load(shared, { 'node:https': { get }, 'server-only': {} })
  const deps = { '../../lib/services/addressApi.server': api }
  const routes = [load(search, deps), load(details, deps)]
  state.send = async (body, options = {}) => {
    const route = routes[options.details ? 1 : 0]
    const response = await route.POST(new Request('https://test.invalid/api', {
      method: 'POST', headers: {
        authorization: options.authorization ?? 'Bearer synthetic',
        'content-type': options.type ?? 'application/json',
      }, body: typeof body === 'string' ? body : JSON.stringify(body),
    }))
    assert.equal(response.headers.get('cache-control'), 'private, no-store')
    const text = await response.text()
    assert.ok(!text.includes(marker) && !text.includes('https://'))
    for (const [name, value] of response.headers) {
      assert.ok(!name.startsWith('x-debug') && !value.includes(marker))
    }
    assert.equal(state.logs.length, 0)
    return { status: response.status, data: JSON.parse(text) }
  }
  return state
}

test('obě trasy vyžadují relaci, odmítnou neplatné a anonymní účty', async () => {
  const s = fixture()
  for (const details of [false, true]) {
    const body = details ? { place_id: 'p' } : { q: 'test' }
    assert.equal((await s.send(body, { details, authorization: '' })).status, 401)
    s.status = 401
    assert.equal((await s.send(body, { details })).status, 401)
    s.status = 200
    s.user = { id: 'one', is_anonymous: true }
    assert.equal((await s.send(body, { details })).status, 401)
  }
  assert.equal(s.calls.length, 0)
})

test('kontrola vstupu před síťovým požadavkem', async () => {
  const s = fixture()
  for (const input of ['{', {}, { q: 'ab' }, { q: 42 }, { q: 'a'.repeat(201) }]) {
    assert.equal((await s.send(input)).status, 400)
  }
  assert.equal((await s.send({ place_id: 'a&key=b' }, { details: true })).status, 400)
  assert.equal((await s.send({}, { type: 'text/plain' })).status, 415)
  assert.equal((await s.send('x'.repeat(4100))).status, 413)
  assert.equal(s.auth, 0)
})

test('bez serverového klíče žádné ukázkové adresy ani veřejná náhrada', async () => {
  const s = fixture()
  delete s.env.GOOGLE_PLACES_API_KEY
  s.env.NEXT_PUBLIC_GOOGLE_PLACES_API_KEY = marker
  assert.equal((await s.send({ q: 'test' })).status, 503)
  assert.equal((await s.send({ place_id: 'p' }, { details: true })).status, 503)
  assert.equal(s.calls.length, 0)
})

test('návrh a detail zachovají strukturu české adresy', async () => {
  const s = fixture()
  s.data = { status: 'OK', predictions: [{ place_id: 'abc-2', structured_formatting: {
    main_text: 'Testovací 123a', secondary_text: 'Zkušební, CZ',
  } }] }
  const result = await s.send({ q: 'Test & dotaz' })
  assert.equal(result.status, 200)
  assert.equal(result.data[0].houseNumber, '123a')
  assert.equal(result.data[0].city, 'Zkušební')
  assert.equal(s.calls[0].searchParams.get('input'), 'Test & dotaz')
  assert.equal(s.calls[0].searchParams.get('key'), marker)
  s.data = { status: 'OK', result: { address_components: [
    { types: ['postal_code'], long_name: '00000' },
    { types: ['route'], long_name: 'Testovací' },
  ] } }
  const detail = await s.send({ place_id: result.data[0].placeId }, { details: true })
  assert.equal(detail.data.zip, '00000')
  assert.equal(detail.data.street, 'Testovací')
  assert.equal(s.calls[1].searchParams.get('place_id'), 'abc-2')
})

test('prázdný výsledek Google a volitelný Visidoo', async () => {
  const s = fixture()
  s.data = { status: 'ZERO_RESULTS' }
  assert.deepEqual((await s.send({ q: 'test' })).data, [])
  delete s.env.GOOGLE_PLACES_API_KEY
  s.env.VISIDOO_API_KEY = marker
  s.data = [{ streetName: 'Testovací', cityName: 'Test' }]
  assert.equal((await s.send({ q: 'test' })).data[0].street, 'Testovací')
  assert.equal(s.calls[1].hostname, 'api.visidoo.cz')
})

test('chyby poskytovatele, síťové selhání a neplatný JSON neunikají', async () => {
  for (const config of [{ http: 403 }, { http: 500 }, { raw: marker }, { failure: true }, {}]) {
    const s = fixture()
    Object.assign(s, config, { data: { status: 'REQUEST_DENIED', error_message: marker } })
    assert.ok((await s.send({ q: 'test' })).status >= 500)
    assert.ok((await s.send({ place_id: 'abc' }, { details: true })).status >= 500)
  }
})

test('limit požadavků sdílený v instanci pro uživatele, oddělení účtů', async () => {
  const s = fixture()
  s.data = { status: 'ZERO_RESULTS' }
  for (let i = 0; i < 30; i++) assert.equal((await s.send({ q: 'test' })).status, 200)
  assert.equal((await s.send({ place_id: 'a' }, { details: true })).status, 429)
  assert.equal(s.calls.length, 30)
  s.user.id = 'two'
  assert.equal((await s.send({ q: 'test' })).status, 200)
})

test('klient nepředává adresu v URL a zachovává ruční režim', () => {
  const ui = read('app/UI/AddressAutocomplete.tsx')
  assert.match(ui, /method: 'POST'/)
  assert.match(ui, /Authorization: 'Bearer '/)
  assert.match(ui, /Vyplnit ručně/)
  assert.match(ui, /!typing \|\| disabled/)
  assert.doesNotMatch(ui, /console\.|X-Debug|\?place_id=|\?q=/)
  assert.doesNotMatch(read('app/lib/env.ts'), /SERVICE_ROLE_KEY|GOOGLE_PLACES_API_KEY/)
})

test('vykreslení a přepnutí na ruční zadání po výpadku služby', async () => {
  const React = require('react')
  const { renderToStaticMarkup } = require('react-dom/server')
  const values = []
  let index, effects, deferred, sent = 0, changed = false
  const hooks = {
    default: React,
    useState(initial) {
      const i = index++
      if (!(i in values)) values[i] = initial
      return [values[i], next => { values[i] = next }]
    },
    useRef: () => ({ current: null }),
    useEffect: fn => effects.push(fn),
  }
  const modules = {
    react: hooks,
    '@/app/lib/supabaseClient': {
      supabase: { auth: { getSession: async () => ({ data: { session: { access_token: marker } } }) } },
    },
  }
  const exports = {}
  const code = ts.transpileModule(read('app/UI/AddressAutocomplete.tsx'), {
    fileName: 'AddressAutocomplete.tsx',
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React }
  }).outputText
  let submitted
  runInNewContext(code, {
    exports, require: name => modules[name], AbortSignal,
    setTimeout: fn => { deferred = fn },
    fetch: async (route, options) => {
      sent++
      submitted = { route, method: options.method, query: JSON.parse(options.body).q,
        authenticated: options.headers.Authorization === 'Bearer ' + marker }
      return new Response(null, { status: 503 })
    },
  })
  const render = () => {
    index = 0
    effects = []
    return exports.default({ street: 'Testovací', city: '', zip: '', houseNumber: '', country: 'CZ',
      onAddressChange: () => { changed = true } })
  }
  const first = render()
  effects[1]()
  assert.equal(deferred, undefined)
  first.props.children[0].props.onChange({ target: { value: 'nová' } })
  render()
  effects[1]()
  await deferred()
  assert.equal(sent, 1)
  assert.deepEqual(submitted, { route: '/api/address-search', method: 'POST', query: 'nová', authenticated: true })
  const fallback = render()
  assert.match(renderToStaticMarkup(fallback), /vyplňte adresu ručně/)
  fallback.props.children.find(child => child?.props?.title === 'Vyplnit ručně').props.onClick()
  assert.equal(render().props.children[0].props.value, '')
  assert.equal(changed, false)
})

test('výpadek ověření identity nepovolí přístup k poskytovateli', async () => {
  const s = fixture()
  s.status = 503
  assert.equal((await s.send({ q: 'test' })).status, 503)
  assert.equal(s.calls.length, 0)
})

test('SEC-11.1 adresní trasy ověřují uživatele s novým klíčem',async () => {
  const s = fixture()
  s.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_synthetic'
  s.status = 401
  for (const details of [false,true]) {
    s.apiKey = undefined
    await s.send(details ? {place_id:'p'} : {q:'test'}, {details})
    assert.equal(s.apiKey,s.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY)
  }
})
