const {defineConfig} = require('@playwright/test')
const path = require('node:path')
const cwd = process.env.ISOLATED_NEXT_DIR
if (!cwd || !path.isAbsolute(cwd) || require('node:fs').existsSync(path.join(cwd,'.env.local'))) {
  throw Error('Spusťte python3 scripts/isolated-build.py --e2e v izolovaném prostředí.')
}
const baseURL = 'http://127.0.0.1:32179'
module.exports = defineConfig({
  testDir:__dirname, testMatch:'*.spec.cjs', workers:1, retries:0, forbidOnly:true,
  outputDir:path.join(cwd,'pw-output'), reporter:'list',
  use:{baseURL, serviceWorkers:'block', trace:'off', screenshot:'off', video:'off',
    ...(process.platform==='darwin' ? {channel:'chrome'} : {})},
  webServer:{
    command:'node node_modules/next/dist/bin/next start -H 127.0.0.1 -p 32179',
    cwd, url:baseURL, reuseExistingServer:false, timeout:60000, stdout:'ignore', stderr:'ignore'
  }
})
