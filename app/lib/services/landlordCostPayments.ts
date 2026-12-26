// FILE: app/lib/services/landlordCostPayments.ts
// PURPOSE: Service layer pro nákladové skupiny a platby pronajímatele (modul 080)
// NOTES: MVP pro roční přehled a seskupení více služeb do jedné platby

import { supabase } from '@/app/lib/supabaseClient'

export type LandlordCostGroupRow = {
  id: string
  landlord_id: string
  service_frequency?: string | null
  payment_terms?: Partial<Record<'account' | 'vs' | 'ss' | 'ks' | 'method', string>> | null
  payee_name?: string | null
  property?: { display_name: string } | null
  unit?: { display_name: string } | null
  property_id: string | null
  unit_id: string | null
  name: string
  status: 'draft' | 'k_uhrade' | 'castecne_uhrazeno' | 'uhrazeno' | 'po_splatnosti' | 'zruseno'
  periodicity: 'monthly' | 'quarterly' | 'yearly' | 'one_time'
  billing_periodicity: 'monthly' | 'quarterly' | 'yearly' | 'one_time'
  period_year: number | null
  period_month: number | null
  due_date: string | null
  currency: string
  planned_total: number
  paid_total: number
  note: string | null
  is_archived: boolean
  created_at: string
  updated_at: string
}

export type LandlordCostGroupItemRow = {
  id: string
  group_id: string
  source_type: 'property_service' | 'unit_service' | 'manual'
  property_service_id: string | null
  unit_service_id: string | null
  label: string
  amount: number
  is_rebillable: boolean
  split_to_units: boolean
  split_basis: 'units' | 'area_m2' | 'persons' | 'manual' | null
  period_from: string | null
  period_to: string | null
  sort_order: number
  note: string | null
  is_archived: boolean
  created_at: string
  updated_at: string
}

export type LandlordCostPaymentRow = {
  id: string
  group_id: string
  paid_at: string
  amount: number
  currency: string
  payee_name: string | null
  variable_symbol: string | null
  specific_symbol: string | null
  constant_symbol: string | null
  reference_number: string | null
  note: string | null
  is_archived: boolean
  created_at: string
  updated_at: string
}

export async function listLandlordCostGroups(params: {
  landlordId?: string | null
  propertyId?: string | null
  unitId?: string | null
  year?: number | null
  includeArchived?: boolean
}): Promise<LandlordCostGroupRow[]> {
  let q = supabase
    .from('landlord_cost_groups')
    .select('*, property:properties(display_name), unit:units(display_name)')

  if (params.landlordId) q = q.eq('landlord_id', params.landlordId)

  if (params.propertyId) q = q.eq('property_id', params.propertyId)
  if (params.unitId) q = q.eq('unit_id', params.unitId)
  if (params.year) q = q.eq('period_year', params.year)
  if (!params.includeArchived) q = q.eq('is_archived', false)

  const { data, error } = await q.order('period_year', { ascending: false }).order('period_month', { ascending: false })
  if (error) throw new Error(error.message)

  return (data ?? []) as LandlordCostGroupRow[]
}

export async function saveLandlordCostGroup(input: Partial<LandlordCostGroupRow> & {
  landlord_id: string
  name: string
  property_id?: string | null
  unit_id?: string | null
}): Promise<LandlordCostGroupRow> {
  const payload = {
    landlord_id: input.landlord_id,
    property_id: input.property_id ?? null,
    unit_id: input.unit_id ?? null,
    name: input.name,
    status: input.status ?? 'draft',
    periodicity: input.periodicity ?? 'monthly',
    billing_periodicity: input.billing_periodicity ?? 'yearly',
    period_year: input.period_year ?? null,
    period_month: input.period_month ?? null,
    due_date: input.due_date ?? null,
    currency: input.currency ?? 'CZK',
    planned_total: input.planned_total ?? 0,
    paid_total: input.paid_total ?? 0,
    note: input.note ?? null,
    is_archived: input.is_archived ?? false,
  }

  if (input.id) {
    const { data, error } = await supabase.from('landlord_cost_groups').update(payload).eq('id', input.id).select('*').single()
    if (error) throw new Error(error.message)
    return data as LandlordCostGroupRow
  }

  const { data, error } = await supabase.from('landlord_cost_groups').insert(payload).select('*').single()
  if (error) throw new Error(error.message)
  return data as LandlordCostGroupRow
}

export async function listLandlordCostGroupItems(groupId: string, includeArchived = false): Promise<LandlordCostGroupItemRow[]> {
  let q = supabase.from('landlord_cost_group_items').select('*').eq('group_id', groupId)
  if (!includeArchived) q = q.eq('is_archived', false)

  const { data, error } = await q.order('sort_order', { ascending: true })
  if (error) throw new Error(error.message)
  return (data ?? []) as LandlordCostGroupItemRow[]
}

export async function saveLandlordCostGroupItem(input: Partial<LandlordCostGroupItemRow> & {
  group_id: string
  label: string
}): Promise<LandlordCostGroupItemRow> {
  const payload = {
    group_id: input.group_id,
    source_type: input.source_type ?? 'manual',
    property_service_id: input.property_service_id ?? null,
    unit_service_id: input.unit_service_id ?? null,
    label: input.label,
    amount: input.amount ?? 0,
    is_rebillable: input.is_rebillable ?? true,
    split_to_units: input.split_to_units ?? false,
    split_basis: input.split_basis ?? null,
    period_from: input.period_from ?? null,
    period_to: input.period_to ?? null,
    sort_order: input.sort_order ?? 100,
    note: input.note ?? null,
    is_archived: input.is_archived ?? false,
  }

  if (input.id) {
    const { data, error } = await supabase.from('landlord_cost_group_items').update(payload).eq('id', input.id).select('*').single()
    if (error) throw new Error(error.message)
    return data as LandlordCostGroupItemRow
  }

  const { data, error } = await supabase.from('landlord_cost_group_items').insert(payload).select('*').single()
  if (error) throw new Error(error.message)
  return data as LandlordCostGroupItemRow
}

export async function listLandlordCostPayments(groupId: string, includeArchived = false): Promise<LandlordCostPaymentRow[]> {
  let q = supabase.from('landlord_cost_payments').select('*').eq('group_id', groupId)
  if (!includeArchived) q = q.eq('is_archived', false)

  const { data, error } = await q.order('paid_at', { ascending: false })
  if (error) throw new Error(error.message)
  return (data ?? []) as LandlordCostPaymentRow[]
}

export async function saveLandlordCostPayment(input: Partial<LandlordCostPaymentRow> & {
  group_id: string
  paid_at: string
  amount: number
}): Promise<LandlordCostPaymentRow> {
  const payload = {
    group_id: input.group_id,
    paid_at: input.paid_at,
    amount: input.amount,
    currency: input.currency ?? 'CZK',
    payee_name: input.payee_name ?? null,
    variable_symbol: input.variable_symbol ?? null,
    specific_symbol: input.specific_symbol ?? null,
    constant_symbol: input.constant_symbol ?? null,
    reference_number: input.reference_number ?? null,
    note: input.note ?? null,
    is_archived: input.is_archived ?? false,
  }

  if (input.id) {
    const { data, error } = await supabase.from('landlord_cost_payments').update(payload).eq('id', input.id).select('*').single()
    if (error) throw new Error(error.message)
    return data as LandlordCostPaymentRow
  }

  const { data, error } = await supabase.from('landlord_cost_payments').insert(payload).select('*').single()
  if (error) throw new Error(error.message)
  return data as LandlordCostPaymentRow
}

export type LandlordCostYearSummary = {
  year: number
  plannedTotal: number
  paidTotal: number
  difference: number
}

export async function getLandlordCostYearSummary(landlordId: string, year: number): Promise<LandlordCostYearSummary> {
  const { data, error } = await supabase
    .from('landlord_cost_groups')
    .select('planned_total, paid_total')
    .eq('landlord_id', landlordId)
    .eq('period_year', year)
    .eq('is_archived', false)

  if (error) throw new Error(error.message)

  const plannedTotal = (data ?? []).reduce((acc, row: any) => acc + Number(row.planned_total ?? 0), 0)
  const paidTotal = (data ?? []).reduce((acc, row: any) => acc + Number(row.paid_total ?? 0), 0)

  return {
    year,
    plannedTotal,
    paidTotal,
    difference: plannedTotal - paidTotal,
  }
}

export function compatibleDrafts(a: LandlordCostGroupRow, b: LandlordCostGroupRow) {
  return [a, b].every(g => g.status === 'draft' && !g.is_archived && g.payee_name &&
    g.service_frequency && g.due_date && g.currency === 'CZK' && Number(g.paid_total) === 0)
    && Boolean(a.payment_terms) === Boolean(b.payment_terms)
    && (['account','vs','ss','ks','method'] as const).every(k => a.payment_terms?.[k] === b.payment_terms?.[k])
    && a.landlord_id === b.landlord_id && a.property_id === b.property_id && a.unit_id === b.unit_id
    && a.payee_name === b.payee_name && a.due_date === b.due_date && a.service_frequency === b.service_frequency
    && a.period_month === b.period_month && a.period_year === b.period_year
}

export async function mergeServiceDrafts(ids: string[], cents: number): Promise<string> {
  const { data, error } = await supabase.rpc('merge_service_drafts', { p_ids: ids, p_total: cents / 100 })
  if (error || !data) throw new Error('Zkontrolujte úhrady, období a částky návrhů.')
  return data
}
