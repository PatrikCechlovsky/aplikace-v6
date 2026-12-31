const test = require('node:test')
const assert = require('node:assert/strict')
const ts = require('typescript')
const fs = require('node:fs')

test('Vazby nájemníka – dvě smlouvy se stejnou jednotkou bez přímého tenant_id', async () => {
  const calls = []
  const rows = {
    units: [{ id: 'u', property_id: 'p', tenant_id: null }],
    properties: [{ id: 'p', landlord_id: 'l' }],
    subjects: [{ id: 'l' }],
  }
  const supabase = {
    from(table) {
      return {
        data: rows[table],
        select() { return this },
        order() { return this },
        or(filter) { calls.push([table, filter]); return this },
        in(key, ids) { calls.push([table, key, ids]); return this },
      }
    },
  }
  const api = {}
  const source = fs.readFileSync('app/lib/services/tenantRelations.ts', 'utf8')
  const js = ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020}})
  require('node:vm').runInThisContext('(function(exports,require){' + js.outputText + '\n})')(api, () => ({ supabase }))
  const link = {tenant_id: 't', unit_id: 'u', property_id: 'p', landlord_id: 'l'}
  const result = await api.getTenantRelations('t', {contracts: [link, link,
    {tenant_id: 'other', unit_id: 'unknown', property_id: 'unknown', landlord_id: 'unknown'}]})
  assert.deepEqual(calls.filter(c => !c[1].startsWith('is_archived')), [
    ['units','tenant_id.eq.t,id.in.(u)'], ['properties','id',['p']], ['subjects','id',['l']],
  ])
  assert.deepEqual(Object.values(result).map(list => list.map(row => row.id)), [['u'],['p'],['l']])
})
