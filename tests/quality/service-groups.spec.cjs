const {test, expect} = require('@playwright/test')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')

// Exercise the form without a signed-in session or Supabase network calls.
const root = process.env.ISOLATED_NEXT_DIR
const component = path.join(root,'app/modules/040-nemovitost/components/ServiceGroups')
const js = ts.transpileModule(fs.readFileSync(component+'.tsx','utf8'), {
  compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,esModuleInterop:true,target:ts.ScriptTarget.ES2020}
}).outputText

for(const scope of ['property','unit']) {
  test('040 – '+scope+' · sbalený řádek, detail a kopie všech položek',async ({page})=>{
    await page.setViewportSize({width:scope==='property'?320:375,height:660})
    await page.setContent('<main style="height:600px;--color-primary:#5040ee;--color-surface:#fff"></main>')
    for(const pkg of ['react','react-dom']) await page.addScriptTag({path:path.join(root,'node_modules',pkg,'umd',pkg+'.production.min.js')})
    for(const css of ['DetailForm','ListView','CommonActions','GenericTypeTile']) await page.addStyleTag({path:path.join(root,'app/styles/components',css+'.css')})
    await page.addStyleTag({path:component+'.css'})
    await page.evaluate(scope=>{
      const services=['Voda','Teplo','Internet'].map((name,i)=>({id:name,name,amount:i+1,category_name:'Voda',category_color:'#00aadd',billing_type_name:'Pevná sazba',billing_type_color:'#008877',
        valid_from:'2028-01-01',valid_to:'2028-02-29',[scope+'_id']:'object'}))
      const group={id:'g',name:'SVJ',payee:'Správa',due_day:15,revision:'r',valid_from:'2028-01-01',
        valid_to:'2028-02-29',account:'123/1234',vs:'001',periodicity_id:null,billing_periodicity_id:null,
        service_group_members:services.slice(0,2).map(s=>({[scope+'_service_id']:s.id}))}
      const client={
        from:()=>({select:()=>({eq:()=>({order:()=>({data:[group,{...group,id:'arch',archived:true,name:'Archiv',service_group_members:[]}]})})})}),
        rpc:(name,args)=>{
          if(name==='service_group_owner') return {data:'owner'}
          window.call={name,args}
          return {data:'saved'}
        }
      }
      window.modules={}
      const target=mode=>props=>window.React.createElement('output',{},mode+':'+props.entityType+':'+props.entityId)
      window.modules['@/app/UI/detail-sections/DetailAttachmentsSection']=target('list')
      window.modules['@/app/UI/attachments/AttachmentsManagerFrame']=target('manager')
      window.require=name=>name==='react'?window.React:window.modules[name] || {supabase:client}
      window.exports={}
      window.mount=()=>{
        const el=window.React.createElement
        function App(){
          const [all,setAll]=window.React.useState(false)
          const [search,setSearch]=window.React.useState('')
          const view=window.exports.useServiceGroups({scope,id:'object',services,showArchived:all,search,listing:true,
            periodicities:[],catalog:[],readOnly:false,back:()=>{},refresh:async()=>{}})
          if(view.screen)return view.screen
          const rows=view.combine(services.filter(s=>!view.grouped.has(s.id)).map(s=>({id:s.id,data:{name:s.name},raw:s})))
          return el('div',{className:'sg-list'},view.toolbar,el(window.ListView,{
            columns:window.exports.groupColumns([{key:'category',label:'Kategorie'},{key:'billingType',label:'Typ účtování'},{key:'basePrice',label:'Kč'}]),rows,
            filterValue:search,onFilterChange:setSearch,showArchived:all,showArchivedLabel:'Zobrazit archivní',onShowArchivedChange:setAll
          }))
        }
        window.ReactDOM.createRoot(document.querySelector('main')).render(el(App))
      }
    },scope)
    for(const file of ['app/UI/icons','app/lib/colorUtils','app/modules/070-sluzby/serviceCatalogListConfig']) {
      const code=ts.transpileModule(fs.readFileSync(path.join(root,file+'.ts'),'utf8'),{
        compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,esModuleInterop:true,target:ts.ScriptTarget.ES2020}
      }).outputText
      await page.addScriptTag({content:'(function(exports){'+code+'})(window.exports)'})
      await page.evaluate(file=>{window.modules['@/'+file]=window.exports;window.exports={}},file)
    }
    const list=ts.transpileModule(fs.readFileSync(path.join(root,'app/UI/ListView.tsx'),'utf8'),{
      compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,esModuleInterop:true,target:ts.ScriptTarget.ES2020}
    }).outputText
    await page.addScriptTag({content:'(function(){'+list+'})()'})
    await page.evaluate(()=>{window.ListView=window.exports.default;window.modules['@/app/UI/ListView']=window.exports;window.exports={}})
    await page.addScriptTag({content:js})
    await page.evaluate(()=>window.mount())
    const button=name=>page.getByRole('button',{name})
    await expect(button('Rozbalit SVJ')).toBeVisible()
    await expect(page.locator('tbody tr')).toHaveCount(2)
    const archive=page.getByLabel('Zobrazit archivní')
    await archive.check()
    await expect(button('Rozbalit Archiv')).toBeVisible()
    await archive.uncheck()
    await expect(button('Rozbalit Archiv')).toHaveCount(0)
    await button('Rozbalit SVJ').click()
    await expect(page.locator('tbody tr')).toHaveCount(4)
    await expect(page.locator('.sg-child').first()).toContainText('Voda')
    const child=page.locator('.sg-child').first()
    await expect(child.locator('td').first()).toHaveText('↳ Voda')
    await expect(child.locator('.generic-type__name-badge')).toHaveCount(2)
    await expect(page.locator('.sg-parent td').first()).toHaveText('▾SVJ (2)')
    await expect(page.locator('.sg-parent td').nth(7)).toHaveText('Správa')
    expect(await page.locator('.listview__table-wrapper').evaluate(el=>el.scrollWidth>el.clientWidth)).toBe(true)
    await page.setViewportSize({width:1150,height:800})
    await expect(child.locator('td:nth-child(5) .generic-type__name-badge')).toHaveCSS('background-color','rgb(0, 170, 221)')
    await expect(child.locator('td:nth-child(6) .generic-type__name-badge')).toHaveCSS('background-color','rgb(0, 136, 119)')
    await expect(page.locator('.sg-parent td:nth-child(5)')).toHaveText('—')
    expect(await child.locator('td').first().evaluate(el=>getComputedStyle(el).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)')
    await button('Sbalit SVJ').click()
    await button(/SVJ \(2\)/).click()
    await button('Přílohy').click()
    await expect(page.locator('output')).toHaveText('list:service_group:g')
    await button(/Položky/).click()
    await button('Voda').click()
    await button('Přílohy').click()
    await expect(page.locator('output')).toHaveText('list:'+scope+'_service_binding:Voda')
    await button('Správa příloh').click()
    await expect(page.locator('output')).toHaveText('manager:'+scope+'_service_binding:Voda')
    await button('Zavřít správu příloh').click()
    await button('Všechny přílohy skupiny').click()
    await expect(page.locator('output')).toHaveText('list:service_group:g')
    await button('Základní údaje').click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(button('Kopírovat').locator('.common-actions__icon')).toBeVisible()
    await expect(page.locator('.detail-form__grid--narrow .detail-form__input').first()).toBeVisible()
    await page.setViewportSize({width:scope==='property'?320:375,height:660})
    await button('Kopírovat').click()
    await expect(page.getByLabel('Platí od')).toHaveValue('2028-03-01')
    await expect(page.getByLabel('Platí od')).toBeDisabled()
    await expect(page.getByLabel('Platí do')).toHaveValue('')
    await button('Platební údaje').click()
    await expect(page.getByLabel('Variabilní symbol')).toHaveValue('001')
    await button(/Položky/).click()
    await expect(page.getByLabel('Částka v Kč')).toHaveCount(2)
    await expect(page.locator('.sg-items tbody tr')).toHaveCount(2)
    await expect(page.locator('.sg-items tbody tr').first().locator('.generic-type__name-badge')).toHaveCount(2)
    await button('Voda').click()
    await expect(page.getByLabel('Skupina',{exact:true})).toHaveValue('SVJ')
    await expect(page.getByLabel('Název služby')).toHaveValue('Voda')
    await expect(page.getByLabel('Typ účtování')).toHaveValue('Pevná sazba')
    await expect(page.getByLabel('Platí od')).toHaveValue('2028-03-01')
    await page.getByLabel('Částka v Kč').fill('450,50')
    await button('Zpět na položky').click()
    await expect(page.getByLabel('Částka v Kč · Voda')).toHaveValue('450.50')
    expect(await page.locator('.sg-form').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true)
    await button('Uložit skupinu').click()
    await expect(button('Rozbalit SVJ')).toBeVisible()
    expect(await page.evaluate(()=>window.call)).toMatchObject({name:'write_service_group',args:{p_action:'copy',
      p_group:{valid_from:'2028-03-01',valid_to:null,name:'SVJ'},p_items:[{id:'Voda',amount:'450.50'},{id:'Teplo'}]}})
    await button('Nová skupina').click()
    await button(/Položky/).click()
    await page.getByLabel('Existující služba').selectOption('Internet')
    await page.getByLabel('Vlastní služba').fill('Úklid')
    await button('Přidat vlastní službu').click()
    await expect(page.getByLabel('Částka v Kč')).toHaveCount(2)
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
        if(method==='cost_access') return {data:true}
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

test('Zástupci • finanční role, závislosti a uložení pouze pro vybranou nemovitost',async({page})=>{
  await page.setContent('<main></main>')
  for(const name of ['react','react-dom'])await page.addScriptTag({path:path.join(root,'node_modules',name,'umd',name+'.production.min.js')})
  await page.evaluate(()=>{
    const properties=['Dům','Byt'].map((property,i)=>({id:String(i),property,manager:true,link:'L',read:false,plan:false,manage:false,text:false,costs:false,pay:false}))
    window.exports={}
    window.require=n=>n==='react'?window.React:{getIcon:k=>k,supabase:{rpc:async(method,p)=>{
      if(p.change_set){window.saved=p;Object.assign(properties[Number(p.prop)],p.change_set.rights)}
      return {data:JSON.parse(JSON.stringify(properties))}
    }}}
  })
  const js=ts.transpileModule(fs.readFileSync(path.join(root,'app/UI/detail-sections/FinancePermissions.tsx'),'utf8'),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,esModuleInterop:true,target:ts.ScriptTarget.ES2020}
  }).outputText
  await page.addScriptTag({content:'(function(){'+js+'})()'})
  await page.evaluate(()=>window.ReactDOM.createRoot(document.querySelector('main')).render(window.React.createElement(window.exports.default,{owner:'o',delegate:'a',name:'Test',editing:true})))
  await page.getByLabel('Nemovitost').selectOption('1')
  await page.getByLabel('Finanční role').selectOption('Zástupce')
  await page.getByLabel('Číst výdaje pronajímatele').uncheck()
  await expect(page.getByLabel('Zapisovat výdaje pronajímatele')).not.toBeChecked()
  await page.getByRole('button',{name:'Uložit finanční oprávnění'}).click()
  await expect(page.getByRole('status')).toContainText('uložena')
  expect(await page.evaluate(()=>window.saved.prop)).toBe('1')
  await page.getByLabel('Nemovitost').selectOption('0')
  await expect(page.getByLabel('Finanční role')).toHaveValue('Bez finančních práv')
})
