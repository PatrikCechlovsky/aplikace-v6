// FILE: scripts/check-ui-prefs-table.js
// PURPOSE: Zkontrolovat jestli existuje tabulka ui_view_prefs

const { createClient } = require('@supabase/supabase-js')
const fs = require('fs')
const path = require('path')

// Load .env.local manually
const envPath = path.join(__dirname, '..', '.env.local')
if (fs.existsSync(envPath)) {
  const envContent = fs.readFileSync(envPath, 'utf-8')
  envContent.split('\n').forEach(line => {
    const match = line.match(/^([^=]+)=(.*)$/)
    if (match) {
      process.env[match[1]] = match[2]
    }
  })
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_ROLE_KEY

if (!url || !key) {
  console.log('❌ Chybí env vars - zkontroluj .env.local')
  process.exit(1)
}

const supabase = createClient(url, key)

async function checkTable() {
  const { data, error } = await supabase.from('ui_view_prefs').select('*').limit(0)
  
  if (error) {
    console.log('Kontrola ui_view_prefs selhala. Ověřte oprávnění a existenci tabulky.')
  } else {
    console.log('✅ Tabulka ui_view_prefs existuje a je přístupná')
  }
}

checkTable()
