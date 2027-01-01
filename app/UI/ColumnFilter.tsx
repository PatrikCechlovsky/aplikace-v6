'use client'
import React,{useEffect,useRef,useState} from 'react'
import type {ListViewSortState} from './ListView'

export type Rule={key:string;label:string;mode:string;value:string;end:string;values?:string[]}
export function cellText(node:React.ReactNode):string{
 if(node==null)return ''
 if(typeof node==='boolean')return node?'Ano':'Ne'
 if(Array.isArray(node))return node.map(cellText).filter(Boolean).join(' ')
 if(React.isValidElement(node)){
   const p=node.props as {children?:React.ReactNode;checked?:boolean;value?:string;label?:string;text?:string}
   return cellText(p.checked??p.children??p.label??p.text??p.value)
 }
 const v=String(node).trim().replace(/\s+/g,' ')
 return v==='—'||v==='–'?'':v
}
const normalize=(v:string)=>v.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
export function dateKey(v:string){
 const iso=/^(\d{4})-(\d{2})(?:-(\d{2}))?(?:[T ].*)?$/.exec(v)
 if(iso)return iso[1]+'-'+iso[2]+'-'+(iso[3]||'01')
 const local=/^(?:(\d{1,2})\.\s*)?(\d{1,2})[./]\s*(\d{4})(?:[ ,].*)?$/.exec(v)
 return local?local[3]+'-'+local[2].padStart(2,'0')+'-'+(local[1]||'1').padStart(2,'0'):''
}
function numberKey(v:string){
 const text=v.replace(/\s/g,'').replace(/(Kč|CZK|€|EUR|%|m²|m³|kWh)$/i,'').replace(',','.')
 return /^[-+]?\d+(\.\d+)?$/.test(text)?Number(text):NaN
}
export function compareCells(a:string,b:string){
 const d=dateKey(a),e=dateKey(b)
 if(d&&e)return d.localeCompare(e)||a.localeCompare(b,'cs',{numeric:true})
 const n=numberKey(a)-numberKey(b)
 return Number.isFinite(n)?n:a.localeCompare(b,'cs',{numeric:true,sensitivity:'base'})
}
export function matches(rule:Rule,text:string){
 if(rule.values&&!rule.values.includes(text))return false
 const {mode,value,end}=rule
 if(mode==='empty')return !text
 if(mode==='filled')return !!text
 if(mode==='all')return true
 if(mode==='date'||mode==='month'||mode==='year'){
 const d=dateKey(text)
 return !!d&&(mode==='date'?(!value||d>=value)&&(!end||d<=end):d.startsWith(value))
 }
 if(['range','gt','lt','eq'].includes(mode)){
 const n=numberKey(text)
 if(!Number.isFinite(n))return false
 return mode==='range'?(!value||n>=Number(value))&&(!end||n<=Number(end)):mode==='gt'?n>Number(value):mode==='lt'?n<Number(value):n===Number(value)
 }
 const v=normalize(value),t=normalize(text)
 return mode==='starts'?t.startsWith(v):mode==='not'?!t.includes(v):t.includes(v)
}
const modes={all:'Bez podmínky',empty:'Prázdné',filled:'Vyplněné',contains:'Obsahuje',not:'Neobsahuje',starts:'Začíná na',range:'Číslo od–do',gt:'Větší než',lt:'Menší než',eq:'Rovná se',date:'Datum od–do',month:'Měsíc',year:'Rok'}
type Props={column?:{key:string;label:string;sortable?:boolean};rules:Rule[];items:string[];close:()=>void;apply:(rules:Rule[])=>void;sort:(v:ListViewSortState)=>void;remember:boolean;toggle:(v:boolean)=>void;canRemember:boolean;choose:(key:string)=>void}
export default function ColumnFilter({column,rules,items,close,apply,sort,remember,toggle,canRemember,choose}:Props){
 const dialog=useRef<HTMLDialogElement>(null)
 useEffect(()=>{const el=dialog.current!;el.showModal();return ()=>el.close()},[])
 const rule=rules.find(r=>r.key===column?.key)
 const options=Array.from(new Set([...items,...(rule?.values||[])])).sort(compareCells)
 const [query,search]=useState('')
 const [values,pick]=useState(rule?.values)
 const [mode,setMode]=useState(rule?.mode||'all')
 const [value,setValue]=useState(rule?.value||'')
 const [end,setEnd]=useState(rule?.end||'')
 const filtered=options.filter(v=>normalize(v||'Prázdné').includes(normalize(query)))
 const selected=values??options
 const all=filtered.length>0&&filtered.every(v=>selected.includes(v))
 const range=mode==='range'||mode==='date'
 const fieldType=['date','month'].includes(mode)?mode:['range','gt','lt','eq','year'].includes(mode)?'number':'text'
 const invalid=range?(value===''&&end==='')||!!(value&&end&&(mode==='date'?value>end:Number(value)>Number(end))):!['all','empty','filled'].includes(mode)&&(!value.trim()||(mode==='year'&&!/^\d{4}$/.test(value)))
 const without=rules.filter(r=>r.key!==column?.key)
 function select(next:string[]){pick(next.length===options.length?undefined:next)}
 return <dialog ref={dialog} className="hb-column-filter" aria-label={column?'Filtr – '+column.label:'Aktivní filtry'} onCancel={close} onClick={e=>{if(e.target===dialog.current)close()}}>
 <div>
 <header><strong>{column?.label||'Filtry sloupců'}</strong><button type="button" onClick={close}>Zavřít</button></header>
 {column?<>
 {column.sortable!==false&&<div className="hb-filter-actions">{(['asc','desc'] as const).map(dir=><button type="button" key={dir} onClick={()=>{sort({key:column.key,dir});close()}}>{dir==='asc'?'Vzestupně':'Sestupně'}</button>)}<button type="button" onClick={()=>{sort(null);close()}}>Bez řazení</button></div>}
 <select aria-label="Podmínka" value={mode} onChange={e=>{setMode(e.target.value);setValue('');setEnd('')}}>{Object.entries(modes).map(([v,label])=><option key={v} value={v}>{label}</option>)}</select>
 {!['all','empty','filled'].includes(mode)&&<div className="hb-filter-actions">
 <label>{range?'Od':'Hodnota'}<input type={fieldType} step={fieldType==='number'?'any':undefined} value={value} onChange={e=>setValue(e.target.value)}/></label>
 {range&&<label>Do<input type={fieldType} step={fieldType==='number'?'any':undefined} value={end} onChange={e=>setEnd(e.target.value)}/></label>}
 </div>}
 <input placeholder="Hledat hodnotu" aria-label="Hledat hodnotu" value={query} onChange={e=>search(e.target.value)}/>
 <label><input type="checkbox" checked={all} onChange={()=>select(all?selected.filter(v=>!filtered.includes(v)):Array.from(new Set([...selected,...filtered])))}/>Vybrat vše ({filtered.length})</label>
 <div className="hb-filter-values">{filtered.map(v=><label key={v}><input type="checkbox" checked={selected.includes(v)} onChange={e=>select(e.target.checked?[...selected,v]:selected.filter(s=>s!==v))}/>{v||'(Prázdné)'}</label>)}</div>
 </>:rules.length?rules.map(r=><div key={r.key} className="hb-filter-actions"><button type="button" onClick={()=>choose(r.key)}>{r.label} · {r.mode==='all'?'Výběr':modes[r.mode as keyof typeof modes]} {[r.value,r.end].filter(Boolean).join(' – ')} {r.values?.map(v=>v||'(Prázdné)').join(', ')}</button><button type="button" onClick={()=>apply(rules.filter(x=>x.key!==r.key))}>Zrušit</button></div>):'Bez aktivních filtrů'}
 {canRemember&&<label><input type="checkbox" checked={remember} onChange={e=>toggle(e.target.checked)}/>Pamatovat filtry</label>}
 <footer><button type="button" onClick={()=>apply(column?without:[])}>{column?'Zrušit filtr':'Zrušit všechny filtry'}</button>
 {column&&<button type="button" disabled={invalid||!!values&&!values.length} onClick={()=>apply(mode==='all'&&!values?without:[...without,{...column,mode,value,end,values}])}>Použít</button>}</footer>
 </div></dialog>
}
