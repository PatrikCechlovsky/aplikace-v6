begin;
alter table hb_rent.bills add column if not exists approved_at timestamptz;
-- Only restore dates supported by a recorded approval for this exact bill and owner.
update hb_rent.bills b set approved_at=a.approved_at
from (select owner_id,result->>'id' as bill_id,min(changed) as approved_at
 from hb_rent.plan_events where operation='approve' and result->>'confirmed'='true'
 group by owner_id,result->>'id') a
where b.confirmed and b.approved_at is null and b.id::text=a.bill_id and b.owner_id=a.owner_id;

create or replace function hb_rent.stamp_approval() returns trigger
language plpgsql set search_path='' as $$
begin
 if not new.confirmed then new.approved_at:=null;
 elsif tg_op='INSERT' or not old.confirmed then new.approved_at:=statement_timestamp();
 else new.approved_at:=old.approved_at;
 end if;
 return new;
end $$;
revoke all on function hb_rent.stamp_approval() from public,anon,authenticated;
drop trigger if exists stamp_approval on hb_rent.bills;
create trigger stamp_approval before insert or update of confirmed,approved_at on hb_rent.bills
for each row execute function hb_rent.stamp_approval();

create or replace view hb_rent.review as
select b.id,b.contract_id,b.unit_id,b.owner_id,b.tenant_id,b.sheet_id,b.period,b.rent,b.services,b.due,b.confirmed,b.reason,c.is_archived as archived,c.cislo_smlouvy, u.display_name as unit_name,t.display_name as tenant_name,
 c.datum_zacatek,c.datum_konec,e.sheet_number,
 coalesce(r.paid,0) as paid,r.last_paid,r.history,
 b.rent+b.services-coalesce(r.paid,0) as balance,
 (b.period>=greatest(c.datum_zacatek,e.valid_from) and
 (b.period+interval '1 month - 1 day')::date<=least(c.datum_konec,e.valid_to,'infinity'::date)) as full_month,
 (e.status in ('active','archived') and e.is_archived is not true and
 e.valid_from is not null and greatest(c.datum_zacatek,e.valid_from)<b.period+interval '1 month'
 and least(c.datum_konec,e.valid_to,'infinity'::date)>=b.period
 and c.periodicita_najmu in ('mesic','mesicne') and (b.reason is not null or (e.rent_amount=b.rent and e.services_total=b.services))) as valid,
 b.approved_at,c.property_id,pr.display_name as property_name,o.display_name as owner_name
from hb_rent.bills b join public.contracts c on c.id=b.contract_id and c.landlord_id=b.owner_id and c.unit_id=b.unit_id and c.tenant_id=b.tenant_id
join public.units u on u.id=b.unit_id and u.landlord_id=b.owner_id and u.property_id=c.property_id
join public.subjects t on t.id=b.tenant_id
left join public.properties pr on pr.id=c.property_id and pr.landlord_id=c.landlord_id
left join public.subjects o on o.id=c.landlord_id
join public.contract_evidence_sheets e on e.id=b.sheet_id and e.contract_id=c.id
left join lateral(select sum(amount) paid,max(paid) last_paid,jsonb_agg(jsonb_build_object('amount',amount,'date',paid,'id',id,'method',method,'note',note,'actor',actor) order by paid,created_at) history from hb_rent.receipts where bill=b.id) r on true
where u.is_archived is not true and t.is_archived is not true;
revoke all on hb_rent.review from public,anon,authenticated;
create or replace function public.sheet_plan(p_sheet uuid,p_op text default 'read',p jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 c public.contracts%rowtype; e public.contract_evidence_sheets%rowtype; b hb_rent.bills%rowtype;
 start_at date; end_at date; lo date; hi date; m date; day_no int; due_at date;
 snapshot jsonb; affected jsonb; before_row jsonb; action_row jsonb; changed int:=0;
 n numeric; v numeric; why text; old_sheet uuid;
begin
 select x.* into c from public.contracts x join public.contract_evidence_sheets s on s.contract_id=x.id
 join public.units u on u.id=x.unit_id and u.landlord_id=x.landlord_id and u.property_id=x.property_id
 join public.subjects t on t.id=x.tenant_id
 where s.id=p_sheet and hb_rent.owns(x.landlord_id) and x.is_archived is not true
 and u.is_archived is not true and t.is_archived is not true for update of x;
 if not found then raise exception 'Plán není pro tento účet dostupný.';end if;
 select * into strict e from public.contract_evidence_sheets where id=p_sheet and contract_id=c.id and is_archived is not true for update;
 if c.datum_zacatek is null or c.periodicita_najmu is null or c.periodicita_najmu not in ('mesic','mesicne') or e.valid_from is null then raise exception 'Ověřte začátek EL a měsíční periodicitu.';end if;
 start_at:=greatest(c.datum_zacatek,e.valid_from);
 end_at:=least(c.datum_konec,e.valid_to);
 if start_at>end_at then raise exception 'EL neleží v období smlouvy.';end if;
 day_no:=case when c.den_platby~'^([1-9]|[12][0-9]|3[01])$' then c.den_platby::int end;
 perform 1 from hb_rent.bills where contract_id=c.id order by id for update;
 select coalesce(jsonb_agg(jsonb_build_object('id',l.id,'sheet',l.sheet_id,
 'approved_at',l.approved_at,'sheet_number',l.sheet_number,'contract_id',l.contract_id,'cislo_smlouvy',l.cislo_smlouvy,
 'tenant_id',l.tenant_id,'tenant_name',l.tenant_name,'unit_id',l.unit_id,'unit_name',l.unit_name,
 'property_id',l.property_id,'property_name',l.property_name,'owner_id',l.owner_id,'owner_name',l.owner_name,
 'period',l.period,'due',l.due,
 'rent',l.rent,'services',l.services,'paid',l.paid,'confirmed',l.confirmed,'full',l.full_month,
 'valid',l.valid,'reason',l.reason,'delivery',d.state) order by l.period),'[]') into affected
 from hb_rent.review l left join hb_rent.delivery d on d.bill=l.id
 where l.contract_id=c.id and (l.sheet_id=e.id or (e.status='draft' and l.period>=date_trunc('month',start_at)));
 snapshot:=jsonb_build_object('sheet',e.id,'status',e.status,'start',start_at,'end',end_at,'day',day_no,
 'rent',e.rent_amount,'services',e.services_total,'rows',affected,'contract',c.cislo_smlouvy,
 'events',coalesce((select jsonb_agg(jsonb_build_object('date',ev.changed,'op',operation,'before',prior,'after',result) order by ev.changed desc,ev.id)
 from hb_rent.plan_events ev where sheet=e.id and owner_id=c.landlord_id),'[]'));
 if p_op='read' then return snapshot;end if;
 if snapshot is distinct from p->'expected' then raise exception 'Plán se změnil. Obnovte jej a zkontrolujte výběr.';end if;
 if e.total_amount is null or e.total_amount<=0 or e.total_amount is distinct from e.rent_amount+e.services_total then raise exception 'Ověřte částky EL.';end if;
 if e.status='draft' then
  if p_op is distinct from 'activate' or p->>'reviewed' is distinct from 'true' then raise exception 'Potvrďte dopady aktivace.';end if;
  if exists(select from hb_rent.bills x where x.contract_id=c.id and x.period>=date_trunc('month',start_at)
    and (x.period>coalesce(end_at,'infinity') or not exists(select from hb_rent.review l where l.id=x.id and l.valid)))
    then raise exception 'Některé předpisy by zůstaly mimo platnost. Zkontrolujte konec EL a vazby.';end if;
  for b in select * from hb_rent.bills where contract_id=c.id and period>=date_trunc('month',start_at) loop
   if start_at>b.period or (b.period+interval '1 month - 1 day')::date>end_at or
     exists(select from hb_rent.delivery where bill=b.id and state='claimed') or
     exists(select from hb_rent.review where id=b.id and (not full_month or rent<> (select rent_amount from public.contract_evidence_sheets where id=b.sheet_id)
       or services<>(select services_total from public.contract_evidence_sheets where id=b.sheet_id)))
    then raise exception 'Měsíc % má zvláštní částku, neúplné období nebo probíhající rozesílku. Vyžaduje samostatnou kontrolu.',b.period;end if;
   before_row:=to_jsonb(b);old_sheet:=b.sheet_id;
   update hb_rent.bills set sheet_id=e.id,rent=e.rent_amount,services=e.services_total,reason=null where id=b.id returning * into b;
   insert into hb_rent.adjustments(bill,actor,reason,previous,replacement)
   values(b.id,auth.uid(),'Změna EL po kontrole plánu',before_row,to_jsonb(b));
   insert into hb_rent.plan_events(sheet,owner_id,actor,operation,prior,result)
    select sid,c.landlord_id,auth.uid(),'replace',before_row,to_jsonb(b) from (values(old_sheet),(e.id)) s(sid);
   changed:=changed+1;
  end loop;
  perform public.activate_rent_sheet(e.id);
  if p->>'generate'='on' then
   perform public.sheet_plan(e.id,'generate',jsonb_build_object('expected',public.sheet_plan(e.id),
    'from',to_char(start_at,'YYYY-MM'),'to',to_char(coalesce(end_at,start_at+interval '11 months'),'YYYY-MM'),
    'day',coalesce(day_no,(p->>'day')::int)));
  end if;
  if exists(select from hb_rent.bills x left join hb_rent.ledger l on x.id=l.id where x.contract_id=c.id and l.valid is not true)
   then raise exception 'Po změně by vznikl neplatný předpis. Aktivace vrácena.';end if;
  return to_jsonb(changed);
 end if;
 if e.status not in ('active','archived') then raise exception 'Neplatný stav EL.';end if;
 if p_op='generate' then
  lo:=(p->>'from'||'-01')::date;hi:=(p->>'to'||'-01')::date;
  day_no:=coalesce((p->>'day')::int,day_no);
  if lo is null or hi is null or lo>hi or lo<date_trunc('month',start_at) or hi>end_at or day_no is null or day_no not between 1 and 31
   or hi>=lo+interval '100 years' then raise exception 'Ověřte rozsah a den splatnosti.';end if;
  for m in select generate_series(lo::timestamp,hi::timestamp,interval '1 month')::date loop
   if exists(select from hb_rent.bills x where x.contract_id=c.id and x.period=m and x.sheet_id<>e.id)
    then raise exception 'Měsíc % je předepsán z jiného EL.',m;end if;
   due_at:=least(m-1,(m-interval '1 month')::date+day_no-1);
   insert into hb_rent.bills(contract_id,unit_id,owner_id,tenant_id,sheet_id,period,rent,services,due)
   values(c.id,c.unit_id,c.landlord_id,c.tenant_id,e.id,m,e.rent_amount,e.services_total,due_at)
   on conflict(contract_id,period) do nothing returning * into b;
   if found then
    changed:=changed+1;
    insert into hb_rent.plan_events(sheet,owner_id,actor,operation,result) values(e.id,c.landlord_id,auth.uid(),'generate',to_jsonb(b));
   end if;
  end loop;
 elsif p_op in ('approve','cancel','recalculate','edit') then
  if coalesce(jsonb_array_length(p->'ids'),0)=0 or (p_op='edit' and jsonb_array_length(p->'ids')<>1) then raise exception 'Vyberte návrhy.';end if;
  for b in select * from hb_rent.bills where contract_id=c.id and sheet_id=e.id and id in(select value::uuid from jsonb_array_elements_text(p->'ids')) loop
   before_row:=to_jsonb(b);action_row:=null;
   if b.confirmed or exists(select from hb_rent.receipts where bill=b.id) or exists(select from hb_rent.delivery where bill=b.id)
     or not exists(select from hb_rent.ledger where id=b.id and valid) then raise exception 'Lze změnit pouze platné návrhy bez úhrad.';end if;
   if p_op='cancel' then
    -- Retain the complete adjustment trail on the cancelled draft before removing its FK.
    with saved as (delete from hb_rent.adjustments where bill=b.id returning *)
    select before_row || jsonb_build_object('adjustments',coalesce(jsonb_agg(to_jsonb(saved) order by saved.changed),'[]'))
    into before_row from saved;
    delete from hb_rent.bills where id=b.id;
   elsif p_op='approve' then
    if b.due is null or b.rent+b.services<=0 or (exists(select from hb_rent.ledger where id=b.id and not full_month)
       and (jsonb_array_length(p->'ids')<>1 or p->>'partial' is distinct from 'true' or b.reason is null))
      then raise exception 'Neúplný měsíc upravte s důvodem a schvalte samostatně. Ověřte splatnost.';end if;
    update hb_rent.bills set confirmed=true where id=b.id returning to_jsonb(bills.*) into action_row;
   else
    if p_op='recalculate' then
     if b.reason is not null or day_no is null or exists(select from hb_rent.ledger where id=b.id and not full_month)
       then raise exception 'Ruční nebo neúplný předpis nelze hromadně přepočítat.';end if;
     n:=e.rent_amount;v:=e.services_total;why:=null;due_at:=least(b.period-1,(b.period-interval '1 month')::date+day_no-1);
    else
     n:=(p->>'rent')::numeric;v:=(p->>'services')::numeric;why:=nullif(btrim(p->>'reason'),'');due_at:=(p->>'due')::date;
     if why is null or length(why)>500 or due_at is null or n is null or v is null or n<0 or v<0 or n+v<=0 or n<>round(n,2) or v<>round(v,2)
      then raise exception 'Ověřte částky, splatnost a důvod.';end if;
    end if;
    update hb_rent.bills set rent=n,services=v,due=due_at,reason=why where id=b.id returning to_jsonb(bills.*) into action_row;
    insert into hb_rent.adjustments(bill,actor,reason,previous,replacement) values(b.id,auth.uid(),coalesce(why,'Přepočet podle EL'),before_row,action_row);
   end if;
   insert into hb_rent.plan_events(sheet,owner_id,actor,operation,prior,result) values(e.id,c.landlord_id,auth.uid(),p_op,before_row,action_row);
   changed:=changed+1;
  end loop;
  if changed<>jsonb_array_length(p->'ids') then raise exception 'Výběr obsahuje neplatný nebo opakovaný předpis.';end if;
 else raise exception 'Neznámá akce plánu.';end if;
 return to_jsonb(changed);
end $$;
revoke all on function public.sheet_plan(uuid,text,jsonb) from public,anon;
grant execute on function public.sheet_plan(uuid,text,jsonb) to authenticated;
commit;
