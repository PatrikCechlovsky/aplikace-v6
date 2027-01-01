'use client'
import React, { useEffect, useState } from 'react'
import { supabase } from '@/app/lib/supabaseClient'
import { getIcon } from '@/app/UI/icons'

const labels = {
  read: 'Číst předpisy a zůstatky',
  plan: 'Spravovat plány EL a slevy',
  text: 'Opravovat texty EL',
  manage: 'Spravovat úhrady, doklady a vyúčtování',
  costs: 'Číst výdaje pronajímatele',
  pay: 'Zapisovat výdaje pronajímatele',
}
type Key = keyof typeof labels
type Rights = Record<Key,boolean>
type Row = Rights & {id:string; property:string; link:string; manager:boolean}
const keys=Object.keys(labels) as Key[]
const presets:Record<string,Key[]>={
  'Bez finančních práv':[],
  'Makléř – náhled':['read'],
  'Kontrolor':['read','costs'],
  'Účetní':['read','plan','manage','costs','pay'],
  'Zástupce':keys,
}
const role=(r:Rights)=>Object.keys(presets).find(name=>keys.every(k=>r[k]===presets[name].includes(k)))||'Vlastní'
function rights(r:Rights):Rights {
  return Object.fromEntries(keys.map(k=>[k,r[k]])) as Rights
}
export default function FinancePermissions({owner,delegate,name,editing}:{owner:string;delegate:string;name:string;editing:boolean}) {
  const [rows,set]=useState<Row[]>([])
  const [id,pick]=useState('')
  const [draft,edit]=useState<Rights>()
  const [busy,wait]=useState(false)
  const [message,tell]=useState('')
  const [revision,reload]=useState(0)
  useEffect(()=>{
    let live=true
    void (async()=>{
      const {data,error}=await supabase.rpc('finance_permissions',{o:owner,a:delegate})
      if(!live)return
      if(error||!data?.length){set([]);tell(error?'Finanční oprávnění nejsou dostupná.':'Chybí přihlašovací účet zástupce nebo aktivní nemovitost.');return}
      set(data);pick(data[0].id);edit(rights(data[0]));tell('')
    })()
    return ()=>{live=false}
  },[owner,delegate,revision])
  const row=rows.find(x=>x.id===id)
  const disabled=!row?.manager||!editing||busy
  function toggle(key:Key,value:boolean){
    if(!draft)return
    const next={...draft,[key]:value}
    if(key==='manage'&&value)next.plan=next.read=true
    if(key==='text'&&value)next.plan=true
    if(key==='pay'&&value)next.costs=true
    if(!next.plan)next.text=false
    if(!next.plan||!next.read)next.manage=false
    if(!next.costs)next.pay=false
    edit(next);tell('')
  }
  async function save(){
    if(disabled||!row||!draft)return
    wait(true)
    try{
      const {data,error}=await supabase.rpc('finance_permissions',{o:owner,a:delegate,prop:id,change_set:{expected:row,rights:draft}})
      const saved:Row|undefined=data?.find((x:Row)=>x.id===id)
      if(error||!saved)throw Error()
      set(data);edit(rights(saved));tell('Finanční oprávnění uložena.')
    }catch{tell('Změnu se nepodařilo uložit. Obnovte oprávnění.')}
    finally{wait(false)}
  }
  return <section className="detail-form__section">
    <div className="common-actions">
      <h3 className="detail-form__section-title" style={{marginRight:'auto'}}>Finanční oprávnění · {name}</h3>
      {!disabled&&<button type="button" className="common-actions__btn" title="Uložit finanční oprávnění" aria-label="Uložit finanční oprávnění" disabled={!draft||!keys.some(k=>draft[k]!==row?.[k])} onClick={save}>{getIcon('save')}</button>}
      <button type="button" className="common-actions__btn" title="Obnovit oprávnění" aria-label="Obnovit oprávnění" disabled={busy} onClick={()=>reload(v=>v+1)}>{getIcon('refresh')}</button>
    </div>
    {message&&<div role="status">{message}</div>}
    {row&&draft&&<div className="detail-form__grid detail-form__grid--narrow">
      <label className="detail-form__field">Nemovitost<select className="detail-form__input" value={id} disabled={busy} onChange={e=>{
        const item=rows.find(x=>x.id===e.target.value)
        if(item){pick(item.id);edit(rights(item));tell('')}
      }}>{rows.map(x=><option key={x.id} value={x.id}>{x.property}</option>)}</select></label>
      <label className="detail-form__field">Finanční role<select className="detail-form__input" disabled={disabled} value={role(draft)} onChange={e=>{
        const mask=presets[e.target.value]
        edit(Object.fromEntries(keys.map(k=>[k,mask.includes(k)])) as Rights);tell('')
      }}><option disabled>Vlastní</option>{Object.keys(presets).map(n=><option key={n}>{n}</option>)}</select></label>
      {keys.map(k=><label key={k}><input type="checkbox" checked={draft[k]} disabled={disabled} onChange={e=>toggle(k,e.target.checked)}/> {labels[k]}</label>)}
    </div>}
  </section>
}
