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
    await page.addScriptTag({
      path: path.join(root, 'node_modules', name, 'umd', name + '.production.min.js'),
    })
  await page.addStyleTag({ path: path.join(root, 'app/styles/components/CommonActions.css') })
  await page.addStyleTag({ path: path.join(dir, 'rent.css') })
  await page.evaluate(() => {
    const el = window.React.createElement
    const year = new Date().getFullYear()
    const contracts = ['Eva', 'Jan'].map((tenant, i) => ({
      tenantKey: tenant,
      status: i ? 'vyporadani' : 'aktivni',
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
      confirmed: !i,
      history: i ? [] : [{ id: 'test', date: '2020-01-02', amount: 15000, method: 'cash', note: 'test' }],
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
      rpc: async () => ({ data: { contracts, bills, version: 124 } }),
      auth: {
        onAuthStateChange: () => ({
          data: { subscription: { unsubscribe() {} } },
        }),
      },
    }
    window.exports = {}
    window.require = (n) =>
      n === 'react'
        ? window.React
        : n.includes('ListView')
          ? window.ListView
          : n.includes('PaymentQR')
            ? (p) => el('output', {}, p.amount + ' ' + p.vs)
            : { supabase, getIcon: () => '◆' }
    const app = window.ReactDOM.createRoot(document.querySelector('main'))
    window.mount = (key) =>
      app.render(
        el(window.exports.default, {
          key,
          onRegisterCommonActions: (actions) => {
            window.actions = actions
          },
          onRegisterCommonActionHandler: (fn) => {
            window.invoke = fn
          },
          unitId: key === 'main' ? undefined : 'unit',
          view: key === 'main' ? 'payments' : key,
        }),
      )
  })
  await page.addStyleTag({
    path: path.join(root, 'app/styles/components/ListView.css'),
  })
  await page.addScriptTag({
    content:
      '(function(){' +
      ts.transpileModule(fs.readFileSync(path.join(root, 'app/UI/ListView.tsx'), 'utf8'), {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          jsx: ts.JsxEmit.React,
          esModuleInterop: true,
          target: ts.ScriptTarget.ES2020,
        },
      }).outputText +
      '\n})();',
  })
  await page.evaluate(() => {
    window.ListView = window.exports.default
    window.exports = {}
  })
  await page.addScriptTag({
    content:
      '(function(){' +
      ts.transpileModule(fs.readFileSync(path.join(dir, 'RentTile.tsx'), 'utf8'), {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          jsx: ts.JsxEmit.React,
          esModuleInterop: true,
          target: ts.ScriptTarget.ES2020,
        },
      }).outputText +
      '\n})();',
  })
  await page.evaluate(() => window.mount('contracts'))
  await page.getByLabel('Zobrazit historii').check()
  await expect(page.getByText(/Jan/).first()).toBeVisible()
  await page.evaluate(() => window.mount('payments'))
  await expect(page.getByLabel('Zobrazit historii')).not.toBeChecked()
  await expect(page.locator('tbody tr')).toHaveCount(1)
  await page.getByRole('button', { name: 'Byt' }).click()
  await expect(page.locator('table')).toHaveCount(0)
  await expect(page.locator('output')).toHaveText('6000 001')
  await page.getByRole('button', { name: 'Zpět' }).click()
  await page.getByRole('button', { name: 'Roční přehled' }).click()
  await expect(page.locator('thead th')).toHaveCount(13)
  expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(375)

  await page.evaluate(() => window.mount('main'))
  await expect(page.locator('tbody tr')).toHaveCount(2)
  const search = page.getByPlaceholder('Jednotka, nájemník, smlouva')
  await page.getByLabel('Stav smlouvy').selectOption('Ve vypořádání')
  await expect(page.locator('tbody tr')).toHaveCount(1)
  await page.getByLabel('Stav smlouvy').selectOption('')
  await page.getByLabel('Stav', { exact: true }).selectOption('Částečně')
  await page.locator('tbody tr').getByText('Eva').click()
  await expect.poll(() => page.evaluate(() => window.actions)).toContain('rentPay')
  const pay = page.locator('.listview__toolbar-right').getByTitle('Zapsat úhradu')
  await expect(pay.locator('.common-actions__label')).toHaveCSS('opacity', '0')
  await pay.hover()
  await expect(pay.locator('.common-actions__label')).toHaveCSS('opacity', '1')
  await page.evaluate(() => window.invoke('rentPay'))
  await expect(page.getByLabel('Způsob úhrady')).toBeVisible()
  await page.getByRole('button', { name: 'Zrušit změny' }).click()
  await page.getByRole('button', { name: 'Opravit úhradu' }).click()
  await expect(page.getByLabel('Způsob úhrady')).toHaveValue('cash')
  await page.getByRole('button', { name: 'Zpět' }).click()
  await page.getByLabel('Stav', { exact: true }).selectOption('')
  await page.getByRole('button', { name: 'Přidat předpis' }).click()
  await expect(page.getByRole('button', { name: 'Vytvořit návrh' })).toBeVisible()
  await page.getByRole('button', { name: 'Zpět' }).click()
  await search.fill('Jan')
  await page.locator('tbody tr').getByText('Jan').dblclick()
  await expect(page.getByText('Potvrdit předpis')).toHaveCount(0)
  await page.getByRole('button', { name: 'Upravit' }).click()
  await expect(page.getByRole('button', { name: 'Potvrdit předpis' })).toBeVisible()
  await expect(page.locator('table')).toHaveCount(0)
  await page.getByRole('button', { name: 'Zpět' }).click()
  await expect(search).toHaveValue('Jan')
  await expect(page.locator('tbody tr')).toHaveCount(1)
})
