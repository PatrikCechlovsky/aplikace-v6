'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '@/app/lib/supabaseClient'
import type { PropertyServiceRow } from '@/app/lib/services/propertyServices'
import type { UnitServiceRow } from '@/app/lib/services/unitServices'
import type { ServiceCatalogRow } from '@/app/lib/services/serviceCatalog'
import ListView, { type ListViewColumn, type ListViewRow, type ListViewSortState } from '@/app/UI/ListView'
import DetailAttachmentsSection from '@/app/UI/detail-sections/DetailAttachmentsSection'
import AttachmentsManagerFrame, { type AttachmentsManagerApi, type AttachmentsManagerUiState } from '@/app/UI/attachments/AttachmentsManagerFrame'
import { getIcon, type IconKey } from '@/app/UI/icons'
import { buildServiceCatalogListRow, SERVICE_CATALOG_BASE_COLUMNS, getServiceCatalogSortValue } from '@/app/modules/070-sluzby/serviceCatalogListConfig'
import './ServiceGroups.css'

function Action({icon, children, ...props}: React.ButtonHTMLAttributes<HTMLButtonElement> & {icon: IconKey; children: string}) {
  return <button type="button" className="common-actions__btn" title={children} aria-label={children} {...props}>
    <span className="common-actions__icon" aria-hidden="true">{getIcon(icon)}</span>
    <span className="common-actions__label">{children}</span>
  </button>
}

function Field({label, children}: {label: string; children: React.ReactNode}) {
  return <label className="detail-form__field">
    <span className="detail-form__label">{label}</span>
    {children}
  </label>
}

type Service = PropertyServiceRow | UnitServiceRow
type Props = {
  scope: 'unit' | 'property'
  id: string
  services: Service[]
  readOnly: boolean
  catalog: ServiceCatalogRow[]
  periodicities: {id:string; name:string}[]
  refresh: () => Promise<void>
  back: () => void
  showArchived: boolean
  search: string
  sort: ListViewSortState
  listing: boolean
  onAttachmentsChanged?: () => void
}
type Dates = {valid_from: string | null; valid_to: string | null}
type Group = Dates & {
  id: string; revision: string; previous_id: string | null
  name: string; payee: string; due_day: number
  archived: boolean; needs_review: boolean
  periodicity_id: string | null; billing_periodicity_id: string | null
  account: string | null; vs: string | null; ss: string | null; ks: string | null
  payment_method: string | null; note: string | null
  service_group_members: {property_service_id: string | null; unit_service_id: string | null}[]
}
type Item = {
  id: string | null; service_id: string | null; name: string; amount: string
  is_rebillable: boolean; split_to_units: boolean; split_basis: string
}
type Mode = 'read' | 'update' | 'create' | 'copy' | 'assign'
type Page = {mode:Mode; group?:Group; focus?:Service; memberId?:string}
const money = new Intl.NumberFormat('cs-CZ',{style:'currency',currency:'CZK'})
const label = (s: Service) => s.service_name || s.name || s.catalog_service_name || 'Bez názvu'
const price = (s: Service) => s.amount ?? s.catalog_base_price
const members = (g: Group) => g.service_group_members.map(m=>m.property_service_id ?? m.unit_service_id ?? '')
const fmt = (date: string | null) => date ? date.slice(0,10).split('-').reverse().join('.') : '—'
const range = (s: Dates) => fmt(s.valid_from) + ' – ' + fmt(s.valid_to)
const amount = (s: Service) => price(s) == null ? 'Chybí částka' : money.format(Number(price(s)))
function nextDay(date: string | null) {
  if (!date) return null
  const d = new Date(date+'T00:00:00Z')
  d.setUTCDate(d.getUTCDate()+1)
  return d.toISOString().slice(0,10)
}
function asItem(s:Service):Item {
  return {id:s.id,service_id:s.service_id,name:label(s),amount:String(price(s) ?? ''),
    is_rebillable:!!s.is_rebillable,split_to_units:!!s.split_to_units,split_basis:s.split_basis || ''}
}
function blank(s?:Service):Group {
  return {id:'',revision:'',name:'',payee:'',due_day:15,previous_id:null,archived:false,needs_review:false,
    valid_from:s?.valid_from ?? null,valid_to:s?.valid_to ?? null,periodicity_id:s?.periodicity_id ?? null,
    billing_periodicity_id:s?.billing_periodicity_id ?? null,account:null,vs:null,ss:null,ks:null,
    note:null,payment_method:null,service_group_members:[]}
}
const today = () => new Date().toLocaleDateString('sv-SE')
const current = (s:Dates) => (!s.valid_from || s.valid_from<=today()) && (!s.valid_to || s.valid_to>=today())
const key = (g:Group) => 'group-'+g.id

function status(dates: Dates, archived: boolean, review=false) {
  if (archived) return 'Archivováno'
  if (review || (!dates.valid_from && !dates.valid_to)) return 'Rozpracováno'
  if (dates.valid_from && dates.valid_from>today()) return 'Budoucí'
  if (dates.valid_to && dates.valid_to<today()) return 'Ukončeno'
  return 'Aktivní'
}

export function groupColumns(columns:ListViewColumn[]) {
  const name = columns.find(c=>c.key==='name')
  return [{...name,key:'name',label:'Služba / skupina',width:name?.width ?? 260},
    {key:'from',label:'Platí od',width:110},{key:'to',label:'Platí do',width:110},
    {key:'status',label:'Stav',width:135},
    ...columns.filter(c=>c.key!=='name').map(c=>c.key==='active'?{...c,label:'Archivní',sortable:false}:c),
    {key:'payee',label:'Dodavatel',width:180},{key:'frequency',label:'Periodicita',width:135}]
}

export function useServiceGroups(props: Props) {
  const {scope,id,services,readOnly,search,showArchived,sort,listing} = props
  const [data,setData] = useState<{id:string; groups:Group[]; modern:boolean; owner:boolean} | null>(null)
  const [failed,setFailed] = useState(false)
  const [stamp,reload] = useState(0)
  const [expanded,setExpanded] = useState<string[]>([])
  const [page,setPage] = useState<Page | null>(null)
  const [notice,setNotice] = useState('')
  useEffect(()=>{
    let live=true
    if (!id || id==='new') return
    setFailed(false)
    async function fetchGroups() {
      const owner=await supabase.rpc('service_group_owner',{p_property:scope==='property'?id:null,p_unit:scope==='unit'?id:null})
      if (owner.error) throw owner.error
      const result = await supabase.from('service_groups')
        .select('*,service_group_members(property_service_id,unit_service_id)').eq(scope+'_id',id).order('name')
      if (result.error) throw result.error
      const rows = result.data as Group[]
      const modern = rows.length ? 'valid_from' in rows[0] :
        !(await supabase.from('service_groups').select('valid_from').limit(0)).error
      if (live) setData({id,groups:rows,modern,owner:!!owner.data})
    }
    void fetchGroups().catch(()=>{if(live) setFailed(true)})
    return ()=>{live=false}
  },[scope,id,stamp])
  useEffect(()=>{setExpanded([])},[id,listing,page])
  useEffect(()=>{setPage(null);setNotice('')},[id])
  const ready=data?.id===id && !failed
  const groups=useMemo(()=>{
    if (!ready) return []
    if (data.modern) return data.groups
    return data.groups.map(g=>{
      const rows=services.filter(s=>members(g).includes(s.id))
      const first=rows[0]
      const mixed=rows.some(s=>s.valid_from!==first.valid_from || s.valid_to!==first.valid_to)
      return {...blank(mixed ? undefined : first),...g,needs_review:mixed}
    })
  },[ready,data,services])
  const grouped=useMemo(()=>new Set(groups.flatMap(members)),[groups])
  const byId=new Map(services.map(s=>[s.id,s]))
  const lines=(g:Group)=>members(g).map(k=>byId.get(k)).filter((s):s is Service=>!!s)
  const visible=groups.filter(g=>{
    const rows=lines(g)
    if (!showArchived && g.archived) return false
    return [g.name,g.payee,range(g),...rows.map(label)].some(v=>v.toLowerCase().includes(search.trim().toLowerCase()))
  })
  function open(g:Group,memberId?:string) {setNotice('');setPage({mode:'read',group:g,memberId})}
  function combine(standalone:ListViewRow[]) {
    const parents: ListViewRow[] = visible.map(g=>{
      const rows=lines(g)
      const sum=rows.reduce((n,s)=>n+Math.round(Number(price(s) ?? 0)*100),0)/100
      const valid=rows.length===members(g).length && rows.length>0 && rows.every(s=>price(s)!=null)
      const text=valid ? money.format(sum) : 'Neúplné'
      const shown=expanded.includes(g.id)
      const frequency=props.periodicities.find(p=>p.id===g.periodicity_id)?.name
      return {id:key(g),className:'sg-parent',raw:{group:g,basePrice:sum,name:g.name},data:{
        name:<div className="sg-title">
          <button type="button" aria-expanded={shown} aria-label={(shown?'Sbalit ':'Rozbalit ')+g.name}
            onDoubleClick={e=>e.stopPropagation()} onClick={e=>{e.stopPropagation();setExpanded(prev=>prev.includes(g.id)?prev.filter(x=>x!==g.id):[...prev,g.id])}}>{shown?'▾':'▸'}</button>
          <button type="button" onClick={()=>open(g)}>{g.name} ({members(g).length})
            {g.needs_review && <span title="Zkontrolovat platnost"> ⚠</span>}
          </button></div>,
        from:fmt(g.valid_from),to:fmt(g.valid_to),category:'—',basePrice:text,payee:g.payee,frequency:frequency || '—',
        status:status(g,g.archived,g.needs_review),active:g.archived?'Ano':'Ne',
        billingType:'—'}}
    })
    const singles=standalone.filter(r=>!grouped.has(String(r.id))).map(r=>{
      const s=byId.get(String(r.id))!
      return {...r,data:{...r.data,status:status(s,!!s.is_archived),from:fmt(s.valid_from),to:fmt(s.valid_to),
        frequency:s.periodicity_name || '—'}}
    })
    const all:ListViewRow[]=[...parents,...singles]
    if (sort?.key==='name' || sort?.key==='basePrice') all.sort((a,b)=>{
      const result=sort.key==='name'?a.raw.name.localeCompare(b.raw.name,'cs'):Number(a.raw.basePrice)-Number(b.raw.basePrice)
      return sort.dir==='desc'?-result:result
    })
    return all.flatMap((r):ListViewRow[]=>{
      const g:Group|undefined=r.raw.group
      if (!g || !expanded.includes(g.id)) return [r]
      return [r,...lines(g).map(s=>{
        const item=buildServiceCatalogListRow({
          id:s.id,name:label(s),categoryName:s.category_name || '—',categoryColor:s.category_color ?? null,
          billingTypeName:s.billing_type_name || '—',billingTypeColor:s.billing_type_color ?? null,
          basePrice:price(s)==null ? null : Number(price(s)),unitName:s.unit_name || '—',
          vatRateName:s.vat_rate_name || '—',active:!s.is_archived && current(s)
        })
        return {id:'child-'+s.id,className:'sg-child',raw:{group:g,memberId:s.id},data:{
          ...item.data,status:status(s,!!s.is_archived),active:s.is_archived?'Ano':'Ne',from:fmt(s.valid_from),to:fmt(s.valid_to),frequency:s.periodicity_name || '—',
          name:<button type="button" title={label(s)} onClick={e=>{e.stopPropagation();open(g,s.id)}}>
            <span aria-hidden="true">↳ </span>{label(s)}
          </button>
        }}
      })]
    })
  }
  async function finish(message?:string) {
    if (message) {
      setNotice(message)
      setData(null)
      props.back()
      await props.refresh()
      reload(n=>n+1)
    }
    setPage(null)
  }
  return {grouped,combine,open,count:visible.length,loading:!ready&&!failed,
    toolbar:<>
      {failed && <button type="button" className="common-actions__btn" onClick={()=>reload(n=>n+1)}>Skupiny nelze načíst · Opakovat</button>}
      {ready && data.owner && !readOnly && <Action icon="folder" onClick={()=>setPage({mode:'create'})}>Nová skupina</Action>}
      {notice && <span role="status">{notice}</span>}
    </>,
    assign:(s:Service)=>ready && data.owner && !readOnly && !s.is_archived &&
      <Action icon="link" onClick={()=>setPage({mode:'assign',focus:s})}>Přidat do skupiny</Action>,
    screen:page && ready ? <GroupForm {...props} groups={groups} page={page} modern={data.modern}
      key={page.mode+(page.group?.id ?? '')} change={setPage} finish={finish}/> : null}
}

type FormProps = Props & {groups:Group[];page:Page;modern:boolean;change:(p:Page)=>void;finish:(message?:string)=>Promise<void>}
function GroupForm({scope,id,groups,services,catalog,periodicities,page,modern,change,finish,readOnly,onAttachmentsChanged}:FormProps) {
  const {group:source,mode,focus}=page
  const copying=mode==='copy'
  const editing=!readOnly && ['create','copy','update'].includes(mode)
  const original=source ? members(source) : []
  const included=services.filter(s=>original.includes(s.id))
  const [g,set]=useState<Group>(()=>copying && source ? {...source,valid_from:nextDay(source.valid_to),valid_to:null}
    :source ?? blank(focus))
  const [items,setItems]=useState<Item[]>(()=>[...included,...(focus?[focus]:[])].map(asItem))
  const [tab,setTab]=useState(page.memberId || (focus && source) ? 'Položky' : 'Základní údaje')
  const [detail,setDetail]=useState<number | null>(()=>page.memberId ? included.findIndex(s=>s.id===page.memberId) : null)
  const [filter,setFilter]=useState('')
  const [itemSort,setItemSort]=useState<ListViewSortState>(null)
  const [months,setMonths]=useState(1)
  const [month,setMonth]=useState((current(g) ? today() : g.valid_from && g.valid_from>today() ? g.valid_from : g.valid_to || today()).slice(0,7))
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const [sync,setSync]=useState(false)
  const [manual,setManual]=useState('')
  const [confirm,setConfirm]=useState('')
  const api=useRef<AttachmentsManagerApi | null>(null)
  const [managing,setManaging]=useState(false)
  const [attachment,setAttachment]=useState<AttachmentsManagerUiState | null>(null)
  const [selectedGroups,setSelectedGroups]=useState<string[]>([])
  const context={property_id:scope==='property'?id:null,unit_id:scope==='unit'?id:null}
  const taken=new Set(groups.filter(row=>row.id!==g.id || copying).flatMap(members))
  const available=services.filter(s=>!s.is_archived && !taken.has(s.id) && !items.some(i=>i.id===s.id))
  const unavailable=included.length!==original.length || included.some(s=>s.is_archived)
  const locked=groups.some(row=>row.previous_id===g.id)
  const mismatch=!copying && items.some(item=>{
    const row=services.find(s=>s.id===item.id)
    return row && (row.valid_from!==g.valid_from || row.valid_to!==g.valid_to ||
      row.periodicity_id!==g.periodicity_id || row.billing_periodicity_id!==g.billing_periodicity_id)
  })
  const total=items.reduce((n,i)=>n+Math.round(Number(i.amount)*100),0)/100
  const invalid=items.some(i=>!/^\d+([.,]\d{1,2})?$/.test(i.amount) || !i.name.trim())
  const selected=detail!=null ? items[detail] : undefined
  // Only saved entities have a stable attachment target. A copy must never write to its source.
  const attachmentId=copying || mode==='create' || mode==='assign' ? null : selected ? selected.id : source?.id
  const attachmentType=selected ? (scope==='unit'?'unit_service_binding':'property_service_binding') : 'service_group'
  const attachmentLabel=selected?.name || source?.name || ''
  const tabs=['Základní údaje','Položky','Platební údaje',...(attachmentId?['Přílohy']:[])]
  const groupName=g.name.trim() || 'Nová skupina'
  const title=selected ? selected.name : copying?'Pokračování skupiny':mode==='create'?'Nová skupina':mode==='assign'?'Přidat do skupiny':g.name
  function patch(index:number,fields:Partial<Item>) {
    setItems(rows=>rows.map((row,i)=>i===index?{...row,...fields}:row))
  }
  function add(name:string,entry?:ServiceCatalogRow) {
    if (!name.trim()) return
    setItems([...items,{id:null,name:name.trim(),service_id:entry?.id ?? null,amount:String(entry?.base_price ?? ''),
      is_rebillable:true,split_to_units:false,split_basis:''}])
    setManual('')
    setFilter('')
  }
  function update(fields:Partial<Group>) {
    set({...g,...fields})
    setSync(false)
  }
  async function submit(action:string) {
    if (busy || readOnly) return
    setError('')
    if (editing) {
      if (!g.name.trim() || !g.payee.trim() || !Number.isInteger(g.due_day) || g.due_day<1 || g.due_day>31) {
        setTab('Základní údaje');setError('Vyplňte název, dodavatele a den splatnosti 1–31.');return
      }
      if (g.valid_from && g.valid_to && g.valid_to<g.valid_from) {
        setTab('Základní údaje');setError('Konec platnosti předchází začátku.');return
      }
      if (!items.length || (modern && invalid)) {setDetail(null);setTab('Položky');setError('Vyberte položky a vyplňte částky v Kč.');return}
      if (modern && mismatch && !sync) {setTab('Základní údaje');setError('Potvrďte sjednocení platnosti a periodicity.');return}
      if (!/^\d{0,10}$/.test(g.vs||'') || !/^\d{0,10}$/.test(g.ss||'') || !/^\d{0,4}$/.test(g.ks||'')) {
        setTab('Platební údaje');setError('Platební symboly mohou obsahovat jen číslice.');return
      }
    }
    setBusy(true)
    try {
      let result
      let message='Skupina byla uložena.'
      if (action==='plan') {
        result=await supabase.rpc(months>1?'plan_monthly_series':'plan_service_payment',{...(months>1?{p_count:months}:{}),p_property:context.property_id,p_unit:context.unit_id,
          p_groups:proposed.map(x=>x.id),p_revisions:proposed.map(x=>x.revision),p_month:month+'-01',
          p_total:proposedTotal})
        message=months>1?'Počet uložených návrhů v Platbách: '+months+'. Peníze nebyly odeslány.':'Koncept je uložen v Platbách. Peníze nebyly odeslány.'
      } else if (modern) {
        result=await supabase.rpc('write_service_group',{p_group:{...g,...context,id:g.id||null,revision:g.revision||null,
          service_group_members:undefined},p_items:items,p_action:action})
        if (action==='archive') message='Skupina i její položky byly archivovány.'
        if (action==='restore') message='Skupina byla obnovena.'
        if (action==='dissolve') message='Skupina byla rozpuštěna. Služby zůstaly zachované.'
      } else if (action==='dissolve') {
        result=await supabase.from('service_groups').delete().eq('id',g.id).eq('revision',g.revision).select('id').single()
        message='Skupina byla rozpuštěna.'
      } else {
        result=await supabase.rpc('save_service_group',{p_property:context.property_id,p_unit:context.unit_id,
          p_id:g.id||null,p_revision:g.revision||null,p_name:g.name.trim(),p_payee:g.payee.trim(),p_day:g.due_day,
          p_services:items.map(i=>i.id)})
      }
      if (result.error) throw result.error
      await finish(message)
    } catch (e) {
      const problem=e as {code?:string;message?:string}
      setError(problem.code==='23505'?'Duplicitní období, služba, pokračování nebo koncept platby.':
        problem.code==='P0001'?problem.message||'Zkontrolujte položky.':'Změnu se nepodařilo uložit. Zkontrolujte údaje a oprávnění.')
    } finally {setBusy(false)}
  }
  const compatible=groups.filter(x=>x.id!==g.id && !x.archived && !x.needs_review && x.payee===g.payee &&
    x.due_day===g.due_day && x.periodicity_id===g.periodicity_id && x.account===g.account &&
    x.vs===g.vs && x.ss===g.ss && x.ks===g.ks && x.payment_method===g.payment_method &&
    members(x).length>0 && members(x).every(k=>services.some(s=>s.id===k && price(s)!=null &&
      (!s.valid_from || s.valid_from.slice(0,7)<=month) && (!s.valid_to || s.valid_to.slice(0,7)>=month))))
  const proposed = [g,...compatible.filter(x=>selectedGroups.includes(x.id))]
  const proposedRows = services.filter(s=>proposed.some(group=>members(group).includes(s.id)))
  const proposedTotal = proposedRows.reduce((n,s)=>n+Math.round(Number(price(s))*100),0)/100
  const outOfPeriod = proposedRows.some(s=>(s.valid_from && s.valid_from.slice(0,7)>month)||(s.valid_to && s.valid_to.slice(0,7)<month))
  const textField=(key:'name'|'payee'|'note'|'vs'|'ss'|'ks'|'account'|'payment_method',name:string,max=160)=>
    <Field label={name}><input className="detail-form__input" value={g[key]||''} maxLength={max} onChange={e=>update({[key]:e.target.value||(['name','payee'].includes(key)?'':null)})}/></Field>
  const freq=(key:'periodicity_id'|'billing_periodicity_id',name:string)=>
    <Field label={name}><select className="detail-form__input" value={g[key]||''} onChange={e=>update({[key]:e.target.value||null})}>
      <option value="">Bez určení</option>{periodicities.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
    </select></Field>
  const itemRows = items.map((item,index)=>{
    const originalRow=services.find(s=>s.id===item.id)
    const meta=originalRow ?? catalog.find(c=>c.id===item.service_id)
    const dates=(!modern || (g.needs_review && !editing)) && originalRow ? originalRow : g
    const row=buildServiceCatalogListRow({
      id:item.id ?? 'new-'+index,name:item.name,categoryName:meta?.category_name || '—',
      categoryColor:meta?.category_color ?? null,billingTypeName:meta?.billing_type_name || '—',
      billingTypeColor:meta?.billing_type_color ?? null,unitName:meta?.unit_name || '—',
      vatRateName:meta?.vat_rate_name || '—',active:!g.archived && current(dates),
      basePrice:item.amount && Number.isFinite(Number(item.amount)) ? Number(item.amount) : null
    })
    return {...row,raw:{...row.raw!,index},data:{...row.data,
      name:<button type="button" className="sg-item-name" title={item.name} onClick={()=>setDetail(index)}>{item.name}</button>,
      from:fmt(dates.valid_from),to:fmt(dates.valid_to),
      frequency:periodicities.find(p=>p.id===g.periodicity_id)?.name ?? originalRow?.periodicity_name ?? '—',
      payee:g.payee || '—',
      basePrice:editing && modern ? <input className="detail-form__input" inputMode="decimal" aria-label={'Částka v Kč · '+item.name}
        value={item.amount} disabled={busy} onClick={e=>e.stopPropagation()} onChange={e=>patch(index,{amount:e.target.value.replace(',','.')})}/> : row.data.basePrice
    }}
  }).filter(row=>[row.raw.name,row.raw.categoryName,row.raw.billingTypeName].some(v=>v.toLowerCase().includes(filter.trim().toLowerCase())))
  if(itemSort) itemRows.sort((a,b)=>{
    const x=getServiceCatalogSortValue(a.raw,itemSort.key)
    const y=getServiceCatalogSortValue(b.raw,itemSort.key)
    return (x<y?-1:x>y?1:0)*(itemSort.dir==='desc'?-1:1)
  })
  const close=()=>{if(selected){setDetail(null);setTab('Položky');return}if(editing && source && !focus) change({group:source,mode:'read'});else void finish()}
  if (managing && attachmentId) return <div className="detail-form detail-form--fill">
    <section className="detail-form__section detail-form__section--scroll sg-form">
      <div className="sg-actions">
        <h3 className="detail-form__section-title">Správa příloh · {selected?'Služba':'Skupina'} · {attachmentLabel}</h3>
        <Action icon="close" disabled={attachment?.isDirty} onClick={()=>{
          setManaging(false);setAttachment(null);setTab('Přílohy');onAttachmentsChanged?.()
        }}>Zavřít správu příloh</Action>
      </div>
          <div className="sg-actions">
            {attachment?.mode==='list' ? <>
              {attachment.hasSelection && <Action icon="eye" onClick={()=>api.current?.view()}>Zobrazit</Action>}
              {!readOnly && <>
                <Action icon="paperclip" onClick={()=>api.current?.add()}>Přidat přílohu</Action>
                {attachment.hasSelection && <>
                  <Action icon="edit" onClick={()=>api.current?.edit()}>Upravit přílohu</Action>
                  <Action icon="duplicate" onClick={()=>api.current?.newVersion()}>Nová verze souboru</Action>
                </>}
              </>}
            </> : <>
              {!readOnly && <Action icon="save" disabled={!attachment?.isDirty} onClick={()=>void api.current?.save()}>Uložit přílohu</Action>}
              <Action icon="close" onClick={()=>api.current?.close()}>Zavřít přílohu</Action>
            </>}
          </div>
      <AttachmentsManagerFrame entityType={attachmentType} entityId={attachmentId} entityLabel={attachmentLabel}
        canManage={!readOnly} onRegisterManagerApi={value=>{api.current=value}} onManagerStateChange={setAttachment}/>
    </section>
  </div>
  return <div className="detail-form detail-form--fill">
    <section className="detail-form__section detail-form__section--scroll sg-form">
      <div className="detail-subdetail">
      <div className="detail-subdetail__header sg-actions">
        <h3 className="detail-form__section-title">{title}</h3>
        <Action icon="close" disabled={busy || attachment?.isDirty} onClick={close}>{editing && !selected?'Zrušit':'Zpět'}</Action>
        {attachmentId && !readOnly && <Action icon="paperclip" disabled={busy} onClick={()=>setManaging(true)}>Správa příloh</Action>}
        {editing && <Action icon="save" disabled={busy || unavailable} onClick={()=>void submit(mode)}>Uložit skupinu</Action>}
        {mode==='read' && !readOnly && !attachment?.isDirty && !busy && <>
          {!g.archived && !locked && <Action icon="edit" onClick={()=>change({mode:'update',group:g,memberId:selected?.id ?? undefined})}>Upravit</Action>}
          {!selected && modern && !g.archived && !locked && <Action icon="duplicate" onClick={()=>{
            if (!g.valid_to || g.needs_review) {setError('Nejprve upravte skupinu, sjednoťte platnost a vyplňte „Platí do“.');return}
            change({mode:'copy',group:g})
          }}>Kopírovat</Action>}
          {!selected && modern && <Action icon={g.archived?'undo':'archive'} onClick={()=>setConfirm(g.archived?'restore':'archive')}>{g.archived?'Obnovit':'Archivovat'}</Action>}
          {!selected && !locked && !g.previous_id && !g.archived && <Action icon="minus" onClick={()=>setConfirm('dissolve')}>Rozpustit</Action>}
        </>}
      </div>
      {mode!=='assign' && <div className="detail-subdetail__tabs sg-actions">{tabs.map(t=>
        <button type="button" className={'common-actions__btn'+(tab===t?' common-actions__btn--active':'')}
          key={t} aria-pressed={tab===t} disabled={busy || attachment?.isDirty} onClick={()=>{
            if(t!=='Přílohy' && !(t==='Položky' && tab==='Přílohy')) setDetail(null)
            setTab(t)
          }}>
          {t==='Přílohy' && <span aria-hidden="true">{getIcon('paperclip')} </span>}
          {t}{t==='Položky'?' ('+items.length+')':''}
        </button>)}</div>}
      <div className="detail-subdetail__content">
      {confirm && <div className="sg-actions">
        <strong>{confirm==='dissolve'?'Rozpustit skupinu? Služby zůstanou samostatné.':confirm==='archive'?'Archivovat skupinu včetně všech služeb?':'Obnovit skupinu včetně všech služeb?'}</strong>
        <Action icon="check" disabled={busy} onClick={()=>void submit(confirm)}>Potvrdit</Action>
        <Action icon="close" disabled={busy} onClick={()=>setConfirm('')}>Zrušit</Action>
      </div>}
      {readOnly && <small>Pro změny přepněte detail objektu do režimu úprav.</small>}
      {error && <p role="alert">{error}</p>}
      {!modern && <p>Společná platnost a kopírování všech položek budou dostupné po migraci 120.</p>}
      {mode==='assign' && focus ? <>
        <strong>{label(focus)} · {range(focus)} · {amount(focus)}</strong>
        <div className="sg-actions">
          <Action icon="folder" onClick={()=>change({mode:'create',focus})}>Nová skupina</Action>
          {groups.filter(x=>!x.archived && !groups.some(y=>y.previous_id===x.id)).map(x=>
            <button type="button" className="common-actions__btn" key={x.id} onClick={()=>change({mode:'update',group:x,focus})}>{x.name} · {range(x)}</button>)}
        </div>
      </> : <>
        {unavailable && !g.archived && <p role="alert">Některé služby nejsou dostupné. Zobrazte archivní služby a ověřte jejich stav.</p>}
        {g.needs_review && <p role="alert">Původní položky mají různá období nebo periodicitu. Zkontrolujte je před sjednocením.</p>}
        {tab==='Základní údaje' && <>
          <fieldset disabled={!editing || busy} className="detail-form__grid detail-form__grid--narrow sg-grid">
            {textField('name','Název skupiny',120)}{textField('payee','Dodavatel')}
            <Field label="Den splatnosti"><input className="detail-form__input" type="number" min={1} max={31} value={g.due_day||''} onChange={e=>update({due_day:Number(e.target.value)})}/></Field>
            <Field label="Celkem za období"><output className="detail-form__input">{invalid || unavailable?'Neúplné':money.format(total)}</output></Field>
            {modern && <>
              <Field label="Platí od"><input className="detail-form__input" type="date" disabled={copying || !!g.previous_id} value={g.valid_from||''} onChange={e=>update({valid_from:e.target.value||null})}/></Field>
              <Field label="Platí do"><input className="detail-form__input" type="date" value={g.valid_to||''} onChange={e=>update({valid_to:e.target.value||null})}/></Field>
              {freq('periodicity_id','Periodicita plateb')}{freq('billing_periodicity_id','Periodicita vyúčtování')}
              {textField('note','Poznámka',2000)}
            </>}
          </fieldset>
          {locked && <p>Tato verze má pokračování. Úpravy provádějte v poslední verzi.</p>}
          {copying && <p>Začátek pokračování je pevný. Vzniknou nové služby bez úhrad a příloh.</p>}
          {editing && modern && mismatch && <label className="detail-form__label sg-check"><input type="checkbox" checked={sync} onChange={e=>setSync(e.target.checked)}/>Sjednotit platnost a periodicitu všech vybraných položek podle skupiny</label>}
        </>}
        {tab==='Položky' && <>
          {!selected && <div className="sg-membership">Položky skupiny <strong>{groupName}</strong> · {items.length} · {invalid?'Neúplné':money.format(total)}</div>}
          {!selected && <div className="sg-items">
            <ListView settingsKey="ServiceGroups.lines" columns={groupColumns(SERVICE_CATALOG_BASE_COLUMNS)} rows={itemRows}
              filterValue={filter} onFilterChange={setFilter} filterPlaceholder="Hledat položku skupiny"
              sort={itemSort} onSortChange={setItemSort} tableWrapperMaxHeight="45vh"
              onRowClick={row=>setDetail(row.raw!.index)} emptyText="Žádné položky."/>
          </div>}
          {selected && <Action icon="undo" onClick={()=>setDetail(null)}>Zpět na položky</Action>}
          {selected && items.map((item,index)=>{
            if (index!==detail) return null
            const old=services.find(s=>s.id===item.id)
            const meta=old ?? catalog.find(c=>c.id===item.service_id)
            const dates=old && (!modern || (g.needs_review && !editing)) ? old : g
            return <fieldset key={item.id??index} className="detail-form__grid detail-form__grid--narrow sg-grid sg-line" disabled={!editing || busy}>
              <Field label="Název služby"><input className="detail-form__input" value={item.name} readOnly/></Field>
              <Field label="Skupina"><input className="detail-form__input" value={groupName} readOnly/></Field>
              <Field label="Kategorie"><input className="detail-form__input" readOnly value={meta?.category_name || '—'}/></Field>
              <Field label="Typ účtování"><input className="detail-form__input" readOnly value={meta?.billing_type_name || '—'}/></Field>
              <Field label="Jednotka"><input className="detail-form__input" readOnly value={meta?.unit_name || '—'}/></Field>
              <Field label="DPH"><input className="detail-form__input" readOnly value={meta?.vat_rate_name || '—'}/></Field>
              <Field label="Periodicita plateb"><input className="detail-form__input" readOnly value={periodicities.find(p=>p.id===g.periodicity_id)?.name || '—'}/></Field>
              <Field label="Periodicita vyúčtování"><input className="detail-form__input" readOnly value={periodicities.find(p=>p.id===g.billing_periodicity_id)?.name || '—'}/></Field>
              <Field label="Platí od"><input className="detail-form__input" type="date" value={dates.valid_from||''} readOnly/></Field>
              <Field label="Platí do"><input className="detail-form__input" type="date" value={dates.valid_to||''} readOnly/></Field>
              {old && range(old)!==range(dates) && <Field label="Původní období"><output className="detail-form__input">{range(old)}</output></Field>}
              <Field label="Částka v Kč"><input className="detail-form__input" disabled={!modern} inputMode="decimal" value={item.amount} onChange={e=>patch(index,{amount:e.target.value.replace(',','.')})}/></Field>
              <label className="detail-form__label sg-check"><input type="checkbox" disabled={!modern} checked={item.is_rebillable} onChange={e=>patch(index,{is_rebillable:e.target.checked})}/>Přefakturovat nájemci</label>
              {scope==='property' && <Field label="Rozúčtovat na jednotky"><select className="detail-form__input" disabled={!modern} value={item.split_to_units?item.split_basis||'manual':''} onChange={e=>patch(index,{split_to_units:!!e.target.value,split_basis:e.target.value})}>
                <option value="">Nerozúčtovat</option><option value="units">Podle jednotek</option><option value="persons">Podle osob</option>
                <option value="area_m2">Podle plochy</option><option value="manual">Ručně</option>
                {item.split_basis && !['units','persons','area_m2','manual'].includes(item.split_basis) && <option value={item.split_basis}>{item.split_basis}</option>}
              </select></Field>}
              {editing && <Action icon="minus" onClick={()=>{setItems(items.filter((_,i)=>i!==index));setDetail(null);setSync(false)}}>Odebrat ze skupiny</Action>}
            </fieldset>
          })}
          {!selected && editing && <fieldset className="detail-form__grid detail-form__grid--narrow sg-grid" disabled={busy}>
            {!copying && <Field label="Existující služba"><select className="detail-form__input" value="" onChange={e=>{
              const row=available.find(s=>s.id===e.target.value)
              if(row){setItems([...items,asItem(row)]);setSync(false);setFilter('')}
            }}><option value="">Vybrat službu…</option>
              {available.map(s=><option key={s.id} value={s.id}>{label(s)} · {range(s)} · {amount(s)} · {s.id.slice(0,8)}</option>)}
            </select></Field>}
            {modern && <>
              <Field label="Z katalogu"><select className="detail-form__input" value="" onChange={e=>{
                const row=catalog.find(c=>c.id===e.target.value)
                if(row) add(row.name,row)
              }}><option value="">Vybrat z katalogu…</option>{catalog.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
              <Field label="Vlastní služba"><input className="detail-form__input" value={manual} onChange={e=>setManual(e.target.value)}/></Field>
              <Action icon="add" disabled={!manual.trim()} onClick={()=>add(manual)}>Přidat vlastní službu</Action>
            </>}
          </fieldset>}
          {!selected && editing && !copying && <details><summary>V jiných skupinách</summary>
            {services.filter(s=>taken.has(s.id)).map(s=><p key={s.id}>{label(s)} · {range(s)} · {groups.find(x=>members(x).includes(s.id))?.name}</p>)}
          </details>}
        </>}
        {tab==='Platební údaje' && <>
          {modern && <fieldset className="detail-form__grid detail-form__grid--narrow sg-grid" disabled={!editing || busy}>
            {textField('account','Účet dodavatele / IBAN')}{textField('payment_method','Způsob úhrady')}
            {textField('vs','Variabilní symbol',10)}{textField('ss','Specifický symbol',10)}{textField('ks','Konstantní symbol',4)}
          </fieldset>}
          {!editing && !readOnly && !g.archived && !g.needs_review && <>
            {['měsíčně','měsíční','měsíc'].includes(periodicities.find(x=>x.id===g.periodicity_id)?.name?.toLowerCase()||'')&&
              <Field label="Počet měsíčních návrhů"><select className="detail-form__input" value={months} onChange={e=>setMonths(Number(e.target.value))}>
              {Array.from({length:12},(_,i)=><option key={i} value={i+1}>{i+1}</option>)}</select></Field>}
            <Field label="Období návrhu"><input className="detail-form__input" type="month" value={month} onChange={e=>{setMonth(e.target.value);setSelectedGroups([])}}/></Field>
            {!!compatible.length && <details><summary>Připojit další skupiny se stejnými platebními údaji</summary>
              {compatible.map(x=><label key={x.id} className="detail-form__label sg-check"><input type="checkbox" checked={selectedGroups.includes(x.id)}
                onChange={e=>setSelectedGroups(e.target.checked?[...selectedGroups,x.id]:selectedGroups.filter(k=>k!==x.id))}/>{x.name} · {range(x)}</label>)}
            </details>}
            <p>Koncept počítá celé částky bez krácení. Před platbou ověřte bankovní údaje.</p>
            {outOfPeriod && <p role="alert">Vyberte měsíc v době platnosti služeb.</p>}
            <button type="button" className="common-actions__btn" disabled={busy || !month || unavailable || invalid || outOfPeriod || total<=0} onClick={()=>void submit('plan')}>{months>1?'Připravit '+months+' návrhů · celkem':'Připravit návrh platby ·'} {money.format(proposedTotal*months)}</button>
          </>}
        </>}
        {tab==='Přílohy' && attachmentId && <>
          <div className="sg-actions">
            <strong>{selected ? 'Služba · '+attachmentLabel+' · Skupina '+groupName : 'Skupina · '+attachmentLabel}</strong>
            {selected && <button type="button" className="common-actions__btn" onClick={()=>setDetail(null)}>Všechny přílohy skupiny</button>}
          </div>
          <DetailAttachmentsSection key={attachmentType+attachmentId} entityType={attachmentType}
            entityId={attachmentId} entityLabel={attachmentLabel} mode="view"/>
        </>}
      </>}
      </div>
      </div>
    </section>
  </div>
}
