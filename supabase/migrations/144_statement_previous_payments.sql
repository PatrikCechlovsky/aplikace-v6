begin;
-- Older obligations are separate from annual charges. A credit does not settle another bill automatically.
create or replace function hb_rent.previous_payments(target uuid, as_of date)
returns jsonb language sql stable set search_path='' as $$
 with prior as (
  select r.due,r.valid,r.confirmed,
   r.balance + coalesce((select sum(p.amount) from hb_rent.receipts p
      where p.bill=r.id and p.paid>as_of),0) as rest
  from hb_rent.bills b join hb_rent.review r
   on r.owner_id=b.owner_id and r.unit_id=b.unit_id and r.tenant_id=b.tenant_id
   and r.period<b.period
  where b.id=target
 )
 select jsonb_build_object(
   'overdue',coalesce(sum(rest) filter(where confirmed and valid and due<as_of and rest>0),0),
   'credit',coalesce(-sum(rest) filter(where confirmed and valid and rest<0),0),
   'incomplete',count(*) filter(where due is null or (due<as_of and (valid is not true or confirmed is not true or rest is null)))>0,
   'count',count(*) filter(where confirmed and valid))
 from prior
$$;
revoke all on function hb_rent.previous_payments(uuid,date) from public,anon,authenticated;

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
 select jsonb_build_object('mailMode',coalesce((select mode from hb_rent.delivery_preferences where contract_id=b.contract_id and owner_id=b.owner_id and tenant_id=b.tenant_id),'manual'),
 'previous',hb_rent.previous_payments(target,(now() at time zone 'Europe/Prague')::date),
 'today',(now() at time zone 'Europe/Prague')::date,'target',target,'year',yr_no,'unit',b.unit_name,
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
 if op='send' and not is_year then
  perform 1 from public.contracts where id=b.contract_id for update;
  if exists(select from hb_rent.delivery_preferences where contract_id=b.contract_id and owner_id=b.owner_id and tenant_id=b.tenant_id and mode='off') then
   raise exception 'Zasílání předpisů je vypnuté.';
  end if;
  if p->>'dispatch' is not null then
   if not exists(select from hb_rent.delivery d join hb_rent.eligible e on e.id=d.bill
    where d.token=(p->>'dispatch')::uuid and d.bill=target and d.state='claimed'
    and e.monthly and e.sender_id=who and e.destination=p->>'to') then raise exception 'Automatické odeslání již není aktuální.';end if;
  elsif exists(select from hb_rent.delivery where bill=target and state='claimed') then
   raise exception 'Probíhá automatické odesílání.';
  end if;
 end if;
 if op='send' and not is_year and src->>'mailMode'='off' then raise exception 'Zasílání předpisů je vypnuté.';end if;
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
commit;
