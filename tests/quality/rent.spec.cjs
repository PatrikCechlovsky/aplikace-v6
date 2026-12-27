const { test, expect } = require('@playwright/test')
const path = require('node:path')
const fs = require('node:fs')
const ts = require('typescript')
const root = process.env.ISOLATED_NEXT_DIR
const dir = path.join(root, 'app/modules/080-platby/tiles')
test('080 • bez tajného klíče se rozesílka nespustí', async ({ request }) => {
  expect((await request.get('/api/rent-reminders')).status()).toBe(401)
})
test('080 • historie je místní, doplatek má QR na zůstatek, roční přehled a mobil', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 720 })
  await page.setContent('<main></main>')
  for (const name of ['react', 'react-dom'])
    await page.addScriptTag({ path: path.join(root, 'node_modules', name, 'umd', name + '.production.min.js') })
  await page.addStyleTag({ path: path.join(dir, 'rent.css') })
  await page.evaluate(() => {
    const el = window.React.createElement
    const year = new Date().getFullYear()
    const contracts = ['Eva', 'Jan'].map((tenant, i) => ({
      tenantKey: tenant,
      tenant,
      unit: 'Byt',
      number: 'S-' + i,
      start: '2020-01-01',
      end: i ? '2020-12-31' : null,
      id: String(i),
      iban: 'CZ7603000000000076327632',
      vs: '001',
    }))
    const bills = contracts.map((c, i) => ({
      contract_id: c.id,
      id: i,
      confirmed: true,
      valid: true,
      unit_name: c.unit,
      tenant_name: c.tenant,
      period: (i ? 2020 : year) + '-01-01',
      rent: 14000,
      services: 7000,
      balance: i ? 0 : 6000,
      paid: i ? 21000 : 15000,
      due: '2020-01-01',
    }))
    const supabase = {
      rpc: async () => ({ data: { contracts, bills } }),
      auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    }
    window.exports = {}
    window.require = (n) =>
      n === 'react'
        ? window.React
        : n.includes('PaymentQR')
          ? (p) => el('output', {}, p.amount + ' ' + p.vs)
          : { supabase }
    const app = window.ReactDOM.createRoot(document.querySelector('main'))
    window.mount = (key) => app.render(el(window.exports.default, { key, unitId: 'unit', view: key }))
  })
  await page.addScriptTag({
    content: ts.transpileModule(fs.readFileSync(path.join(dir, 'RentTile.tsx'), 'utf8'), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.React,
        esModuleInterop: true,
        target: ts.ScriptTarget.ES2020,
      },
    }).outputText,
  })
  await page.evaluate(() => window.mount('contracts'))
  await page.getByLabel('Zobrazit historii').check()
  await expect(page.getByText(/Jan/).first()).toBeVisible()
  await page.evaluate(() => window.mount('payments'))
  await expect(page.getByLabel('Zobrazit historii')).not.toBeChecked()
  await page.getByText(/Rozpis a úhrady/).click()
  await expect(page.locator('output')).toHaveText('6000 001')
  await page.getByText('Roční přehled').click()
  await expect(page.locator('thead th')).toHaveCount(13)
  expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(375)
})
