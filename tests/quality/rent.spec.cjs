const { test, expect } = require('@playwright/test')
const path = require('node:path')
const fs = require('node:fs')
const ts = require('typescript')
const root = process.env.ISOLATED_NEXT_DIR
const dir = path.join(root, 'app/modules/080-platby/tiles')
async function loadLinks(page) {
  const code = ts.transpileModule(fs.readFileSync(path.join(root, 'app/lib/billLinks.ts'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText
  await page.addScriptTag({
    content: 'window.billLinks={};(function(exports){' + code + '\n})(window.billLinks);',
  })
}
async function loadPaymentUI(page) {
  await page.evaluate(() => {
    const original = window.require
    window.require = (n) => {
      if (n.includes('AttachmentsManagerFrame')) return p=>window.React.createElement('output',{},'Přílohy '+p.entityId)
      if (n.includes('PaymentList')) return window.PaymentList
      if (n.includes('viewPrefs'))
        return {
          applyColumnPrefs: (columns, prefs) => columns.filter((c) => !prefs.colHidden?.includes(c.key)),
        }
      if (n.includes('DetailTabs')) return window.DetailTabs
      if (n.includes('BillForm')) return window.BillForm
      return original(n)
    }
  })
  for (const file of ['UI/PaymentList', 'UI/DetailTabs', 'modules/060-smlouva/components/BillForm']) {
    const code = ts.transpileModule(fs.readFileSync(path.join(root, 'app', file + '.tsx'), 'utf8'), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.React,
        esModuleInterop: true,
        target: ts.ScriptTarget.ES2020,
      },
    }).outputText
    await page.addScriptTag({
      content:
        '(function(exports){' + code + '\nwindow.' + file.split('/').pop() + '=exports.default;})({});',
    })
  }
}
test('080 • bez tajného klíče se rozesílka nespustí', async ({ request }) => {
  expect((await request.get('/api/rent-reminders')).status()).toBe(401)
})
test('080 • historie je místní, doplatek má QR na zůstatek, roční přehled a mobil', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 720 })
  await page.setContent('<main></main>')
  await loadLinks(page)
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
      delegated: i === 1,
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
      sheet_id: 'el',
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
      balance: i ? 21000 : 6000,
      paid: i ? 0 : 15000,
      due: '2020-01-01',
    }))
    window.forwardFixture=()=>{
      const common={...bills[0],owner_id:'o',unit_id:'u',tenant_id:'t',allocations:[],confirmed:true,valid:true}
      bills.splice(0,bills.length,
        {...common,id:'early',period:'2020-06-01',due:'2020-05-25',paid:19000,balance:2000,history:[]},
        {...common,id:'later',period:'2099-10-01',due:'2099-09-25',paid:0,balance:21000,history:[]})
      window.mount('main')
    }
    window.accountFixture=(extra=false)=>{
      const common={...bills[0],owner_id:'o',unit_id:'u',tenant_id:'t',allocations:[],confirmed:true,valid:true}
      bills.splice(0,bills.length,
        {...common,id:'june',period:'2020-06-01',due:'2020-05-25',paid:19000,balance:2000,history:[]},
        {...common,id:'oct',period:'2020-10-01',paid:23000,balance:-2000,history:[{id:'bank',amount:23000,date:'2020-10-14'}]})
      if(extra){bills.push({...bills[0],id:'next',period:'2020-07-01',history:[]});return}
      window.mount('contractBills')
    }
    window.handoverFixture=()=>{
      contracts[0].end='2020-09-30'
      contracts[1].start='2020-10-01'
      Object.assign(bills[1],{contract_id:'1',tenant_id:'new',tenant_name:'Jan',period:'2020-10-01',balance:0,paid:21000})
      window.transfers=[]
      window.dispatchEvent(new Event('focus'))
    }
    const supabase = {
      rpc: async (name, args) => {
        if(name==='rent_handover'){
          if(args.p_op==='list')return {data:window.transfers}
          if(args.p_op==='plan'){window.transfers.push({...args.p,id:'pending',created:'2026-01-02'});return {data:'pending'}}
        }
        if(name==='rent_board'){
          window.reads=(window.reads||0)+1
          if(window.failRead)return {error:{code:'test'}}
        }
        if(name==='rent_allocate'){
          window.allocation=args
          const move={id:'transfer',receipt:'bank',amount:2000,date:'2020-10-14',created:'2020-10-15',reversed:null}
          Object.assign(bills[0],{paid:21000,balance:0,direct_paid:19000,allocated:2000,
            history:[{id:'early',date:'2020-05-21',amount:19000,method:'cash'}],
            allocations:[{...move,period:'2020-10-01',incoming:true}]})
          Object.assign(bills[1],{paid:21000,balance:0,direct_paid:23000,allocated:-2000,
            allocations:[{...move,period:'2020-06-01',incoming:false},{...move,id:'old',period:'2020-06-01',incoming:false,reversed:'2020-10-16'}]})
          return {data:'ok'}
        }
        if (name === 'rent_write') {
          if(args.p_id==='june' && args.p_op==='pay')Object.assign(bills[0],{paid:21000,balance:0})
          window.savedReceipt = args
          if(args.p_id==='early' && args.p_op==='pay'){
            Object.assign(bills[0],{paid:22000,balance:-1000,history:[{id:'earlyCash',date:'2020-05-21',amount:19000}]})
          }
          if(args.p_op==='pay') bills[0].history.push({id:args.p.key,amount:Number(args.p.amount),date:args.p.date})
          return { data: args.p_id }
        }
        if (name === 'bill_info') return { data: { actor: 'Tester' } }
        return { data: { contracts, bills, version: 124 } }
      },
      auth: {
        onAuthStateChange: () => ({
          data: { subscription: { unsubscribe() {} } },
        }),
      },
    }
    window.exports = {}
    window.require = (n) =>
      n.includes('ColumnFilter') ? window.filterModule : n.includes('ReceiptDocument') ? (p)=>el('output',{},'Potvrzení '+p.id)
      : n.includes('Statements') ? (p)=>el('button',{onClick:p.close},'Předpis '+p.id)
      : n.includes('billLinks')
        ? window.billLinks
        : n === 'react'
          ? window.React
          : n.includes('ListView')
            ? window.ListView
            : n.includes('PaymentQR')
              ? (p) => el('output', {}, p.amount + ' ' + p.vs)
              : { supabase, getIcon: () => '◆' }
    const app = window.ReactDOM.createRoot(document.querySelector('main'))
    window.firstPayment = () => {bills[1].confirmed=true;bills[1].bonus={amount:800,earned:0,deadline:'2019-12-17'};window.mount('first')}
    window.mount = (key) =>
      app.render(
        el(window.exports.default, {
          key: window.shellActions ? 'shell' : key,
          ListActions: window.shellActions,
          onRegisterCommonActions: (actions) => {
            window.actions = actions
          },
          onRegisterCommonActionHandler: (fn) => {
            window.invoke = fn
          },
          onCloseList:key==='main'?()=>{window.closedList=true}:undefined,
          mobilePayments: key==='quick',
          embedded: key==='contractBills',
          contractId: key==='contractBills'?'0':undefined,
          unitId: key==='contractBills' || key==='quick' || key === 'main' || key === 'plan' || key==='first' ? undefined : 'unit',
          planBill: key==='first'?{id:1,sheet:'el',firstPayment:true,close:()=>window.mount('main')}:key === 'plan' ? { id: 0, sheet: 'el', close: () => window.mount('main') } : undefined,
          view: key==='contractBills' || key==='quick' || key === 'main' || key === 'plan' || key==='first' ? 'payments' : key,
        }),
      )
  })
  await page.addStyleTag({
    path: path.join(root, 'app/styles/components/ListView.css'),
  })
  const filterCode=ts.transpileModule(fs.readFileSync(path.join(root,'app/UI/ColumnFilter.tsx'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,esModuleInterop:true,target:ts.ScriptTarget.ES2020}}).outputText
  await page.addScriptTag({content:'window.filterModule={};(function(exports){'+filterCode+'\n})(window.filterModule)'})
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
  await loadPaymentUI(page)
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
  await page.evaluate(()=>window.mount('contractBills'))
  await page.getByText('Eva',{exact:true}).first().click()
  await page.getByTitle('Připravit předpis k odeslání').click()
  await page.getByRole('button',{name:'Předpis 0'}).click()
  await expect(page.getByTitle('Připravit předpis k odeslání')).toBeVisible()
  await page.evaluate(()=>window.mount('quick'))
  const overdue = page.locator('.hb-queues [data-kind=late]')
  await expect(overdue).toContainText('6 000,00 Kč')
  await expect(page.locator('.hb-queues [data-kind=soon] strong')).toHaveText('0,00 Kč')
  await overdue.click()
  await expect(page.getByText('Eva',{exact:true})).toBeVisible()
  await expect(page.getByText('Jan',{exact:true})).toHaveCount(0)
  await expect(page.getByText(/Částečně uhrazeno/)).toBeVisible()
  await page.getByLabel('Nájemník nebo jednotka').fill('Jan')
  await expect(page.getByRole('status')).toContainText('0,00 Kč')
  await page.getByRole('button',{name:'‹ Platby'}).click()
  await page.getByText('Připravit předpis',{exact:true}).click()
  const current = await page.evaluate(() => new Date().toLocaleDateString('sv-SE', { timeZone:'Europe/Prague' }))
  const [year,month] = current.split('-').map(Number)
  await expect(page.locator('.hb-quick input[type=month]')).toHaveValue(new Date(Date.UTC(year,month,1)).toISOString().slice(0,7))
  await page.locator('.hb-quick input[type=month]').fill(await page.evaluate(()=>new Date().getFullYear()+'-01'))
  await page.getByLabel('Nájemník nebo jednotka').fill('eva')
  await page.getByText('Eva',{exact:true}).click()
  await page.getByRole('button',{name:'Předpis 0'}).click()
  await page.getByRole('button',{name:'‹ Platby'}).click()
  await page.getByText('Potvrzení o platbě',{exact:true}).click()
  await page.getByText('Eva',{exact:true}).click()
  await expect(page.locator('output')).toHaveText('Potvrzení test')
  await page.evaluate(() => window.mount('contracts'))
  await page.getByLabel('Zobrazit historii').check()
  await expect(page.getByText(/Jan/).first()).toBeVisible()
  await page.evaluate(() => window.mount('payments'))
  await expect(page.getByTitle('Filtry')).toHaveCount(0)
  await expect(page.getByLabel('Zobrazit historii')).not.toBeChecked()
  await expect(page.locator('tbody tr')).toHaveCount(1)
  await page.getByRole('button', { name: 'Byt' }).click()
  await expect(page.locator('table')).toHaveCount(0)
  await expect(page.locator('output')).toHaveText('6000 001')
  await page.getByRole('button', { name: 'Zpět' }).click()
  await page.getByRole('button', { name: 'Roční přehled' }).click()
  await expect(page.getByRole('table', { name: 'Měsíční přehled' }).locator('thead th')).toHaveCount(13)
  const summary = page.getByRole('table', { name: 'Podklady pro vyúčtování' })
  await expect(summary.locator('tbody tr')).toHaveCount(1)
  await expect(summary.locator('tfoot td').nth(4)).toContainText('15 000')
  await expect(summary.locator('tfoot td').nth(5)).toContainText('6 000')
  await expect(summary.locator('tfoot td').last()).toHaveText('0,00 Kč')
  await page.getByRole('button', { name: 'Zavřít roční přehled' }).click()
  await expect(summary).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Roční přehled' })).toBeVisible()
  expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(375)

  await page.evaluate(() => window.mount('main'))
  await expect(page.locator('tbody tr')).toHaveCount(2)
  const search = page.getByPlaceholder('Jednotka, nájemník, smlouva')
  await expect(page.getByTitle('Filtry')).toHaveCount(0)
  await expect(page.getByTitle('Kontrola nedoplatků a přeplatků')).toBeVisible()
  await page.getByTitle('Zavřít seznam předpisů').click()
  expect(await page.evaluate(()=>window.closedList)).toBe(true)
  await expect(page.getByTitle('Přílohy předpisu')).toBeDisabled()
  await page.getByTitle('Filtr – Stav smlouvy').click()
  await page.getByLabel('Aktivní',{exact:true}).uncheck()
  await page.getByRole('button',{name:'Použít',exact:true}).click()
  await expect(page.locator('tbody tr')).toHaveCount(1)
  await page.getByLabel('Zrušit všechny filtry sloupců').click()
  await page.locator('tbody tr').getByText('Eva').click()
  await page.getByTitle('Přílohy předpisu').click()
  await expect(page.locator('output')).toHaveText('Přílohy 0')
  await page.getByTitle('Zpět').click()
  await page.getByTitle('Filtr – Stav',{exact:true}).click()
  await page.getByLabel('Návrh',{exact:true}).uncheck()
  await page.getByRole('button',{name:'Použít',exact:true}).click()
  await expect(page.locator('tbody tr')).toHaveCount(1)
  await page.locator('tbody tr').getByText('Eva').click()
  await expect.poll(() => page.evaluate(() => window.actions)).toEqual([])
  const pay = page.locator('.listview__toolbar-right').getByTitle('Zapsat úhradu')
  await expect(pay.locator('.common-actions__label')).toHaveCSS('opacity', '0')
  await expect(page.locator('.listview__toolbar-right').getByTitle('Upravit')).toBeDisabled()
  const toolbarBox=await pay.boundingBox()
  await pay.hover()
  await expect.poll(()=>pay.boundingBox()).toEqual(toolbarBox)
  await expect(pay.locator('.common-actions__label')).toHaveCSS('opacity', '1')
  await pay.click()
  await expect(page.getByLabel('Způsob úhrady')).toBeVisible()
  await expect(page.getByLabel('Částka v Kč')).toHaveValue('6000')
  await page.getByRole('button', { name: 'Zrušit změny' }).click()
  await page.getByText('Úhrady', { exact: true }).click()
  await expect(page.getByTitle('Opravit úhradu')).toBeEnabled()
  await page.getByRole('button', { name: 'Opravit úhradu' }).click()
  await expect(page.getByLabel('Důvod opravy')).not.toHaveAttribute('required', '')
  await expect(page.getByLabel('Způsob úhrady')).not.toHaveAttribute('required', '')
  await expect(page.getByLabel('Nájemné')).toHaveCount(0)
  await expect(page.getByLabel('Způsob úhrady')).toHaveValue('cash')
  await page.getByRole('button', { name: 'Zrušit změny' }).click()
  await page.getByRole('button', { name: 'Zpět' }).click()
  await expect(page.locator('tbody tr')).toHaveCount(2)
  await page.getByRole('button', { name: 'Přidat předpis' }).click()
  await page.locator('select[name="contract"]').selectOption('1')
  await page.locator('input[name="month"]').fill('2020-01')
  await expect(page.getByRole('button',{name:'Otevřít existující předpis'})).toBeVisible()
  await page.locator('input[name="month"]').fill('2020-02')
  await expect(page.getByRole('button', { name: 'Vytvořit návrh' })).toBeVisible()
  await page.getByRole('button', { name: 'Zpět' }).click()
  await search.fill('Jan')
  await page.locator('tbody tr').getByText('Jan').dblclick()
  await expect(page.getByText('Potvrdit předpis')).toHaveCount(0)
  await page.getByRole('button', { name: 'Upravit' }).click()
  await expect(page.getByRole('button', { name: 'Potvrdit předpis' })).toBeVisible()
  await expect(page.locator('table')).toHaveCount(0)
  await page.getByRole('button', { name: 'Zrušit změny' }).click()
  await page.getByRole('button', { name: 'Zpět' }).click()
  await expect(search).toHaveValue('Jan')
  await expect(page.locator('tbody tr')).toHaveCount(1)
  await page.evaluate(() => window.mount('plan'))
  await page.getByTitle('Upravit přijatou platbu').click()
  await expect(page.getByLabel('Částka v Kč')).toHaveValue('15000')
  await page.getByLabel('Částka v Kč').fill('14000')
  await page.getByTitle('Uložit opravu').click()
  await expect
    .poll(() => page.evaluate(() => window.savedReceipt))
    .toMatchObject({ p_op: 'correct', p: { receipt: 'test', amount: '14000', expectedPaid: 15000 } })
  await expect(page.getByTitle('Opravit úhradu')).toBeEnabled()
  await page.getByTitle('Nová úhrada').click()
  await expect(page.getByLabel('Částka v Kč')).toHaveValue('6000')
  await expect(page.getByLabel('Předepsáno')).not.toBeEditable()
  await expect(page.getByText('Plně uhrazeno')).toBeVisible()
  await page.getByLabel('Částka v Kč').fill('5000')
  await expect(page.locator('output')).toContainText(/Zbývá doplatit 1\s000/)
  await page.getByLabel('Částka v Kč').fill('6800')
  await expect(page.locator('output')).toContainText('Přeplatek 800')
  await page.evaluate(()=>window.firstPayment())
  await expect(page.getByLabel('Částka v Kč')).toHaveValue('21000')
  await expect(page.getByLabel('Způsob úhrady')).toBeVisible()
  await page.getByLabel('Datum úhrady').fill('2019-12-17')
  await expect(page.locator('output')).toContainText('Přeplatek 800')
  await page.getByLabel('Částka v Kč').fill('20200')
  await expect(page.locator('output')).toContainText('Plně uhrazeno')
  await page.getByLabel('Datum úhrady').fill('2019-12-18')
  await expect(page.locator('output')).toContainText('Zbývá doplatit 800')
  await page.evaluate(()=>{window.confirm=()=>true;if(!crypto.randomUUID)crypto.randomUUID=()=>'12345678-0000-4000-8000-012345678901';window.mount('quick')})
  await page.getByText('Přijmout platbu',{exact:true}).click()
  await page.getByText('Eva',{exact:true}).click()
  await expect(page.getByLabel('Částka v Kč')).toHaveValue('6000')
  await page.getByTitle('Přidat úhradu').click()
  await expect(page.locator('output')).toHaveText(/^Potvrzení [a-f0-9-]{36}$/)
  await page.evaluate(()=>window.forwardFixture())
  await page.locator('tbody tr').filter({hasText:'06/2020'}).first().click()
  await page.getByTitle('Zapsat úhradu').click()
  await page.getByLabel('Částka v Kč').fill('3000')
  await page.getByLabel('Jak použít přeplatek?').selectOption('on')
  await page.getByTitle('Přidat úhradu').click()
  await expect(page.getByLabel('Použít na období')).toHaveValue('later')
  await expect(page.getByLabel('Částka v Kč')).toHaveValue('1000')
  await page.getByText('Ponechat přeplatek').click()
  await page.evaluate(()=>window.accountFixture())
  await expect(page.getByText('Eva',{exact:true}).first()).toBeVisible()
  await page.evaluate(()=>window.mount('quick'))
  await expect(overdue).toContainText('K prověření navíc · 1')
  await expect(overdue.locator('strong')).toHaveText('0,00 Kč')
  await overdue.click()
  await page.getByText('Prověřit',{exact:true}).click()
  await expect(page.getByLabel('Použít na období')).toHaveValue('june')
  expect(await page.evaluate(()=>window.allocation)).toBeUndefined()
  await page.getByText('Ponechat přeplatek').click()
  expect(await page.evaluate(()=>window.allocation)).toBeUndefined()
  await page.evaluate(()=>window.mount('main'))
  await page.getByTitle('Kontrola nedoplatků a přeplatků').click()
  await expect(page.locator('tbody tr')).toHaveCount(2)
  await expect(page.locator('tbody button')).toHaveCount(0)
  await page.locator('tbody tr').first().click()
  await page.getByTitle('Saldo a započtení').click()
  await expect(page.getByLabel('Částka v Kč')).toHaveValue('2000')
  await page.getByTitle('Potvrdit započtení').click()
  await expect.poll(()=>page.evaluate(()=>window.allocation)).toEqual({p_source:'oct',p_target:'june',p_receipt:'bank',p_amount:2000,p_undo:null})
  await expect(page.getByText('Bez dluhu po splatnosti')).toBeVisible()
  const movements=page.locator('table').filter({hasText:'Na období'})
  await expect(movements.locator('tbody tr')).toHaveCount(1)
  await page.getByLabel('Zobrazit zrušené (1)',{exact:true}).check()
  await expect(movements.locator('tbody tr')).toHaveCount(2)
  await expect(movements.getByTitle('Vrátit započtení')).toHaveCount(1)
  await page.getByTitle('Zpět').click()
  await page.getByLabel('Zobrazit i započtené').check()
  const june = page.locator('tbody tr').filter({has:page.getByRole('cell',{name:'06/2020',exact:true})})
  await expect(june).toContainText('Uhrazeno pozdě')
  await expect(june.locator('td').nth(3)).toContainText('2 000,00 Kč')
  await expect(june.locator('td').nth(5)).toContainText('0,00 Kč')
  await expect(june).toContainText('Z 10/2020 · 2 000,00 Kč')
  await expect(page.locator('tbody tr').last().locator('td').nth(4)).toContainText('2 000,00 Kč')
  await june.click()
  await page.getByTitle('Zobrazit úhrady').click()
  await expect(page.locator('tbody tr')).toHaveCount(2)
  await expect(page.getByText('Uhrazeno přeplatkem platby 10/2020 · 14.10.2020')).toBeVisible()
  await expect(page.getByTitle('Potvrzení o přijetí platby')).toBeDisabled()
  const registry = ts.transpileModule(fs.readFileSync(path.join(root,'app/UI/CommonActions.tsx'),'utf8'), {
    compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,target:ts.ScriptTarget.ES2020}
  }).outputText
  await page.addScriptTag({content:'window.registry={};(function(exports){'+registry+'\n})(window.registry)'})
  await page.evaluate(() => {
    document.querySelector('main').dataset.viewUser='test'
    window.shellActions = window.registry.createListActions(ids=>{window.actions=ids},()=>{},fn=>{window.invoke=fn})
    window.mount('main')
  })
  await expect(page.getByText('Zobrazit archivní',{exact:true})).toBeVisible()
  await expect(page.getByTitle('Roční přehled')).toHaveCount(0)
  await expect.poll(()=>page.evaluate(()=>window.actions)).toContain('rentYear')
  await expect.poll(()=>page.evaluate(()=>window.actions)).toContain('rentPay')
  await page.evaluate(()=>window.invoke('rentPay'))
  await expect(page.getByRole('heading',{name:'Přijmout platbu'})).toBeVisible()
  await expect(page.getByRole('searchbox',{name:'Nájemník nebo jednotka'})).toBeVisible()
  await page.evaluate(()=>window.invoke('close'))
  await expect.poll(()=>page.evaluate(()=>window.actions)).toContain('rentYear')
  await page.locator('tbody tr').first().click()
  await expect.poll(()=>page.evaluate(()=>window.actions)).toContain('rentAttachments')
  await page.evaluate(()=>window.invoke('rentYear'))
  await expect.poll(()=>page.evaluate(()=>window.actions)).not.toContain('rentYear')
  await page.evaluate(()=>window.invoke('close'))
  await expect.poll(()=>page.evaluate(()=>window.actions)).toContain('rentYear')

  expect(await page.evaluate(()=>window.actions)).not.toContain('rentReload')
  await page.evaluate(()=>{window.failRead=true; window.dispatchEvent(new Event('focus'))})
  await expect(page.getByRole('alert')).toContainText('nepodařilo načíst')
  await page.evaluate(()=>{window.failRead=false;window.accountFixture(true)})
  await page.getByTitle('Obnovit',{exact:true}).click()
  await expect(page.locator('tbody tr')).toHaveCount(3)
  await page.getByTitle('Filtr – Stav',{exact:true}).click()
  await page.getByLabel('Přeplatek',{exact:true}).uncheck()
  await page.getByRole('button',{name:'Použít',exact:true}).click()
  await expect(page.locator('tbody tr')).toHaveCount(2)
  await page.locator('tbody tr').first().click()
  await page.evaluate(()=>window.invoke('rentPay'))
  await expect(page.getByLabel('Částka v Kč')).toHaveValue('2000')
  const before=await page.evaluate(()=>{window.dispatchEvent(new Event('focus'));return window.reads})
  await page.waitForTimeout(250)
  expect(await page.evaluate(()=>window.reads)).toBe(before)
  await page.getByTitle('Přidat úhradu').click()
  await page.getByTitle('Zpět',{exact:true}).first().click()
  await expect(page.getByLabel('Zrušit všechny filtry sloupců')).toBeVisible()
  await expect(page.locator('.generic-type__row--selected')).toContainText('07/2020')

  await page.getByLabel('Zrušit všechny filtry sloupců').click()
  await page.evaluate(()=>window.handoverFixture())
  await expect(page.locator('tbody').getByText('Jan')).toBeVisible()
  await page.locator('tbody tr').filter({hasText:'07/2020'}).click()
  await page.evaluate(()=>window.invoke('rentAccount'))
  await page.getByTitle('Převody mezi smlouvami').click()
  await page.getByLabel('Předpis pro přijetí doplatku').selectOption('oct')
  await page.getByLabel('Částka návrhu v Kč').fill('400')
  await page.getByTitle('Uložit návrh převodu').click()
  await expect(page.getByText('Návrh bez vlivu na saldo')).toBeVisible()
  await expect(page.getByText(/Do započtení zůstává dluh/)).toBeVisible()

})

test('060 • plán EL na telefonu, výběr měsíců a samostatné schválení', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 720 })
  await page.setContent('<main></main>')
  await loadLinks(page)
  for (const name of ['react', 'react-dom'])
    await page.addScriptTag({
      path: path.join(root, 'node_modules', name, 'umd', name + '.production.min.js'),
    })
  for (const file of [
    'styles/components/ListView.css',
    'styles/components/CommonActions.css',
    'modules/060-smlouva/components/sheet-plan.css',
  ])
    await page.addStyleTag({ path: path.join(root, 'app', file) })
  await page.evaluate(() => {
    const rows = ['01', '02', '03'].map((m, i) => ({
      id: m,
      period: '2026-' + m + '-01',
      rent: 900,
      services: 100,
      paid: 0,
      valid: true,
      confirmed: i === 2,
      sheet_number: 1,
      cislo_smlouvy: 'S-1',
      tenant_name: 'Eva',
      unit_name: 'Byt',
      property_name: 'Dům',
      owner_name: 'Majitel',
      full: true,
      due: '2025-12-25',
    }))
    const supabase = {
      rpc: async (_, args) => {
        if (_ === 'bill_info') return { data: { actor: 'Tester', history: [] } }
        if (args.p_op === 'read')
          return {
            data: {
              sheet: args.p_sheet,
              status: args.p_sheet==='past'?'archived':'active',
              finance:true,ended:args.p_sheet==='past',plan_only:args.p_sheet==='past',
              start: '2026-01-01',
              end: '2026-12-31',
              day: 25,
              rows: args.p_sheet==='empty'?[]:rows,
              events: [
                { op: 'approve', date: '2026-03-01T10:00:00Z', before: rows[2], after: rows[2] },
                { op: 'generate', date: '2026-01-01T10:00:00Z', after: rows[0] },
              ],
              rent: 900,
              services: 100,
            },
          }
        window.last = args
        return { data: 1 }
      },
    }
    window.require = (n) =>
      n.includes('billLinks')
        ? window.billLinks
        : n === 'react'
          ? window.React
          : n.includes('ListView')
            ? window.ListView
            : n.includes('DetailTabs')
              ? window.DetailTabs
              : n.includes('BillForm')
                ? window.BillForm
                : { supabase, getIcon: () => '◆' }
  })
  for (const file of [
    'UI/ListView.tsx',
    'UI/DetailTabs.tsx',
    'modules/060-smlouva/components/BillForm.tsx',
    'modules/060-smlouva/components/SheetPlan.tsx',
  ]) {
    await page.evaluate(() => {
      window.exports = {}
    })
    await page.addScriptTag({
      content:
        '(function(){' +
        ts.transpileModule(fs.readFileSync(path.join(root, 'app', file), 'utf8'), {
          compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            jsx: ts.JsxEmit.React,
            esModuleInterop: true,
            target: ts.ScriptTarget.ES2020,
          },
        }).outputText +
        '\n})();',
    })
    if (file.includes('DetailTabs'))
      await page.evaluate(() => {
        window.DetailTabs = window.exports.default
      })
    if (file.includes('BillForm'))
      await page.evaluate(() => {
        window.BillForm = window.exports.default
      })
    if (file.includes('ListView'))
      await page.evaluate(() => {
        window.ListView = window.exports.default
      })
    if (file.includes('ListView.tsx')) await loadPaymentUI(page)
  }
  await page.evaluate(() =>
    window.ReactDOM.createRoot(document.querySelector('main')).render(
      window.React.createElement(window.exports.default, { id: 'a' }),
    ),
  )
  const tools=page.locator('.sheet-plan .common-actions button[title]')
  const rects=()=>tools.evaluateAll(nodes=>nodes.map(el=>{const r=el.getBoundingClientRect();return [r.x,r.y,r.width,r.height]}))
  expect(await tools.count()).toBeGreaterThan(2)
  const beforeHover=await rects()
  await tools.first().hover()
  await page.waitForTimeout(200)
  expect(await rects()).toEqual(beforeHover)
  await expect(page.locator('tbody tr')).toHaveCount(3)
  await expect(page.getByText('Historie předpisu')).toHaveCount(0)
  await page.getByText('03/2026', { exact: true }).click()
  await expect(page.getByLabel('Schváleno dne')).toHaveValue(/11:00:00/)
  await expect(page.getByLabel('Schválil')).toHaveValue('Tester')
  await page.getByText('Vazby', { exact: true }).click()
  await expect(page.getByLabel('Nájemník')).toHaveValue('Eva')
  await page.getByText('Základní údaje', { exact: true }).click()
  await expect(page.getByTitle('Připravit předpis k odeslání')).toBeVisible()
  await page.getByTitle('Odschválit').click()
  await expect(page.getByLabel('Důvod změny')).toHaveAttribute('required', '')
  await expect(page.getByTitle('Historie plánu')).toHaveCount(0)
  await page.getByTitle('Zpět').click()
  const approvedRow = page.locator('tbody tr').last()
  for (const value of ['11:00:00', 'S-1', 'EL1', 'Eva', 'Byt', 'Dům', 'Majitel'])
    await expect(approvedRow).toContainText(value)
  await expect(page.locator('tbody tr').first()).not.toContainText('11:00:00')
  await page.locator('thead').getByLabel('Všechny viditelné návrhy').check()
  await expect(page.locator('tbody :checked')).toHaveCount(2)
  await expect(page.getByText('Vybráno 2', { exact: true })).toBeVisible()
  await page.getByTitle('Nastavit součty').click()
  await page.getByLabel('Součty', { exact: true }).selectOption('off')
  await expect(page.getByText('Vybráno 2', { exact: true })).toHaveCount(0)
  await page.getByTitle('Schválit vybrané').click()
  const review = page.locator('form')
  await expect(review.locator('tbody tr')).toHaveCount(2)
  await expect(review.locator('thead')).toContainText('Nájemné')
  await expect(review.locator('thead')).toContainText('Služby')
  await expect(review.locator('.listview__toolbar')).toContainText(/Ke schválení.*2.*2\s000/)
  await expect(review.locator('.listview__toolbar button[type=submit]')).toBeVisible()
  await page.getByTitle('Zpět').click()
  await page.getByLabel('Vybrat 02/2026').uncheck()
  await page.getByTitle('Schválit vybrané').click()
  await expect(page.locator('form')).toBeVisible()
  await page.getByTitle('Schválit vybrané').click()
  await expect.poll(() => page.evaluate(() => window.last?.p.ids)).toEqual(['01'])
  await page.getByTitle('Vytvořit plán').click()
  await expect(page.getByLabel('Rozsah')).toHaveValue('all')
  await page.getByTitle('Vytvořit plán').click()
  await expect.poll(() => page.evaluate(() => window.last.p_op)).toBe('generate')
  expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(375)
  await page.evaluate(()=>{
    const node=document.createElement('aside')
    document.body.appendChild(node)
    window.ReactDOM.createRoot(node).render(window.React.createElement(window.exports.default,{id:'empty',readOnly:false}))
  })
  await expect(page.locator('aside').getByLabel('Rozsah')).toHaveValue('all')
  await page.locator('aside').getByTitle('Vytvořit plán').click()
  await expect.poll(()=>page.evaluate(()=>window.last.p_sheet)).toBe('empty')
  await page.evaluate(()=>{
    const node=document.createElement('article')
    document.body.appendChild(node)
    window.ReactDOM.createRoot(node).render(window.React.createElement(window.exports.default,{id:'past',readOnly:false}))
  })
  const past=page.locator('article').last()
  await expect(past.getByLabel('Vybrat 01/2026')).toBeEnabled()
  await expect(past.getByTitle('Uzavřít vypořádání EL')).toBeVisible()
  await past.getByText('03/2026',{exact:true}).click()
  await expect(past.getByTitle('Zapsat úhradu')).toBeEnabled()
})

test('060 • EL1, přepnutí do plánu, koncept a zavření oběma cestami', async ({ page }) => {
  await page.setContent('<main></main>')
  for (const name of ['react', 'react-dom'])
    await page.addScriptTag({
      path: path.join(root, 'node_modules', name, 'umd', name + '.production.min.js'),
    })
  await page.evaluate(() => {
    const el = window.React.createElement
    const toast = {
      showSuccess() {},
      showWarning() {},
      showError(message) {
        throw Error(message)
      },
    }
    const api = {
      supabase:{rpc:async (fn,p)=>{
        if(fn==='sheet_people'){window.people=p.selected;return {data:2}}
        if(fn==='sheet_plan'){
          if(p.p_op==='generate'){window.newPlan=p.p;return {data:12}}
          return {data:{rule:null,start:'2026-06-01',end:'2027-05-31',day:25,status:'active'}}
        }
        window.savedRule=p.settings
        return {data:null}
      }},
      getEvidenceSheet: async () => ({
        contract_id: 'c',
        sheet_number: 1,
        id: 'a',
        status: 'active',
        rent_amount: 100,total_persons:2,
      }),
      listEvidenceSheets: async () => window.drafts,
      listTenantUsers: async()=>[{id:'u',first_name:'Eva',last_name:'Test'}],
      listEvidenceSheetUsers: async () => (window.people||[]).map(tenant_user_id=>({tenant_user_id})),
      listEvidenceSheetServices: async () => [],
      createEvidenceSheetDraft: async (params) => {
        window.copied = params.copyFromId || null
        window.created++
        return { id: 'new' }
      },
    }
    window.drafts = []
    window.created = 0
    window.closedCount = 0
    window.exports = {}
    window.require = (n) =>
      n === 'react'
        ? window.React
        : n.includes('logger')
          ? () => console
          : n.endsWith('/ListView') ? window.peopleList
          : n.includes('DetailView')
            ? (p) => (p.initialActiveId === 'paymentPlan' ? p.ctx.paymentPlanContent : el('div',{},p.ctx.detailContent,p.ctx.usersContent))
            : n.includes('EvidenceSheetUsersTab')?window.peopleModule:n.includes('EvidenceSheetDetailForm')?window.formModule:n.includes('SheetPlan')
              ? (p) => el('output', {}, p.readOnly ? 'read' : 'edit')
              : n.startsWith('.')
                ? () => null
                : {
                    ...api,
                    evidenceStatus: () => 'Aktivní',
                    getIcon: () => '*',
                    useToast: () => toast,
                    formatDateTime: () => '',
                  }
  })
  await page.addScriptTag({content:'(function(exports){'+ts.transpileModule(fs.readFileSync(path.join(root,'app/UI/ListView.tsx'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,esModuleInterop:true,target:ts.ScriptTarget.ES2020}}).outputText+'\nwindow.peopleList=exports;})({});'})
  await page.addScriptTag({content:'(function(exports){'+ts.transpileModule(fs.readFileSync(path.join(root,'app/modules/060-smlouva/components/EvidenceSheetUsersTab.tsx'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,esModuleInterop:true,target:ts.ScriptTarget.ES2020}}).outputText+'\nwindow.peopleModule=exports;})({});'})
  await page.addScriptTag({content:'(function(exports){'+ts.transpileModule(fs.readFileSync(path.join(root,'app/modules/060-smlouva/components/EvidenceSheetDetailForm.tsx'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,esModuleInterop:true,target:ts.ScriptTarget.ES2020}}).outputText+'\nwindow.formModule=exports;})({});'})
  await page.addScriptTag({
    content:
      '(function(){' +
      ts.transpileModule(
        fs.readFileSync(path.join(root, 'app/modules/060-smlouva/components/EvidenceSheetModal.tsx'), 'utf8'),
        {
          compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            jsx: ts.JsxEmit.React,
            esModuleInterop: true,
            target: ts.ScriptTarget.ES2020,
          },
        },
      ).outputText +
      '\n})();',
  })
  await page.evaluate(() => {
    const register = (fn) => {
      window.invoke = fn
    }
    function Test() {
      const [readOnly, change] = window.React.useState(true)
      return window.React.createElement(window.exports.default, {
        contractId: 'c',
        sheetId: 'a',tenantId:'tenant',
        readOnly,
        onEdit: () => change(false),
        onClose: () => window.closedCount++,
        onSheetCreated: (id) => (window.opened = id),
        onRegisterCommonActions: (a) => (window.actions = a),
        onRegisterCommonActionsState: () => {},
        onRegisterCommonActionHandler: register,
      })
    }
    window.ReactDOM.createRoot(document.querySelector('main')).render(window.React.createElement(Test))
  })
  await expect(page.getByTitle('Upravit')).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => window.actions)).toEqual(['add', 'duplicate', 'edit', 'close'])
  await page.evaluate(() => window.invoke('edit'))
  await page.getByLabel('Eva Test').check()
  await page.evaluate(()=>window.invoke('save'))
  await expect.poll(()=>page.evaluate(()=>window.people)).toEqual(['u'])
  await expect(page.getByLabel('Eva Test')).toBeChecked()
  await page.getByLabel('Poskytovat bonus').check()
  await expect(page.getByLabel('Den bonusu v předchozím měsíci')).toHaveValue('17')
  await page.getByLabel('Bonus v Kč').fill('80')
  await page.evaluate(()=>window.invoke('save'))
  await expect.poll(()=>page.evaluate(()=>window.savedRule?.amount)).toBe(80)
  await expect(page.getByTitle('Připravit měsíční předpisy')).toHaveCount(0)
  await page.getByLabel('Při uložení vytvořit chybějící předpisy').check()
  await page.evaluate(()=>window.invoke('save'))
  await expect.poll(()=>page.evaluate(()=>window.newPlan?.from)).toBe('2026-06')
  expect(await page.evaluate(()=>window.newPlan.day)).toBe(25)
  await expect.poll(()=>page.evaluate(()=>window.actions)).toEqual(['add','duplicate','close'])
  await page.evaluate(()=>window.invoke('duplicate'))
  await expect.poll(() => page.evaluate(() => window.copied)).toBe('a')
  await page.evaluate(()=>window.invoke('add'))
  await expect.poll(() => page.evaluate(() => window.copied)).toBeNull()
  await expect.poll(() => page.evaluate(() => window.opened)).toBe('new')
  await page.evaluate(() => {
    window.drafts = [{ id: 'existing', status: 'draft' }]
    window.invoke('add')
  })
  await expect.poll(() => page.evaluate(() => window.opened)).toBe('existing')
  expect(await page.evaluate(() => window.created)).toBe(2)
  await page.evaluate(() => window.invoke('close'))
  expect(await page.evaluate(() => window.closedCount)).toBe(1)
})

test('060 • pokračování smlouvy a přehled EL za vybraný rok', async ({ page }) => {
  await page.setContent('<main></main>')
  for (const name of ['react', 'react-dom'])
    await page.addScriptTag({
      path: path.join(root, 'node_modules', name, 'umd', name + '.production.min.js'),
    })
  await page.evaluate(() => {
    const row = {
      id: 'a',
      number: 'S1',
      status: 'active',
      valid_from: '2025-03-01',
      valid_to: '2026-04-30',
      start: '2025-03-01',
      end: '2026-04-30',
      sheet_number: 2,
      rent_amount: 20000,
      months: ['01', '02', '03', '04'].map((x) => '2026-' + x + '-01'),
    }
    const supabase = {
      auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
      rpc: async (_, args) => ({
        data: args.scope.archive ? [row, { ...row, id: 'b', sheet_number: 1, is_archived: true }] : [row],
      }),
    }
    window.require = (n) =>
      n === 'react'
        ? window.React
        : n.endsWith('ListView')
          ? window.ListView
          : n.includes('evidenceStatus')
            ? window.evidenceStatus
            : n.includes('Drawer')
              ? () => null
              : {
                  getIcon: () => '*',
                  supabase,
                  listEvidenceSheets: async () => [
                    row,
                    { ...row, id: 'draft', status: 'draft', sheet_number: 3 },
                  ],
                  loadViewPrefs: async () => ({}),
                  applyColumnPrefs: (c) => c,
                }
    window.app = window.ReactDOM.createRoot(document.querySelector('main'))
  })
  for (const file of [
    'UI/ListView.tsx',
    'lib/evidenceStatus.ts',
    'modules/060-smlouva/components/ContinueContract.tsx',
    'modules/060-smlouva/tiles/EvidenceIndex.tsx',
  ]) {
    await page.evaluate(() => {
      window.exports = {}
    })
    await page.addScriptTag({
      content:
        '(function(){' +
        ts.transpileModule(fs.readFileSync(path.join(root, 'app', file), 'utf8'), {
          compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            jsx: ts.JsxEmit.React,
            esModuleInterop: true,
            target: ts.ScriptTarget.ES2020,
          },
        }).outputText +
        '\n})();',
    })
    await page.evaluate((file) => {
      if (file.includes('ListView')) window.ListView = window.exports.default
      if (file.includes('evidenceStatus')) window.evidenceStatus = window.exports
      if (file.includes('ContinueContract')) window.Continue = window.exports.default
    }, file)
  }
  await page.evaluate(() =>
    window.app.render(
      window.React.createElement(window.Continue, {
        source: { id: 's', datumKonec: '2026-04-30', cisloSmlouvy: 'S1' },
        onStart: (next, meta) => {
          window.result = { next, meta }
        },
      }),
    ),
  )
  await expect(page.getByLabel('Převzít EL2 jako koncept EL1')).toBeChecked()
  await page.getByTitle('Připravit smlouvu').click()
  const result = await page.evaluate(() => window.result)
  expect(result.next.datumZacatek).toBe('2026-05-01')
  expect(result.next.cisloSmlouvy).toBe('')
  expect(result.meta.continuation_options).toMatchObject({
    sourceSheet: 'a',
    services: true,
    people: true,
    documents: [],
  })
  await page.evaluate(() => window.app.render(window.React.createElement(window.exports.default)))
  await expect(page.locator('tbody tr')).toHaveCount(1)
  await page.getByLabel('Rok plánu').selectOption('2026')
  await expect(page.locator('tbody')).toContainText('4 / 4')
  await page.getByLabel('Zobrazit archivní').check()
  await expect(page.locator('tbody tr')).toHaveCount(2)
  await expect(page.locator('tbody')).toContainText('Archivovaný')
})
test('080 • vystavení potvrzení a ruční opakované odeslání bez sítě', async ({ page, request }) => {
  expect((await request.post('/api/receipt-document')).status()).toBe(401)
  await page.setContent('<main></main>')
  for (const name of ['react', 'react-dom'])
    await page.addScriptTag({
      path: path.join(root, 'node_modules', name, 'umd', name + '.production.min.js'),
    })
  await page.evaluate(() => {
    const sample = {
      payer: 'Eva Bílá',
      recipient: 'Jan Novák',
      date: '2026-05-28',
      period: '2026-06-01',
      amount: 100,
      method: 'bank',
      unit: 'Byt 1',
      kind: 'Částečná úhrada',
    }
    const info = {
      source: sample,
      balance: 50,
      due: '2026-05-25',
      mail: true,sender:'Owner <owner@example.invalid>',reply:{name:'Agent',email:'agent@example.invalid'},
      eligible: true,
      history: [],
      contact: 'test@example.invalid',
      qr: true,
      bank: { iban: 'test', vs: '001' },
    }
    window.mails = []
    window.fetch = async (_, options) => {
      const x = JSON.parse(options.body)
      if (x.op === 'preview') return new Response('PDF')
      if (x.op === 'issue')
        Object.assign(info, {
          current: 'doc',
          filename: 'a.pdf',
          number: 'P1',
          issued: '2026-06-01',
          snapshot: sample,
        })
      if (x.op === 'send') {
        window.mails.push(x)
        info.history.push({ id: 'doc', state: 'accepted', at: '2026-06-01' })
        return Response.json({ state: 'accepted' })
      }
      return Response.json(info)
    }
    window.confirm = () => true
    if (!crypto.randomUUID) crypto.randomUUID = () => String(window.mails.length)
    window.require = (n) =>
      n === 'react'
        ? window.React
        : n.includes('receiptText')
          ? window.receiptText
          : n.includes('ListView')
            ? window.ListView
            : {
                getIcon: () => '*',
                getAttachmentSignedUrl: async () => URL.createObjectURL(new Blob(['PDF'])),
                supabase: {
                  auth: { getSession: async () => ({ data: { session: { access_token: 'test' } } }) },
                },
              }
  })
  for (const [name, file] of [
    ['receiptText', 'lib/receiptText'],
    ['ListView', 'UI/ListView'],
    ['ReceiptDocument', 'modules/080-platby/tiles/ReceiptDocument'],
  ]) {
    const code = ts.transpileModule(
      fs.readFileSync(path.join(root, 'app', file + '.' + (name === 'receiptText' ? 'ts' : 'tsx')), 'utf8'),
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
      content: '(function(exports){' + code + '\nwindow.' + name + '=exports.default||exports;})({});',
    })
  }
  await page.evaluate(() =>
    window.ReactDOM.createRoot(document.querySelector('main')).render(
      window.React.createElement(window.ReceiptDocument, { id: 'x', changed: () => {} }),
    ),
  )
  await page.setViewportSize({width:375,height:720})
  await page.addStyleTag({path:path.join(dir,'rent.css')})
  await expect(page.getByLabel('Plátce')).toHaveValue('Eva Bílá')
  await expect(page.getByLabel('Částka')).not.toBeEditable()
  await expect(page.locator('header').getByTitle('Zavřít potvrzení')).toBeVisible()
  await page.getByTitle('Vystavit a uložit PDF').click()
  await page.getByTitle('Připravit e-mail').click()
  await expect(page.getByLabel('Předmět')).toHaveValue(/částečné úhradě/)
  await expect(page.getByLabel('Odpovědi na')).toHaveValue('agent@example.invalid')
  await page.getByLabel('Přiložit QR na doplatek').check()
  await expect(page.getByText(/po splatnosti/)).toHaveCount(0)
  await page.getByLabel('Uvést opoždění').check()
  expect(await page.evaluate(() => window.mails.length)).toBe(0)
  await page.getByTitle('Odeslat e-mail').click()
  await expect(page.getByTitle('Odeslat znovu')).toBeVisible()
  await page.getByTitle('Odeslat znovu').click()
  await page.getByTitle('Odeslat e-mail').click()
  await expect(page.getByText(/Odesláno 2×/)).toBeVisible()
  const mails = await page.evaluate(() => window.mails)
  expect(mails.map((x) => x.doc)).toEqual(['doc', 'doc'])
  expect(mails[0].body).toContain('po splatnosti')
  expect(mails[0].qr).toBe(true)
  expect(mails[1].qr).toBe(false)
})

test('080 • veřejný odkaz a místní porovnání souboru bez přihlášení', async ({page})=>{
  const token='x'.repeat(43)
  const calls=[]
  await page.route('**/api/overeni',route=>{
    const p=route.request().postDataJSON()
    calls.push(p)
    return route.fulfill({json:{state:'valid',number:'TEST',amount:123,issued:'2026-03-01',date:'2026-02-25',period:'2026-03-01',kind:'Doplatek',matches:p.file?false:null}})
  })
  await page.goto('/overeni#'+token)
  await expect(page.getByRole('heading',{name:'Platné potvrzení'})).toBeVisible()
  await page.locator('input[type=file]').setInputFiles({name:'test.pdf',mimeType:'application/pdf',buffer:Buffer.from('test')})
  await expect(page.getByRole('heading',{name:/neshoduje/})).toBeVisible()
  expect(calls.at(-1)).toEqual({token,file:require('node:crypto').createHash('sha256').update('test').digest('hex')})
  await page.getByText('Ověřit jiný doklad').click()
  await expect(page.getByRole('heading',{name:'Ověření potvrzení'})).toBeVisible()
})

test('080 • podklady k předpisu a výběr vody pro roční vyúčtování',async({page})=>{
  await page.setContent('<main></main>')
  for(const name of ['react','react-dom'])await page.addScriptTag({path:path.join(root,'node_modules',name,'umd',name+'.production.min.js')})
  await page.evaluate(()=>{
    const src={target:'a',today:'2027-01-01',year:2027,unit:'Byt',owner:'Majitel',tenant:'Nájemník',reply:{name:'Správce',email:'agent@example.invalid'},email:'test@example.invalid',bank:null,rows:[{id:'a',valid:true,period:'2027-02-01',due:'2027-01-25',rent:200,services:100,balance:300,paid:0,lines:[{name:'Voda',amount:100}]}],items:[]}
    window.fetch=async(_,options)=>{
      const x=JSON.parse(options.body)
      if(x.op==='test'){window.selfTest=x;return Response.json({state:'accepted'})}
      if(x.op==='send'){window.sent=x;return Response.json({state:'accepted'})}
      if(x.op==='costs')src.items=x.items
      if(x.op==='download'){window.downloaded=x.ticket;return new Response('PDF')}
      return Response.json({src,history:window.sent?[{id:'stored',subject:'Předpis platby · 02/2027',issued:'2027-01-01',status:'accepted'}]:[],stamp:'1',from:'Test <sender@example.invalid>'})
    }
    window.require=n=>n==='react'?window.React:n.includes('DetailTabs')?window.tabs:n.includes('ListView')?()=>null:n.includes('receiptText')?window.text:n.includes('statements')?window.model:{getIcon:()=>'*',supabase:{auth:{getSession:async()=>({data:{session:{access_token:'fake'}}})}}}
  })
  for(const [name,file] of [['tabs','UI/DetailTabs.tsx'],['text','lib/receiptText.ts'],['model','lib/statements.ts'],['statementView','modules/080-platby/tiles/Statements.tsx']]){
    const code=ts.transpileModule(fs.readFileSync(path.join(root,'app',file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,esModuleInterop:true,target:ts.ScriptTarget.ES2022}}).outputText
    await page.addScriptTag({content:'(function(exports){'+code+'\nwindow.'+name+'=exports;})({});'})
  }
  await page.evaluate(()=>window.ReactDOM.createRoot(document.querySelector('main')).render(window.React.createElement(window.statementView.default,{id:'a',close:()=>{}})))
  await expect(page.getByLabel('Text e-mailu')).toHaveValue(/300/)
  await expect(page.getByText(/Bez platebního QR/)).toBeVisible()
  await expect(page.getByTitle('Náhled PDF')).toBeEnabled()
  await expect(page.locator('header .common-actions button')).toHaveCount(5)
  await page.getByRole('tab',{name:'Vyúčtování'}).click()
  await page.getByRole('checkbox',{name:'Voda'}).check()
  await page.getByLabel('Voda cost').fill('90')
  await page.getByTitle('Uložit náklady a výběr služeb').click()
  await expect(page.getByText('Náklady uloženy.')).toBeVisible()
  await expect(page.getByLabel('Text e-mailu')).toHaveValue(/Nedoplatek 290/)
  await page.getByRole('tab',{name:'Předpis'}).click()
  const send=page.getByTitle('Odeslat předpis e-mailem')
  await expect(page.getByLabel('Adresát')).toHaveAttribute('readonly','')
  await expect(page.getByLabel('Adresát')).toHaveValue('test@example.invalid')
  const selfTest = page.getByTitle('Odeslat test sobě')
  await selfTest.click()
  await expect(page.getByRole('status').filter({hasText:'Test na vlastní e-mail'})).toBeVisible()
  expect(await page.evaluate(()=>window.selfTest)).not.toHaveProperty('to')
  expect(await page.evaluate(()=>window.sent)).toBeUndefined()

  await send.click()
  await expect.poll(()=>page.evaluate(()=>window.sent?.to)).toBe('test@example.invalid')
  await expect(page.getByRole('tab',{name:'Historie'})).toHaveAttribute('aria-selected','true')
  await page.getByRole('tab',{name:'Předpis'}).click()
  await expect(send).toHaveCount(0)
  await expect(selfTest).toBeEnabled()
  await page.getByTitle('Připravit předpis k odeslání').click()
  await expect(page.getByLabel('Adresát nového předpisu')).toHaveValue('test@example.invalid')
  await expect(send).toBeEnabled()
  expect(await page.evaluate(()=>window.sent.to)).toBe('test@example.invalid')
  await page.getByTitle('Historie předpisu').click()
  await expect(page.getByRole('tab',{name:'Historie'})).toHaveAttribute('aria-selected','true')
  await page.getByRole('tab',{name:'Předpis'}).click()
  await page.getByTitle('Otevřít uložené PDF').click()
  await expect.poll(()=>page.evaluate(()=>window.downloaded)).toBe('stored')
  await expect(page.getByTitle('Vystavit a uložit do historie')).toHaveCount(0)
})

test('Společná tabulka • sloupce a ovládání na telefonu, dvousloupcový formulář na počítači', async ({page})=>{
  await page.setViewportSize({width:375,height:720})
  await page.setContent('<main></main><section class="detail-form__grid detail-form__grid--narrow"><input><input></section>')
  for(const name of ['react','react-dom'])await page.addScriptTag({path:path.join(root,'node_modules',name,'umd',name+'.production.min.js')})
  for(const name of ['DetailForm','ListView','ListViewColumnsDrawer'])await page.addStyleTag({path:path.join(root,'app/styles/components',name+'.css')})
  await page.evaluate(()=>{
    window.process={env:{}}
    window.require=n=>n==='react'?window.React:n.includes('ColumnsDrawer')?window.drawer:n.includes('viewPrefs')?
      {...window.prefs,loadViewPrefs:async()=>window.saved||{},saveViewPrefs:async(k,p)=>{window.saved=p}}:{getIcon:()=>'*'}
  })
  for(const [name,file] of [['prefs','lib/services/viewPrefs.ts'],['drawer','UI/ListViewColumnsDrawer.tsx'],['list','UI/ListView.tsx']]){
    const code=ts.transpileModule(fs.readFileSync(path.join(root,'app',file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,esModuleInterop:true,target:ts.ScriptTarget.ES2022}}).outputText
    await page.addScriptTag({content:'(function(exports){'+code+'\nwindow.'+name+'=exports;})({});'})
  }
  await page.evaluate(()=>{
    const el=window.React.createElement
    window.ReactDOM.createRoot(document.querySelector('main')).render(el(window.list.default,{
      settingsKey:'test',filterValue:'',onFilterChange:()=>{},toolbarRightSlot:el('button',{},'Upravit záznam'),
      columns:['Jednotka','Periodicita vyúčtování'].map(key=>({key,label:key,width:220})),rows:[{id:1,missing:['telefon'],data:{Jednotka:'A2'}}]
    }))
  })
  await page.getByRole('button',{name:'Doplnit – telefon'}).click()
  await expect(page.getByRole('status')).toContainText('telefon')
  await page.getByLabel('Zavřít upozornění').click()
  await page.getByTitle('Nastavit sloupce').click()
  await page.locator('.lvcols__item').filter({hasText:'Periodicita vyúčtování'}).getByTitle('Skrýt').click()
  await page.getByText('Použít',{exact:true}).click()
  await expect(page.locator('thead th')).toHaveCount(1)
  await expect(page.getByTitle('Nastavit sloupce')).toBeVisible()
  expect(await page.evaluate(()=>document.body.scrollWidth)).toBeLessThanOrEqual(375)
  const columns=()=>page.locator('section').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length)
  expect(await columns()).toBe(1)
  await page.setViewportSize({width:1200,height:850})
  expect(await columns()).toBe(2)
})

test('080 • roční vyúčtování spojí navazující smlouvy, oddělí nájemníky a počítá odečty',async({page})=>{
  await page.setContent('<main></main>')
  for(const name of ['react','react-dom'])await page.addScriptTag({path:path.join(root,'node_modules',name,'umd',name+'.production.min.js')})
  await page.evaluate(()=>{
    const bills=['A','A','B'].map((tenant,i)=>({tenant_id:tenant,tenant_name:tenant,id:String(i),contract_id:'c'+i,cislo_smlouvy:'HNE-'+i,period:'2026-0'+(i+1)+'-01',due:'2026-01-01',owner_id:'o',unit_id:'u',unit_name:'Byt',confirmed:true,valid:true,rent:200,services:100,balance:10,paid:290}))
    const src={year:2026,items:[],rows:bills.slice(0,2).map(b=>({...b,contract:b.cislo_smlouvy,lines:[{name:'Voda',amount:100},{name:'Čerpadlo užitkové vody',amount:0}]}))}
    window.fetch=async(_,options)=>{
      const x=JSON.parse(options.body)
      if(x.op==='annualCheck')return Response.json({approved:null,changed:false})
      if(x.op==='costs')src.items=x.items
      return Response.json({src,stamp:'1'})
    }
    const supabase={rpc:async n=>({data:n==='rent_board'?{bills,contracts:[]}:[]}),auth:{onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),getSession:async()=>({data:{session:{access_token:'fake'}}})}}
    window.require=n=>n==='react'?window.React:n.includes('DetailTabs')?window.tabs:n.endsWith('/ListView')?window.grid:n.includes('ColumnsDrawer')?()=>null:n.includes('receiptText')?window.text:n.includes('statements')?window.model:{getIcon:()=>'*',supabase}
  })
  for(const [name,file] of [['tabs','UI/DetailTabs.tsx'],['grid','UI/ListView.tsx'],['text','lib/receiptText.ts'],['model','lib/statements.ts'],['annual','modules/080-platby/tiles/AnnualTile.tsx']]){
    const code=ts.transpileModule(fs.readFileSync(path.join(root,'app',file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,esModuleInterop:true,target:ts.ScriptTarget.ES2022}}).outputText
    await page.addScriptTag({content:'(function(exports){'+code+'\nwindow.'+name+'=exports;})({});'})
  }
  await page.evaluate(()=>window.ReactDOM.createRoot(document.querySelector('main')).render(window.React.createElement(window.annual.default)))
  await expect(page.locator('tbody tr')).toHaveCount(2)
  await page.getByTitle('Otevřít detail').click()
  await expect(page.getByLabel('Uhrazeno')).toHaveValue(/580/)
  await page.getByRole('tab',{name:'Předpisy'}).click()
  await expect(page.locator('thead')).toContainText('EL · Voda')
  await expect(page.locator('thead')).not.toContainText('Čerpadlo')
  await page.getByRole('tab',{name:'Služby'}).click()
  await page.getByTitle('Otevřít detail').click()
  await expect(page.getByLabel('Vyúčtovat službu')).toBeChecked()
  await page.getByLabel('Výpočet').selectOption({label:'Odečty'})
  await page.getByLabel('Počáteční stav').fill('10')
  await page.getByLabel('Konečný stav').fill('12,5')
  await page.getByLabel('Cena za jednotku').fill('60')
  await page.getByTitle('Uložit službu').click()
  await page.getByRole('tab',{name:'Výpočet'}).click()
  await expect(page.getByLabel('Celkem před vypořádáním')).toHaveValue(/^30,/)
})

test('Ruční rozesílka • jednotlivé adresy, vyřazení a ověření doručení bez skutečné pošty',async({page})=>{
  await page.setContent('<main></main>')
  for(const name of ['react','react-dom'])await page.addScriptTag({path:path.join(root,'node_modules',name,'umd',name+'.production.min.js')})
  await page.evaluate(()=>{
    window.exports={}
    window.sent=[]
    const supabase={auth:{getSession:async()=>({data:{session:{access_token:'test'}}})}}
    window.require=n=>n==='react'?window.React:{supabase,getIcon:k=>k}
    window.fetch=async(url,options)=>{
      const x=JSON.parse(options.body)
      const to=x.id+'@example.invalid'
      if(x.op==='send'){
        window.sent.push(x)
        return Response.json({state:'accepted'})
      }
      const sent=window.sent.some(y=>y.id===x.id)||x.id==='5'
      return Response.json({stamp:'abc'+x.id,to,amount:x.id==='4'?0:100,state:sent?'accepted':undefined,
        event:sent&&x.verifyDelivery?'delivered':'',reason:sent?'Odesláno':x.id==='3'?'Nezasílat':x.id==='4'?'Není k úhradě':''})
    }
  })
  const js=ts.transpileModule(fs.readFileSync(path.join(root,'app/modules/080-platby/tiles/BatchMail.tsx'),'utf8'),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,esModuleInterop:true,target:ts.ScriptTarget.ES2020}
  }).outputText
  await page.addScriptTag({content:'(function(){'+js+'})()'})
  await page.evaluate(()=>{
    const [y,m]=new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Prague'}).split('-').map(Number)
    const period=new Date(Date.UTC(y,m,1)).toISOString().slice(0,10)
    const bills=['1','2','3','4','5'].map(id=>({id,unit_name:'Byt '+id,tenant_name:'Test',period,due:period,valid:true,confirmed:true,balance:100}))
    window.ReactDOM.createRoot(document.querySelector('main')).render(window.React.createElement(window.exports.default,{board:{bills}}))
  })
  await page.getByLabel('Vybrat připravené (2)').check()
  page.once('dialog',d=>d.accept())
  await page.getByRole('button',{name:'Odeslat vybrané předpisy'}).click()
  await expect(page.getByText('Přijato službou',{exact:false})).toHaveCount(3)
  await page.getByRole('button',{name:'Ověřit doručení a obnovit adresy'}).click()
  await expect(page.getByText('Doručeno')).toHaveCount(3)
  expect(await page.evaluate(()=>window.sent.map(x=>x.to))).toEqual(['1@example.invalid','2@example.invalid'])
})

test('Detail smlouvy • režim bez vlastního formuláře, zástupce a souhlas',async({page})=>{
  await page.setContent('<main></main>')
  for(const name of ['react','react-dom'])await page.addScriptTag({path:path.join(root,'node_modules',name,'umd',name+'.production.min.js')})
  await page.evaluate(()=>{
    window.exports={}
    window.writes=[]
    const supabase={rpc:async(name,args)=>{
      if(name==='rent_board')return {data:{contracts:[{id:'one',tenantKey:'tenant',contact:'a@example.invalid',mailMode:'manual',receiptMode:'ask',delegated:true}]}}
      window.writes.push(args)
      return {}
    }}
    window.require=n=>n==='react'?window.React:{supabase}
  })
  const code=ts.transpileModule(fs.readFileSync(path.join(root,'app/modules/060-smlouva/forms/ContractDelivery.tsx'),'utf8'),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,esModuleInterop:true,target:ts.ScriptTarget.ES2020}
  }).outputText
  await page.addScriptTag({content:'(function(exports){'+code+'\n})(window.exports)'})
  await page.evaluate(()=>{
    function Detail(){
      const d=window.exports.useContractDelivery('one','unit')
      return window.React.createElement('div',{},d.fields(false,false),window.React.createElement('button',{
        disabled:!d.dirty||!!d.validate(),onClick:d.save
      },'Uložit'))
    }
    window.ReactDOM.createRoot(document.querySelector('main')).render(window.React.createElement(Detail))
  })
  await expect(page.getByLabel('E-mail z karty')).toHaveValue('a@example.invalid')
  await expect(page.getByLabel('IBAN')).not.toBeEditable()
  await expect(page.locator('form')).toHaveCount(0)
  await page.getByLabel('Zasílání předpisů').selectOption('monthly')
  await expect(page.getByRole('button')).toBeDisabled()
  await page.getByRole('checkbox').check()
  await expect(page.getByRole('button')).toBeEnabled()
  await page.getByLabel('Zasílání předpisů').selectOption('off')
  await page.getByRole('button').click()
  expect(await page.evaluate(()=>window.writes)).toEqual([{p_id:'one',p:{mode:'off',tenant:'tenant',iban:'',vs:'',contact:'a@example.invalid',consent:false}}])
  await page.getByLabel('Zasílání potvrzení').selectOption('auto')
  await expect(page.getByRole('button')).toBeDisabled()
  await page.getByRole('checkbox').check()
  await page.getByRole('button').click()
  expect(await page.evaluate(()=>window.writes[1].p)).toMatchObject({receiptMode:'auto',receiptConsent:true,saveStatements:false,mode:'off'})
})
