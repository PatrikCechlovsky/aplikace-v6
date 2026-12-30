begin;
create table if not exists hb_rent.delivery_preferences(
 contract_id uuid primary key references public.contracts, owner_id uuid not null, tenant_id uuid not null,
 mode text not null check(mode in ('manual','monthly','off')),
 destination text, actor uuid not null, changed timestamptz not null default now()
);
alter table hb_rent.delivery_preferences enable row level security;
revoke all on hb_rent.delivery_preferences from public,anon,authenticated;

create or replace function public.rent_preference(p_id uuid,p jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare c public.contracts; dest text; choice text:=p->>'mode';
begin
 select * into c from public.contracts where id=p_id and hb_rent.owns(landlord_id) and is_archived is not true for update;
 if not found or choice is null or choice not in ('manual','monthly','off')
 or c.tenant_id is distinct from (p->>'tenant')::uuid then raise exception 'Ověřte smlouvu a oprávnění pronajímatele.';end if;
 if choice='monthly' then
  select btrim(email) into dest from public.subjects where id=c.tenant_id and is_archived is not true;
  if dest is null or dest is distinct from btrim(p->>'contact') or p->>'consent' is distinct from 'true'
   or dest !~ '^[^ ,;<>@[:space:]]+@[^ ,;<>@[:space:]]+[.][^ ,;<>@[:space:]]+$'
  then raise exception 'Ověřte e-mail na kartě nájemníka a potvrďte souhlas.';end if;
 end if;
 if choice<>'off' and (nullif(p->>'iban','') is not null or nullif(p->>'vs','') is not null) then
  if coalesce(p->>'vs','') !~ '^[0-9]{1,10}$' or nullif(p->>'iban','') is null then raise exception 'Doplňte IBAN i VS.';end if;
  perform public.rent_action(p_id,'settings',p||jsonb_build_object('channel','off'));
 else
  update hb_rent.settings set channel='off',destination=null where contract_id=p_id;
 end if;
 insert into hb_rent.delivery_preferences(contract_id,owner_id,tenant_id,mode,destination,actor)
 values(c.id,c.landlord_id,c.tenant_id,choice,dest,auth.uid())
 on conflict(contract_id) do update set owner_id=excluded.owner_id,tenant_id=excluded.tenant_id,mode=excluded.mode,
 destination=excluded.destination,actor=excluded.actor,changed=clock_timestamp();
end $$;
revoke all on function public.rent_preference(uuid,jsonb) from public,anon;
grant execute on function public.rent_preference(uuid,jsonb) to authenticated;
create or replace function public.rent_board(p_unit uuid default null) returns jsonb language sql security definer set search_path='' as $$
select jsonb_build_object('version',124,'contracts',coalesce((select jsonb_agg(jsonb_build_object(
 'delegated',not hb_rent.owns(c.landlord_id),'id',c.id,'tenantKey',c.tenant_id,'unit',u.display_name,'tenant',t.display_name,'number',c.cislo_smlouvy,
 'archived',coalesce(c.is_archived,false),'start',c.datum_zacatek,'end',c.datum_konec,'status',c.stav,'day',c.den_platby,
 'sheets',(select jsonb_agg(jsonb_build_object('number',e.sheet_number,'start',e.valid_from,'end',e.valid_to,'total',e.total_amount) order by e.valid_from)
 from public.contract_evidence_sheets e where e.contract_id=c.id and e.status in ('active','archived') and e.is_archived is not true and e.valid_from<=coalesce(e.valid_to,'infinity')),
 'iban',s.iban,'vs',s.vs,'channel',s.channel,'contact',coalesce(pref.destination,s.destination,btrim(t.email)),
 'mailMode',coalesce(pref.mode,case when s.channel in ('email','whatsapp') then 'legacy' else 'manual' end)) order by c.datum_zacatek desc)
 from public.contracts c join public.units u on c.unit_id=u.id and c.landlord_id=u.landlord_id and c.property_id=u.property_id
 join public.subjects t on t.id=c.tenant_id left join hb_rent.settings s on s.contract_id=c.id and s.owner_id=c.landlord_id and s.tenant_id=c.tenant_id
 left join hb_rent.delivery_preferences pref on pref.contract_id=c.id and pref.owner_id=c.landlord_id and pref.tenant_id=c.tenant_id
 where (hb_rent.owns(c.landlord_id) or hb_rent.settler(c.id,auth.uid())) and (p_unit is null or c.unit_id=p_unit) and u.is_archived is not true and t.is_archived is not true),'[]'),
 'bills',coalesce((select jsonb_agg(to_jsonb(l)||jsonb_build_object('delegated',not hb_rent.owns(l.owner_id),'settled',exists(select from hb_rent.closed_el ce where ce.sheet=l.sheet_id),'delivery',d.state,'changes',(select jsonb_agg(jsonb_build_object(
 'date',a.changed,'actor',a.actor,'reason',a.reason,'before',a.previous,'after',a.replacement) order by a.changed desc)
 from hb_rent.adjustments a where a.bill=l.id)) order by l.period desc,l.unit_name) from hb_rent.review l
 left join hb_rent.delivery d on d.bill=l.id where (hb_rent.owns(l.owner_id) or hb_rent.settler(l.contract_id,auth.uid())) and (p_unit is null or l.unit_id=p_unit)),'[]'))
$$;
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
-- Preserve the existing late-payment policy until an owner explicitly chooses monthly delivery.
create or replace view hb_rent.eligible as
with clock as (select (now() at time zone 'Europe/Prague')::date as today)
select l.id,l.period,l.due,l.balance,s.channel,s.destination,s.iban,s.vs,false as monthly,o.auth_user_id as sender_id
from hb_rent.ledger l join hb_rent.settings s using(contract_id,owner_id,tenant_id)
join public.subjects t on t.id=l.tenant_id
join public.subjects o on o.id=l.owner_id and o.auth_user_id=s.actor and o.is_archived is not true
join public.contracts c on c.id=l.contract_id and c.stav='aktivni' and c.periodicita_najmu in ('mesic','mesicne')
cross join clock
where not exists(select from hb_rent.delivery_preferences where contract_id=l.contract_id)
and not exists(select from hb_rent.bonus_terms bt where bt.bill=l.id) and extract(day from today)=1 and l.period=(today+interval '1 month')::date
and l.confirmed and l.valid and l.due<l.period
and not exists(select from hb_rent.ledger prev where prev.unit_id=l.unit_id and prev.owner_id=l.owner_id and prev.tenant_id=l.tenant_id and prev.period<l.period and prev.due is null) and l.balance>0 and l.due>=today and s.channel in ('email','whatsapp')
and s.destination=case s.channel when 'email' then btrim(t.email) else regexp_replace(t.phone,'[ +()-]','','g') end
and exists(select from public.bank_accounts a where a.subject_id=l.owner_id and a.is_archived is not true and upper(replace(a.iban,' ',''))=s.iban)
and (select count(*)=3 and bool_and(h.confirmed and h.valid) and count(*) filter(where h.balance=0 and h.last_paid>h.due)>=2
 from (select x.* from hb_rent.ledger x where x.owner_id=l.owner_id and x.unit_id=l.unit_id and x.tenant_id=l.tenant_id and x.due<today
 order by x.due desc,x.period desc,x.id limit 3) h)
union all
select l.id,l.period,l.due,l.balance,'email'::text,p.destination,s.iban,s.vs,true,p.actor
from hb_rent.ledger l
join hb_rent.delivery_preferences p using(contract_id,owner_id,tenant_id)
join public.subjects o on o.id=l.owner_id and o.auth_user_id=p.actor and o.is_archived is not true
join public.subjects t on t.id=l.tenant_id and t.is_archived is not true and btrim(t.email)=p.destination
join public.contracts c on c.id=l.contract_id and c.stav='aktivni' and c.is_archived is not true
left join hb_rent.settings s on s.contract_id=l.contract_id and s.owner_id=l.owner_id and s.tenant_id=l.tenant_id
cross join clock
where p.mode='monthly' and extract(day from today)=1 and l.period=(today+interval '1 month')::date
 and l.confirmed and l.valid and l.balance>0 and l.due>=today and l.due<l.period
 and not exists(select from hb_rent.closed_el where sheet=l.sheet_id)
 and not exists(select from hb_rent.statements z where z.bill=l.id and not z.annual and z.status in ('accepted','pending','unknown'));
commit;
select to_regprocedure('public.rent_preference(uuid,jsonb)') is not null as rezimy,
 count(*) filter(where mode='monthly') as automaticky from hb_rent.delivery_preferences;
