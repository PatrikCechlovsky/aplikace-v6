begin;
create table if not exists hb_rent.receipt_preferences(
 contract_id uuid primary key references public.contracts on delete cascade,
 owner_id uuid not null, tenant_id uuid not null, mode text not null check(mode in ('ask','auto','off')),
 email text, actor uuid not null, changed timestamptz not null default now()
);
alter table hb_rent.receipt_preferences enable row level security;
revoke all on hb_rent.receipt_preferences from public,anon,authenticated;

create or replace function public.rent_document_preference(p_id uuid,p jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare c public.contracts; dest text; choice text:=p->>'receiptMode';
begin
 select * into c from public.contracts where id=p_id and (hb_rent.owns(landlord_id) or hb_rent.settler(id,auth.uid())) and is_archived is not true for update;
 if not found or choice is null or choice not in ('ask','auto','off') or c.tenant_id is distinct from (p->>'tenant')::uuid
 then raise exception 'Ověřte oprávnění a smlouvu.';end if;
 if choice='auto' then
  select btrim(email) into dest from public.subjects where id=c.tenant_id and is_archived is not true;
  if dest is null or dest is distinct from btrim(p->>'contact') or p->>'receiptConsent' is distinct from 'true'
   or dest !~ '^[^ ,;<>@[:space:]]+@[^ ,;<>@[:space:]]+[.][^ ,;<>@[:space:]]+$'
  then raise exception 'Ověřte e-mail pro potvrzení úhrad.';end if;
 end if;
 if p->>'saveStatements'='true' then perform public.rent_preference(p_id,p);end if;
 insert into hb_rent.receipt_preferences(contract_id,owner_id,tenant_id,mode,email,actor)
 values(c.id,c.landlord_id,c.tenant_id,choice,dest,auth.uid())
 on conflict(contract_id) do update set owner_id=excluded.owner_id,tenant_id=excluded.tenant_id,
 mode=excluded.mode,email=excluded.email,actor=excluded.actor,changed=clock_timestamp();
end $$;
revoke all on function public.rent_document_preference(uuid,jsonb) from public,anon;
grant execute on function public.rent_document_preference(uuid,jsonb) to authenticated;

do $fix$
declare src text:=pg_get_functiondef('hb_rent.writable_board(uuid)'::regprocedure);
 anchor text:=$a$'mailMode',coalesce(pref.mode$a$;
begin
 if position('''receiptMode''' in src)>0 then return;end if;
 if position(anchor in src)=0 or position('''contact'',btrim(t.email)' in src)=0 then raise exception 'Nejdříve ověřte SQL 213.';end if;
 execute replace(src,anchor,$a$'receiptMode',coalesce((select rp.mode from hb_rent.receipt_preferences rp
 where rp.contract_id=c.id and rp.owner_id=c.landlord_id and rp.tenant_id=c.tenant_id
 and (rp.mode<>'auto' or rp.email=btrim(t.email))),'ask'),$a$||anchor);
end $fix$;

create or replace function public.receipt_delivery_mode(rid uuid) returns text
language sql stable security definer set search_path='' as $$
 select coalesce(rp.mode,'ask') from hb_rent.receipts r join hb_rent.bills b on b.id=r.bill
 join public.contracts c on c.id=b.contract_id and c.landlord_id=b.owner_id and c.tenant_id=b.tenant_id and c.is_archived is not true
 join public.subjects t on t.id=c.tenant_id and t.is_archived is not true
 left join hb_rent.receipt_preferences rp on rp.contract_id=c.id and rp.owner_id=c.landlord_id and rp.tenant_id=c.tenant_id
 and (rp.mode<>'auto' or rp.email=btrim(t.email)) where r.id=rid
$$;
revoke all on function public.receipt_delivery_mode(uuid) from public,anon,authenticated;
grant execute on function public.receipt_delivery_mode(uuid) to service_role;
commit;
select to_regprocedure('public.rent_document_preference(uuid,jsonb)') is not null as nastaveni,
 position('''receiptMode''' in pg_get_functiondef('hb_rent.writable_board(uuid)'::regprocedure))>0 as potvrzeni;
