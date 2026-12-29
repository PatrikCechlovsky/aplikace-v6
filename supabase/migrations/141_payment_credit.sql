begin;
create or replace function public.rent_write(p_id uuid,p_op text,p jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare
 b hb_rent.ledger%rowtype; r hb_rent.receipts%rowtype; m date; result uuid;
 amt numeric; rent_new numeric; svc_new numeric; due_new date;
 why text:=nullif(btrim(p->>'reason'),''); how text:=nullif(p->>'method','');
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
 perform 1 from hb_rent.bills where id=p_id and (hb_rent.owns(owner_id) or (p_op in ('pay','correct','draft','confirm') and hb_rent.settler(contract_id,auth.uid()))) for update;
 select * into b from hb_rent.ledger where id=p_id and (hb_rent.owns(owner_id) or (p_op in ('pay','correct','draft','confirm') and hb_rent.settler(contract_id,auth.uid())));
 if not found or b.valid is not true then raise exception 'Zkontrolujte smlouvu a platnost EL.';end if;
 if b.paid is distinct from (p->>'expectedPaid')::numeric or
  (select count(*) from hb_rent.adjustments where bill=p_id) is distinct from (p->>'revision')::bigint
 then raise exception 'Předpis se změnil. Obnovte seznam.';end if;
 if p_op='confirm' and not hb_rent.owns(b.owner_id) and (b.rent is distinct from (p->>'rent')::numeric or b.services is distinct from (p->>'services')::numeric or b.due is distinct from (p->>'due')::date) then raise exception 'Nejdříve uložte změny návrhu.';end if;
 if p_op in ('edit','draft','confirm') and (b.paid<>0 or exists(select from hb_rent.delivery where bill=p_id) or exists(select from hb_rent.statements where bill=p_id))
 then raise exception 'Předpis má úhradu nebo dokument.';end if;
 if p_op in ('pay','correct') then
  amt:=(p->>'amount')::numeric;
  if not b.confirmed or how not in ('bank','cash','card','other') or length(memo)>500
   or amt is null or amt>999999999999.99 or amt<=0 or amt<>round(amt,2) or (p->>'date')::date is null
   or (p->>'date')::date>(now() at time zone 'Europe/Prague')::date then raise exception 'Ověřte způsob, datum a částku úhrady.';end if;
  if p_op='pay' then
   if amt>b.balance and b.balance>0 and p->>'allowCredit'='true' then
    insert into hb_rent.receipts(id,bill,paid,amount,actor)
    values((p->>'key')::uuid,p_id,(p->>'date')::date,amt,auth.uid());
   else
    perform public.rent_action(p_id,'pay',p);
   end if;
   update hb_rent.receipts set method=how,note=memo where id=(p->>'key')::uuid and bill=p_id;
   return p_id;
  end if;
  select * into r from hb_rent.receipts where bill=p_id and id=(p->>'receipt')::uuid for update;
  if not found or (amt>b.balance+r.amount and (p->>'allowCredit') is distinct from 'true') then raise exception 'Úhrada nebyla nalezena nebo překračuje předpis.';end if;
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
 if p_op='correct' then why:=coalesce(why,'Oprava úhrady');end if;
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
select position('allowCredit' in pg_get_functiondef('public.rent_write(uuid,text,jsonb)'::regprocedure))>0 as preplatky,
 count(*) filter(where balance<0) as predpisy_s_preplatkem from hb_rent.review;
