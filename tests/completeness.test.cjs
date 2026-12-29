const test = require('node:test')
const assert = require('node:assert/strict')
const ts = require('typescript')
const fs = require('node:fs')
const vm = require('node:vm')
const model = {}
vm.runInNewContext(ts.transpileModule(fs.readFileSync('app/lib/completeness.ts','utf8'), {
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}
}).outputText, {exports:model})

test('Neúplný kontakt lze uložit a po doplnění upozornění zmizí',()=>{
  const contact={email:'  ',phone:null,city:''}
  assert.equal(model.emailIssue(contact.email),null)
  assert.equal(model.contactGaps(contact).length,3)
  Object.assign(contact,{email:'test@example.com',phone:'123456789',city:'Praha'})
  assert.equal(model.contactGaps(contact).length,0)
})
test('Vyplněná chybná adresa je odlišena od chybějící',()=>{
  for (const address of ['abc','abc@example.com,def@example.com','abc @example.com']) {
    assert.ok(model.emailIssue(address))
  }
})
