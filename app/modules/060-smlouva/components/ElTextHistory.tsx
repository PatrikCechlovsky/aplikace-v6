'use client'

import React, { useEffect, useState } from 'react'
import { supabase } from '@/app/lib/supabaseClient'
import ListView from '@/app/UI/ListView'

const columns = [
  {key:'changed_at',label:'Změněno',width:175},
  {key:'author',label:'Uživatel',width:150},
  {key:'old_name',label:'Původní název',width:170},
  {key:'new_name',label:'Nový název',width:170},
  {key:'old_note',label:'Původní poznámka',width:220},
  {key:'new_note',label:'Nová poznámka',width:220},
]
export default function ElTextHistory({id}:{id:string}) {
  const [rows,setRows]=useState<Record<string,string>[]>([])
  const [filter,setFilter]=useState('')
  const [status,setStatus]=useState('Načítám…')
  useEffect(()=>{
    let live=true
    void supabase.rpc('el_text_log',{target:id}).then(({data,error})=>{
      if(!live)return
      setRows(error?[]:data??[])
      setStatus(error?'Historie oprav není dostupná.':'Žádné textové opravy.')
    })
    return ()=>{live=false}
  },[id])
  if(!rows.length)return <span>{status}</span>
  return <ListView columns={columns} filterValue={filter} onFilterChange={setFilter}
    rows={rows.map((entry,id)=>({id,data:{...entry,changed_at:new Date(entry.changed_at).toLocaleString('cs-CZ')}}))
      .filter(row=>Object.values(row.data).join(' ').toLowerCase().includes(filter.trim().toLowerCase()))}
    emptyText="Žádná odpovídající změna" />
}
