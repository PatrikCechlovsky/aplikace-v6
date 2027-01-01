const { test, expect } = require('@playwright/test')
const path = require('node:path')
const fs = require('node:fs')
const ts = require('typescript')
const root = process.env.ISOLATED_NEXT_DIR
test('Vazby • lišta, nápověda, zvětšení, tři hustoty a telefon', async ({ page }) => {
  await page.setContent(`<style>body{margin:0}button{font:inherit}</style>
 <div class="layout" data-rail="full"><aside class="layout__sidebar"></aside>
 <header class="layout__topbar">Domů</header><div class="layout__context"><div id="mount" style="display:contents"></div>
 <div class="common-actions"><button title="Zavřít">X</button></div></div>
 <main class="layout__content"><div class="tile-layout hb-relations"><div class="tile-layout__header">
 <h1 class="tile-layout__title">Vazby – dlouhý název nemovitosti a jednotky</h1>
 <p class="tile-layout__description">Popis vazeb</p></div><div class="tile-layout__content">
 <nav class="detail-tabs">Jednotky (1)</nav><div class="relation-pane"><div class="relation-pane__list">Seznam</div>
 <div class="relation-pane__detail">Formulář</div></div></div></div></main></div>`)
  for (const name of [
    'Workspace',
    'AppShell',
    'CommonActions',
    'Sidebar',
    'Entity',
    'TileLayout',
    'DensityTypography',
  ])
    await page.addStyleTag({ path: path.join(root, 'app/styles/components/' + name + '.css') })
  for (const name of ['react', 'react-dom'])
    await page.addScriptTag({
      path: path.join(root, 'node_modules', name, 'umd', name + '.production.min.js'),
    })
  const js = ts.transpileModule(fs.readFileSync(path.join(root, 'app/UI/WorkspaceHeading.tsx'), 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.React,
      esModuleInterop: true,
      target: ts.ScriptTarget.ES2020,
    },
  }).outputText
  await page.addScriptTag({
    content:
      '(function(exports,require){' +
      js +
      '\nReactDOM.createRoot(document.getElementById("mount")).render(React.createElement(exports.default))})({},n=>n==="react"?React:n.includes("icons")?{getIcon:k=>k}:ReactDOM)',
  })
  const title = page.locator('.hb-heading h1 button')
  await expect(title).toBeVisible()
  await expect(page.locator('.tile-layout__header')).toBeHidden()
  await title.hover()
  await expect(page.getByRole('tooltip')).toContainText('Popis vazeb')
  for (const width of [1240, 390]) {
    await page.setViewportSize({ width, height: 800 })
    for (const density of ['comfortable', 'compact', 'mini']) {
      await page
        .locator('.layout')
        .evaluate((node, d) => (node.className = 'layout layout--density-' + d), density)
      const close = await page.getByTitle('Zavřít').boundingBox()
      const heading = await title.boundingBox()
      expect(close.x + close.width).toBeLessThanOrEqual(width + 1)
      expect(heading.x + heading.width).toBeLessThanOrEqual(close.x + 1)
      await page.getByTitle('Zvětšit detail').click()
      await expect(page.locator('.relation-pane__list')).toBeHidden()
      await page.getByTitle('Vrátit seznam').click()
      await expect(page.locator('.relation-pane__list')).toBeVisible()
    }
  }
  await page.setViewportSize({ width: 1200, height: 800 })
  await page.mouse.move(800, 500)
  for (const mode of ['mini', 'hidden', 'full']) {
    await page.locator('.layout').evaluate((el, m) => (el.dataset.rail = m), mode)
    const box = await page.locator('main').boundingBox()
    expect(box.x).toBe(mode === 'mini' ? 56 : mode === 'hidden' ? 0 : 310)
  }
})
test('Platby ve Vazbách • nedostupné výdaje nezakryjí nájemné a lze vybrat budoucí období', async ({
  page,
}) => {
  await page.setContent('<main></main>')
  for (const name of ['react', 'react-dom'])
    await page.addScriptTag({
      path: path.join(root, 'node_modules', name, 'umd', name + '.production.min.js'),
    })
  await page.evaluate(() => {
    const el = window.React.createElement
    const bill = {
      unit_id: 'a',
      tenant_name: 'Test',
      rent: 1000,
      services: 0,
      paid: 0,
      valid: true,
      confirmed: true,
    }
    const bills = [
      { ...bill, id: 'a1', period: '2020-06-01', due: '2020-05-25' },
      { ...bill, id: 'a2', period: '2099-01-01', due: '2098-12-25' },
      { ...bill, id: 'other', unit_id: 'b', period: '2020-07-01', due: '2020-06-25' },
    ]
    const supabase = {
      rpc: async (name) => ({ data: name === 'rent_board' ? { bills } : [] }),
      auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    }
    window.require = (n) =>
      n === 'react'
        ? window.React
        : n.includes('BillForm')
          ? (p) => el('output', {}, p.bill.id)
          : n.includes('ListView')
            ? (p) =>
                el(
                  'div',
                  {},
                  p.toolbarRightSlot,
                  ...p.rows.map((r) => el('div', { key: r.id }, r.data.Období)),
                )
            : {
                supabase,
                listLandlordCostGroups: async () => {
                  throw Error('offline')
                },
                approvalTime: () => '',
                linkCells: () => ({}),
              }
    window.exports = {}
  })
  const js = ts.transpileModule(
    fs.readFileSync(path.join(root, 'app/modules/080-platby/tiles/PaymentOverview.tsx'), 'utf8'),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.React,
        esModuleInterop: true,
        target: ts.ScriptTarget.ES2020,
      },
    },
  ).outputText
  await page.addScriptTag({
    content:
      '(function(){' +
      js +
      '\nwindow.overviewRoot=ReactDOM.createRoot(document.querySelector("main"));window.overviewRoot.render(React.createElement(exports.default,{unitId:"a"}))})()',
  })
  await expect(page.getByRole('alert')).toContainText('výdaje')
  await expect(page.locator('output')).toHaveText('a1')
  await expect(page.getByText('2099-01')).toHaveCount(0)
  await page.getByLabel('Zobrazit budoucí').check()
  await page.getByText('2099-01').click()
  await expect(page.locator('output')).toHaveText('a2')
  await expect(page.getByText('2020-07')).toHaveCount(0)
  await page.evaluate(() => window.overviewRoot.render(window.React.createElement(window.exports.default, {})))
  await expect(page.getByRole('heading', { name: 'Všechny platby' })).toBeVisible()
  await expect(page.getByText('2020-07')).toBeVisible()
  await expect(page.getByRole('alert')).toContainText('výdaje')
})
