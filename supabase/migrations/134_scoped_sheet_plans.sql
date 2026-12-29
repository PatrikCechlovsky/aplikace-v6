begin;
-- Scoped access to EL plans only. No implicit grant when a new delegate is added.
create table if not exists hb_rent.plan_grants(
 property_id uuid not null,owner_id uuid not null,delegate_id uuid not null,
 account_id uuid not null,link_id uuid not null,created_at timestamptz not null default now(),
 primary key(property_id,owner_id,delegate_id,account_id,link_id));
alter table hb_rent.plan_grants enable row level security;
revoke all on hb_rent.plan_grants from public,anon,authenticated;

create or replace function hb_rent.can_plan(o uuid,prop uuid) returns boolean
language sql stable set search_path='' as $$
 select hb_rent.owns(o) or (coalesce(auth.jwt()->>'is_anonymous','false')='false' and exists(
 select from hb_rent.plan_grants g
 join public.subject_delegates d on d.id=g.link_id and d.subject_id=g.owner_id and d.delegate_subject_id=g.delegate_id
 join public.subjects a on a.id=g.delegate_id and a.auth_user_id=g.account_id and a.is_archived is not true
 join public.subjects h on h.id=g.owner_id and h.is_archived is not true
 join public.properties pr on pr.id=g.property_id and pr.landlord_id=g.owner_id
 where g.property_id=prop and g.owner_id=o and g.account_id=auth.uid()
 and (to_jsonb(pr)->>'is_archived')::boolean is not true and (to_jsonb(d)->>'is_archived')::boolean is not true))
$$;
revoke all on function hb_rent.can_plan(uuid,uuid) from public,anon,authenticated;

create or replace function public.bonus_settings(target uuid,mode text,settings jsonb) returns void language plpgsql security definer set search_path='' as $$
declare o uuid; a numeric; d int; v hb_rent.review; max_rent numeric;
begin
 if mode='copy' then
 insert into hb_rent.bonus_rules(sheet,owner_id,amount,day_no,debt_free,actor)
 select dest.id,c.landlord_id,r.amount,r.day_no,r.debt_free,auth.uid()
 from public.contract_evidence_sheets dest join public.contracts c on c.id=dest.contract_id
 join public.contract_evidence_sheets source on source.contract_id=dest.contract_id and source.id=(settings->>'source')::uuid
 join hb_rent.bonus_rules r on r.sheet=source.id and r.owner_id=c.landlord_id
 where dest.id=target and dest.status='draft' and dest.is_archived is not true and hb_rent.can_plan(c.landlord_id,c.property_id)
 and not exists(select from hb_rent.bills where sheet_id=target) on conflict do nothing;
 return;
 elsif mode='sheet' then
 select c.landlord_id,e.rent_amount into o,max_rent from public.contract_evidence_sheets e join public.contracts c on c.id=e.contract_id
 join public.units u on u.id=c.unit_id and u.landlord_id=c.landlord_id and u.property_id=c.property_id
 where e.id=target and hb_rent.can_plan(c.landlord_id,c.property_id) and e.is_archived is not true and c.is_archived is not true and e.status in ('active','draft') for update of c,e;
 if not found then raise exception 'EL není dostupný.';end if;
 a:=(settings->>'amount')::numeric;d:=(settings->>'day')::int;
 if a<0 or a>max_rent or a<>round(a,2) or d not between 1 and 31 then raise exception 'Zkontrolujte bonus a den.';end if;
 perform 1 from hb_rent.bills where sheet_id=target order by id for update;
 if a>0 and exists(select from hb_rent.bills x where x.sheet_id=target and not x.confirmed and (x.rent<a or x.due<least(x.period-1,(x.period-interval '1 month')::date+d-1))) then raise exception 'Bonus přesahuje nájem nebo jeho termín následuje po splatnosti.';end if;
 insert into hb_rent.bonus_rules values(target,o,a,d,(settings->>'debt_free')::boolean,auth.uid())
 on conflict(sheet) do update set amount=a,day_no=d,debt_free=excluded.debt_free,owner_id=o,actor=auth.uid();
 -- Only unpaid proposals. Approved terms remain frozen.
 delete from hb_rent.bonus_terms t using hb_rent.bills b where b.id=t.bill and b.sheet_id=target and b.owner_id=o and not b.confirmed
 and not exists(select from hb_rent.receipts where bill=b.id);
 if a>0 then
 insert into hb_rent.bonus_terms(bill,amount,deadline,debt_free)
 select id,a,least(period-1,(period-interval '1 month')::date+d-1),(settings->>'debt_free')::boolean from hb_rent.bills b
 where sheet_id=target and owner_id=o and not confirmed and not exists(select from hb_rent.receipts where bill=b.id);
 end if;
 elsif mode='bill' then
 perform 1 from hb_rent.bills where id=target and hb_rent.owns(owner_id) for update;
 select * into v from hb_rent.review where id=target and hb_rent.owns(owner_id) and valid and archived is not true;
 if not found or v.bonus is distinct from settings->'expected' then raise exception 'Obnovte předpis.';end if;
 o:=v.owner_id;
 update hb_rent.bonus_terms set blocked=(settings->>'blocked')::boolean,external_debt=(settings->>'external')::numeric,
 cleared=nullif(settings->>'cleared','')::date where bill=target;
 if not found then raise exception 'Předpis nemá bonus.';end if;
 else raise exception 'Neznámá volba.';end if;
 insert into hb_rent.bonus_log(owner_id,actor,target,details) values(o,auth.uid(),target,settings);
end $$;
revoke all on function public.bonus_settings(uuid,text,jsonb) from public,anon;
grant execute on function public.bonus_settings(uuid,text,jsonb) to authenticated;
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
 where s.id=p_sheet and hb_rent.can_plan(x.landlord_id,x.property_id) and x.is_archived is not true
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
 'bonus',l.bonus,'rent',l.rent,'services',l.services,'paid',l.paid,'confirmed',l.confirmed,'full',l.full_month,
 'valid',l.valid,'reason',l.reason,'delivery',d.state) order by l.period),'[]') into affected
 from hb_rent.review l left join hb_rent.delivery d on d.bill=l.id
 where l.contract_id=c.id and (l.sheet_id=e.id or (e.status='draft' and l.period>=date_trunc('month',start_at)));
 snapshot:=jsonb_build_object('plan_only',not hb_rent.owns(c.landlord_id),'rule',(select jsonb_build_object('amount',amount,'day',bonus_rules.day_no,'debt_free',debt_free) from hb_rent.bonus_rules where sheet=e.id and owner_id=c.landlord_id),'sheet',e.id,'status',e.status,'start',start_at,'end',end_at,'day',day_no,
 'rent',e.rent_amount,'services',e.services_total,'rows',affected,'contract',c.cislo_smlouvy,
 'events',coalesce((select jsonb_agg(jsonb_build_object('date',ev.changed,'op',operation,'before',prior,'after',result) order by ev.changed desc,ev.id)
 from hb_rent.plan_events ev where sheet=e.id and owner_id=c.landlord_id),'[]'));
 if p_op='read' then return snapshot;end if;
 if not hb_rent.owns(c.landlord_id) and (e.status is distinct from 'active' or p_op not in ('generate','approve','cancel','recalculate','edit')) then
  raise exception 'Zástupce může spravovat předpisy aktivního EL. Aktivaci a změnu smlouvy provádí pronajímatel.';end if;
 if snapshot is distinct from p->'expected' then raise exception 'Plán se změnil. Obnovte jej a zkontrolujte výběr.';end if;
 if e.total_amount is null or e.total_amount<=0 or e.total_amount is distinct from e.rent_amount+e.services_total then raise exception 'Ověřte částky EL.';end if;
 if e.status='draft' then
  if p_op is distinct from 'activate' or p->>'reviewed' is distinct from 'true' then raise exception 'Potvrďte dopady aktivace.';end if;
  if exists(select from hb_rent.bills x where x.contract_id=c.id and x.period>=date_trunc('month',start_at)
    and (x.period>coalesce(end_at,'infinity') or not exists(select from hb_rent.review l where l.id=x.id and l.valid)))
    then raise exception 'Některé předpisy by zůstaly mimo platnost. Zkontrolujte konec EL a vazby.';end if;
  for b in select * from hb_rent.bills where contract_id=c.id and period>=date_trunc('month',start_at) loop
   if (b.sheet_id<>e.id and (b.confirmed or exists(select from hb_rent.receipts where bill=b.id)) and (exists(select from hb_rent.bonus_terms where bill=b.id) or exists(select from hb_rent.bonus_rules where sheet=e.id and amount>0))) then raise exception 'Změnu bonusu u schváleného měsíce nelze provést při aktivaci EL.';end if;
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
 for b in select * from hb_rent.bills where sheet_id=p_sheet and exists(select from public.contracts c where c.id=hb_rent.bills.contract_id
   and c.landlord_id=hb_rent.bills.owner_id and hb_rent.can_plan(c.landlord_id,c.property_id))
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
 where hb_rent.can_plan(c.landlord_id,c.property_id) and t.is_archived is not true and u.is_archived is not true
 and (scope->>'owner' is null or c.landlord_id=(scope->>'owner')::uuid)
 and (scope->>'property' is null or c.property_id=(scope->>'property')::uuid)
 and (scope->>'tenant' is null or c.tenant_id=(scope->>'tenant')::uuid)
 and (scope->>'unit' is null or c.unit_id=(scope->>'unit')::uuid)
 and (scope->>'archive'='true' or (e.is_archived is not true and c.is_archived is not true))
$$;
revoke all on function public.evidence_index(jsonb) from public,anon;
grant execute on function public.evidence_index(jsonb) to authenticated;

commit;
