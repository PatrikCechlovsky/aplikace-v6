begin;
-- Approval records the service difference only. Existing rent balances stay on the original bills.
create table if not exists hb_rent.annual_decisions (
 owner_id uuid,tenant_id uuid,unit_id uuid,yr int, bill uuid not null references hb_rent.bills,
 basis jsonb not null, adjustment numeric(15,2) not null, approved timestamptz not null default now(),actor uuid not null,
 due date, created timestamptz, created_by uuid, paid date, paid_by uuid, recorded timestamptz, method text check(method in ('cash','bank','other')),
 primary key(owner_id,tenant_id,unit_id,yr)
);
alter table hb_rent.annual_decisions enable row level security;
revoke all on hb_rent.annual_decisions from public,anon,authenticated;
create or replace function public.annual_status() returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('owner',g.owner_id,'unit',g.unit_id,'tenant',g.tenant_id,'year',g.yr,
 'started',i.yr is not null,'approved',d.approved,'difference',d.adjustment,'due',d.due,'paid',d.paid,'method',d.method,
 'bill',d.bill,'created',d.created)),'[]'::jsonb) from (
 select distinct b.owner_id,b.tenant_id,b.unit_id,extract(year from b.period)::int yr
 from hb_rent.before_bonus b where b.archived is not true and
 (hb_rent.owns(b.owner_id) or hb_rent.settler(b.contract_id,auth.uid()))) g
 left join hb_rent.annual_inputs i using(owner_id,tenant_id,unit_id,yr)
 left join hb_rent.annual_decisions d using(owner_id,tenant_id,unit_id,yr)
$$;
revoke all on function public.annual_status() from public,anon;
grant execute on function public.annual_status() to authenticated;

create or replace function hb_rent.keep_approved_costs() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(hashtext(new.unit_id::text||new.yr::text));
 if exists(select from hb_rent.annual_decisions d where (d.owner_id,d.tenant_id,d.unit_id,d.yr)=(new.owner_id,new.tenant_id,new.unit_id,new.yr)) then
 raise exception 'Schválené vyúčtování nelze přepsat.';end if;
 return new;
end $$;
drop trigger if exists keep_approved_costs on hb_rent.annual_inputs;
create trigger keep_approved_costs before insert or update on hb_rent.annual_inputs
 for each row execute function hb_rent.keep_approved_costs();

create or replace function public.annual_action(who uuid,target uuid,op text,p jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare b hb_rent.review; y int; gaps jsonb; src jsonb; basis jsonb; d hb_rent.annual_decisions; today date:=(now() at time zone 'Europe/Prague')::date;
begin
 select * into strict b from hb_rent.review where id=target;
 y:=extract(year from b.period);
 src:=public.statement_command(who,target,'read','{}')->'src';
 perform pg_advisory_xact_lock(hashtext(b.unit_id::text||y::text));
 if src is null or src is distinct from p->'expected' then raise exception 'Změněné podklady'; end if;
 select * into d from hb_rent.annual_decisions where owner_id=b.owner_id and tenant_id=b.tenant_id and unit_id=b.unit_id and yr=y for update;
 basis:=jsonb_build_object('items',src->'items','rows',(select jsonb_agg(v-'paid'-'balance'-'last'-'bonus') from jsonb_array_elements(src->'rows') v));
 select coalesce(jsonb_agg(distinct m::date order by m::date),'[]') into gaps
 from public.contracts c join public.contract_evidence_sheets e on e.contract_id=c.id
 cross join generate_series(make_date(y,1,1)::timestamp,make_date(y,12,1)::timestamp,interval '1 month') m
 where c.unit_id=b.unit_id and c.tenant_id=b.tenant_id and c.landlord_id=b.owner_id and c.is_archived is not true
 and e.status in ('active','archived') and e.is_archived is not true and e.valid_from is not null
 and greatest(c.datum_zacatek,e.valid_from)<m+interval '1 month'
 and least(c.datum_konec,e.valid_to,'infinity'::date)>=m
 and not exists(select from hb_rent.review r where r.contract_id=c.id and r.period=m::date);
 if op='annualCheck' then return jsonb_build_object('gaps',gaps,'approved',d.approved,'changed',d.approved is not null and d.basis<>basis);end if;
 if gaps<>'[]'::jsonb then raise exception 'Chybějící předpis'; end if;
 if exists(select from hb_rent.bills z join hb_rent.closed_el c on c.sheet=z.sheet_id where z.unit_id=b.unit_id and z.tenant_id=b.tenant_id and z.owner_id=b.owner_id and extract(year from z.period)=y)
 then raise exception 'Vypořádaný list'; end if;
 if op='annualApprove' and d.approved is null then
  if not exists(select from hb_rent.annual_inputs where owner_id=b.owner_id and tenant_id=b.tenant_id and unit_id=b.unit_id and yr=y)
  or exists(select from jsonb_array_elements(src->'rows') v where (v->>'valid')::boolean is not true)
  then raise exception 'Neúplné podklady'; end if;
  insert into hb_rent.annual_decisions(owner_id,tenant_id,unit_id,yr,bill,basis,adjustment,actor)
  values(b.owner_id,b.tenant_id,b.unit_id,y,target,basis,(p->>'difference')::numeric,who);
 elsif d.approved is null or d.basis<>basis or d.adjustment=0 then raise exception 'Ověřte základ vyúčtování';
 elsif op='annualCreate' and d.created is null and nullif(p->>'date','') is not null then
  update hb_rent.annual_decisions set due=(p->>'date')::date,created=now(),created_by=who where bill=d.bill;
 elsif op='annualPay' and d.created is not null and d.paid is null and (p->>'date')::date<=today and p->>'method' in ('bank','cash','other') then
  update hb_rent.annual_decisions set paid=(p->>'date')::date,method=p->>'method',paid_by=who,recorded=now() where bill=d.bill;
 else raise exception 'Neplatný postup';end if;
 return 'true';
end $$;
revoke all on function public.annual_action(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.annual_action(uuid,uuid,text,jsonb) to service_role;
commit;
