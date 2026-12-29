begin;
create table if not exists hb_rent.bonus_rules(
 sheet uuid primary key references public.contract_evidence_sheets on delete cascade,
 owner_id uuid not null,amount numeric(14,2) not null check(amount>=0),day_no int not null check(day_no between 1 and 31),
 debt_free boolean not null,actor uuid not null);
create table if not exists hb_rent.bonus_terms(
 bill uuid primary key references hb_rent.bills on delete cascade,
 amount numeric(14,2) not null check(amount>=0),deadline date not null,debt_free boolean not null,
 blocked boolean not null default false,external_debt numeric(14,2) not null default 0 check(external_debt>=0),cleared date);
create table if not exists hb_rent.bonus_log(
 owner_id uuid not null,actor uuid not null,target uuid not null,changed timestamptz default clock_timestamp(),details jsonb not null);
alter table hb_rent.bonus_rules enable row level security;
alter table hb_rent.bonus_terms enable row level security;
alter table hb_rent.bonus_log enable row level security;
revoke all on hb_rent.bonus_rules,hb_rent.bonus_terms,hb_rent.bonus_log from public,anon,authenticated;

create or replace function hb_rent.bonus_apply() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='UPDATE' and new.sheet_id=old.sheet_id and new.period=old.period then return new;end if;
 delete from hb_rent.bonus_terms where bill=new.id;
 insert into hb_rent.bonus_terms(bill,amount,deadline,debt_free)
 select new.id,r.amount,least(new.period-1,(new.period-interval '1 month')::date+r.day_no-1),r.debt_free
 from hb_rent.bonus_rules r where r.sheet=new.sheet_id and r.owner_id=new.owner_id and r.amount>0;
 return new;
end $$;
revoke all on function hb_rent.bonus_apply() from public,anon,authenticated;
drop trigger if exists bonus_apply on hb_rent.bills;
create trigger bonus_apply after insert or update of sheet_id,period on hb_rent.bills for each row execute function hb_rent.bonus_apply();
-- Base
create or replace view hb_rent.before_bonus as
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

revoke all on hb_rent.before_bonus from public,anon,authenticated;
-- Walk older bills once in order. A later payment cannot repair a missed deadline.
create or replace function hb_rent.bonus_value(target uuid) returns jsonb language plpgsql stable set search_path='' as $$
declare b hb_rent.before_bonus; x record; overdue numeric:=0; earned numeric; today date:=(now() at time zone 'Europe/Prague')::date;
 debts numeric[]:='{}'; deadlines date[]:='{}'; debt numeric; prior_ids uuid[]:='{}'; early numeric; cutoff date;
begin
 select * into b from hb_rent.before_bonus where id=target;
 if not found then return null;end if;
 for x in select v.*,coalesce(t.amount,0) as possible,t.deadline,t.blocked,t.debt_free,t.external_debt,t.cleared
 from hb_rent.before_bonus v left join hb_rent.bonus_terms t on t.bill=v.id
 where v.owner_id=b.owner_id and v.tenant_id=b.tenant_id and (v.id=target or (v.confirmed and v.valid and v.period<b.period))
 order by v.period,v.id loop
 earned:=0;
 if x.possible>0 then
 cutoff:=least(today,x.deadline);
 select coalesce(sum(amount),0) into early from hb_rent.receipts where bill=x.id and paid<=cutoff;
 select coalesce(sum(greatest(0,debts[j]-coalesce((select sum(amount) from hb_rent.receipts where bill=prior_ids[j] and paid<=cutoff),0))),0)
 into overdue from generate_subscripts(debts,1) j where deadlines[j]<=cutoff;
 if x.cleared is null or x.cleared>cutoff then overdue:=overdue+x.external_debt;end if;
 if x.confirmed and x.valid and not x.blocked and x.rent>=x.possible and x.deadline<=x.due and (not x.debt_free or overdue=0)
 and early>=x.rent+x.services-x.possible then earned:=x.possible;end if;
 if x.id=target then return jsonb_build_object('amount',x.possible,'deadline',x.deadline,'earned',earned,'blocked',x.blocked,
 'debt_free',x.debt_free,'debt',overdue,'external',x.external_debt,'cleared',x.cleared,
 'available',today<=x.deadline and not x.blocked and x.rent>=x.possible and x.deadline<=x.due and earned=0);end if;
 end if;
 debts:=array_append(debts,x.rent+x.services-earned);
 deadlines:=array_append(deadlines,x.due);
 prior_ids:=array_append(prior_ids,x.id);
 end loop;
 return null;
end $$;
revoke all on function hb_rent.bonus_value(uuid) from public,anon,authenticated;
create or replace view hb_rent.review as select v.id,v.contract_id,v.unit_id,v.owner_id,v.tenant_id,v.sheet_id,v.period,v.rent,v.services,v.due,v.confirmed,v.reason,v.archived,v.cislo_smlouvy,v.unit_name,v.tenant_name,
 v.datum_zacatek,v.datum_konec,v.sheet_number,v.paid,v.last_paid,v.history,v.balance-coalesce((q.bonus->>'earned')::numeric,0) as balance,
 v.full_month,v.valid,v.approved_at,v.property_id,v.property_name,v.owner_name,q.bonus
 from hb_rent.before_bonus v left join lateral(select hb_rent.bonus_value(t.bill) bonus from hb_rent.bonus_terms t where t.bill=v.id offset 0) q on true;

create or replace function public.bonus_settings(target uuid,mode text,settings jsonb) returns void language plpgsql security definer set search_path='' as $$
declare o uuid; a numeric; d int; v hb_rent.review; max_rent numeric;
begin
 if mode='copy' then
 insert into hb_rent.bonus_rules(sheet,owner_id,amount,day_no,debt_free,actor)
 select dest.id,c.landlord_id,r.amount,r.day_no,r.debt_free,auth.uid()
 from public.contract_evidence_sheets dest join public.contracts c on c.id=dest.contract_id
 join public.contract_evidence_sheets source on source.contract_id=dest.contract_id and source.id=(settings->>'source')::uuid
 join hb_rent.bonus_rules r on r.sheet=source.id and r.owner_id=c.landlord_id
 where dest.id=target and dest.status='draft' and dest.is_archived is not true and hb_rent.owns(c.landlord_id)
 and not exists(select from hb_rent.bills where sheet_id=target) on conflict do nothing;
 return;
 elsif mode='sheet' then
 select c.landlord_id,e.rent_amount into o,max_rent from public.contract_evidence_sheets e join public.contracts c on c.id=e.contract_id
 join public.units u on u.id=c.unit_id and u.landlord_id=c.landlord_id and u.property_id=c.property_id
 where e.id=target and hb_rent.owns(c.landlord_id) and e.is_archived is not true and c.is_archived is not true and e.status in ('active','draft') for update of c,e;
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
create or replace function hb_rent.validate_bonus() returns trigger language plpgsql set search_path='' security definer as $$
begin
 if new.confirmed and exists(select from hb_rent.bonus_terms t where t.bill=new.id and (t.amount>new.rent or t.deadline>new.due)) then
 raise exception 'Ověřte výši bonusu a splatnost.';end if;
 return new;
end $$;
revoke all on function hb_rent.validate_bonus() from public,anon,authenticated;
drop trigger if exists validate_bonus on hb_rent.bills;
create trigger validate_bonus after insert or update on hb_rent.bills for each row execute function hb_rent.validate_bonus();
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
 'bonus',l.bonus,'rent',l.rent,'services',l.services,'paid',l.paid,'confirmed',l.confirmed,'full',l.full_month,
 'valid',l.valid,'reason',l.reason,'delivery',d.state) order by l.period),'[]') into affected
 from hb_rent.review l left join hb_rent.delivery d on d.bill=l.id
 where l.contract_id=c.id and (l.sheet_id=e.id or (e.status='draft' and l.period>=date_trunc('month',start_at)));
 snapshot:=jsonb_build_object('rule',(select jsonb_build_object('amount',amount,'day',bonus_rules.day_no,'debt_free',debt_free) from hb_rent.bonus_rules where sheet=e.id and owner_id=c.landlord_id),'sheet',e.id,'status',e.status,'start',start_at,'end',end_at,'day',day_no,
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
create or replace function public.receipt_command(who uuid,rid uuid,op text,p jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare b hb_rent.review%rowtype; r hb_rent.receipts%rowtype; d hb_rent.receipt_docs%rowtype;
 src jsonb; contact text; prior numeric; previous_id uuid; ticket uuid;
begin
 select * into strict r from hb_rent.receipts where id=rid for update;
 select * into strict b from hb_rent.review where id=r.bill;
 if who is null or not exists(select from public.subjects where id=b.owner_id and auth_user_id=who and is_archived is not true)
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
revoke all on function public.receipt_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.receipt_command(uuid,uuid,text,jsonb) to service_role;

create table if not exists hb_rent.annual_inputs(
 owner_id uuid,tenant_id uuid,unit_id uuid,yr int,items jsonb not null,actor uuid not null,
 primary key(owner_id,tenant_id,unit_id,yr));
create table if not exists hb_rent.statements(
 id uuid primary key,owner_id uuid not null,tenant_id uuid not null,unit_id uuid not null,
 bill uuid not null,yr int not null,annual boolean not null,actor uuid not null,
 issued timestamptz not null default now(),snapshot jsonb not null,recipient text,subject text,body text,
 pdf bytea not null check(octet_length(pdf) between 100 and 3000000),verification_hash text unique not null,
 status text not null,provider text,finished timestamptz);
create index if not exists statement_files on hb_rent.statements(sha256(pdf));
create index if not exists statement_scope on hb_rent.statements(owner_id,unit_id,tenant_id,yr);
alter table hb_rent.annual_inputs enable row level security;
alter table hb_rent.statements enable row level security;
revoke all on hb_rent.annual_inputs,hb_rent.statements from public,anon,authenticated;

create or replace function public.statement_command(who uuid,target uuid,op text,p jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare b hb_rent.review; yr_no int; src jsonb; ticket uuid; is_year boolean:=coalesce((p->>'annual')::boolean,false);
begin
 if who is null then raise exception 'Přihlaste se.';end if;
 select v.* into b from hb_rent.review v join public.subjects o on o.id=v.owner_id
 where v.id=target and o.auth_user_id=who and o.is_archived is not true and v.archived is not true;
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
 'last',r.last_paid,'contract',r.cislo_smlouvy,'lines',coalesce((select jsonb_agg(jsonb_build_object('name',l.service_name,'amount',l.total_amount) order by l.service_name,l.total_amount)
 from public.contract_evidence_sheet_services l where l.sheet_id=r.sheet_id and l.is_archived is not true),'[]')) order by r.period,r.id)
 from hb_rent.review r where r.owner_id=b.owner_id and r.tenant_id=b.tenant_id and r.unit_id=b.unit_id and extract(year from r.period)=yr_no))
 into src from public.subjects t where t.id=b.tenant_id;
 if op='read' then return jsonb_build_object('src',src,'history',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'annual',s.annual,'issued',s.issued,
 'recipient',s.recipient,'subject',s.subject,'body',s.body,'status',s.status,'finished',s.finished) order by s.issued desc)
 from hb_rent.statements s where s.owner_id=b.owner_id and s.tenant_id=b.tenant_id and s.unit_id=b.unit_id and s.yr=yr_no and (s.bill=target or s.annual)),'[]'));end if;
 if src is null or src is distinct from p->'expected' then raise exception 'Údaje se změnily.';end if;
 if op='costs' then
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
revoke all on function public.statement_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.statement_command(uuid,uuid,text,jsonb) to service_role;
create or replace function public.verify_receipt(client_bucket text, key_hash text, file_hash text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare n integer; result jsonb;
begin
 if client_bucket is null or client_bucket !~ '^[0-9a-f]{64}$'
 or (key_hash is null and file_hash is null)
 or key_hash !~ '^[0-9a-f]{64}$' or file_hash !~ '^[0-9a-f]{64}$'
 then return '{"state":"unknown"}';end if;
 delete from hb_rent.verification_limits where minute < now()-interval '2 minutes';
 insert into hb_rent.verification_limits as l values(client_bucket,date_trunc('minute',now()),1)
 on conflict(bucket) do update set minute=excluded.minute,
 hits=case when l.minute=excluded.minute then l.hits+1 else 1 end returning hits into n;
 if n>30 then return '{"state":"limited"}';end if;
 select jsonb_build_object(
 'state',case when d.voided is null then 'valid'
 when exists(select from hb_rent.receipt_docs newer where newer.previous=d.id) then 'replaced' else 'void' end,
 'number',d.number,'issued',(d.issued at time zone 'Europe/Prague')::date,
 'date',d.snapshot->>'date','period',d.snapshot->>'period','amount',d.snapshot->'amount','kind',d.snapshot->>'kind',
 'matches',sha256(d.pdf)=decode(file_hash,'hex'))
 into result from hb_rent.receipt_docs d
 where (key_hash is not null and d.verification_hash=key_hash)
 or (key_hash is null and sha256(d.pdf)=decode(file_hash,'hex')) limit 1;
 if result is null then
 select jsonb_build_object('state','issued','number',d.snapshot->>'number','issued',(d.issued at time zone 'Europe/Prague')::date,
 'period',d.snapshot->>'period','amount',d.snapshot->'amount','kind',d.snapshot->>'kind','matches',sha256(d.pdf)=decode(file_hash,'hex'))
 into result from hb_rent.statements d where (key_hash is not null and d.verification_hash=key_hash)
 or (key_hash is null and sha256(d.pdf)=decode(file_hash,'hex')) limit 1;
 end if;
 return coalesce(result,'{"state":"unknown"}'::jsonb);
end $$;
revoke all on function public.verify_receipt(text,text,text) from public,anon,authenticated;
grant execute on function public.verify_receipt(text,text,text) to service_role;

-- Bonus offers are sent manually with two QR amounts only.
create or replace view hb_rent.eligible as
with clock as (select (now() at time zone 'Europe/Prague')::date as today)
select l.id,l.period,l.due,l.balance,s.channel,s.destination,s.iban,s.vs
from hb_rent.ledger l join hb_rent.settings s using(contract_id,owner_id,tenant_id)
join public.subjects t on t.id=l.tenant_id
join public.subjects o on o.id=l.owner_id and o.auth_user_id=s.actor and o.is_archived is not true
join public.contracts c on c.id=l.contract_id and c.stav='aktivni' and c.periodicita_najmu in ('mesic','mesicne')
cross join clock
where not exists(select from hb_rent.bonus_terms bt where bt.bill=l.id) and extract(day from today)=1 and l.period=(today+interval '1 month')::date
and l.confirmed and l.valid and l.due<l.period
and not exists(select from hb_rent.ledger prev where prev.unit_id=l.unit_id and prev.owner_id=l.owner_id and prev.tenant_id=l.tenant_id and prev.period<l.period and prev.due is null) and l.balance>0 and l.due>=today and s.channel in ('email','whatsapp')
and s.destination=case s.channel when 'email' then btrim(t.email) else regexp_replace(t.phone,'[ +()-]','','g') end
and exists(select from public.bank_accounts a where a.subject_id=l.owner_id and a.is_archived is not true and upper(replace(a.iban,' ',''))=s.iban)
and (select count(*)=3 and bool_and(h.confirmed and h.valid) and count(*) filter(where h.balance=0 and h.last_paid>h.due)>=2
 from (select x.* from hb_rent.ledger x where x.owner_id=l.owner_id and x.unit_id=l.unit_id and x.tenant_id=l.tenant_id and x.due<today
 order by x.due desc,x.period desc,x.id limit 3) h);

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
 insert into hb_rent.bonus_rules(sheet,owner_id,amount,day_no,debt_free,actor)
 select target,r.owner_id,r.amount,r.day_no,r.debt_free,auth.uid() from hb_rent.bonus_rules r
 where r.sheet=e.id and r.owner_id=new.landlord_id and r.amount<=base
 and exists(select from public.contracts prev where prev.id=new.previous_contract_id and prev.tenant_id=new.tenant_id);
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
commit;
select to_regprocedure('public.bonus_settings(uuid,text,jsonb)') is not null as bonus,
 to_regprocedure('public.statement_command(uuid,uuid,text,jsonb)') is not null as dokumenty,
 not has_function_privilege('authenticated','public.statement_command(uuid,uuid,text,jsonb)','execute') as pouze_server,
 count(*) filter(where period>='2026-01-01' and period<'2027-01-01') as predpisy_2026,
 count(*) filter(where bonus is not null) as s_bonusem from hb_rent.review;
