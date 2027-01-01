begin;
create table if not exists hb_rent.bill_read_grants(
 property_id uuid not null,owner_id uuid not null,delegate_id uuid not null,
 account_id uuid not null,link_id uuid not null,created_at timestamptz not null default now(),
 primary key(property_id,owner_id,delegate_id,account_id,link_id));
alter table hb_rent.bill_read_grants enable row level security;
revoke all on hb_rent.bill_read_grants from public,anon,authenticated;

-- Preserve the installed writable board and its permission checks.
do $copy$
declare src text:=pg_get_functiondef('public.rent_board(uuid)'::regprocedure);
begin
 if position('hb_rent.writable_board(' in src)>0 then return;end if;
 if position('hb_rent.settler(' in src)=0 or position('FUNCTION public.rent_board(' in src)=0
 then raise exception 'Neznámá verze rent_board';end if;
 execute replace(src,'FUNCTION public.rent_board(','FUNCTION hb_rent.writable_board(');
end $copy$;
revoke all on function hb_rent.writable_board(uuid) from public,anon,authenticated;

create or replace function public.rent_board(p_unit uuid default null) returns jsonb
language sql security definer set search_path='' as $$
with base as materialized (select hb_rent.writable_board(p_unit) as data),
 permitted as materialized (
 select distinct c.id,c.unit_id,c.tenant_id,c.landlord_id,c.property_id,c.cislo_smlouvy,
 c.datum_zacatek,c.datum_konec,c.stav,u.display_name as unit,t.display_name as tenant
 from hb_rent.bill_read_grants g
 join public.subject_delegates d on d.id=g.link_id and d.subject_id=g.owner_id and d.delegate_subject_id=g.delegate_id
 join public.subjects a on a.id=g.delegate_id and a.auth_user_id=g.account_id and a.is_archived is not true
 join public.subjects o on o.id=g.owner_id and o.is_archived is not true
 join public.properties pr on pr.id=g.property_id and pr.landlord_id=g.owner_id
 join public.contracts c on c.property_id=pr.id and c.landlord_id=o.id and c.is_archived is not true
 join public.units u on u.id=c.unit_id and u.property_id=pr.id and u.landlord_id=o.id and u.is_archived is not true
 join public.subjects t on t.id=c.tenant_id and t.is_archived is not true
 where g.account_id=auth.uid() and coalesce(auth.jwt()->>'is_anonymous','false')='false'
 and (to_jsonb(pr)->>'is_archived')::boolean is not true and (to_jsonb(d)->>'is_archived')::boolean is not true
 and (p_unit is null or c.unit_id=p_unit) and not hb_rent.owns(o.id) and not hb_rent.settler(c.id,auth.uid())
 ), overview as (
 select (select jsonb_agg(jsonb_build_object('id',p.id,'tenantKey',p.tenant_id,'unit',p.unit,'tenant',p.tenant,
 'number',p.cislo_smlouvy,'start',p.datum_zacatek,'end',p.datum_konec,'status',p.stav,'delegated',true,'readOnly',true)) from permitted p) contracts,
 (select jsonb_agg(jsonb_build_object('delegated',true,'readOnly',true,'history',null)||
 (select jsonb_object_agg(k,v) from jsonb_each(to_jsonb(r)) as item(k,v) where k in
 ('id','contract_id','cislo_smlouvy','tenant_id','tenant_name','unit_id','unit_name','property_id','property_name',
 'owner_id','owner_name','sheet_id','sheet_number','period','due','rent','services','balance','paid','confirmed',
 'approved_at','valid','full_month','archived','bonus','direct_paid','allocated','last_paid')) order by r.period desc)
 from permitted p join hb_rent.review r on r.contract_id=p.id and r.unit_id=p.unit_id and r.owner_id=p.landlord_id
 and r.tenant_id=p.tenant_id where r.archived is not true) bills)
select data||jsonb_build_object('contracts',(data->'contracts')||coalesce(contracts,'[]'::jsonb),
 'bills',(data->'bills')||coalesce(bills,'[]'::jsonb)) from base,overview
$$;
revoke all on function public.rent_board(uuid) from public,anon;
grant execute on function public.rent_board(uuid) to authenticated;
commit;
