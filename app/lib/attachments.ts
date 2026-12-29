/**
 * FILE: app/lib/attachments.ts
 *
 * PURPOSE:
 *   Data layer pro práci s přílohami (documents + document_versions)
 *   pro DetailAttachmentsSection (list i manager).
 *
 * CONTEXT:
 *   - view (read-only list): v_document_latest_version
 *   - tabulky: documents, document_versions
 *   - storage bucket: 'documents'
 *
 * RULES:
 *   - Používat jednotného Supabase klienta z app/lib/supabaseClient.ts
 *   - Žádné createClient() zde (kvůli GoTrueClient duplicitám)
 *   - entity_type musí odpovídat hodnotám ve view (singular), UI může posílat plural
 */

// ==================================================
// 1) IMPORTS
// ==================================================
import { supabase } from '@/app/lib/supabaseClient'

// ==================================================
// 2) TYPES
// ==================================================
export type AttachmentRow = {
  id: string

  entity_type: string
  entity_id: string

  title: string
  description: string | null
  is_archived: boolean

  created_at: string | null
  created_by: string | null
  updated_at: string | null
  updated_by: string | null

  // latest version fields (from view)
  version_id: string | null
  version_number: number | null
  version_created_at: string | null
  version_created_by: string | null
  version_created_by_name?: string | null

  file_path: string
  file_name: string
  mime_type?: string | null
  file_size?: number | null

  created_by_name?: string | null
  updated_by_name?: string | null

  // ✅ Pro equipment attachments (když je entity_type='equipment_binding')
  equipment_name?: string | null
  equipment_id?: string | null

  // ✅ Pro služby (property_service_binding / unit_service_binding)
  service_name?: string | null
}

export type AttachmentVersionRow = {
  id: string
  document_id: string
  version_number: number
  file_path: string
  file_name: string
  mime_type: string | null
  file_size: number | null
  created_at: string | null
  created_by: string | null
  is_archived: boolean

  // ✅ snapshot metadat pro konkrétní verzi
  title: string | null
  description: string | null
}

export type UserNameMap = Record<string, string>

export type ListAttachmentsArgs = {
  includeGroupLinks?: boolean
  entityType: string
  entityId: string
  includeArchived: boolean
}

export type ListAttachmentVersionsArgs = {
  documentId: string
  includeArchived: boolean
}

export type GetSignedUrlArgs = {
  filePath: string
  expiresInSeconds?: number
}

export type CreateAttachmentWithUploadArgs = {
  entityType: string
  entityId: string
  entityLabel?: string | null
  title: string
  description?: string | null
  file: File
}

export type AddAttachmentVersionWithUploadArgs = {
  documentId: string
  entityType: string
  entityId: string
  entityLabel?: string | null
  file: File
}

export type UpdateAttachmentMetadataArgs = {
  documentId: string
  title: string
  description?: string | null
}

// ==================================================
// 3) HELPERS
// ==================================================
const DOCS_BUCKET = 'documents'
export const MAX_UPLOAD_SIZE_BYTES = 50 * 1024 * 1024
export const MAX_UPLOAD_SIZE_LABEL = '50 MB'

function normalizeEntityType(entityType: string): string {
  const t = (entityType ?? '').trim().toLowerCase()
  if (t === 'users') return 'user'
  if (t === 'subjects') return 'subject'
  return t
}

function normalizeAuthError(msg: string) {
  const m = (msg ?? '').toLowerCase()
  if (m.includes('jwt') || m.includes('permission') || m.includes('not allowed') || m.includes('rls') || m.includes('401') || m.includes('403')) {
    return 'Nemáš oprávnění zobrazit přílohy této entity.'
  }
  return msg
}

function safeFileName(name: string) {
  return (name ?? 'file').replace(/[^\w.\-]+/g, '_')
}

function formatFileSizeMb(bytes: number) {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function getUploadSizeError(file: File): string | null {
  if (!file) return 'Chybí soubor.'
  if (file.size > MAX_UPLOAD_SIZE_BYTES) {
    return `Soubor je příliš velký (${formatFileSizeMb(file.size)}). Max ${MAX_UPLOAD_SIZE_LABEL}.`
  }
  return null
}

function buildStoragePath(params: {
  entityType: string
  entityId: string
  documentId: string
  versionNumber: number
  fileName: string
}) {
  const et = normalizeEntityType(params.entityType)
  const fn = safeFileName(params.fileName)
  const vn = String(params.versionNumber).padStart(3, '0')
  // stabilní a čitelné
  return `${et}/${params.entityId}/${params.documentId}/v${vn}_${fn}`
}

async function uploadToStorage(filePath: string, file: File) {
  const sizeError = getUploadSizeError(file)
  if (sizeError) throw new Error(sizeError)
  const { error } = await supabase.storage.from(DOCS_BUCKET).upload(filePath, file, { upsert: true })
  if (error) throw new Error(error.message)
}

/**
 * ✅ Načte aktuální metadata z documents
 * (použijeme jako snapshot do document_versions při vytvoření nové verze)
 */
async function loadDocumentMeta(documentId: string): Promise<{ title: string | null; description: string | null; is_archived?: boolean | null }> {
  const { data, error } = await supabase.from('documents').select('title, description, is_archived').eq('id', documentId).maybeSingle()
  if (error) throw new Error(normalizeAuthError(error.message))
  return {
    title: (data as any)?.title ?? null,
    description: (data as any)?.description ?? null,
    is_archived: (data as any)?.is_archived ?? null,
  }
}

// ==================================================
// 4) DATA LOAD
// ==================================================
export async function listAttachments(args: ListAttachmentsArgs): Promise<AttachmentRow[]> {
  const entityType = normalizeEntityType(args.entityType)

  // ✅ Načti dokumenty přímo k entitě
  let q = supabase
    .from('v_document_latest_version')
    .select('*')
    .eq('entity_type', entityType)
    .eq('entity_id', args.entityId)
    .order('version_created_at', { ascending: false })

  if (!args.includeArchived) q = q.eq('is_archived', false)

  const { data, error } = await q
  if (error) throw new Error(normalizeAuthError(error.message))
  
  let rows = (data ?? []) as AttachmentRow[]

  // ✅ Pokud načítáme přímo vybavení binding, doplň název vybavení
  if (entityType === 'equipment_binding' || entityType === 'property_equipment_binding') {
    try {
      const isUnitEquipment = entityType === 'equipment_binding'
      const equipmentTable = isUnitEquipment ? 'unit_equipment' : 'property_equipment'
      
      const { data: equipment, error: eqError } = await supabase
        .from(equipmentTable)
        .select('id, equipment_id, name, equipment_catalog(equipment_name)')
        .eq('id', args.entityId)
        .maybeSingle()
      
      if (!eqError && equipment) {
        const catalogName = (equipment as any)?.equipment_catalog?.equipment_name ?? null
        rows = rows.map((attach) => ({
          ...attach,
          equipment_name: catalogName || (equipment as any)?.name || null,
          equipment_id: (equipment as any)?.equipment_id || null,
        }))
      }
    } catch (e) {
      // pokud se načtení vybavení nezdařilo, pokračuj bez názvu
    }
  }

  // ✅ Pokud načítáme přímo službu binding, doplň název služby
  if (entityType === 'property_service_binding' || entityType === 'unit_service_binding') {
    try {
      const isUnitService = entityType === 'unit_service_binding'
      const serviceTable = isUnitService ? 'v_unit_services_list' : 'v_property_services_list'

      const { data: serviceRow, error: svcError } = await supabase
        .from(serviceTable)
        .select('id, service_name, name')
        .eq('id', args.entityId)
        .maybeSingle()

      if (!svcError && serviceRow) {
        const resolvedName = (serviceRow as any)?.service_name ?? (serviceRow as any)?.name ?? null
        rows = rows.map((attach) => ({
          ...attach,
          service_name: resolvedName,
        }))
      }
    } catch (e) {
      // pokud se načtení služby nezdařilo, pokračuj bez názvu
    }
  }

  // ✅ Pro jednotku/nemovitost: také načti dokumenty k jejímu vybavení
  if (entityType === 'unit' || entityType === 'units' || entityType === 'property' || entityType === 'properties') {
    try {
      const isUnit = entityType === 'unit' || entityType === 'units'
      const bindingEntityType = isUnit ? 'equipment_binding' : 'property_equipment_binding'
      
      // 1) Najdi všechna vybavení pro danou jednotku/nemovitost
      const equipmentTable = isUnit ? 'unit_equipment' : 'property_equipment'
      const filterCol = isUnit ? 'unit_id' : 'property_id'
      
      let equipmentQ = supabase
        .from(equipmentTable)
        .select('id, equipment_id, name, equipment_catalog(equipment_name)')
        .eq(filterCol, args.entityId)
      
      const { data: equipment, error: eqError } = await equipmentQ
      if (eqError || !equipment) throw eqError
      
      // 2) Pokud je vybavení, načti dokumenty s binding entity_type
      if (equipment.length > 0) {
        const equipmentIds = equipment.map((e) => (e as any).id)
        
        let attachQ = supabase
          .from('v_document_latest_version')
          .select('*')
          .eq('entity_type', bindingEntityType)
          .in('entity_id', equipmentIds)
          .order('version_created_at', { ascending: false })
        
        if (!args.includeArchived) attachQ = attachQ.eq('is_archived', false)
        
        const { data: attachData, error: attachError } = await attachQ
        if (attachError) throw attachError
        
        // 3) Pro každou přílohu, zjisti název vybavení
        if (attachData) {
          const attachWithEquipment = (attachData as AttachmentRow[]).map((attach) => {
            const eq = equipment.find((e) => (e as any).id === attach.entity_id)
            const catalogName = (eq as any)?.equipment_catalog?.equipment_name ?? null
            return {
              ...attach,
              equipment_name: catalogName || (eq as any)?.name || null,
              equipment_id: (eq as any)?.equipment_id || null,
            }
          })
          
          rows = rows.concat(attachWithEquipment)
        }
      }
    } catch (e) {
      // pokud se načtení vybavení nezdařilo, stačí si poradit jen s hlavními dokumenty
    }
  }

  // Linked documents stay on the predecessor. Only expose links in the read list.
  if(entityType==='contracts' && args.includeGroupLinks===true){
    const {data:contract}=await supabase.from('contracts').select('previous_contract_id,continuation_options').eq('id',args.entityId).maybeSingle()
    const ids=contract?.continuation_options?.documents
    if(contract?.previous_contract_id && Array.isArray(ids)&&ids.length){
      const {data:source}=await supabase.from('contracts').select('id').eq('id',contract.previous_contract_id).maybeSingle()
      if(source){
        const {data:docs,error:docError}=await supabase.from('v_document_latest_version').select('*').eq('entity_type','contracts').eq('entity_id',source.id).eq('is_archived',false).in('id',ids)
        if(docError)throw new Error(normalizeAuthError(docError.message))
        for(const doc of docs||[])rows.push({...doc,title:'Předchozí smlouva · '+doc.title})
      }
    }
  }

  const group = entityType === 'service_group'
  const parent = ['unit', 'units', 'property', 'properties'].includes(entityType)
  if (parent || (group && args.includeGroupLinks !== false)) {
    let unit = entityType === 'unit' || entityType === 'units'
    let owner = args.entityId
    let members: string[] = []
    if (group) {
      const result = await supabase.from('service_groups')
        .select('property_id,unit_id,service_group_members(property_service_id,unit_service_id)')
        .eq('id', args.entityId).maybeSingle()
      if (result.error) throw new Error(normalizeAuthError(result.error.message))
      if (!result.data) return rows
      unit = !!result.data.unit_id
      owner = result.data.unit_id ?? result.data.property_id
      members = result.data.service_group_members.map((m: {unit_service_id:string|null,property_service_id:string|null}) =>
        unit ? m.unit_service_id : m.property_service_id).filter((id): id is string => !!id)
      if (!owner || !members.length) return rows
    }

    const appendDocuments = async (type: string, sources: {id:string, name:string|null, service_name?:string|null}[]) => {
      if (!sources.length) return
      const names = new Map(sources.map(s => [s.id, s.name || s.service_name]))
      let query = supabase.from('v_document_latest_version').select('*')
        .eq('entity_type', type).in('entity_id', Array.from(names.keys()))
      if (!args.includeArchived) query = query.eq('is_archived', false)
      const result = await query
      if (result.error) throw new Error(normalizeAuthError(result.error.message))
      for (const doc of result.data ?? []) rows.push({...doc, service_name:names.get(doc.entity_id)})
    }

    const scope = unit ? 'unit' : 'property'
    let services = supabase.from(unit ? 'v_unit_services_list' : 'v_property_services_list')
      .select('id, service_name, name').eq(scope+'_id', owner)
    if (group) services = services.in('id', members)
    const result = await services
    if (result.error) throw new Error(normalizeAuthError(result.error.message))
    await appendDocuments(scope+'_service_binding', result.data ?? [])
    if (parent && args.includeGroupLinks !== false) {
      const groups = await supabase.from('service_groups').select('id,name').eq(scope+'_id', owner)
      if (groups.error) throw new Error(normalizeAuthError(groups.error.message))
      await appendDocuments('service_group', groups.data ?? [])
    }
    rows = Array.from(new Map(rows.map(row => [row.id, row])).values())
      .sort((a,b) => (b.version_created_at ?? '').localeCompare(a.version_created_at ?? ''))
  }

  if (['rent_bill','contracts','contract_evidence_sheets','subject','unit','units'].includes(entityType)) {
    const {data: files, error: filesError} = await supabase.rpc('receipt_files',{kind: entityType, entity:args.entityId})
    if (filesError && entityType === 'rent_bill') throw new Error('Potvrzení se nepodařilo načíst. Obnovte seznam příloh a zkontrolujte přístup.')
    if (Array.isArray(files)) for (const f of files) {
      if(f.voided && !args.includeArchived) continue
      rows.push({
        id:f.id, entity_type:'receipt', entity_id:f.receipt, file_path:'receipt:'+f.id, file_name:f.filename,
        title:(f.voided?'NEPLATNÉ · ':'')+'Potvrzení '+f.period.slice(5,7)+'/'+f.period.slice(0,4)+' · '+f.unit+' · '+f.payer+' · '+f.number,
        description:f.kind+' · '+Number(f.amount).toLocaleString('cs-CZ')+' Kč · Odesláno '+f.sent+'×',
        is_archived:!!f.voided,created_at:f.issued,created_by:f.actor,updated_at:null,updated_by:null,
        version_id:f.id,version_number:1,version_created_at:f.issued,version_created_by:f.actor,mime_type:'application/pdf'
      })
    }
    if (entityType === 'rent_bill' || entityType === 'contract_evidence_sheets') {
      const {data: docs,error}=await supabase.rpc('statement_files',{kind:entityType, entity:args.entityId})
      if(error && error.code!=='PGRST202') throw new Error('Předpisy se nepodařilo načíst.')
      const states: Record<string,string>={accepted:'Přijato službou',issued:'Vystaveno',failed:'Chyba odeslání',pending:'Odesílání',unknown:'Výsledek neznámý'}
      if(Array.isArray(docs)) for(const d of docs) {
        const name='Předpis '+d.period+' · '+d.unit+' · '+d.number
        rows.push({
          id:d.id,entity_type:'statement',entity_id:d.bill,file_path:'statement:'+d.bill+':'+d.id,
          file_name:name.replaceAll('/','-')+'.pdf',title:name,description:states[d.status]||d.status,
          is_archived:false,created_at:d.issued,created_by:d.actor,updated_at:null,updated_by:null,
          version_id:d.id,version_number:1,version_created_at:d.issued,version_created_by:d.actor,mime_type:'application/pdf'
        })
      }
    }
    rows.sort((a,b)=>(b.version_created_at||'').localeCompare(a.version_created_at||''))
  }

  return rows
}

export async function listAttachmentVersions(args: ListAttachmentVersionsArgs): Promise<AttachmentVersionRow[]> {
  let q = supabase
    .from('document_versions')
    .select('*')
    .eq('document_id', args.documentId)
    .order('version_number', { ascending: false })

  if (!args.includeArchived) q = q.eq('is_archived', false)

  const { data, error } = await q
  if (error) throw new Error(normalizeAuthError(error.message))
  return (data ?? []) as AttachmentVersionRow[]
}

/**
 * Fallback map userId -> display_name (pokud view nemá *_by_name).
 * Pokud ve vašem projektu používáte jinou tabulku/view, uprav jen zde.
 */

export async function loadUserDisplayNames(ids: (string | null | undefined)[]): Promise<UserNameMap> {
  const uniq = Array.from(new Set(ids.filter(Boolean).map((x) => String(x))))
  if (uniq.length === 0) return {}

  const map: UserNameMap = {}

  // 1) subjects.id (u tebe to odpovídá created_by v document_versions)
  const { data: byId, error: e1 } = await supabase
    .from('subjects')
    .select('id, display_name')
    .in('id', uniq)

  if (e1) {
    console.warn('loadUserDisplayNames: subjects.id denied/failed:', e1.message)
  } else {
    for (const r of byId ?? []) {
      const id = (r as any)?.id
      const dn = (r as any)?.display_name
      if (id && dn) map[String(id)] = String(dn)
    }
  }

  // 2) subjects.auth_user_id (fallback)
  const { data: byAuth, error: e2 } = await supabase
    .from('subjects')
    .select('auth_user_id, display_name')
    .in('auth_user_id', uniq)

  if (e2) {
    console.warn('loadUserDisplayNames: subjects.auth_user_id denied/failed:', e2.message)
  } else {
    for (const r of byAuth ?? []) {
      const id = (r as any)?.auth_user_id
      const dn = (r as any)?.display_name
      if (id && dn) map[String(id)] = String(dn)
    }
  }

  return map
}

  
// ==================================================
// 5) ACTION HANDLERS
// ==================================================
export async function getAttachmentSignedUrl({ filePath, expiresInSeconds = 60 }: GetSignedUrlArgs): Promise<string> {
  if(filePath.startsWith('statement:')){
    const [,id,ticket]=filePath.split(':')
    const {data}=await supabase.auth.getSession()
    if(!data.session) throw new Error('Přihlaste se.')
    const response=await fetch('/api/statements',{method:'POST',
      headers:{Authorization:'Bearer '+data.session.access_token,'Content-Type':'application/json'},
      body:JSON.stringify({id,ticket,op:'download'})})
    if(!response.ok) throw new Error('Předpis není dostupný.')
    const url=URL.createObjectURL(await response.blob())
    setTimeout(()=>URL.revokeObjectURL(url),expiresInSeconds*1000)
    return url
  }
  if(filePath.startsWith('receipt:')){
    const {data,error}=await supabase.rpc('receipt_pdf',{doc_id:filePath.slice(8)})
    if(error || typeof data!=='string') throw new Error('Potvrzení není dostupné.')
    const bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0))
    const url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}))
    setTimeout(()=>URL.revokeObjectURL(url),expiresInSeconds*1000)
    return url
  }
  const { data, error } = await supabase.storage.from(DOCS_BUCKET).createSignedUrl(filePath, expiresInSeconds)
  if (error) throw new Error(error.message)
  if (!data?.signedUrl) throw new Error('Signed URL nebyla vytvořena.')
  return data.signedUrl
}

export async function createAttachmentWithUpload(args: CreateAttachmentWithUploadArgs): Promise<{ documentId: string }> {
  const entityType = normalizeEntityType(args.entityType)

  // 1) create document
  const { data: doc, error: docErr } = await supabase
    .from('documents')
    .insert({
      entity_type: entityType,
      entity_id: args.entityId,
      title: args.title,
      description: args.description ?? null,
      is_archived: false,
    })
    .select('id, title, description')
    .single()

  if (docErr) throw new Error(normalizeAuthError(docErr.message))
  const documentId = (doc as any)?.id as string
  if (!documentId) throw new Error('Nepodařilo se vytvořit dokument.')

  // ✅ snapshot metadat pro verzi 1
  const snapTitle = (doc as any)?.title ?? args.title ?? null
  const snapDesc = (doc as any)?.description ?? args.description ?? null

  // 2) upload file
  const versionNumber = 1
  const filePath = buildStoragePath({
    entityType,
    entityId: args.entityId,
    documentId,
    versionNumber,
    fileName: args.file.name,
  })

  await uploadToStorage(filePath, args.file)

  // 3) insert version row (včetně snapshot metadat)
  const { error: verErr } = await supabase.from('document_versions').insert({
    document_id: documentId,
    version_number: versionNumber,
    file_path: filePath,
    file_name: args.file.name,
    mime_type: args.file.type ?? null,
    file_size: args.file.size ?? null,
    is_archived: false,

    // ✅ snapshot
    title: snapTitle,
    description: snapDesc,
  })

  if (verErr) throw new Error(normalizeAuthError(verErr.message))

  return { documentId }
}

export async function addAttachmentVersionWithUpload(args: AddAttachmentVersionWithUploadArgs): Promise<void> {
  // 1) zjisti next version_number
  const { data: maxRow, error: maxErr } = await supabase
    .from('document_versions')
    .select('version_number')
    .eq('document_id', args.documentId)
    .order('version_number', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (maxErr) throw new Error(normalizeAuthError(maxErr.message))

  const nextVersion = ((maxRow as any)?.version_number ?? 0) + 1
  const entityType = normalizeEntityType(args.entityType)

  // ✅ 2) načti aktuální metadata dokumentu a ulož je jako snapshot do nové verze
  const meta = await loadDocumentMeta(args.documentId)

  // 3) upload file
  const filePath = buildStoragePath({
    entityType,
    entityId: args.entityId,
    documentId: args.documentId,
    versionNumber: nextVersion,
    fileName: args.file.name,
  })

  await uploadToStorage(filePath, args.file)

  // 4) insert version row (včetně snapshot metadat)
  const { error: verErr } = await supabase.from('document_versions').insert({
    document_id: args.documentId,
    version_number: nextVersion,
    file_path: filePath,
    file_name: args.file.name,
    mime_type: args.file.type ?? null,
    file_size: args.file.size ?? null,
    is_archived: false,

    // ✅ snapshot
    title: meta.title ?? null,
    description: meta.description ?? null,
  })

  if (verErr) throw new Error(normalizeAuthError(verErr.message))
}

export async function updateAttachmentMetadata(args: UpdateAttachmentMetadataArgs): Promise<void> {
  // ✅ aktualizujeme pouze documents (historie verzí zůstává beze změny)
  const { error } = await supabase
    .from('documents')
    .update({
      title: args.title,
      description: args.description ?? null,
    })
    .eq('id', args.documentId)

  if (error) throw new Error(normalizeAuthError(error.message))
}

// ==================================================
// 6) RENDER
// ==================================================
// (util soubor – bez render části)
