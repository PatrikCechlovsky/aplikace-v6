begin;
alter table hb_rent.plan_grants add column if not exists settlement boolean not null default false;

-- Only the user named in an existing, live delegation for this contract's property.
create or replace function hb_rent.settler(k uuid,who uuid) returns boolean language sql stable set search_path='' as $$
 select who is not null and exists(
 select from public.contracts c join public.units u on u.id=c.unit_id and u.property_id=c.property_id and u.landlord_id=c.landlord_id
 join public.subjects o on o.id=c.landlord_id and o.is_archived is not true
 join public.properties pr on pr.id=c.property_id and pr.landlord_id=c.landlord_id
 join hb_rent.plan_grants g on g.owner_id=c.landlord_id and g.property_id=c.property_id and g.account_id=who and g.settlement
 join public.subject_delegates d on d.id=g.link_id and d.subject_id=o.id and d.delegate_subject_id=g.delegate_id
 join public.subjects a on a.id=g.delegate_id and a.auth_user_id=who and a.is_archived is not true
 where c.id=k and c.is_archived is not true and u.is_archived is not true
 and (to_jsonb(pr)->>'is_archived')::boolean is not true and (to_jsonb(d)->>'is_archived')::boolean is not true
 and coalesce(auth.jwt()->>'is_anonymous','false')='false')
$$;
revoke all on function hb_rent.settler(uuid,uuid) from public,anon,authenticated;

create table if not exists hb_rent.closed_el(
 sheet uuid primary key references public.contract_evidence_sheets,actor uuid not null,closed timestamptz not null default clock_timestamp());
alter table hb_rent.closed_el enable row level security;
revoke all on hb_rent.closed_el from public,anon,authenticated;

-- Lock the same sheet during closure and any mutation, including legacy payment APIs.
create or replace function hb_rent.guard_closed_el() returns trigger language plpgsql security definer set search_path='' as $$
declare k uuid; obj jsonb; sid uuid;
begin
 if tg_table_name='contract_evidence_sheets' and tg_op='UPDATE' and
 (to_jsonb(new)-array['updated_at','description','notes'])=(to_jsonb(old)-array['updated_at','description','notes']) then return new;end if;
 if tg_table_name='contract_evidence_sheet_services' and tg_op='UPDATE' and
 (to_jsonb(new)-array['updated_at','service_name','el_options'])=(to_jsonb(old)-array['updated_at','service_name','el_options'])
 and ((to_jsonb(new)->'el_options')-array['note','payerSide'])=((to_jsonb(old)->'el_options')-array['note','payerSide']) then return new;end if;
 for obj in select case when tg_op<>'INSERT' then to_jsonb(old) end union select case when tg_op<>'DELETE' then to_jsonb(new) end loop
 if obj is null then continue; end if;
 if tg_table_name='contract_evidence_sheets' then sid:=(obj->>'id')::uuid;
 elsif tg_table_name in ('receipts','bonus_terms') then select sheet_id into sid from hb_rent.bills where id=(obj->>'bill')::uuid;
 else sid:=coalesce(obj->>'sheet_id',obj->>'sheet')::uuid;end if;
 select id into k from public.contract_evidence_sheets where id=sid for update;
 if exists(select from hb_rent.closed_el where sheet=k) then raise exception 'EL je vypořádaný. Změnu musí nejprve povolit pronajímatel.';end if;
 end loop;
 if tg_op='DELETE' then return old;end if;return new;
end $$;
revoke all on function hb_rent.guard_closed_el() from public,anon,authenticated;
do $$ declare t text;begin
 foreach t in array array['hb_rent.bills','hb_rent.receipts','hb_rent.bonus_terms','hb_rent.bonus_rules','public.contract_evidence_sheet_services','public.contract_evidence_sheets'] loop
 execute format('drop trigger if exists guard_closed_el on %s',t);
 execute format('create trigger guard_closed_el before %s on %s for each row execute function hb_rent.guard_closed_el()',
 case when t='public.contract_evidence_sheets' then 'update or delete' else 'insert or update or delete' end,t);
 end loop;end $$;

create or replace function public.el_description(target uuid,original jsonb,descr text,memo text)
returns void language plpgsql security definer set search_path='' as $$
declare e public.contract_evidence_sheets; o uuid;
begin
 perform public.edit_el_text(target);
 select * into strict e from public.contract_evidence_sheets where id=target for update;
 if original is distinct from jsonb_build_object('description',coalesce(e.description,''),'notes',coalesce(e.notes,''))
 then raise exception 'Text se mezitím změnil. Obnovte EL.';end if;
 if length(descr)>500 or length(memo)>4000 then raise exception 'Zkraťte popis nebo poznámku.';end if;
 select landlord_id into strict o from public.contracts where id=e.contract_id;
 update public.contract_evidence_sheets set description=nullif(descr,''),notes=nullif(memo,'') where id=target;
 insert into hb_rent.el_text_changes(sheet,owner_id,actor,prior,result) values(target,o,auth.uid(),
 jsonb_build_object('service_name','EL · '||coalesce(e.description,''),'note',e.notes),
 jsonb_build_object('service_name','EL · '||coalesce(descr,''),'note',memo));
end $$;
revoke all on function public.el_description(uuid,jsonb,text,text) from public,anon;
grant execute on function public.el_description(uuid,jsonb,text,text) to authenticated;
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
 snapshot:=jsonb_build_object('plan_only',not hb_rent.owns(c.landlord_id),
 'finance',hb_rent.owns(c.landlord_id) or hb_rent.settler(c.id,auth.uid()),
 'closed',(select closed from hb_rent.closed_el where sheet=e.id),
 'ended',end_at is not null and end_at<(now() at time zone 'Europe/Prague')::date,'rule',(select jsonb_build_object('amount',amount,'day',bonus_rules.day_no,'debt_free',debt_free) from hb_rent.bonus_rules where sheet=e.id and owner_id=c.landlord_id),'sheet',e.id,'status',e.status,'start',start_at,'end',end_at,'day',day_no,
 'rent',e.rent_amount,'services',e.services_total,'rows',affected,'contract',c.cislo_smlouvy,
 'events',coalesce((select jsonb_agg(jsonb_build_object('date',ev.changed,'op',operation,'before',prior,'after',result) order by ev.changed desc,ev.id)
 from hb_rent.plan_events ev where sheet=e.id and owner_id=c.landlord_id),'[]'));
 if p_op='read' then return snapshot;end if;
 if p_op in ('settle','unsettle') then
  if snapshot is distinct from p->'expected' or (snapshot->>'finance')::boolean is not true or e.status not in ('active','archived')
    then raise exception 'Ověřte oprávnění a obnovte plán.';end if;
  if p_op='settle' then
   if (snapshot->>'ended')::boolean is not true or p->>'checked' is distinct from 'true'
   or exists(select from generate_series(date_trunc('month',start_at::timestamp),end_at::timestamp,interval '1 month') as months(month_start)
     where not exists(select from hb_rent.review v where v.sheet_id=e.id and v.period=months.month_start::date and v.valid and v.confirmed and v.balance=0))
   or exists(select from hb_rent.bills x left join hb_rent.review v on x.id=v.id where x.sheet_id=e.id
      and (v.valid is not true or v.confirmed is not true or v.balance is distinct from 0))
   then raise exception 'Zkontrolujte konec EL, všechny měsíce, schválení, zůstatky a vyúčtování.';end if;
   insert into hb_rent.closed_el(sheet,actor) values(e.id,auth.uid());
  else
   if hb_rent.owns(c.landlord_id) is not true or nullif(btrim(p->>'reason'),'') is null then raise exception 'Znovu otevřít může jen pronajímatel s uvedením důvodu.';end if;
   delete from hb_rent.closed_el where sheet=e.id;
   if not found then raise exception 'EL není uzavřen.';end if;
  end if;
  insert into hb_rent.plan_events(sheet,owner_id,actor,operation,result) values(e.id,c.landlord_id,auth.uid(),p_op,jsonb_build_object('reason',left(p->>'reason',500),'actor',auth.uid()));
  return '1'::jsonb;
 end if;
 if snapshot->>'closed' is not null then raise exception 'EL je vypořádaný.';end if;
 if not hb_rent.owns(c.landlord_id) and ((e.status is distinct from 'active' and not (e.status='archived' and hb_rent.settler(c.id,auth.uid()))) or p_op not in ('generate','approve','cancel','recalculate','edit')) then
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
create or replace function public.revise_sheet_bills(p_sheet uuid,p_op text,p jsonb)
returns int language plpgsql security definer set search_path='' as $$
declare snapshot jsonb; b hb_rent.bills%rowtype; memo text:=nullif(btrim(p->>'reason'),'');
 before_row jsonb; after_row jsonb; n int:=0;
begin
 if p_op is null or p_op not in ('reopen','cancel') or memo is null or length(memo)>500
 or coalesce(jsonb_array_length(p->'ids'),0)=0 then raise exception 'Vyberte předpisy a vyplňte důvod.';end if;
 snapshot:=public.sheet_plan(p_sheet);
 if snapshot is distinct from p->'expected' or (snapshot->>'status'<>'active' and not(snapshot->>'status'='archived' and (snapshot->>'finance')::boolean)) or snapshot->>'closed' is not null then
  raise exception 'Plán se změnil nebo EL již není aktivní. Obnovte plán.';end if;
 for b in select * from hb_rent.bills where sheet_id=p_sheet and exists(select from public.contracts c where c.id=hb_rent.bills.contract_id
   and c.landlord_id=hb_rent.bills.owner_id and hb_rent.can_plan(c.landlord_id,c.property_id))
   and id in (select value::uuid from jsonb_array_elements_text(p->'ids')) for update loop
  if (not b.confirmed and p_op='reopen') or exists(select from hb_rent.statements where bill=b.id) or exists(select from hb_rent.receipts where bill=b.id)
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
create or replace function public.bill_info(p_bill uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('history',coalesce(r.history,'[]'::jsonb),'actor',
  case when b.approved_by=auth.uid() then coalesce((select display_name from public.subjects where auth_user_id=b.approved_by order by id limit 1),'Vlastní účet')
  when b.approved_by is not null then 'Jiný účet' end)
 from hb_rent.review r join hb_rent.bills b on b.id=r.id where r.id=p_bill and (hb_rent.owns(r.owner_id) or hb_rent.settler(r.contract_id,auth.uid()))
$$;
create or replace function public.rent_board(p_unit uuid default null) returns jsonb language sql security definer set search_path='' as $$
select jsonb_build_object('version',124,'contracts',coalesce((select jsonb_agg(jsonb_build_object(
 'delegated',not hb_rent.owns(c.landlord_id),'id',c.id,'tenantKey',c.tenant_id,'unit',u.display_name,'tenant',t.display_name,'number',c.cislo_smlouvy,
 'archived',coalesce(c.is_archived,false),'start',c.datum_zacatek,'end',c.datum_konec,'status',c.stav,'day',c.den_platby,
 'sheets',(select jsonb_agg(jsonb_build_object('number',e.sheet_number,'start',e.valid_from,'end',e.valid_to,'total',e.total_amount) order by e.valid_from)
 from public.contract_evidence_sheets e where e.contract_id=c.id and e.status in ('active','archived') and e.is_archived is not true and e.valid_from<=coalesce(e.valid_to,'infinity')),
 'iban',s.iban,'vs',s.vs,'channel',s.channel,'contact',s.destination) order by c.datum_zacatek desc)
 from public.contracts c join public.units u on c.unit_id=u.id and c.landlord_id=u.landlord_id and c.property_id=u.property_id
 join public.subjects t on t.id=c.tenant_id left join hb_rent.settings s on s.contract_id=c.id and s.owner_id=c.landlord_id and s.tenant_id=c.tenant_id
 where (hb_rent.owns(c.landlord_id) or hb_rent.settler(c.id,auth.uid())) and (p_unit is null or c.unit_id=p_unit) and u.is_archived is not true and t.is_archived is not true),'[]'),
 'bills',coalesce((select jsonb_agg(to_jsonb(l)||jsonb_build_object('delegated',not hb_rent.owns(l.owner_id),'settled',exists(select from hb_rent.closed_el ce where ce.sheet=l.sheet_id),'delivery',d.state,'changes',(select jsonb_agg(jsonb_build_object(
 'date',a.changed,'actor',a.actor,'reason',a.reason,'before',a.previous,'after',a.replacement) order by a.changed desc)
 from hb_rent.adjustments a where a.bill=l.id)) order by l.period desc,l.unit_name) from hb_rent.review l
 left join hb_rent.delivery d on d.bill=l.id where (hb_rent.owns(l.owner_id) or hb_rent.settler(l.contract_id,auth.uid())) and (p_unit is null or l.unit_id=p_unit)),'[]'))
$$;
create or replace function public.rent_action(p_id uuid,p_op text,p jsonb) returns void language plpgsql security definer set search_path='' as $$
declare c public.contracts%rowtype; b hb_rent.ledger%rowtype; dest text; ch text:=p->>'channel'; amt numeric:=(p->>'amount')::numeric;
begin
 if p_op='disable' then
 update hb_rent.settings set channel='off',destination=null where contract_id=p_id and hb_rent.owns(owner_id);
 if not found then raise exception 'Nastavení není dostupné.';end if;
 return;
 end if;
 if p_op in ('settings','sync') then
 select x.* into c from public.contracts x join public.units u on u.id=x.unit_id and u.landlord_id=x.landlord_id and u.property_id=x.property_id
 where x.id=p_id and hb_rent.owns(x.landlord_id) and x.is_archived is not true and u.is_archived is not true for update of x;
 if not found then raise exception 'Nedostupná smlouva';end if;
 if p_op='sync' then perform hb_rent.sync_contract(c.id);return;end if;
 select case ch when 'email' then nullif(btrim(email),'') when 'whatsapp' then nullif(regexp_replace(phone,'[ +()-]','','g'),'') end into dest
 from public.subjects where id=c.tenant_id and is_archived is not true;
 if ch<>'off' and (dest is null or dest is distinct from p->>'contact' or p->>'consent' is distinct from 'true'
 or (ch='whatsapp' and dest !~ '^[1-9][0-9]{7,14}$') or (ch='email' and dest !~ '^[^ ,;<>@]+@[^ ,;<>@]+[.][^ ,;<>@]+$'))
 then raise exception 'Ověřte souhlas a kontakt z karty nájemníka.';end if;
 if not exists(select from public.bank_accounts a where a.subject_id=c.landlord_id and a.is_archived is not true and upper(replace(a.iban,' ',''))=p->>'iban') then raise exception 'IBAN musí být uložený u pronajímatele.';end if;
 insert into hb_rent.settings(contract_id,owner_id,tenant_id,iban,vs,channel,destination,actor)
 values(c.id,c.landlord_id,c.tenant_id,p->>'iban',p->>'vs',ch,dest,auth.uid())
 on conflict(contract_id) do update set iban=excluded.iban,vs=excluded.vs,channel=excluded.channel,destination=dest,actor=auth.uid(),verified_at=now(),owner_id=excluded.owner_id,tenant_id=excluded.tenant_id;
 return;
 end if;
 perform 1 from hb_rent.bills where id=p_id and (hb_rent.owns(owner_id) or (p_op in ('pay','correct','draft','confirm') and hb_rent.settler(contract_id,auth.uid()))) for update;
 if not found then raise exception 'Nedostupný předpis';end if;
 select * into b from hb_rent.ledger where id=p_id and (hb_rent.owns(owner_id) or (p_op in ('pay','correct','draft','confirm') and hb_rent.settler(contract_id,auth.uid())));
 if not found or b.valid is not true then raise exception 'Zkontrolujte účinnost EL';end if;
 if p_op='confirm' and not hb_rent.owns(b.owner_id) and
  (b.rent is distinct from (p->>'rent')::numeric or b.services is distinct from (p->>'services')::numeric or b.due is distinct from (p->>'due')::date)
 then raise exception 'Nejdříve uložte změny návrhu.';end if;
 if p_op='confirm' and not b.confirmed and (p->>'rent')::numeric between 0 and 999999999 and (p->>'services')::numeric between 0 and 999999999 and (p->>'due')::date is not null and
 ((b.full_month and (p->>'rent')::numeric=b.rent and (p->>'services')::numeric=b.services) or length(btrim(p->>'reason'))>0) then
 update hb_rent.bills set confirmed=true,due=(p->>'due')::date,rent=(p->>'rent')::numeric,services=(p->>'services')::numeric,reason=nullif(btrim(p->>'reason'),'') where id=p_id;
 elsif p_op='pay' and b.confirmed and amt>0 and amt=round(amt,2) and amt<=b.balance and (p->>'date')::date<=(now() at time zone 'Europe/Prague')::date then
 insert into hb_rent.receipts values((p->>'key')::uuid,p_id,(p->>'date')::date,amt,auth.uid(),now());
 else raise exception 'Ověřte částku, datum a důvod úpravy. Obnovte seznam.';end if;
end $$;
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
 if p_op='correct' then why:=coalesce(why,'Oprava úhrady');end if;
 if why is null or length(why)>500 then raise exception 'Uveďte důvod opravy.';end if;
 insert into hb_rent.adjustments(bill,actor,reason,previous,replacement)
 values(p_id,auth.uid(),why,prior_state,next_state);
 return p_id;
exception when unique_violation then raise exception 'Předpis nebo úhrada již existuje. Obnovte přehled.';
 when too_many_rows then raise exception 'Měsíc pokrývá více EL. Zkontrolujte jejich platnost.';
end $$;
create or replace function public.receipt_files(kind text, entity uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'number',d.number,'filename',d.filename,'issued',d.issued,
 'voided',d.voided,'actor',d.actor,'receipt',r.id,'period',d.snapshot->>'period','payer',d.snapshot->>'payer',
 'unit',d.snapshot->>'unit','amount',d.snapshot->>'amount','kind',d.snapshot->>'kind',
 'sent',(select count(*) from hb_rent.receipt_mail m where m.doc=d.id and state='accepted'),
 'last',(select max(finished) from hb_rent.receipt_mail m where m.doc=d.id and state='accepted'))
 order by d.issued desc),'[]')
 from hb_rent.receipt_docs d join hb_rent.receipts r on r.id=d.receipt
 join hb_rent.review b on b.id=r.bill and b.owner_id=d.owner_id
 where (hb_rent.owns(b.owner_id) or hb_rent.settler(b.contract_id,auth.uid())) and entity=case kind
 when 'receipt' then r.id when 'rent_bill' then b.id when 'contracts' then b.contract_id
 when 'contract_evidence_sheets' then b.sheet_id when 'subject' then b.tenant_id
 when 'units' then b.unit_id when 'unit' then b.unit_id end
$$;
create or replace function public.receipt_pdf(doc_id uuid) returns text
language sql stable security definer set search_path='' as $$
 select encode(d.pdf,'base64') from hb_rent.receipt_docs d join hb_rent.receipts r on r.id=d.receipt
 join hb_rent.review b on b.id=r.bill and b.owner_id=d.owner_id where d.id=doc_id and (hb_rent.owns(b.owner_id) or hb_rent.settler(b.contract_id,auth.uid()))
$$;
create or replace function public.receipt_command(who uuid,rid uuid,op text,p jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare b hb_rent.review%rowtype; r hb_rent.receipts%rowtype; d hb_rent.receipt_docs%rowtype;
 src jsonb; contact text; prior numeric; previous_id uuid; ticket uuid;
begin
 select * into strict r from hb_rent.receipts where id=rid for update;
 select * into strict b from hb_rent.review where id=r.bill;
 if who is null or not exists(select from public.subjects where id=b.owner_id and (auth_user_id=who or hb_rent.settler(b.contract_id,who)) and is_archived is not true)
 then raise exception 'Nedostupná úhrada.';end if;
 select * into d from hb_rent.receipt_docs where receipt=rid and owner_id=b.owner_id and voided is null for update;
 if op='finish' then
  update hb_rent.receipt_mail m set state=p->>'state',provider=p->>'provider',finished=clock_timestamp()
  where m.id=(p->>'ticket')::uuid and m.actor=who and state='pending' and p->>'state' in ('accepted','failed','unknown')
   and exists(select from hb_rent.receipt_docs dd where dd.id=m.doc and dd.receipt=rid and dd.owner_id=b.owner_id);
  if not found then raise exception 'Pokus neexistuje.';end if;
  return 'true';
 end if;
 select coalesce(sum(amount),0) into prior from hb_rent.receipts where bill=b.id and (paid,created_at,id)<(r.paid,r.created_at,r.id);
 select jsonb_build_object('payer',coalesce(nullif(btrim(concat_ws(' ',to_jsonb(t)->>'first_name',to_jsonb(t)->>'last_name')),''),nullif(to_jsonb(t)->>'company_name',''),t.display_name),
 'recipient',coalesce(nullif(btrim(concat_ws(' ',to_jsonb(o)->>'first_name',to_jsonb(o)->>'last_name')),''),nullif(to_jsonb(o)->>'company_name',''),o.display_name),
 'surname',coalesce(nullif(to_jsonb(t)->>'last_name',''),t.display_name),'unit',b.unit_name,'property',b.property_name,
 'date',r.paid,'amount',r.amount,'period',b.period,'method',r.method,'receipt',rid,
 'kind',case when prior+r.amount<b.rent+b.services-coalesce((b.bonus->>'earned')::numeric,0) then 'Částečná úhrada' when prior>0 then 'Doplatek' else 'Úplná úhrada' end),
 t.email into src,contact from public.subjects t, public.subjects o where t.id=b.tenant_id and o.id=b.owner_id;
 if op='read' then
  return jsonb_build_object('bonus',b.bonus,'verification',true,'reply',hb_rent.payment_reply(b.owner_id),'source',src,'current',d.id,'issued',d.issued,'number',d.number,'filename',d.filename,
   'snapshot',d.snapshot,'contact',contact,'balance',b.balance,'due',b.due,'eligible',b.valid and b.confirmed and b.archived is not true,
   'bank',(select jsonb_build_object('iban',s.iban,'vs',s.vs) from hb_rent.settings s where s.contract_id=b.contract_id
    and s.owner_id=b.owner_id and s.tenant_id=b.tenant_id and exists(select from public.bank_accounts a where a.subject_id=b.owner_id
    and a.is_archived is not true and upper(replace(a.iban,' ',''))=s.iban)),
   'history',coalesce((select jsonb_agg(to_jsonb(h) order by h.at desc) from (
    select dd.id,dd.number,dd.issued at,'issued' state,dd.actor,null::text address,null::text subject,null::text body,null::text sender,null::text reply_to,null::jsonb contact_snapshot
     from hb_rent.receipt_docs dd where dd.receipt=rid and dd.owner_id=b.owner_id
    union all select dd.id,dd.number,dd.voided,'voided',null,null,null,null,null,null,null from hb_rent.receipt_docs dd
     where dd.receipt=rid and dd.owner_id=b.owner_id and dd.voided is not null
    union all select dd.id,dd.number,coalesce(m.finished,m.started),m.state,m.actor,m.recipient,m.subject,m.body,m.sender,m.reply_to,m.contact_snapshot
     from hb_rent.receipt_mail m join hb_rent.receipt_docs dd on dd.id=m.doc where dd.receipt=rid and dd.owner_id=b.owner_id
   ) h),'[]'));
 end if;
 if b.valid is not true or not b.confirmed or b.archived is true or src is distinct from p->'expected'
 then raise exception 'Úhrada se změnila. Obnovte detail.';end if;
 if op='issue' then
  if d.id is not null then return to_jsonb(d.id);end if;
  if coalesce(p->>'verification_hash','') !~ '^[0-9a-f]{64}$' then raise exception 'Obnovte aplikaci.';end if;
  select id into previous_id from hb_rent.receipt_docs where receipt=rid and owner_id=b.owner_id order by issued desc limit 1;
  insert into hb_rent.receipt_docs(receipt,owner_id,actor,number,filename,snapshot,pdf,previous,verification_hash)
  values(rid,b.owner_id,who,p->>'number',p->>'filename',src,decode(p->>'pdf','base64'),previous_id,p->>'verification_hash') returning id into previous_id;
  return to_jsonb(previous_id);
 end if;
 if op='send' and d.id is not null and d.id=(p->>'doc')::uuid and b.balance=(p->>'balance')::numeric then
  update hb_rent.receipt_mail set state='unknown',finished=clock_timestamp()
   where doc=d.id and state='pending' and started<=now()-interval '2 minutes';
  if exists(select from hb_rent.receipt_mail where doc=d.id and state='pending' and started>now()-interval '2 minutes')
   then raise exception 'Odesílání už probíhá.';end if;
  if (select count(*) from hb_rent.receipt_mail where actor=who and started>now()-interval '1 hour')>=60
   then raise exception 'Překročen limit odesílání.';end if;
  if hb_rent.payment_reply(b.owner_id) is distinct from p->'reply' or nullif(p->>'sender','') is null
   then raise exception 'Kontakt se změnil. Obnovte potvrzení.';end if;
  ticket:=(p->>'ticket')::uuid;
  insert into hb_rent.receipt_mail(id,doc,actor,recipient,subject,body,qr,sender,reply_to,contact_snapshot)
   values(ticket,d.id,who,p->>'to',p->>'subject',p->>'body',(p->>'qr')::boolean,p->>'sender',p->'reply'->>'email',p->'reply');
  return jsonb_build_object('pdf',encode(d.pdf,'base64'),'filename',d.filename);
 end if;
 raise exception 'Obnovte potvrzení a zkontrolujte úhradu.';
end $$;
create or replace function public.statement_command(who uuid,target uuid,op text,p jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare b hb_rent.review; yr_no int; src jsonb; ticket uuid; is_year boolean:=coalesce((p->>'annual')::boolean,false);
begin
 if who is null then raise exception 'Přihlaste se.';end if;
 select v.* into b from hb_rent.review v join public.subjects o on o.id=v.owner_id
 where v.id=target and (o.auth_user_id=who or hb_rent.settler(v.contract_id,who)) and o.is_archived is not true and v.archived is not true;
 if not found then raise exception 'Předpis není dostupný.';end if;
 yr_no:=extract(year from b.period);
 perform 1 from public.subjects where id=b.owner_id for update;
 if op='download' then
 return (select to_jsonb(encode(s.pdf,'base64')) from hb_rent.statements s where s.id=(p->>'ticket')::uuid and s.owner_id=b.owner_id
 and s.tenant_id=b.tenant_id and s.unit_id=b.unit_id and s.yr=yr_no and (s.annual or s.bill=target));
 end if;
 if op='finish' then
 update hb_rent.statements set status=p->>'state',provider=p->>'provider',finished=clock_timestamp()
 where id=(p->>'ticket')::uuid and actor=who and owner_id=b.owner_id and bill=target and status='pending'
 and p->>'state' in ('accepted','failed','unknown');
 if not found then raise exception 'Chybí odeslání.';end if;
 return 'true';
 end if;
 if b.valid is not true or not b.confirmed then raise exception 'Předpis není platný a schválený.';end if;
 select jsonb_build_object('today',(now() at time zone 'Europe/Prague')::date,'target',target,'year',yr_no,'unit',b.unit_name,
 'tenant',b.tenant_name,'owner',b.owner_name,'email',t.email,'reply',hb_rent.payment_reply(b.owner_id),
 'bank',(select jsonb_build_object('iban',s.iban,'vs',s.vs) from hb_rent.settings s where s.contract_id=b.contract_id and s.tenant_id=b.tenant_id
 and s.owner_id=b.owner_id and exists(select from public.bank_accounts a where a.subject_id=b.owner_id and a.is_archived is not true and upper(replace(a.iban,' ',''))=s.iban)),
 'items',coalesce((select i.items from hb_rent.annual_inputs i where i.owner_id=b.owner_id and i.unit_id=b.unit_id and i.tenant_id=b.tenant_id and i.yr=yr_no),'[]'),
 'rows',(select jsonb_agg(jsonb_build_object('id',r.id,'period',r.period,'due',r.due,'rent',r.rent,'services',r.services,
 'paid',r.paid,'balance',r.balance,'bonus',r.bonus,'valid',coalesce(r.valid and r.confirmed,false),
 'last',r.last_paid,'contract',r.cislo_smlouvy,'lines',coalesce((select jsonb_agg(jsonb_build_object('name',l.service_name,'amount',l.total_amount,'settlement',l.settlement_period) order by l.service_name,l.total_amount,l.settlement_period)
 from public.contract_evidence_sheet_services l where l.sheet_id=r.sheet_id and l.is_archived is not true),'[]')) order by r.period,r.id)
 from hb_rent.review r where r.owner_id=b.owner_id and r.tenant_id=b.tenant_id and r.unit_id=b.unit_id and extract(year from r.period)=yr_no))
 into src from public.subjects t where t.id=b.tenant_id;
 if op='read' then return jsonb_build_object('src',src,'history',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'annual',s.annual,'issued',s.issued,
 'recipient',s.recipient,'subject',s.subject,'body',s.body,'status',s.status,'finished',s.finished) order by s.issued desc)
 from hb_rent.statements s where s.owner_id=b.owner_id and s.tenant_id=b.tenant_id and s.unit_id=b.unit_id and s.yr=yr_no and (s.bill=target or s.annual)),'[]'));end if;
 if src is null or src is distinct from p->'expected' then raise exception 'Údaje se změnily.';end if;
 if op='costs' then
 perform 1 from public.contract_evidence_sheets e join hb_rent.bills x on x.sheet_id=e.id
 where x.unit_id=b.unit_id and x.tenant_id=b.tenant_id and x.owner_id=b.owner_id and extract(year from x.period)=yr_no order by e.id for update of e;
 if exists(select from hb_rent.bills x join hb_rent.closed_el ce on ce.sheet=x.sheet_id
 where x.unit_id=b.unit_id and x.tenant_id=b.tenant_id and x.owner_id=b.owner_id and extract(year from x.period)=yr_no)
 then raise exception 'Rok zahrnuje vypořádaný EL.';end if;
 insert into hb_rent.annual_inputs values(b.owner_id,b.tenant_id,b.unit_id,yr_no,p->'items',who)
 on conflict(owner_id,tenant_id,unit_id,yr) do update set items=excluded.items,actor=who;
 return 'true';
 end if;
 if op in ('issue','send') then
 ticket:=(p->>'ticket')::uuid;
 if (select count(*) from hb_rent.statements where actor=who and issued>now()-interval '1 hour')>=60 then raise exception 'Limit dokumentů.';end if;
 insert into hb_rent.statements(id,owner_id,tenant_id,unit_id,bill,yr,annual,actor,snapshot,recipient,subject,body,pdf,verification_hash,status)
 values(ticket,b.owner_id,b.tenant_id,b.unit_id,target,yr_no,is_year,who,p->'snapshot',p->>'to',p->>'subject',p->>'body',
 decode(p->>'pdf','base64'),p->>'hash',case when op='send' then 'pending' else 'issued' end);
 return to_jsonb(ticket);
 end if;
 raise exception 'Neznámá volba.';
end $$;
create or replace function public.correct_el_line(target uuid, change jsonb default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare c public.contracts; e public.contract_evidence_sheets; l public.contract_evidence_sheet_services;
 old_line public.contract_evidence_sheet_services; new_line public.contract_evidence_sheet_services;
 b hb_rent.bills; cost numeric; qty numeric;
begin
 select x.* into c from public.contracts x
 join public.contract_evidence_sheets s on s.contract_id=x.id
 join public.units u on u.id=x.unit_id and u.landlord_id=x.landlord_id and u.property_id=x.property_id
 join public.subjects t on t.id=x.tenant_id
 where s.id=target and hb_rent.can_plan(x.landlord_id,x.property_id) and x.is_archived is not true
 and t.is_archived is not true and u.is_archived is not true for update of x;
 if not found or auth.uid() is null then raise exception 'Oprava není pro tento účet dostupná.';end if;
 select * into e from public.contract_evidence_sheets where id=target and contract_id=c.id
 and (status='active' or (status='archived' and (hb_rent.owns(c.landlord_id) or hb_rent.settler(c.id,auth.uid())))) and is_archived is not true for update;
 if exists(select from hb_rent.closed_el where sheet=target) then raise exception 'EL je vypořádaný.';end if;
 if not found then raise exception 'Obnovte evidenční list.';end if;
 perform 1 from hb_rent.bills where contract_id=c.id order by id for update;
 if exists(select from hb_rent.bills x where x.sheet_id=target and
 (x.contract_id<>c.id or x.owner_id<>c.landlord_id or x.tenant_id<>c.tenant_id or x.unit_id<>c.unit_id
 or x.confirmed or x.approved_at is not null or x.reason is not null
 or x.rent is distinct from e.rent_amount or x.services is distinct from e.services_total
 or not exists(select from hb_rent.review v where v.id=x.id and v.valid and v.full_month)
 or exists(select from hb_rent.receipts where bill=x.id)
 or exists(select from hb_rent.delivery where bill=x.id)
 or exists(select from hb_rent.statements where bill=x.id)))
 or exists(select from hb_rent.statements s where s.annual and s.owner_id=c.landlord_id and s.unit_id=c.unit_id
 and s.tenant_id=c.tenant_id and s.yr between extract(year from e.valid_from) and coalesce(extract(year from e.valid_to),9999))
 then raise exception 'EL má schválený nebo upravený předpis, úhradu či dokument. Pro změnu použijte kopii EL.';end if;
 if change is null then return target;end if;
 l:=jsonb_populate_record(null::public.contract_evidence_sheet_services,change);
 perform 1 from public.contract_evidence_sheet_services where sheet_id=target order by id for update;
 select * into old_line from public.contract_evidence_sheet_services
 where id=l.id and sheet_id=target and is_archived is not true and updated_at=l.updated_at;
 if not found or old_line.service_id is distinct from l.service_id or old_line.service_name is distinct from l.service_name
 then raise exception 'Služba se změnila. Obnovte seznam.';end if;
 if l.unit_price is null or l.unit_price<0 or l.unit_price>=1000000000 or l.unit_price<>round(l.unit_price,2)
 or l.unit_type is null or l.unit_type not in ('flat','person')
 or (l.payment_period is not null and l.payment_period<>'mesicne' and l.payment_period is distinct from old_line.payment_period)
 or (l.settlement_period is not null and l.settlement_period<>'pausalni' and not exists(
 select from public.generic_types where category='service_periodicities' and code=l.settlement_period))
 then raise exception 'Zkontrolujte cenu a periodicitu. Předpis je měsíční.';end if;
 qty:=case when l.unit_type='person' then greatest(1,e.total_persons) when old_line.unit_type='person' then 1 else old_line.quantity end;
 update public.contract_evidence_sheet_services set unit_type=l.unit_type,unit_price=l.unit_price,quantity=qty,
 total_amount=round(qty*l.unit_price,2),payment_period=l.payment_period,settlement_period=l.settlement_period,
 valid_from=e.valid_from,valid_to=e.valid_to,el_options=coalesce(l.el_options,old_line.el_options),updated_at=clock_timestamp()
 where id=old_line.id and sheet_id=target returning * into strict new_line;
 select coalesce(sum(total_amount),0) into cost from public.contract_evidence_sheet_services
 where sheet_id=target and is_archived is not true;
 if cost is distinct from e.services_total-old_line.total_amount+new_line.total_amount
 then raise exception 'Rozpis nesouhlasí s celkem na EL. Nejprve ověřte částky.';end if;
 if cost is distinct from e.services_total then
 update public.contract_evidence_sheets set services_total=cost,total_amount=rent_amount+cost where id=target;
 for b in select * from hb_rent.bills where sheet_id=target loop
 update hb_rent.bills set services=cost where id=b.id;
 insert into hb_rent.plan_events(sheet,owner_id,actor,operation,prior,result)
 values(target,c.landlord_id,auth.uid(),'edit',to_jsonb(b),to_jsonb(b)||jsonb_build_object('services',cost));
 end loop;
 end if;
 insert into hb_rent.plan_events(sheet,owner_id,actor,operation,prior,result)
 values(target,c.landlord_id,auth.uid(),'service',to_jsonb(old_line),to_jsonb(new_line));
 return new_line.id;
end $$;
-- Price corrections are limited to unmodified full-month drafts, as for service corrections.
create or replace function public.correct_past_rent(target uuid,prior numeric,price numeric default null)
returns void language plpgsql security definer set search_path='' as $$
declare e public.contract_evidence_sheets; c public.contracts; b hb_rent.bills;
begin
 perform public.correct_el_line(target,null);
 select * into strict e from public.contract_evidence_sheets where id=target;
 select * into strict c from public.contracts where id=e.contract_id;
 if (hb_rent.owns(c.landlord_id) or hb_rent.settler(c.id,auth.uid())) is not true
 or (e.status<>'archived' and coalesce(least(e.valid_to,c.datum_konec),'infinity'::date)>=(now() at time zone 'Europe/Prague')::date)
 or e.rent_amount is distinct from prior or e.total_amount is distinct from prior+e.services_total
 then raise exception 'Ověřte oprávnění, období a původní částky.';end if;
 if price is null then return;end if;
 if price<0 or price>=1000000000 or price<>round(price,2) or price+e.services_total<=0
 or exists(select from hb_rent.bonus_rules where sheet=target and amount>price)
 then raise exception 'Zkontrolujte nájemné a bonus.';end if;
 if price=prior then return;end if;
 update public.contract_evidence_sheets set rent_amount=price,total_amount=price+services_total where id=target;
 for b in select * from hb_rent.bills where sheet_id=target loop
 update hb_rent.bills set rent=price where id=b.id;
 insert into hb_rent.plan_events(sheet,owner_id,actor,operation,prior,result)
 values(target,c.landlord_id,auth.uid(),'edit',to_jsonb(b),to_jsonb(b)||jsonb_build_object('rent',price));
 end loop;
 insert into hb_rent.plan_events(sheet,owner_id,actor,operation,prior,result)
 values(target,c.landlord_id,auth.uid(),'rent',jsonb_build_object('rent',e.rent_amount),jsonb_build_object('rent',price));
end $$;
revoke all on function public.correct_past_rent(uuid,numeric,numeric) from public,anon;
grant execute on function public.correct_past_rent(uuid,numeric,numeric) to authenticated;
create or replace function public.evidence_index(scope jsonb default '{}') returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object(
 'id',e.id,'contract_id',c.id,'number',c.cislo_smlouvy,'tenant',t.display_name,'tenant_id',t.id,
 'owner',o.display_name,'property',pr.display_name,'unit',u.display_name,'sheet_number',e.sheet_number,
 'closed',(select ce.closed from hb_rent.closed_el ce where ce.sheet=e.id),
 'financial',case when hb_rent.owns(c.landlord_id) or hb_rent.settler(c.id,auth.uid()) then (
 select case when count(*)=0 then 'Bez předpisů'
 when bool_or(not b.confirmed or b.valid is not true) then 'Rozpracováno'
 when bool_or(b.balance<0) then 'Přeplatek'
 when bool_or(b.balance>0) then case when sum(b.paid)>0 then 'Částečně uhrazeno' else 'Neuhrazeno' end
 else 'Uhrazeno' end from hb_rent.review b where b.sheet_id=e.id and b.contract_id=c.id) end,
 'status',e.status,'valid_from',e.valid_from,'valid_to',e.valid_to,'is_archived',coalesce(e.is_archived,false) or coalesce(c.is_archived,false),
 'start',c.datum_zacatek,'end',c.datum_konec,'signed',c.datum_podpisu,
 'persons',e.total_persons,'pay_day',c.den_platby,'bonus_day',r.day_no,'bonus_amount',r.amount,
 'rent',e.rent_amount,'services',e.services_total,'total',e.total_amount,
 'months',(select coalesce(jsonb_agg(b.period order by b.period),'[]') from hb_rent.review b
 where b.sheet_id=e.id and b.contract_id=c.id and b.owner_id=c.landlord_id and b.confirmed and b.valid)
 ) order by e.valid_from desc nulls first,e.sheet_number desc),'[]')
 from public.contract_evidence_sheets e join public.contracts c on c.id=e.contract_id
 join public.units u on u.id=c.unit_id and u.property_id=c.property_id and u.landlord_id=c.landlord_id
 join public.properties pr on pr.id=c.property_id and pr.landlord_id=c.landlord_id
 join public.subjects o on o.id=c.landlord_id join public.subjects t on t.id=c.tenant_id
 left join hb_rent.bonus_rules r on r.sheet=e.id and r.owner_id=c.landlord_id
 where hb_rent.can_plan(c.landlord_id,c.property_id) and t.is_archived is not true and u.is_archived is not true
 and (scope->>'owner' is null or c.landlord_id=(scope->>'owner')::uuid)
 and (scope->>'property' is null or c.property_id=(scope->>'property')::uuid)
 and (scope->>'tenant' is null or c.tenant_id=(scope->>'tenant')::uuid)
 and (scope->>'unit' is null or c.unit_id=(scope->>'unit')::uuid)
 and (scope->>'archive'='true' or (e.is_archived is not true and c.is_archived is not true))
$$;

-- Actor is supplied only by the authenticated server routes.
revoke all on function public.receipt_command(uuid,uuid,text,jsonb), public.statement_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.receipt_command(uuid,uuid,text,jsonb), public.statement_command(uuid,uuid,text,jsonb) to service_role;
commit;
