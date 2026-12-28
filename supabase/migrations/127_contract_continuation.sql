begin;
alter table public.contracts
 add column if not exists previous_contract_id uuid references public.contracts(id),
 add column if not exists continuation_options jsonb;
create index if not exists contract_previous on public.contracts(previous_contract_id);

-- Keep a continuation on the same unit and parties. The regular contract INSERT still uses RLS.
create or replace function hb_rent.check_continuation() returns trigger
language plpgsql security definer set search_path='' as $$
declare src public.contracts%rowtype;
begin
 if tg_op='UPDATE' and (new.previous_contract_id is distinct from old.previous_contract_id or
    new.continuation_options is distinct from old.continuation_options) then
    raise exception 'Vazbu na předchozí smlouvu nelze přepsat.';
 end if;
 if tg_op='UPDATE' and (new.unit_id,new.property_id,new.tenant_id,new.landlord_id)
    is not distinct from (old.unit_id,old.property_id,old.tenant_id,old.landlord_id) then return new;end if;
 if new.previous_contract_id is null then
   if new.continuation_options is not null then raise exception 'Chybí zdrojová smlouva.';end if;
   if tg_op='UPDATE' and exists(select from public.contracts where previous_contract_id=old.id)
    and (new.unit_id,new.property_id,new.tenant_id,new.landlord_id) is distinct from
        (old.unit_id,old.property_id,old.tenant_id,old.landlord_id) then raise exception 'Na smlouvu navazuje další smlouva.';end if;
   return new;
 end if;
 select * into src from public.contracts where id=new.previous_contract_id for share;
 if not found or src.id=new.id or not hb_rent.owns(src.landlord_id)
    or (new.unit_id,new.property_id,new.tenant_id,new.landlord_id) is distinct from
       (src.unit_id,src.property_id,src.tenant_id,src.landlord_id)
    or not exists(select from public.units u where u.id=src.unit_id and u.property_id=src.property_id and u.landlord_id=src.landlord_id)
    then raise exception 'Pokračování vyžaduje stejnou jednotku, pronajímatele a nájemníka.';end if;
 if tg_op='INSERT' and (src.is_archived is true or new.datum_zacatek is null or new.datum_zacatek<=src.datum_zacatek
   or new.datum_konec<new.datum_zacatek or new.datum_podpisu is null
   or nullif(btrim(new.cislo_smlouvy),'') is null or new.cislo_smlouvy=src.cislo_smlouvy
   or exists(select from public.contracts where landlord_id=new.landlord_id and cislo_smlouvy=new.cislo_smlouvy))
   then raise exception 'Zkontrolujte nové číslo, podpis a období navazující smlouvy.';end if;
 return new;
end $$;
revoke all on function hb_rent.check_continuation() from public,anon,authenticated;
drop trigger if exists check_continuation on public.contracts;
create trigger check_continuation before insert or update of previous_contract_id,continuation_options,unit_id,property_id,tenant_id,landlord_id
 on public.contracts for each row execute function hb_rent.check_continuation();

create or replace function hb_rent.copy_continuation() returns trigger
language plpgsql security definer set search_path='' as $$
declare e public.contract_evidence_sheets%rowtype; target uuid; people int:=1;
 extra numeric:=0; base numeric; opts jsonb:=new.continuation_options;
begin
 if tg_op='UPDATE' and (new.unit_id,new.property_id,new.tenant_id,new.landlord_id)
    is not distinct from (old.unit_id,old.property_id,old.tenant_id,old.landlord_id) then return new;end if;
 if new.previous_contract_id is null then return new;end if;
 if not hb_rent.owns(new.landlord_id) then raise exception 'Nedostupná smlouva.';end if;
 if opts->>'payments'='true' then
  insert into hb_rent.settings(contract_id,owner_id,tenant_id,iban,vs,channel,actor)
  select new.id,new.landlord_id,new.tenant_id,s.iban,s.vs,'off',auth.uid()
  from hb_rent.settings s where s.contract_id=new.previous_contract_id and s.owner_id=new.landlord_id
   and s.tenant_id=new.tenant_id and exists(select from public.bank_accounts a where a.subject_id=new.landlord_id
   and a.is_archived is not true and upper(replace(a.iban,' ',''))=s.iban);
 end if;
 if opts->>'sheet' is distinct from 'true' then return new;end if;
 select * into e from public.contract_evidence_sheets where contract_id=new.previous_contract_id
  and status in ('active','archived') and is_archived is not true and valid_from is not null
  and valid_from<=new.datum_zacatek and valid_from<=coalesce(valid_to,'infinity')
  order by valid_from desc,sheet_number desc limit 1 for share;
 if not found or e.id::text is distinct from opts->>'sourceSheet' then
   raise exception 'Poslední vydaný EL se změnil nebo chybí. Obnovte výběr.';end if;
 if opts->>'people'='true' then
   select count(*)+1 into people from public.contract_evidence_sheet_users where sheet_id=e.id and is_archived is not true;
 end if;
 if opts->>'services'='true' then
   select coalesce(sum(total_amount),0) into extra from public.contract_evidence_sheet_services where sheet_id=e.id and is_archived is not true;
   if extra is distinct from coalesce(e.services_total,0) then
    raise exception 'Rozpis služeb nesouhlasí s částkou EL. Před kopírováním jej zkontrolujte.';end if;
 end if;
 base:=coalesce(new.najem_vyse,e.rent_amount,0);
 insert into public.contract_evidence_sheets(contract_id,sheet_number,status,valid_from,valid_to,rent_amount,total_persons,services_total,total_amount)
 values(new.id,1,'draft',new.datum_zacatek,new.datum_konec,base,people,extra,base+extra) returning id into target;
 if opts->>'people'='true' then
  insert into public.contract_evidence_sheet_users(sheet_id,tenant_user_id,first_name,last_name,birth_date,note)
  select target,tenant_user_id,first_name,last_name,birth_date,note from public.contract_evidence_sheet_users
  where sheet_id=e.id and is_archived is not true;
 end if;
 if opts->>'services'='true' then
  insert into public.contract_evidence_sheet_services(sheet_id,service_id,service_name,unit_type,unit_price,quantity,total_amount,order_index)
  select target,service_id,service_name,unit_type,unit_price,quantity,total_amount,order_index
  from public.contract_evidence_sheet_services where sheet_id=e.id and is_archived is not true;
 end if;
 return new;
end $$;
revoke all on function hb_rent.copy_continuation() from public,anon,authenticated;
drop trigger if exists copy_continuation on public.contracts;
create trigger copy_continuation after insert on public.contracts for each row when (new.previous_contract_id is not null)
 execute function hb_rent.copy_continuation();

-- A cancelled bill is retained in the private event log, freeing its contract/month.
create or replace function public.revise_sheet_bills(p_sheet uuid,p_op text,p jsonb)
returns int language plpgsql security definer set search_path='' as $$
declare snapshot jsonb; b hb_rent.bills%rowtype; memo text:=nullif(btrim(p->>'reason'),'');
 before_row jsonb; after_row jsonb; n int:=0;
begin
 if p_op is null or p_op not in ('reopen','cancel') or memo is null or length(memo)>500
 or coalesce(jsonb_array_length(p->'ids'),0)=0 then raise exception 'Vyberte předpisy a vyplňte důvod.';end if;
 snapshot:=public.sheet_plan(p_sheet);
 if snapshot is distinct from p->'expected' or snapshot->>'status'<>'active' then
  raise exception 'Plán se změnil nebo EL již není aktivní. Obnovte plán.';end if;
 for b in select * from hb_rent.bills where sheet_id=p_sheet and hb_rent.owns(owner_id)
   and id in (select value::uuid from jsonb_array_elements_text(p->'ids')) for update loop
  if (not b.confirmed and p_op='reopen') or exists(select from hb_rent.receipts where bill=b.id)
    or exists(select from hb_rent.delivery where bill=b.id) or not exists(select from hb_rent.ledger where id=b.id and valid)
   then raise exception 'Zkontrolujte stav, úhrady a rozesílku. Výběr nebyl změněn.';end if;
  before_row:=to_jsonb(b)||jsonb_build_object('change_reason',memo);after_row:=null;
  if p_op='reopen' then
   update hb_rent.bills set confirmed=false where id=b.id returning to_jsonb(bills.*) into after_row;
   insert into hb_rent.adjustments(bill,actor,reason,previous,replacement) values(b.id,auth.uid(),memo,to_jsonb(b),after_row);
  else
   with saved as (delete from hb_rent.adjustments where bill=b.id returning *)
   select before_row||jsonb_build_object('adjustments',coalesce(jsonb_agg(to_jsonb(saved) order by saved.changed),'[]'))
    into before_row from saved;
   delete from hb_rent.bills where id=b.id;
  end if;
  insert into hb_rent.plan_events(sheet,owner_id,actor,operation,prior,result)
  values(p_sheet,b.owner_id,auth.uid(),p_op,before_row,after_row);
  n:=n+1;
 end loop;
 if n<>jsonb_array_length(p->'ids') then raise exception 'Neplatný výběr předpisů.';end if;
 return n;
end $$;
revoke all on function public.revise_sheet_bills(uuid,text,jsonb) from public,anon;
grant execute on function public.revise_sheet_bills(uuid,text,jsonb) to authenticated;

alter table hb_rent.bills add column if not exists approved_by uuid;
update hb_rent.bills b set approved_by=(
 select actor from hb_rent.plan_events ev where ev.owner_id=b.owner_id and ev.operation='approve'
 and ev.result->>'id'=b.id::text order by ev.changed desc limit 1
) where confirmed and approved_by is null;
create or replace function hb_rent.stamp_approval() returns trigger
language plpgsql set search_path='' as $$
begin
 if not new.confirmed then new.approved_at:=null;new.approved_by:=null;
 elsif tg_op='INSERT' or not old.confirmed then new.approved_at:=statement_timestamp();new.approved_by:=auth.uid();
 else new.approved_at:=old.approved_at;new.approved_by:=old.approved_by;
 end if;
 return new;
end $$;

create or replace function public.bill_info(p_bill uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('history',coalesce(r.history,'[]'::jsonb),'actor',
  case when b.approved_by=auth.uid() then coalesce(r.owner_name,'Vlastní účet')
  when b.approved_by is not null then 'Jiný účet' end)
 from hb_rent.review r join hb_rent.bills b on b.id=r.id where r.id=p_bill and hb_rent.owns(r.owner_id)
$$;
revoke all on function public.bill_info(uuid) from public,anon;
grant execute on function public.bill_info(uuid) to authenticated;

create or replace function public.evidence_index(scope jsonb default '{}') returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object(
 'id',e.id,'contract_id',c.id,'number',c.cislo_smlouvy,'tenant',t.display_name,'tenant_id',t.id,
 'owner',o.display_name,'property',pr.display_name,'unit',u.display_name,'sheet_number',e.sheet_number,
 'status',e.status,'valid_from',e.valid_from,'valid_to',e.valid_to,'is_archived',coalesce(e.is_archived,false) or coalesce(c.is_archived,false),
 'start',c.datum_zacatek,'end',c.datum_konec,'signed',c.datum_podpisu,
 'rent',e.rent_amount,'services',e.services_total,'total',e.total_amount,
 'months',(select coalesce(jsonb_agg(b.period order by b.period),'[]') from hb_rent.review b
 where b.sheet_id=e.id and b.contract_id=c.id and b.owner_id=c.landlord_id and b.confirmed and b.valid)
 ) order by e.valid_from desc nulls first,e.sheet_number desc),'[]')
 from public.contract_evidence_sheets e join public.contracts c on c.id=e.contract_id
 join public.units u on u.id=c.unit_id and u.property_id=c.property_id and u.landlord_id=c.landlord_id
 join public.properties pr on pr.id=c.property_id and pr.landlord_id=c.landlord_id
 join public.subjects o on o.id=c.landlord_id join public.subjects t on t.id=c.tenant_id
 where hb_rent.owns(c.landlord_id) and t.is_archived is not true and u.is_archived is not true
 and (scope->>'owner' is null or c.landlord_id=(scope->>'owner')::uuid)
 and (scope->>'property' is null or c.property_id=(scope->>'property')::uuid)
 and (scope->>'tenant' is null or c.tenant_id=(scope->>'tenant')::uuid)
 and (scope->>'unit' is null or c.unit_id=(scope->>'unit')::uuid)
 and (scope->>'archive'='true' or (e.is_archived is not true and c.is_archived is not true))
$$;
revoke all on function public.evidence_index(jsonb) from public,anon;
grant execute on function public.evidence_index(jsonb) to authenticated;
commit;
