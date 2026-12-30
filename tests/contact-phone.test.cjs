const test = require('node:test')
const assert = require('node:assert/strict')
const ts = require('typescript')
const fs = require('node:fs')
const api = {}
require('node:vm').runInNewContext(ts.transpileModule(fs.readFileSync('app/lib/contactPhone.ts','utf8'), {
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
}).outputText,{exports:api})
test('Předvolba pouze po souhlasu a pouze u změněného místního čísla',()=>{
  const phone=api.contactPhone
  assert.equal(phone('601 222-333',null,()=>true),'+420601222333')
  assert.equal(phone('601 222-333',null,()=>false),'601222333')
  assert.equal(phone('601222333','601222333'),'601222333')
  assert.equal(phone('00421 901 222 333'),'+421901222333')
  assert.equal(phone('+49 (123) 456-789'),'+49123456789')
  assert.equal(phone('420601222333'),'+420601222333')
  assert.equal(phone(''),'')
})
