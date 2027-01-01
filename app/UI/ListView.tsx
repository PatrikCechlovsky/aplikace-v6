'use client'

/*
 * FILE: app/UI/ListView.tsx
 * PURPOSE: Opakovatelný ListView vzor pro všechny přehledové seznamy.
 *          - filtr (input)
 *          - zaškrtávátko „Zobrazit archivované“
 *          - tabulka se záhlavím a řádky
 *          - (NEW) 3-stavové řazení přes klik na hlavičku sloupce
 */

import React, { useCallback, useEffect, useRef, useState } from 'react'
import ColumnFilter,{type Rule,cellText,matches,compareCells} from './ColumnFilter'
import ColumnsDrawer,{prepareFilterPreference} from './ListViewColumnsDrawer'
import {applyColumnPrefs,loadViewPrefs,saveViewPrefs,type ViewPrefs} from '@/app/lib/services/viewPrefs'
import { getIcon, type IconKey } from '@/app/UI/icons'
import '@/app/styles/components/ListView.css'

// ============================================================================
// 2) TYPES
// ============================================================================

export type ListViewSortDir = 'asc' | 'desc'
export type ListViewSortState = { key: string; dir: ListViewSortDir } | null

export type ListViewColumn = {
  key: string
  label: string
  headerContent?: React.ReactNode
  align?: 'left' | 'center' | 'right'
  width?: number | string
  sortable?: boolean
  resizable?: boolean
  minWidthPx?: number
  maxWidthPx?: number
}

export type ListViewRow<TData = any> = {
  id: string | number
  data: Record<string, React.ReactNode>
  className?: string
  missing?: string[]
  raw?: TData
}

type FilterMemory={rules:Rule[];remember:boolean;sort:ListViewSortState;top:number;left:number}
const tableMemory=new Map<string,FilterMemory>()
export type ListViewProps<TData = any> = {
  onReturn?: () => void
  filterScope?:string
  onVisibleRows?:(ids:string[]|null)=>void
  settingsKey?: string
  columns: ListViewColumn[]
  rows: ListViewRow<TData>[]

  filterValue: string
  onFilterChange: (value: string) => void
  filterPlaceholder?: string
  toolbarLeftSlot?: React.ReactNode

  showArchived?: boolean
  onShowArchivedChange?: (value: boolean) => void
  showArchivedLabel?: string

  emptyText?: string

  selectedId?: string | number | null
  onRowClick?: (row: ListViewRow<TData>) => void
  onRowDoubleClick?: (row: ListViewRow<TData>) => void

  sort?: ListViewSortState
  onSortChange?: (next: ListViewSortState) => void

  onColumnResize?: (columnKey: string, widthPx: number) => void

  /** otevřít dialog nastavení sloupců */
  onColumnSettings?: () => void
  columnSettingsAriaLabel?: string

  /** extra obsah do pravé části toolbaru */
  toolbarAfterSettings?: React.ReactNode
  toolbarRightSlot?: React.ReactNode

  /** max výška scrollovatelné tabulky (např. pro vazby) */
  tableWrapperMaxHeight?: string | number
}

// ============================================================================
// 3) HELPERS
// ============================================================================

function getAlignClass(align?: 'left' | 'center' | 'right') {
  return align === 'center' ? 'generic-type__cell--center' : align === 'right' ? 'generic-type__cell--right' : ''
}

function getColStyle(w?: number | string): React.CSSProperties | undefined {
  if (w === undefined || w === null || w === '') return undefined
  const widthValue = typeof w === 'number' ? `${w}px` : w
  return { width: widthValue, minWidth: widthValue, maxWidth: widthValue }
}

function sortIndicator(current: ListViewSortState | undefined, key: string): string {
  if (!current || current.key !== key) return ''
  return current.dir === 'asc' ? '▲' : '▼'
}
// ============================================================================
// 4) DATA LOAD
// ============================================================================
// (none)

// ============================================================================
// 5) ACTION HANDLERS
// ============================================================================
// (inline + hooks)

// ============================================================================
// 6) RENDER
// ============================================================================

export default function ListView<TData = any>({
  settingsKey,
  columns: base,
  onReturn, rows:inputRows, filterScope,onVisibleRows,
  filterPlaceholder = 'Hledat podle názvu, kódu nebo popisu...',
  filterValue,
  onFilterChange,
  showArchived = false,
  onShowArchivedChange,
  showArchivedLabel = 'Zobrazit archivované',
  emptyText = 'Žádné záznamy.',
  selectedId = null,
  onRowClick,
  onRowDoubleClick,
  sort = null,
  onSortChange,
  onColumnResize,
  onColumnSettings,
  columnSettingsAriaLabel = 'Nastavit sloupce',
  toolbarLeftSlot,
  toolbarAfterSettings,
  toolbarRightSlot,
  tableWrapperMaxHeight,
}: ListViewProps<TData>) {
  // Only a mounted list may refresh. Coalesce focus and visibility events on mobile.
  const refresh = useRef(onReturn)
  useEffect(() => { refresh.current = onReturn }, [onReturn])
  useEffect(() => {
    let timer: number | undefined
    function resume() {
      window.clearTimeout(timer)
      if (!document.hidden && refresh.current) {
        timer = window.setTimeout(() => { if (!document.hidden) refresh.current?.() }, 150)
      }
    }
    window.addEventListener('focus', resume)
    document.addEventListener('visibilitychange', resume)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('focus', resume)
      document.removeEventListener('visibilitychange', resume)
    }
  }, [])
  const [exportOpen,showExport]=useState(false)
  const [exportScope,scope]=useState('rows')
  const [allFields,fields]=useState(false)
  const [exportError,report]=useState('')
  const [exporting,working]=useState(false)
  const [prefs,setPrefs]=useState<ViewPrefs>({})
  const [issueId,setIssueId]=useState<string|number|null>(null)

  const [drawer,open]=useState(false)
  const managed=!!settingsKey && !onColumnSettings && base.length>1
  const edited=useRef(false)
  useEffect(()=>{
    if(!settingsKey || !managed || typeof loadViewPrefs!=='function')return
    let live=true
    edited.current=false
    setPrefs({})
    void loadViewPrefs(settingsKey,{}).then(value=>{if(live && !edited.current)setPrefs(value||{})}).catch(()=>{})
    return ()=>{live=false}
  },[settingsKey,managed])
  function save(next:ViewPrefs){
    edited.current=true
    setPrefs(next)
    if(settingsKey)void saveViewPrefs(settingsKey,next).catch(()=>{})
  }
  const columns=managed && typeof applyColumnPrefs==='function' ? applyColumnPrefs(base,{...prefs,colHidden:prefs.colHidden?.filter(k=>k!==base[0].key)}) : base
  if(managed){
    onColumnSettings=()=>open(true)
    onColumnResize??=(key,width)=>save({...prefs,colWidths:{...prefs.colWidths,[key]:width}})
  }
  const wrapper=useRef<HTMLDivElement>(null)
  const [panel,showPanel]=useState<string|null>(null)
  const [memory,update]=useState<FilterMemory>({rules:[],remember:false,sort:null,top:0,left:0})
  const [identity,identify]=useState('')
  const tableKey=filterScope||settingsKey||base[0]?.key
  const [storageError,failed]=useState(false)
  const [readyKey,ready]=useState<string>()
  const restored=useRef(false)
  useEffect(()=>{
    const shell=wrapper.current?.closest<HTMLElement>('[data-view-user]')
    const user=shell?.dataset.viewUser
    const key=user&&tableKey?JSON.stringify(['hb.filters.1',user,shell?.dataset.viewTile||location.pathname,tableKey,window.innerWidth<=768?'mobile':'desktop']):''
    identify(key)
    restored.current=false
    let current=tableMemory.get(key)
    if(!current&&key)try{
      const data=JSON.parse(localStorage.getItem(key)||'null')
      if(data&&Array.isArray(data.rules))current={rules:data.rules,sort:data.sort,remember:true,top:0,left:0}
    }catch{failed(true)}
    const initial=current||{rules:[],remember:false,sort:null,top:0,left:0}
    if(key)tableMemory.set(key,initial)
    update(initial)
    ready(tableKey)
  },[tableKey])
  const rules=memory.rules
  function saveTable(patch:Partial<FilterMemory>){
    const next={...memory,...patch}
    update(next)
    if(!identity)return
    tableMemory.set(identity,next)
    try{
      if(next.remember)localStorage.setItem(identity,JSON.stringify({rules:next.rules,sort:next.sort}))
      else localStorage.removeItem(identity)
      failed(false)
    }catch{failed(true)}
  }
  function applyRules(next:Rule[]){
    saveTable({rules:next,top:0})
    if(wrapper.current)wrapper.current.scrollTop=0
    showPanel(null)
  }
  const filtered=rules.length?inputRows.filter(r=>rules.every(rule=>matches(rule,cellText(r.data[rule.key])))):inputRows
  const localSort=memory.sort
  const rows=localSort?[...filtered].sort((a,b)=>(localSort.dir==='asc'?1:-1)*compareCells(cellText(a.data[localSort.key]),cellText(b.data[localSort.key]))):filtered
  const visibleIds=rules.length?JSON.stringify(rows.map(r=>String(r.id))):''
  useEffect(()=>{if(readyKey===tableKey)onVisibleRows?.(visibleIds?JSON.parse(visibleIds):null)},[readyKey,tableKey,visibleIds,onVisibleRows])
  useEffect(()=>{
    const el=wrapper.current
    if(!identity||!el||!rows.length||restored.current)return
    restored.current=true
    el.scrollTop=memory.top
    el.scrollLeft=memory.left
  },[identity,rows.length,memory])
  const issues=issueId===null ? undefined : rows.find(row=>row.id===issueId)?.missing
  const column=panel?columns.find(c=>c.key===panel)||rules.find(r=>r.key===panel):undefined
  const remember=(enabled:boolean)=>saveTable({remember:enabled})
  function sortColumn(next:ListViewSortState){
    if(onSortChange)onSortChange(next)
    saveTable({sort:onSortChange?null:next})
  }
  const tableWrapperStyle = typeof tableWrapperMaxHeight !== 'undefined'
    ? { maxHeight: typeof tableWrapperMaxHeight === 'number' ? `${tableWrapperMaxHeight}px` : tableWrapperMaxHeight }
    : undefined
  const listViewClassName = ['listview', typeof tableWrapperMaxHeight !== 'undefined' ? 'listview--auto' : '']
    .filter(Boolean)
    .join(' ')
  const dragRef = useRef<{
    key: string
    startX: number
    startW: number
    minW: number
    maxW: number
  } | null>(null)

  const stopDrag = useCallback(() => {
    dragRef.current = null
  }, [])

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!dragRef.current) return
      e.preventDefault()

      const d = dragRef.current
      const dx = e.clientX - d.startX
      let w = d.startW + dx
      if (!Number.isFinite(w)) return

      if (w < d.minW) w = d.minW
      if (w > d.maxW) w = d.maxW

      onColumnResize?.(d.key, Math.round(w))
    }

    const onUp = () => {
      if (!dragRef.current) return
      stopDrag()
    }

    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
  }, [onColumnResize, stopDrag])

  return (
    <div className={listViewClassName}>
      <div className="listview__toolbar">
        <div className="listview__toolbar-left">
          {!!rules.length&&<div className="hb-active-filters">
            <button type="button" onClick={()=>showPanel('')}>Filtry ({rules.length}) · {rows.length} z {inputRows.length}</button>
            <button type="button" title="Zrušit všechny filtry sloupců" aria-label="Zrušit všechny filtry sloupců" onClick={()=>applyRules([])}>{getIcon('close')}</button>
          </div>}
          {storageError&&<span role="alert">Filtry se nepodařilo uložit.</span>}
          {toolbarLeftSlot ?? <input
            type="text"
            className="generic-type__filter-input"
            placeholder={filterPlaceholder}
            value={filterValue}
            onChange={(e) => onFilterChange(e.target.value)}
          />}
          <button type="button" className="listview__columns-btn" disabled={!rows.length} title="Export tabulky" aria-label="Export tabulky" aria-expanded={exportOpen} onClick={()=>{scope('rows');fields(false);report('');showExport(!exportOpen)}}>{getIcon('download')}</button>
          {typeof onColumnSettings === 'function' && (
            <button
              type="button"
              className="listview__columns-btn"
              onClick={()=>{prepareFilterPreference?.(identity?{enabled:memory.remember,change:remember}:undefined);onColumnSettings?.()}}
              title={columnSettingsAriaLabel}
              aria-label={columnSettingsAriaLabel}
            >
              {getIcon('settings' as IconKey)}
            </button>
          )}
          {toolbarAfterSettings}
        </div>

        <div className="listview__toolbar-right">
          {toolbarRightSlot}
          {typeof onShowArchivedChange === 'function' ? (
            <label className="generic-type__checkbox-label">
              <input type="checkbox" checked={showArchived} onChange={(e) => onShowArchivedChange?.(e.target.checked)} />
              <span>{showArchivedLabel}</span>
            </label>
          ) : null}
        </div>
      </div>

      {exportOpen && <div className="listview__toolbar" role="group" aria-label="Export dat">
        <select aria-label="Řádky exportu" value={exportScope} onChange={e=>scope(e.target.value)}>
          <option value="rows">Zobrazené řádky ({rows.length})</option>
          <option value="selected" disabled={!rows.some(r=>r.id===selectedId)}>Vybraný řádek</option>
        </select>
        <label><input type="checkbox" checked={allFields} onChange={e=>fields(e.target.checked)}/> Všechny sloupce seznamu</label>
        {['xlsx','csv','print'].map(f=><button type="button" key={f} disabled={exporting||!rows.length} onClick={async()=>{
          const data=exportScope==='selected'?rows.filter(r=>r.id===selectedId):rows
          if(!data.length)return report('Vyberte řádek.')
          report('');working(true)
          try{const {exportRows}=await import('../lib/tableExport');await exportRows(data,allFields?base:columns,f,settingsKey||'Tabulka')}
          catch{report('Export se nezdařil. Pro tisk povolte otevření okna.')}finally{working(false)}
        }}>{f==='xlsx'?'Excel':f==='csv'?'CSV':'Tisk / PDF'}</button>)}
        <button type="button" aria-label="Zavřít export" onClick={()=>showExport(false)}>×</button>
        {exportError && <span role="alert">{exportError}</span>}
      </div>}
      {!!issues?.length && <div role="status" style={{padding:'6px 10px',overflowWrap:'anywhere'}}>
        <button type="button" className="common-actions__btn" aria-label="Zavřít upozornění" onClick={()=>setIssueId(null)}>×</button>
        {' Doplnit – '+issues.join(', ')}
      </div>}
      {panel!==null&&<ColumnFilter key={panel} column={column?{key:column.key,label:column.label,sortable:base.find(c=>c.key===column.key)?.sortable}:undefined} rules={rules} close={()=>showPanel(null)}
        choose={showPanel} apply={applyRules} sort={sortColumn} canRemember={!!identity} remember={memory.remember} toggle={remember}
        items={column?inputRows.filter(r=>rules.every(rule=>rule.key===column.key||matches(rule,cellText(r.data[rule.key])))).map(r=>cellText(r.data[column.key])):[]}/>}
      <div className="listview__table-wrapper" style={tableWrapperStyle} ref={wrapper} onScroll={e=>{
        if(identity){const entry=tableMemory.get(identity);if(entry){entry.top=e.currentTarget.scrollTop;entry.left=e.currentTarget.scrollLeft}}
      }}>
        <table className="generic-type__table" style={{ tableLayout: 'fixed' }}>
          <thead>
            <tr>
              {columns.map((col) => {
                const alignClass = getAlignClass(col.align)
                const canSort = col.key!=='select' && !!col.label && col.sortable!==false
                const indicator = canSort ? sortIndicator(localSort ?? sort ?? undefined, col.key) : ''
                const canResize = typeof onColumnResize === 'function' && (col.resizable ?? true)

                return (
                  <th
                    key={col.key}
                    className={['generic-type__cell', alignClass].filter(Boolean).join(' ')}
                    style={{
                      ...getColStyle(col.width),
                      cursor: canSort ? 'pointer' : undefined,
                      userSelect: canSort ? 'none' : undefined,
                      // ❗DŮLEŽITÉ: už NENÍ inline `position: relative`
                      // sticky se řídí CSS (thead th { position: sticky })
                    }}
                    aria-sort={indicator === '▲' ? 'ascending' : indicator ? 'descending' : undefined}
                  >
                    {col.key !== 'select' && col.label ? (
                      <button type="button" className="hb-filter-trigger"
                        aria-pressed={rules.some(r=>r.key===col.key)} aria-haspopup="dialog"
                        title={'Filtr – '+col.label} aria-label={'Filtr – '+col.label}
                        onClick={()=>showPanel(col.key)}>
                        <span>{col.headerContent ?? col.label}</span>
                        <span aria-hidden="true">{indicator || getIcon('column-filter')}</span>
                      </button>
                    ) : col.headerContent ?? col.label}

                    {/* RESIZE úchyt (tahání šířky) */}
                    {canResize ? (
                      <span
                        role="separator"
                        aria-orientation="vertical"
                        onMouseDown={(e) => {
                          e.preventDefault()
                          e.stopPropagation()

                          const th = e.currentTarget.parentElement as HTMLElement | null
                          if (!th) return
                          const rect = th.getBoundingClientRect()
                          const startW = rect.width

                          const minW = col.minWidthPx ?? 80
                          const maxW = col.maxWidthPx ?? 1200

                          dragRef.current = {
                            key: col.key,
                            startX: e.clientX,
                            startW,
                            minW,
                            maxW,
                          }
                        }}
                        style={{
                          position: 'absolute',
                          top: 0,
                          right: 0,
                          width: 10,
                          height: '100%',
                          cursor: 'col-resize',
                          userSelect: 'none',
                        }}
                        title="Táhni pro změnu šířky"
                      />
                    ) : null}
                  </th>
                )
              })}
            </tr>
          </thead>

          <tbody>
            {rows.length === 0 ? (
              <tr className="generic-type__row generic-type__row--empty">
                <td className="generic-type__cell" colSpan={columns.length}>
                  {emptyText}
                </td>
              </tr>
            ) : (
              rows.map((row) => {
                const isSelected = selectedId !== null && row.id === selectedId
                const rowClassNames = ['generic-type__row', isSelected ? 'generic-type__row--selected' : '', row.className ?? '']
                  .filter(Boolean)
                  .join(' ')

                return (
                  <tr key={row.id} className={rowClassNames} onClick={() => onRowClick?.(row)} onDoubleClick={() => onRowDoubleClick?.(row)}>
                    {columns.map((col, index) => {
                      const alignClass = getAlignClass(col.align)
                      return (
                        <td key={col.key} className={['generic-type__cell', alignClass].filter(Boolean).join(' ')} style={getColStyle(col.width)}>
                          {index===0 && !!row.missing?.length && (
                            <button type="button" aria-expanded={row.id===issueId}
                              onClick={ev=>{ev.stopPropagation();setIssueId(row.id===issueId?null:row.id)}}
                              onDoubleClick={ev=>ev.stopPropagation()} aria-label={'Doplnit – '+row.missing.join(', ')}
                              title={'Doplnit – '+row.missing.join(', ')}
                              style={{display:'inline-block',border:0,padding:0,cursor:'pointer',background:'#ffcf42',color:'#332500',borderRadius:'50%',fontWeight:800,textAlign:'center',width:18,lineHeight:'18px',marginRight:5}}>!</button>
                          )}
                          {row.data[col.key] ?? null}
                        </td>
                      )
                    })}
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>
      {managed && drawer && <ColumnsDrawer open columns={base} fixedFirstKey={base[0].key}
        value={{order:prefs.colOrder??[],hidden:prefs.colHidden??[]}}
        onChange={v=>save({...prefs,colOrder:v.order,colHidden:v.hidden})}
        onClose={()=>open(false)} onReset={()=>save({})}/>}
    </div>
  )
}
