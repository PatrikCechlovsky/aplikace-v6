const {test, expect} = require('@playwright/test')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')

// Exercise the dialog without a signed-in session or Supabase network calls.
const root = process.env.ISOLATED_NEXT_DIR
const component = path.join(root,'app/modules/040-nemovitost/components/ServiceGroups')
const js = ts.transpileModule(fs.readFileSync(component+'.tsx','utf8'), {
  compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,esModuleInterop:true,target:ts.ScriptTarget.ES2020}
}).outputText

for (const scope of ['property','unit']) {
  test('Skupiny služeb – '+scope, async ({page}) => {
    await page.setViewportSize({width:scope==='unit'?320:375,height:640})
    await page.setContent('<main></main>')
    for (const pkg of ['react','react-dom']) {
      await page.addScriptTag({path:path.join(root,'node_modules',pkg,'umd',pkg+'.production.min.js')})
    }
    await page.addStyleTag({path:component+'.css'})
    await page.evaluate(scope => {
      const groups = window.groups = []
      const client = {
        from: () => ({select: () => ({eq: () => ({order: () => ({data:[...groups]})})})}),
        rpc: (name,p) => {
          if (name==='service_group_owner') return {data:'owner'}
          if (name==='save_service_group' && p.p_id) {
            groups.find(g=>g.id===p.p_id).service_group_members=p.p_services.map(id=>({[scope+'_service_id']:id}))
          } else if (name==='save_service_group') groups.push({id:p.p_name,name:p.p_name,payee:p.p_payee,due_day:p.p_day,
            service_group_members:p.p_services.map(id=>({[scope+'_service_id']:id}))})
          else window.plan = p
          return {}
        }
      }
      window.require = name => name==='react' ? window.React : {supabase:client}
      window.exports = {}
      window.renderGroups = (readOnly,serviceId) => {
        window.root ??= window.ReactDOM.createRoot(document.querySelector('main'))
        const services = ['Voda','Teplo'].map((name,i)=>({name,id:name,amount:i+1,[scope+'_id']:'object'}))
        if (serviceId) {
          Object.assign(services[0],{service_id:'catalog',valid_to:'2026-12-31'})
          services.push({id:'next',name:'Voda',service_id:'catalog',valid_from:'2027-01-01',amount:3,[scope+'_id']:'object'},
            {id:'extra',name:'Úklid',amount:4,[scope+'_id']:'object'})
        }
        window.root.render(window.React.createElement(window.exports.default,{key:serviceId,serviceId,scope,id:'object',services,readOnly}))
      }
    },scope)
    await page.addScriptTag({content:js})
    await page.evaluate(()=>window.renderGroups(false))
    const button = name => page.getByRole('button',{name})
    await button('Skupiny služeb').click()
    for (const service of ['Voda','Teplo']) {
      await button('Nová skupina').click()
      await page.getByLabel('Název skupiny').fill(service)
      await page.getByLabel('Příjemce').fill('SVJ')
      await page.getByRole('checkbox',{name:new RegExp(service)}).check()
      await button('Uložit skupinu').click()
    }
    for (const name of [/Voda/,/Teplo/]) await page.getByRole('checkbox',{name}).check()
    await expect(page.getByRole('dialog')).toBeVisible()
    expect(await page.getByRole('dialog').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true)
    await button('Společný návrh').click()
    await expect(page.getByRole('status')).toContainText('Koncept')
    expect(await page.evaluate(()=>window.plan)).toMatchObject({p_groups:['Voda','Teplo'],p_total:3,['p_'+scope]:'object'})
    await button('Zavřít').click()
    await page.evaluate(()=>window.renderGroups(true))
    await button('Skupiny služeb').click()
    await expect(page.getByText('Teplo',{exact:true}).first()).toBeVisible()
    await expect(button('Upravit')).toHaveCount(0)
    await expect(page.getByRole('checkbox')).toHaveCount(0)
    await expect(button('Kopírovat skupinu')).toHaveCount(0)
    await button('Zavřít').click()
    await page.evaluate(()=>window.renderGroups(false,'extra'))
    await button('Přidat do skupiny').click()
    const dialog = page.getByRole('dialog')
    await button('Nová skupina').click()
    await expect(dialog.getByRole('checkbox',{name:/Úklid/})).toBeChecked()
    await button('Zpět').click()
    await dialog.getByRole('button',{name:'Přidat do skupiny'}).first().click()
    await expect(dialog.getByRole('checkbox',{name:/Úklid/})).toBeChecked()
    await expect(dialog.getByRole('checkbox',{name:/^Voda.*31\.12\.2026/})).toBeChecked()
    await expect(dialog.getByRole('checkbox',{name:/Voda.*01\.01\.2027/})).not.toBeChecked()
    expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true)
    await dialog.getByText(/V jiných skupinách/).click()
    await expect(dialog.locator('details')).toContainText('Teplo')
    await button('Uložit skupinu').click()
    await expect(dialog.getByText(/Úklid · Skupina/)).toBeVisible()
    await button('Kopírovat skupinu').click()
    await expect(page.getByLabel('Název skupiny')).toHaveValue('Voda (kopie)')
    await expect(page.getByLabel('Příjemce')).toHaveValue('SVJ')
    await expect(dialog.getByRole('checkbox',{name:/Voda.*01\.01\.2027/})).toBeChecked()
    await button('Uložit skupinu').click()
    await expect(dialog.getByRole('status')).toContainText('uložena')
    expect(await page.evaluate(()=>window.groups.map(g=>g.service_group_members.map(m=>Object.values(m)[0]))))
      .toEqual([['Voda','extra'],['Teplo'],['next']])
  })
}

test('080 – spojení dvou konceptů a vyloučení uhrazené platby', async ({page}) => {
  await page.setContent('<main></main>')
  for (const pkg of ['react','react-dom']) {
    await page.addScriptTag({path:path.join(root,'node_modules',pkg,'umd',pkg+'.production.min.js')})
  }
  await page.evaluate(() => {
    const React = window.React
    const drafts = ['Voda','Teplo','Již uhrazeno'].map((name,i)=>({
      id:name,name,property_id:'house',landlord_id:'owner',period_year:2028,period_month:2,
      planned_total:110,paid_total:i===2?110:0,due_date:'2028-02-29',payee_name:'SVJ',
      status:i===2?'uhrazeno':'draft',currency:'CZK',service_frequency:'monthly'
    }))
    const client = {
      from: table => {
        const query = {select:()=>query,eq:()=>query,order:()=>query,data:table==='landlord_cost_groups'?drafts:[]}
        return query
      },
      rpc: (method,params) => {
        window.merged = {method,params}
        drafts.splice(0,2,{...drafts[0],name:'Voda + Teplo',id:'merged',planned_total:220})
        return {data:'merged'}
      }
    }
    const List = ({rows,onRowClick}) => rows.map(row=>React.createElement('button',
      {key:row.id,onClick:()=>onRowClick(row)},row.data.name))
    window.require = name => {
      if (name==='react') return React
      if (name.endsWith('ListView')) return List
      if (name.endsWith('landlordCostPayments')) return window.service
      return {supabase:client,formatDate:x=>x}
    }
    window.exports = {}
  })
  for (const file of ['app/lib/services/landlordCostPayments.ts','app/modules/080-platby/tiles/LandlordCostsTile.tsx']) {
    const content = ts.transpileModule(fs.readFileSync(path.join(root,file),'utf8'), {
      compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,esModuleInterop:true,target:ts.ScriptTarget.ES2020}
    }).outputText
    await page.addScriptTag({content:'(function(){'+content+'})()'})
    if (file.endsWith('.ts')) await page.evaluate(()=>{window.service=window.exports;window.exports={}})
  }
  await page.evaluate(()=>window.ReactDOM.createRoot(document.querySelector('main')).render(window.React.createElement(window.exports.default)))
  await page.getByRole('button',{name:'Voda'}).click()
  await page.getByText('Sloučit s dalším konceptem').click()
  await expect(page.getByRole('checkbox')).toHaveCount(1)
  await page.getByRole('checkbox',{name:/Teplo/}).check()
  page.once('dialog',d=>d.accept())
  await page.getByRole('button',{name:/Sloučit.*220/}).click()
  await expect(page.getByRole('button',{name:'Voda + Teplo'})).toBeVisible()
  expect(await page.evaluate(()=>window.merged)).toEqual({method:'merge_service_drafts',params:{p_ids:['Voda','Teplo'],p_total:220}})
})
