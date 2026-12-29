begin;
alter table public.contract_evidence_sheet_services
 add column if not exists el_options jsonb not null default '{}'::jsonb check(jsonb_typeof(el_options)='object'),
 add column if not exists payment_period text,
 add column if not exists settlement_period text;
-- Only populate the known monthly import and the agreed Hněvice defaults.
update public.contract_evidence_sheet_services l set payment_period=coalesce(l.payment_period,'mesicne'),
 settlement_period=coalesce(l.settlement_period,case when c.cislo_smlouvy like 'HNE-%' then
 case when lower(trim(l.service_name)) in ('vodné a stočné','voda','studená voda','elektřina','elektrická energie') then 'rocne'
 when lower(trim(l.service_name)) in ('teplo','užívání společných prostor','televize a internet','čerpadlo průmyslové vody','pojištění') then 'pausalni' end end)
from public.contract_evidence_sheets e join public.contracts c on c.id=e.contract_id
where l.sheet_id=e.id and c.periodicita_najmu in ('mesic','mesicne') and not l.is_archived
 and (c.cislo_smlouvy like 'HNE-%' or to_jsonb(e)->>'notes' like 'HB26%')
 and (l.payment_period is null or l.settlement_period is null);

create or replace function public.save_el_lines(target uuid,changes jsonb)
returns uuid language plpgsql security invoker set search_path='' as $$
declare e public.contract_evidence_sheets; l public.contract_evidence_sheet_services; x jsonb; saved uuid; cost numeric;
begin
 select * into e from public.contract_evidence_sheets where id=target and status='draft' and is_archived is not true for update;
 if not found then raise exception 'Služby lze změnit v dostupném konceptu EL.';end if;
 if coalesce(jsonb_array_length(changes),0)=0 then raise exception 'Chybí položky.';end if;
 for x in select value from jsonb_array_elements(changes) loop
 l:=jsonb_populate_record(null::public.contract_evidence_sheet_services,x);
 if x ? 'archive' then
 update public.contract_evidence_sheet_services set is_archived=(x->>'archive')::boolean where id=l.id and sheet_id=target returning id into saved;
 else
 if nullif(trim(l.service_name),'') is null or l.unit_price is null or l.quantity is null or l.quantity<1
 or l.unit_type is null or l.unit_type not in ('flat','person')
 or (l.payment_period is not null and not exists(select from public.generic_types where category='service_periodicities' and code=l.payment_period))
 or (l.settlement_period is not null and l.settlement_period<>'pausalni' and not exists(select from public.generic_types where category='service_periodicities' and code=l.settlement_period))
 then raise exception 'Ověřte cenu, množství a periodicitu služby.';end if;
 if l.unit_type='person' then l.quantity:=greatest(e.total_persons,1);end if;
 l.total_amount:=round(l.quantity*l.unit_price,2);
 if l.id is null then
 insert into public.contract_evidence_sheet_services(sheet_id,service_id,service_name,unit_type,unit_price,quantity,total_amount,order_index,valid_from,valid_to,payment_period,settlement_period,el_options)
 values(target,l.service_id,l.service_name,l.unit_type,l.unit_price,l.quantity,l.total_amount,l.order_index,l.valid_from,l.valid_to,l.payment_period,l.settlement_period,coalesce(l.el_options,'{}')) returning id into saved;
 else
 update public.contract_evidence_sheet_services set service_id=l.service_id,service_name=l.service_name,unit_type=l.unit_type,
 unit_price=l.unit_price,quantity=l.quantity,total_amount=l.total_amount,valid_from=l.valid_from,valid_to=l.valid_to,
 payment_period=l.payment_period,settlement_period=l.settlement_period,el_options=coalesce(l.el_options,el_options) where id=l.id and sheet_id=target
 and updated_at=(x->>'updated_at')::timestamptz returning id into saved;
 end if;
 end if;
 if saved is null then raise exception 'Služba se změnila. Obnovte seznam.';end if;
 end loop;
 select coalesce(sum(total_amount),0) into cost from public.contract_evidence_sheet_services where sheet_id=target and is_archived is not true;
 update public.contract_evidence_sheets set services_total=cost,total_amount=cost+coalesce(rent_amount,0) where id=target;
 if not found then raise exception 'Nelze uložit součet EL.';end if;
 return saved;
end $$;
revoke all on function public.save_el_lines(uuid,jsonb) from public,anon;
grant execute on function public.save_el_lines(uuid,jsonb) to authenticated;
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
 'last',r.last_paid,'contract',r.cislo_smlouvy,'lines',coalesce((select jsonb_agg(jsonb_build_object('name',l.service_name,'amount',l.total_amount,'settlement',l.settlement_period) order by l.service_name,l.total_amount,l.settlement_period)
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
  insert into public.contract_evidence_sheet_services(sheet_id,service_id,service_name,unit_type,unit_price,quantity,total_amount,order_index,payment_period,settlement_period,el_options)
  select target,service_id,service_name,unit_type,unit_price,quantity,total_amount,order_index,payment_period,settlement_period,el_options
  from public.contract_evidence_sheet_services where sheet_id=e.id and is_archived is not true;
 end if;
 return new;
end $$;
create or replace function public.evidence_index(scope jsonb default '{}') returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object(
 'id',e.id,'contract_id',c.id,'number',c.cislo_smlouvy,'tenant',t.display_name,'tenant_id',t.id,
 'owner',o.display_name,'property',pr.display_name,'unit',u.display_name,'sheet_number',e.sheet_number,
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
revoke all on function public.evidence_index(jsonb) from public,anon;
grant execute on function public.evidence_index(jsonb) to authenticated;


commit;
select count(*) filter(where payment_period='mesicne') mesicne,count(*) filter(where settlement_period='rocne') rocne,
 count(*) filter(where settlement_period='pausalni') pausalni,
 to_regprocedure('public.save_el_lines(uuid,jsonb)') is not null as ulozeni from public.contract_evidence_sheet_services;
