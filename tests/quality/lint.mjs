import { ESLint } from 'eslint'
import { readFileSync } from 'node:fs'
import { relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const baseline = JSON.parse(readFileSync(new URL('./lint-baseline.json', import.meta.url)))
const engine = new ESLint({overrideConfigFile:fileURLToPath(new URL('./eslint.config.mjs',import.meta.url))})
const files = await engine.lintFiles(['app','scripts','tests'])
let errors = 0, warnings = 0, regressions = 0
for (const file of files) {
  const name = relative(process.cwd(),file.filePath).replaceAll('\\','/')
  for (const msg of file.messages) {
    if (msg.severity !== 2) { warnings++; continue }
    errors++
    const key = name+' '+msg.ruleId
    const known = Object.hasOwn(baseline,key) && baseline[key]>0 && !msg.fatal
    if (known) baseline[key]--
    else regressions++
    console.log(known?'Evidováno':'Nová chyba',key,msg.line)
  }
}
console.log({soubory:files.length,chyby:errors,varovani:warnings,noveChyby:regressions})
if (regressions || (process.argv.includes('--strict') && errors)) process.exitCode = 1
