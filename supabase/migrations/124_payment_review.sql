begin;
alter table hb_rent.receipts add column if not exists method text check(method in ('bank','cash','card','other')),
 add column if not exists note text check(length(note)<=500);
create table if not exists hb_rent.adjustments(
 id uuid primary key default gen_random_uuid(), bill uuid not null references hb_rent.bills,
 actor uuid not null, changed timestamptz not null default now(), reason text not null,
 previous jsonb not null, replacement jsonb not null);
alter table hb_rent.adjustments enable row level security;
create index if not exists adjustments_bill on hb_rent.adjustments(bill);
revoke all on hb_rent.adjustments from public,anon,authenticated;

-- Archived contracts are available only in the owner's read model.
create or replace view hb_rent.review as
select b.*,c.is_archived as archived,c.cislo_smlouvy, u.display_name as unit_name,t.display_name as tenant_name,
 c.datum_zacatek,c.datum_konec,e.sheet_number,
 coalesce(r.paid,0) as paid,r.last_paid,r.history,
 b.rent+b.services-coalesce(r.paid,0) as balance,
 (b.period>=greatest(c.datum_zacatek,e.valid_from) and
 (b.period+interval '1 month - 1 day')::date<=least(c.datum_konec,e.valid_to,'infinity'::date)) as full_month,
 (e.status in ('active','archived') and e.is_archived is not true and
 e.valid_from is not null and greatest(c.datum_zacatek,e.valid_from)<b.period+interval '1 month'
 and least(c.datum_konec,e.valid_to,'infinity'::date)>=b.period
 and c.periodicita_najmu in ('mesic','mesicne') and (b.reason is not null or (e.rent_amount=b.rent and e.services_total=b.services))) as valid
from hb_rent.bills b join public.contracts c on c.id=b.contract_id and c.landlord_id=b.owner_id and c.unit_id=b.unit_id and c.tenant_id=b.tenant_id
join public.units u on u.id=b.unit_id and u.landlord_id=b.owner_id and u.property_id=c.property_id
join public.subjects t on t.id=b.tenant_id
join public.contract_evidence_sheets e on e.id=b.sheet_id and e.contract_id=c.id
left join lateral(select sum(amount) paid,max(paid) last_paid,jsonb_agg(jsonb_build_object('amount',amount,'date',paid,'id',id,'method',method,'note',note,'actor',actor) order by paid,created_at) history from hb_rent.receipts where bill=b.id) r on true
where u.is_archived is not true and t.is_archived is not true;
revoke all on hb_rent.review from public,anon,authenticated;
create or replace function public.rent_board(p_unit uuid default null) returns jsonb language sql security definer set search_path='' as $$
select jsonb_build_object('version',124,'contracts',coalesce((select jsonb_agg(jsonb_build_object(
 'id',c.id,'tenantKey',c.tenant_id,'unit',u.display_name,'tenant',t.display_name,'number',c.cislo_smlouvy,
 'archived',coalesce(c.is_archived,false),'start',c.datum_zacatek,'end',c.datum_konec,'status',c.stav,'day',c.den_platby,
 'sheets',(select jsonb_agg(jsonb_build_object('number',e.sheet_number,'start',e.valid_from,'end',e.valid_to,'total',e.total_amount) order by e.valid_from)
 from public.contract_evidence_sheets e where e.contract_id=c.id and e.status in ('active','archived') and e.is_archived is not true and e.valid_from<=coalesce(e.valid_to,'infinity')),
 'iban',s.iban,'vs',s.vs,'channel',s.channel,'contact',s.destination) order by c.datum_zacatek desc)
 from public.contracts c join public.units u on c.unit_id=u.id and c.landlord_id=u.landlord_id and c.property_id=u.property_id
 join public.subjects t on t.id=c.tenant_id left join hb_rent.settings s on s.contract_id=c.id and s.owner_id=c.landlord_id and s.tenant_id=c.tenant_id
 where hb_rent.owns(c.landlord_id) and (p_unit is null or c.unit_id=p_unit) and u.is_archived is not true and t.is_archived is not true),'[]'),
 'bills',coalesce((select jsonb_agg(to_jsonb(l)||jsonb_build_object('delivery',d.state,'changes',(select jsonb_agg(jsonb_build_object(
 'date',a.changed,'actor',a.actor,'reason',a.reason,'before',a.previous,'after',a.replacement) order by a.changed desc)
 from hb_rent.adjustments a where a.bill=l.id)) order by l.period desc,l.unit_name) from hb_rent.review l
 left join hb_rent.delivery d on d.bill=l.id where hb_rent.owns(l.owner_id) and (p_unit is null or l.unit_id=p_unit)),'[]'))
$$;

create or replace function public.rent_write(p_id uuid,p_op text,p jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare
 b hb_rent.ledger%rowtype; r hb_rent.receipts%rowtype; m date; result uuid;
 amt numeric; rent_new numeric; svc_new numeric; due_new date;
 why text:=nullif(btrim(p->>'reason'),''); how text:=p->>'method';
 memo text:=nullif(btrim(p->>'note'),''); prior_state jsonb; next_state jsonb;
begin
 if length(why)>500 then raise exception 'Důvod může mít nejvýše 500 znaků.';end if;
 if p_op='create' then
  m:=(p->>'month'||'-01')::date;
  perform 1 from public.contracts where id=p_id and hb_rent.owns(landlord_id) for update;
  if not found then raise exception 'Nedostupná smlouva.';end if;
  insert into hb_rent.bills(contract_id,unit_id,owner_id,tenant_id,sheet_id,period,rent,services,due,reason)
  select c.id,c.unit_id,c.landlord_id,c.tenant_id,e.id,m,e.rent_amount,e.services_total,
   coalesce(nullif(p->>'due','')::date,case when c.den_platby ~ '^([1-9]|[12][0-9]|3[01])$' then least(m-1,(m-interval '1 month')::date+c.den_platby::int-1) end),
   'Ručně přidaný předpis'
  from public.contracts c join public.contract_evidence_sheets e on e.contract_id=c.id
  join public.units u on u.id=c.unit_id and u.landlord_id=c.landlord_id and u.property_id=c.property_id
  join public.subjects t on t.id=c.tenant_id
  where c.id=p_id and hb_rent.owns(c.landlord_id) and c.is_archived is not true and u.is_archived is not true and t.is_archived is not true
  and c.periodicita_najmu in ('mesic','mesicne') and e.status in ('active','archived') and e.is_archived is not true
  and e.valid_from is not null and e.total_amount=e.rent_amount+e.services_total and e.total_amount>0
  and greatest(c.datum_zacatek,e.valid_from,m)<=least(c.datum_konec,e.valid_to,(m+interval '1 month - 1 day')::date)
  returning id into result;
  if result is null then raise exception 'Pro vybraný měsíc chybí platný měsíční EL.';end if;
  return result;
 end if;
 perform 1 from hb_rent.bills where id=p_id and hb_rent.owns(owner_id) for update;
 select * into b from hb_rent.ledger where id=p_id and hb_rent.owns(owner_id);
 if not found or b.valid is not true then raise exception 'Zkontrolujte smlouvu a platnost EL.';end if;
 if b.paid is distinct from (p->>'expectedPaid')::numeric or
  (select count(*) from hb_rent.adjustments where bill=p_id) is distinct from (p->>'revision')::bigint
 then raise exception 'Předpis se změnil. Obnovte seznam.';end if;
 if p_op in ('pay','correct') then
  amt:=(p->>'amount')::numeric;
  if not b.confirmed or how is null or how not in ('bank','cash','card','other') or length(memo)>500
   or amt is null or amt<=0 or amt<>round(amt,2) or (p->>'date')::date is null
   or (p->>'date')::date>(now() at time zone 'Europe/Prague')::date then raise exception 'Ověřte způsob, datum a částku úhrady.';end if;
  if p_op='pay' then
   perform public.rent_action(p_id,'pay',p);
   update hb_rent.receipts set method=how,note=memo where id=(p->>'key')::uuid and bill=p_id;
   return p_id;
  end if;
  select * into r from hb_rent.receipts where bill=p_id and id=(p->>'receipt')::uuid for update;
  if not found or amt>b.balance+r.amount then raise exception 'Úhrada nebyla nalezena nebo překračuje předpis.';end if;
  prior_state:=to_jsonb(r);
  update hb_rent.receipts set amount=amt,paid=(p->>'date')::date,method=how,note=memo
   where id=r.id returning to_jsonb(receipts.*) into next_state;
 elsif p_op in ('confirm','edit','draft') then
  rent_new:=(p->>'rent')::numeric; svc_new:=(p->>'services')::numeric;due_new:=(p->>'due')::date;
  if rent_new is null or svc_new is null or due_new is null or rent_new not between 0 and 999999999
   or svc_new not between 0 and 999999999 or rent_new<>round(rent_new,2) or svc_new<>round(svc_new,2)
   or rent_new+svc_new<=0 or rent_new+svc_new<b.paid then raise exception 'Ověřte splatnost a částky včetně přijatých úhrad.';end if;
  if p_op='confirm' then
   if why is null and rent_new=b.rent and svc_new=b.services and b.reason is not null then
    p:=p||jsonb_build_object('reason',b.reason);
   end if;
   perform public.rent_action(p_id,'confirm',p);
   return p_id;
  end if;
  if (p_op='edit') is distinct from b.confirmed then raise exception 'Stav se změnil. Obnovte seznam.';end if;
  prior_state:=jsonb_build_object('rent',b.rent,'services',b.services,'due',b.due,'reason',b.reason);
  update hb_rent.bills set rent=rent_new,services=svc_new,due=due_new,reason=why where id=p_id;
  next_state:=jsonb_build_object('rent',rent_new,'services',svc_new,'due',due_new,'reason',why);
 else raise exception 'Neznámá akce.';end if;
 if why is null or length(why)>500 then raise exception 'Uveďte důvod opravy.';end if;
 insert into hb_rent.adjustments(bill,actor,reason,previous,replacement)
 values(p_id,auth.uid(),why,prior_state,next_state);
 return p_id;
exception when unique_violation then raise exception 'Předpis nebo úhrada již existuje. Obnovte přehled.';
 when too_many_rows then raise exception 'Měsíc pokrývá více EL. Zkontrolujte jejich platnost.';
end $$;
revoke all on function public.rent_write(uuid,text,jsonb) from public,anon;
grant execute on function public.rent_write(uuid,text,jsonb) to authenticated;
commit;
