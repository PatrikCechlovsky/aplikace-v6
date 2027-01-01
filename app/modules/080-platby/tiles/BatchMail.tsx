'use client'
import React,{useEffect,useRef,useState} from 'react'
import {supabase} from '@/app/lib/supabaseClient'
import {getIcon,type IconKey} from '@/app/UI/icons'
import type {Board} from './RentTile'

type Bill=Board['bills'][number]
type Check={changed?:boolean;stamp?:string;to?:string;state?:string;event?:string;amount?:number;reason?:string;recipient?:string;issued?:string;qr?:boolean;mode?:string}
const states:Record<string,string>={
  accepted:'Přijato službou',pending:'Probíhá odeslání',unknown:'Ověřit v Resendu',failed:'Odeslání selhalo',
  delivered:'Doručeno',opened:'Otevřeno',clicked:'Kliknutí na odkaz',bounced:'Nedoručeno',complained:'Stížnost',
  delivery_delayed:'Zpoždění',queued:'Ve frontě',sent:'Odesláno',suppressed:'Zablokováno',unavailable:'Přijato · doručení neověřeno'
}
const currency=(v:number)=>v.toLocaleString('cs-CZ',{style:'currency',currency:'CZK'})
async function request(id:string,op:string,params:Record<string,unknown>={}){
  const {data}=await supabase.auth.getSession()
  if(!data.session)throw Error('Přihlaste se.')
  const res=await fetch('/api/statements',{method:'POST',headers:{Authorization:'Bearer '+data.session.access_token,'Content-Type':'application/json'},
    body:JSON.stringify({id,op,batch:true,...params})})
  if(!res.ok)throw Error((await res.json()).error||'Nelze ověřit')
  return op==='preview'?res.blob():res.json()
}
export default function BatchMail({board,close}:{board:Board;close:()=>void}){
  const [month,pick]=useState(()=>{
    const [y,m]=new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Prague'}).split('-').map(Number)
    return new Date(Date.UTC(y,m,1)).toISOString().slice(0,7)
  })
  const [checks,set]=useState<Record<string,Check>>({})
  const [selection,choose]=useState<string[]>([])
  const [progress,tell]=useState('')
  const [pdf,display]=useState('')
  const lock=useRef(false),live=useRef(true)
  const rows=board.bills.filter(b=>!b.archived&&b.period===month+'-01').sort((a,b)=>a.unit_name.localeCompare(b.unit_name,'cs',{numeric:true}))
  const possible=(b:Bill)=>!b.readOnly&&b.valid&&b.confirmed&&!b.settled&&!!b.due
  const allowed=rows.filter(b=>possible(b)&&checks[b.id]?.stamp&&!checks[b.id].reason&&(checks[b.id].amount??0)>0)
  const standard=allowed.filter(b=>!checks[b.id].changed)
  const chosen=allowed.filter(b=>selection.includes(b.id))
  const busy=!!progress
  const update=(id:string,v:Check)=>set(old=>({...old,[id]:v}))
  useEffect(()=>{
    live.current=true
    const warn=(e:BeforeUnloadEvent)=>{if(lock.current){e.preventDefault();e.returnValue=''}}
    window.addEventListener('beforeunload',warn)
    return ()=>{live.current=false;window.removeEventListener('beforeunload',warn)}
  },[])
  useEffect(()=>()=>{if(pdf)URL.revokeObjectURL(pdf)},[pdf])
  useEffect(()=>{
    let cancelled=false
    const start=setTimeout(()=>{if(!cancelled)void processRows('read')},0)
    return ()=>{cancelled=true;clearTimeout(start)}
  },[month])
  async function changeMode(b:Bill,mode:string){
    const c=board.contracts?.find(x=>x.id===b.contract_id)
    if(!c||lock.current||!['off','manual'].includes(mode))return
    if(!window.confirm((mode==='off'?'Vypnout zasílání všech předpisů':'Přepnout zasílání na ruční')+' pro smlouvu '+c.number+' · '+b.tenant_name+'?'))return
    lock.current=true;tell('Ukládám nastavení smlouvy')
    choose(old=>old.filter(id=>id!==b.id))
    try{
      const {error}=await supabase.rpc('rent_preference',{p_id:c.id,p:{mode,tenant:c.tenantKey}})
      if(error)throw Error()
      update(b.id,await request(b.id,'read'))
    }catch{update(b.id,{reason:'Ověřte nastavení ve smlouvě a obnovte přehled.'})}
    finally{lock.current=false;tell('')}
  }
  async function processRows(mode:'read'|'send'|'verify'){
    if(lock.current)return
    const sending=mode==='send'
    const list=sending?chosen:rows.filter(possible)
    if(sending&&(!list.length||!window.confirm('Odeslat '+list.length+' samostatných e-mailů s PDF za '+month.slice(5)+'/'+month.slice(0,4)+' na označené adresy?')))return
    lock.current=true
    choose([])
    try{
      for(let index=0;index<list.length;index++){
        const b=list[index]
        if(!live.current)break
        const c=checks[b.id]
        tell((sending?'Odesílám':'Kontroluji')+' '+(index+1)+' z '+list.length+' · Nezavírejte přehled')
        try{
          if(sending){
            const result=await request(b.id,'send',{stamp:c.stamp,to:c.to,confirm:true,changedRecipient:c.changed?c.recipient:undefined})
            update(b.id,{...c,changed:false,state:result.state,event:'',reason:states[result.state]||'Ověřte historii',recipient:c.to,issued:new Date().toISOString()})
          }else update(b.id,await request(b.id,'read',{verifyDelivery:mode==='verify'}))
        }catch(e){update(b.id,{to:c?.to,reason:sending?'Ověřte historii před opakováním':e instanceof Error?e.message:'Nelze ověřit'})}
        if(mode!=='read'&&index+1<list.length)await new Promise(r=>setTimeout(r,600))
      }
    }finally{lock.current=false;tell('')}
  }
  async function preview(id:string){
    if(lock.current)return
    lock.current=true;tell('Připravuji náhled')
    try{
      const data=await request(id,'preview',{stamp:checks[id].stamp})
      if(live.current)display(URL.createObjectURL(data))
    }catch{update(id,{reason:'Obnovte podklady'})}
    finally{lock.current=false;tell('')}
  }
  function icon(key:IconKey,label:string,fn:()=>void,disabled=false){
    return <button type="button" className="common-actions__btn" aria-label={label} title={label} disabled={disabled||busy} onClick={fn}>{getIcon(key)}</button>
  }
  return <section className="detail-form__section hb-batch">
    <header className="hb-document-header">
      <h3>Hromadné odeslání předpisů</h3>
      <div className="common-actions">
        {!pdf&&icon('refresh','Ověřit doručení a obnovit adresy',()=>void processRows('verify'))}
        {!pdf&&icon('send','Odeslat vybrané předpisy',()=>void processRows('send'),!chosen.length)}
        {icon('close','Zavřít',()=>pdf?display(''):close())}
      </div>
    </header>
    {pdf?<iframe title="Náhled PDF" src={pdf} style={{width:'100%',height:'65vh'}}/>:<>
      <div className="hb-batch-tools">
        <label>Období <input type="month" value={month} disabled={busy} onChange={e=>{pick(e.target.value);choose([]);set({})}}/></label>
        <label><input type="checkbox" disabled={busy||!standard.length} checked={!!standard.length&&standard.every(b=>selection.includes(b.id))}
          onChange={e=>choose(e.target.checked?Array.from(new Set([...selection,...standard.map(b=>b.id)])):[])}/> Vybrat připravené ({standard.length})</label>
        <strong role="status">{progress||'Vybráno '+chosen.length+' z '+rows.length}</strong>
      </div>
      {!rows.length?<p>Pro toto období nejsou dostupné předpisy.</p>:<div className="hb-scroll">
        <table className="generic-type__table"><thead><tr>{['Výběr','Jednotka a nájemník','K úhradě','E-mail nájemníka','Zasílání smlouvy','Stav','PDF'].map(h=><th key={h}>{h}</th>)}</tr></thead>
          <tbody>{rows.map(b=>{
            const c=checks[b.id]
            const status=b.readOnly?'Pouze čtení':!possible(b)?'Neplatný, neschválený nebo uzavřený':
              !c?'Kontrola…':c.mode==='off'?'Nezasílat':c.changed&&!c.reason?'Jiná původní adresa · vyberte jednotlivě':states[c.event||'']||states[c.state||'']||c.reason||(c.mode==='monthly'?'Připraveno · automaticky':'Připraveno')
            return <tr key={b.id} className="generic-type__row">
              <td><input type="checkbox" aria-label={b.unit_name+' · '+b.tenant_name} checked={chosen.includes(b)} disabled={busy||!allowed.includes(b)}
                onChange={e=>choose(e.target.checked?[...selection,b.id]:selection.filter(id=>id!==b.id))}/></td>
              <td><b>{b.unit_name}</b><br/>{b.tenant_name}</td>
              <td>{currency(c?.amount??Math.max(0,b.balance))}{c?.qr===false&&<small> · bez QR</small>}</td>
              <td>{c?.to||'—'}</td>
              <td>{c?.mode && board.contracts?.some(x=>x.id===b.contract_id) &&
                <select aria-label={'Zasílání · '+b.unit_name} disabled={busy} value={c.mode} onChange={e=>void changeMode(b,e.target.value)}>
                  <option value="manual">Ručně</option>
                  {c.mode==='monthly'&&<option value="monthly">Automaticky</option>}
                  <option value="off">Nezasílat</option>
                </select>}</td>
              <td>{status}{c?.issued&&<small><br/>{new Date(c.issued).toLocaleString('cs-CZ',{timeZone:'Europe/Prague'})}</small>}</td>
              <td>{allowed.includes(b)&&icon('view','Náhled PDF · '+b.unit_name,()=>void preview(b.id))}</td>
            </tr>
          })}</tbody>
        </table>
      </div>}
    </>}
  </section>
}
