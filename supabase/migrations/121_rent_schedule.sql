-- HB 121. New tables are accessible only through scoped procedures.
begin;
create schema if not exists hb_rent;
revoke all on schema hb_rent from public, anon, authenticated;
create table hb_rent.bills(
 id uuid primary key default gen_random_uuid(), contract_id uuid not null references public.contracts,
 unit_id uuid not null, owner_id uuid not null, tenant_id uuid not null,
 sheet_id uuid not null references public.contract_evidence_sheets, period date not null,
 rent numeric(14,2) not null, services numeric(14,2) not null, due date,
 confirmed boolean not null default false, reason text, unique(contract_id,period),
 check(rent>=0 and services>=0 and rent+services>0)
);
create table hb_rent.receipts(
 id uuid primary key, bill uuid not null references hb_rent.bills,
 paid date not null, amount numeric(14,2) not null check(amount>0), actor uuid not null,
 created_at timestamptz not null default now()
);
create index on hb_rent.receipts(bill);
create table hb_rent.settings(
 contract_id uuid primary key references public.contracts,owner_id uuid not null,tenant_id uuid not null,
 iban text not null check(iban ~ '^CZ[0-9]{22}$'), vs text not null check(vs ~ '^[0-9]{1,10}$'),
 channel text not null check(channel in ('off','email','whatsapp')), destination text,
 actor uuid not null, verified_at timestamptz not null default now()
);
create table hb_rent.delivery(
 bill uuid primary key references hb_rent.bills, token uuid unique default gen_random_uuid(),
 state text not null default 'claimed', created_at timestamptz not null default now()
);
alter table hb_rent.bills enable row level security;
alter table hb_rent.receipts enable row level security;
alter table hb_rent.settings enable row level security;
alter table hb_rent.delivery enable row level security;

-- A reviewed or paid amount is never recalculated automatically.
create function hb_rent.sync_contract(k uuid) returns void language plpgsql set search_path='' as $$
begin
 insert into hb_rent.bills(contract_id,unit_id,owner_id,tenant_id,sheet_id,period,rent,services,due)
 select c.id,c.unit_id,c.landlord_id,c.tenant_id,e.id,m::date,e.rent_amount,e.services_total,
 case when c.den_platby ~ '^([1-9]|[12][0-9]|3[01])$' then
 least(m::date-1,(m-interval '1 month')::date+c.den_platby::int-1) end
 from public.contracts c join public.contract_evidence_sheets e on c.id=e.contract_id
 cross join lateral generate_series(date_trunc('month',greatest(c.datum_zacatek,e.valid_from))::timestamp,
 least(c.datum_konec,e.valid_to,(current_date+interval '12 months')::date)::timestamp,interval '1 month') m
 where c.id=k and c.is_archived is not true and c.periodicita_najmu='mesic'
 and e.status in ('active','archived') and e.is_archived is not true and e.valid_from is not null
 and e.valid_from<=coalesce(e.valid_to,'infinity') and e.total_amount=e.rent_amount+e.services_total and e.total_amount>0
 and greatest(c.datum_zacatek,e.valid_from)<=least(c.datum_konec,e.valid_to,'infinity'::date)
 order by e.valid_from desc on conflict do nothing;
end $$;
create function hb_rent.sheet_change() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.status='active' and new.is_archived is not true then
  perform 1 from public.contracts where id=new.contract_id for update;
  if exists(select from public.contract_evidence_sheets e where e.contract_id=new.contract_id and e.id<>new.id
    and e.status in ('active','archived') and e.is_archived is not true and e.valid_from<=coalesce(e.valid_to,'infinity')
    and e.valid_from<=coalesce(new.valid_to,'infinity') and coalesce(e.valid_to,'infinity')>=new.valid_from)
  then raise exception 'Překryv evidenčních listů téže smlouvy.';end if;
  if exists(select from hb_rent.bills b where b.contract_id=new.contract_id and b.confirmed
   and b.period>=date_trunc('month',new.valid_from) and b.sheet_id<>new.id and b.period<=coalesce(new.valid_to,'infinity'))
  then raise exception 'Pro toto období již existuje potvrzený předpis. Ověřte opravu.';end if;
  delete from hb_rent.bills b where b.contract_id=new.contract_id and not b.confirmed and b.reason is null
    and b.period>=date_trunc('month',new.valid_from) and not exists(select from hb_rent.receipts where bill=b.id);
  perform hb_rent.sync_contract(new.contract_id);
 end if;
 return new;
end $$;
create trigger rent_activation after insert or update of status,valid_from,valid_to,rent_amount,services_total on public.contract_evidence_sheets
for each row execute function hb_rent.sheet_change();

-- Activating and closing the predecessor must succeed together.
create function public.activate_rent_sheet(p_sheet uuid) returns public.contract_evidence_sheets
language plpgsql security invoker set search_path='' as $$
declare d public.contract_evidence_sheets%rowtype; a public.contract_evidence_sheets%rowtype;
begin
 perform 1 from public.contracts where id=(select contract_id from public.contract_evidence_sheets where id=p_sheet) for update;
 if not found then raise exception 'Smlouva není dostupná.';end if;
 select * into d from public.contract_evidence_sheets where id=p_sheet and status='draft' and is_archived is not true for update;
 if not found or d.valid_from is null or d.valid_to<d.valid_from then raise exception 'Zkontrolujte koncept a jeho platnost.';end if;
 for a in select * from public.contract_evidence_sheets where contract_id=d.contract_id and status='active' and is_archived is not true for update loop
  if a.valid_from>=d.valid_from then raise exception 'Nové období musí následovat po začátku předchozího.';end if;
  update public.contract_evidence_sheets set status='archived',valid_to=least(a.valid_to,d.valid_from-1) where id=a.id;
  if not found then raise exception 'Nelze uzavřít předchozí EL.';end if;
 end loop;
 update public.contract_evidence_sheets set status='active' where id=p_sheet returning * into d;
 if not found then raise exception 'Aktivace se nezdařila.';end if;
 return d;
end $$;
revoke all on function public.activate_rent_sheet(uuid) from public,anon;
grant execute on function public.activate_rent_sheet(uuid) to authenticated;

create view hb_rent.ledger as
select b.*,c.cislo_smlouvy, u.display_name as unit_name,t.display_name as tenant_name,
 c.datum_zacatek,c.datum_konec,e.sheet_number,
 coalesce(r.paid,0) as paid,r.last_paid,r.history,
 b.rent+b.services-coalesce(r.paid,0) as balance,
 (b.period>=greatest(c.datum_zacatek,e.valid_from) and
 (b.period+interval '1 month - 1 day')::date<=least(c.datum_konec,e.valid_to,'infinity'::date)) as full_month,
 (e.status in ('active','archived') and e.is_archived is not true and
 e.valid_from is not null and greatest(c.datum_zacatek,e.valid_from)<b.period+interval '1 month'
 and least(c.datum_konec,e.valid_to,'infinity'::date)>=b.period
 and c.periodicita_najmu='mesic' and (b.reason is not null or (e.rent_amount=b.rent and e.services_total=b.services))) as valid
from hb_rent.bills b join public.contracts c on c.id=b.contract_id and c.landlord_id=b.owner_id and c.unit_id=b.unit_id and c.tenant_id=b.tenant_id
join public.units u on u.id=b.unit_id and u.landlord_id=b.owner_id and u.property_id=c.property_id
join public.subjects t on t.id=b.tenant_id
join public.contract_evidence_sheets e on e.id=b.sheet_id and e.contract_id=c.id
left join lateral(select sum(amount) paid,max(paid) last_paid,jsonb_agg(jsonb_build_object('amount',amount,'date',paid) order by paid) history from hb_rent.receipts where bill=b.id) r on true
where c.is_archived is not true and u.is_archived is not true and t.is_archived is not true;

create function hb_rent.owns(o uuid) returns boolean language sql stable set search_path='' as $$
 select coalesce(auth.jwt()->>'is_anonymous','false')='false' and exists(
 select from public.subjects s where s.id=o and s.auth_user_id=auth.uid() and s.is_archived is not true)
$$;
create function public.rent_board(p_unit uuid default null) returns jsonb language sql security definer set search_path='' as $$
select jsonb_build_object('contracts',coalesce((select jsonb_agg(jsonb_build_object(
 'id',c.id,'tenantKey',c.tenant_id,'unit',u.display_name,'tenant',t.display_name,'number',c.cislo_smlouvy,
 'start',c.datum_zacatek,'end',c.datum_konec,'status',c.stav,'day',c.den_platby,
 'sheets',(select jsonb_agg(jsonb_build_object('number',e.sheet_number,'start',e.valid_from,'end',e.valid_to,'total',e.total_amount) order by e.valid_from)
 from public.contract_evidence_sheets e where e.contract_id=c.id and e.status in ('active','archived') and e.is_archived is not true and e.valid_from<=coalesce(e.valid_to,'infinity')),
 'iban',s.iban,'vs',s.vs,'channel',s.channel,'contact',s.destination) order by c.datum_zacatek desc)
 from public.contracts c join public.units u on c.unit_id=u.id and c.landlord_id=u.landlord_id and c.property_id=u.property_id
 join public.subjects t on t.id=c.tenant_id left join hb_rent.settings s on s.contract_id=c.id and s.owner_id=c.landlord_id and s.tenant_id=c.tenant_id
 where hb_rent.owns(c.landlord_id) and (p_unit is null or c.unit_id=p_unit) and c.is_archived is not true and u.is_archived is not true and t.is_archived is not true),'[]'),
 'bills',coalesce((select jsonb_agg(to_jsonb(l)||jsonb_build_object('delivery',d.state) order by l.period desc,l.unit_name) from hb_rent.ledger l
 left join hb_rent.delivery d on d.bill=l.id where hb_rent.owns(l.owner_id) and (p_unit is null or l.unit_id=p_unit)),'[]'))
$$;
create function public.rent_action(p_id uuid,p_op text,p jsonb) returns void language plpgsql security definer set search_path='' as $$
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
 perform 1 from hb_rent.bills where id=p_id and hb_rent.owns(owner_id) for update;
 if not found then raise exception 'Nedostupný předpis';end if;
 select * into b from hb_rent.ledger where id=p_id and hb_rent.owns(owner_id);
 if not found or b.valid is not true then raise exception 'Zkontrolujte účinnost EL';end if;
 if p_op='confirm' and not b.confirmed and (p->>'rent')::numeric between 0 and 999999999 and (p->>'services')::numeric between 0 and 999999999 and (p->>'due')::date is not null and
 ((b.full_month and (p->>'rent')::numeric=b.rent and (p->>'services')::numeric=b.services) or length(btrim(p->>'reason'))>0) then
 update hb_rent.bills set confirmed=true,due=(p->>'due')::date,rent=(p->>'rent')::numeric,services=(p->>'services')::numeric,reason=nullif(btrim(p->>'reason'),'') where id=p_id;
 elsif p_op='pay' and b.confirmed and amt>0 and amt=round(amt,2) and amt<=b.balance and (p->>'date')::date<=(now() at time zone 'Europe/Prague')::date then
 insert into hb_rent.receipts values((p->>'key')::uuid,p_id,(p->>'date')::date,amt,auth.uid(),now());
 else raise exception 'Ověřte částku, datum a důvod úpravy. Obnovte seznam.';end if;
end $$;
revoke all on function public.rent_board(uuid),public.rent_action(uuid,text,jsonb) from public,anon;
grant execute on function public.rent_board(uuid),public.rent_action(uuid,text,jsonb) to authenticated;

-- Private queue. Only confirmed, fully recorded late payments count as late.
create view hb_rent.eligible as
with clock as (select (now() at time zone 'Europe/Prague')::date as today)
select l.id,l.period,l.due,l.balance,s.channel,s.destination,s.iban,s.vs
from hb_rent.ledger l join hb_rent.settings s using(contract_id,owner_id,tenant_id)
join public.subjects t on t.id=l.tenant_id
join public.subjects o on o.id=l.owner_id and o.auth_user_id=s.actor and o.is_archived is not true
join public.contracts c on c.id=l.contract_id and c.stav='aktivni' and c.periodicita_najmu='mesic'
cross join clock
where extract(day from today)=1 and l.period=(today+interval '1 month')::date
and l.confirmed and l.valid and l.due<l.period
and not exists(select from hb_rent.ledger prev where prev.unit_id=l.unit_id and prev.owner_id=l.owner_id and prev.tenant_id=l.tenant_id and prev.period<l.period and prev.due is null) and l.balance>0 and l.due>=today and s.channel in ('email','whatsapp')
and s.destination=case s.channel when 'email' then btrim(t.email) else regexp_replace(t.phone,'[ +()-]','','g') end
and exists(select from public.bank_accounts a where a.subject_id=l.owner_id and a.is_archived is not true and upper(replace(a.iban,' ',''))=s.iban)
and (select count(*)=3 and bool_and(h.confirmed and h.valid) and count(*) filter(where h.balance=0 and h.last_paid>h.due)>=2
 from (select x.* from hb_rent.ledger x where x.owner_id=l.owner_id and x.unit_id=l.unit_id and x.tenant_id=l.tenant_id and x.due<today
 order by x.due desc,x.period desc,x.id limit 3) h);

create function public.rent_dispatch(op text,channels text[],ticket uuid default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare k uuid; result jsonb;
begin
 if op='claim' then
 select e.id into k from hb_rent.eligible e join hb_rent.bills b on b.id=e.id
 where e.channel=any(channels) and not exists(select from hb_rent.delivery d where d.bill=e.id)
 order by e.id limit 1 for update of b skip locked;
 if k is null then return null; end if;
 insert into hb_rent.delivery(bill) values(k) on conflict do nothing returning token into ticket;
 return to_jsonb(ticket);
 elsif op='check' then
 select to_jsonb(e) into result from hb_rent.delivery d join hb_rent.eligible e on e.id=d.bill
 where d.token=ticket and d.state='claimed' and e.channel=any(channels);
 return result;
 elsif op in ('sent','failed','skipped') then
 update hb_rent.delivery set state=op where token=ticket and state='claimed';
 end if;
 return null;
end $$;
revoke all on function public.rent_dispatch(text,text[],uuid) from public,anon,authenticated;
grant execute on function public.rent_dispatch(text,text[],uuid) to service_role;
revoke execute on all functions in schema hb_rent from public,anon,authenticated;
-- Atomic series of individually checked drafts using the same scope, prices and
-- uniqueness constraints as a single payment in migration 120.
create function public.plan_monthly_series(p_property uuid,p_unit uuid,p_groups uuid[],p_revisions uuid[],p_month date,p_total numeric,p_count int)
returns int language plpgsql security invoker set search_path='' as $$
declare i int;
begin
 if p_count is null or p_count not between 2 and 12 or p_month is null then raise exception 'Vyberte 2 až 12 měsíců.';end if;
 if exists(select from public.service_groups g left join public.generic_types t on t.id=g.periodicity_id
 where g.id=any(p_groups) and lower(coalesce(t.name,'')) not in ('měsíčně','měsíční','měsíc')) then
 raise exception 'Řada je dostupná jen pro měsíční skupiny.';end if;
 for i in 0..p_count-1 loop
 perform public.plan_service_payment(p_property,p_unit,p_groups,p_revisions,(p_month+make_interval(months=>i))::date,p_total);
 end loop;
 return p_count;
end $$;
revoke all on function public.plan_monthly_series(uuid,uuid,uuid[],uuid[],date,numeric,int) from public,anon;
grant execute on function public.plan_monthly_series(uuid,uuid,uuid[],uuid[],date,numeric,int) to authenticated;
notify pgrst,'reload schema';
commit;
