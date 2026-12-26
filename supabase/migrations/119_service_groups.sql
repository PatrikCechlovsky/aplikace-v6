-- Reusable expense templates. Keep 118 as the ledger of dated snapshots.
begin;
create table public.service_groups (
  id uuid primary key default gen_random_uuid(),
  property_id uuid references public.properties on delete cascade,
  unit_id uuid references public.units on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 120),
  payee text not null check (length(btrim(payee)) between 1 and 160),
  due_day int not null check (due_day between 1 and 31),
  revision uuid not null default gen_random_uuid(),
  check (num_nonnulls(property_id, unit_id) = 1)
);
create unique index service_group_property on public.service_groups(property_id, lower(name));
create unique index service_group_unit on public.service_groups(unit_id, lower(name));

create table public.service_group_members (
  group_id uuid not null references public.service_groups on delete cascade,
  property_service_id uuid unique references public.property_services on delete cascade,
  unit_service_id uuid unique references public.unit_services on delete cascade,
  check (num_nonnulls(property_service_id, unit_service_id) = 1)
);
create index service_group_members_parent on public.service_group_members(group_id);

alter table public.service_groups enable row level security;
alter table public.service_group_members enable row level security;
revoke all on public.service_groups, public.service_group_members from public, anon, authenticated;
grant select,insert,delete on public.service_groups, public.service_group_members to authenticated;
grant update(name,payee,due_day,revision) on public.service_groups to authenticated;

-- Unit ownership can differ from property ownership (070).
create function public.service_group_owner(p_property uuid, p_unit uuid)
returns uuid language sql stable security invoker set search_path = '' as $$
  select s.id from public.subjects s
  where s.auth_user_id = auth.uid()
    and coalesce(auth.jwt()->>'is_anonymous','false') = 'false'
    and num_nonnulls(p_property,p_unit) = 1
    and (exists(select from public.properties p where p.id=p_property and p.landlord_id=s.id and p.is_archived is not true)
      or exists(select from public.units u where u.id=p_unit and u.landlord_id=s.id and u.is_archived is not true))
$$;
create policy group_owner on public.service_groups for all to authenticated
using (public.service_group_owner(property_id,unit_id) is not null);
create policy member_owner on public.service_group_members for all to authenticated
using (exists(select from public.service_groups g where g.id=group_id))
with check (exists(
  select from public.service_groups g where g.id=group_id and (
    exists(select from public.property_services s where s.id=property_service_id and s.property_id=g.property_id and s.is_archived is not true)
    or exists(select from public.unit_services s where s.id=unit_service_id and s.unit_id=g.unit_id and s.is_archived is not true)
  )
));

create function public.save_service_group(p_property uuid,p_unit uuid,p_id uuid,p_revision uuid,
  p_name text,p_payee text,p_day int,p_services uuid[])
returns uuid language plpgsql security invoker set search_path = '' as $$
declare target uuid;
begin
  if coalesce(cardinality(p_services),0)=0 then raise exception 'Vyberte služby.'; end if;
  if p_id is null then
    insert into public.service_groups(property_id,unit_id,name,payee,due_day)
    values(p_property,p_unit,btrim(p_name),btrim(p_payee),p_day) returning id into target;
  else
    update public.service_groups set name=btrim(p_name),payee=btrim(p_payee),due_day=p_day,revision=gen_random_uuid()
    where id=p_id and revision=p_revision and property_id is not distinct from p_property
      and unit_id is not distinct from p_unit returning id into target;
    if not found then raise exception 'Obnovte seznam skupin.'; end if;
    delete from public.service_group_members where group_id=target;
  end if;
  insert into public.service_group_members(group_id,property_service_id,unit_service_id)
    select target,case when p_property is not null then sid end,case when p_unit is not null then sid end
    from unnest(p_services) sid order by sid;
  return target;
end $$;

-- Separate uniqueness for generated snapshots. Legacy/manual items remain unchanged.
alter table public.landlord_cost_groups add column payee_name text,
  add column service_frequency text,
  add column merged_into uuid references public.landlord_cost_groups(id);
alter table public.landlord_cost_group_items add column service_month date;
create unique index service_month_property on public.landlord_cost_group_items(property_service_id,service_month)
  where service_month is not null and not is_archived;
create unique index service_month_unit on public.landlord_cost_group_items(unit_service_id,service_month)
  where service_month is not null and not is_archived;

create function public.plan_service_payment(p_property uuid,p_unit uuid,p_groups uuid[],p_revisions uuid[],p_month date,p_total numeric)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  owner_id uuid := public.service_group_owner(p_property,p_unit);
  target uuid;
  title text;
  recipient text;
  day_no int;
  last_day date := (p_month + interval '1 month - 1 day')::date;
  expected int;
  actual int;
  periods int;
  frequency text;
  total numeric;
begin
  if owner_id is null or p_month is null or extract(day from p_month)<>1 then
    raise exception 'Neplatný objekt nebo období.';
  end if;
  -- Serialize against template edits and reject a stale preview even if the total is unchanged.
  perform 1 from public.service_groups where id=any(p_groups) order by id for update;
  if cardinality(p_groups) is distinct from cardinality(p_revisions) or exists (
    select from unnest(p_groups,p_revisions) as requested(gid,rev)
    where not exists(select from public.service_groups g where g.id=gid and g.revision=rev)
  ) then raise exception 'Obnovte seznam skupin.'; end if;
  select string_agg(name,' + ' order by name),min(payee),min(due_day)
    into title,recipient,day_no from public.service_groups
    where id=any(p_groups) and property_id is not distinct from p_property and unit_id is not distinct from p_unit
    having count(*)=cardinality(p_groups) and count(distinct payee)=1 and count(distinct due_day)=1;
  if title is null then raise exception 'Zkontrolujte skupiny, příjemce a splatnost.'; end if;
  if exists(select from public.service_groups g where id=any(p_groups)
    and not exists(select from public.service_group_members m where m.group_id=g.id))
  then raise exception 'Prázdná skupina.'; end if;
  select count(*) into expected from public.service_group_members where group_id=any(p_groups);

  insert into public.landlord_cost_groups(landlord_id,property_id,unit_id,name,period_year,period_month,due_date,payee_name,periodicity)
    values(owner_id,p_property,p_unit,title,extract(year from p_month),extract(month from p_month),
      least(last_day,p_month+(day_no-1)),recipient,'one_time') returning id into target;

  with sources as (
    select s.id,s.name,s.service_id,s.amount,s.periodicity_id,s.is_rebillable,s.split_to_units,s.split_basis,s.valid_from,s.valid_to
    from public.property_services s join public.service_group_members m on m.property_service_id=s.id
    where m.group_id=any(p_groups) and s.property_id=p_property and s.is_archived is not true
    union all
    select s.id,s.name,s.service_id,s.amount,s.periodicity_id,s.is_rebillable,false,null,s.valid_from,s.valid_to
    from public.unit_services s join public.service_group_members m on m.unit_service_id=s.id
    where m.group_id=any(p_groups) and s.unit_id=p_unit and s.is_archived is not true
  ), lines as (
    select s.*,coalesce(nullif(btrim(s.name),''),c.name) label,coalesce(s.amount,c.base_price) price
    from sources s left join public.service_catalog c on c.id=s.service_id
    where (s.valid_from is null or s.valid_from<=last_day) and (s.valid_to is null or s.valid_to>=p_month)
  ), saved as (
    insert into public.landlord_cost_group_items(group_id,source_type,property_service_id,unit_service_id,
      label,amount,is_rebillable,split_to_units,split_basis,period_from,period_to,service_month)
    select target,case when p_unit is null then 'property_service' else 'unit_service' end,
      case when p_unit is null then id end,case when p_unit is not null then id end,
      label,price,coalesce(is_rebillable,false),coalesce(split_to_units,false),
      case when split_to_units then case lower(btrim(split_basis))
        when 'm2' then 'area_m2' when 'm²' then 'area_m2' when 'area_m2' then 'area_m2'
        when 'osoby' then 'persons' when 'persons' then 'persons'
        when 'jednotky' then 'units' when 'units' then 'units'
        else 'manual' end end,
      greatest(p_month,valid_from),least(last_day,valid_to),p_month
    from lines where price is not null and label is not null order by id returning amount
  )
  select count(*),sum(amount),(select count(distinct coalesce(periodicity_id::text,'-')) from lines),
    (select min(coalesce(periodicity_id::text,'-')) from lines)
    into actual,total,periods,frequency from saved;
  if actual<>expected or periods<>1 or total<=0 or total is distinct from p_total then
    raise exception 'Zkontrolujte platnost, periodicitu a částky služeb.';
  end if;
  update public.landlord_cost_groups set planned_total=total,service_frequency=frequency where id=target;
  if not found then raise exception 'Návrh nelze uložit.'; end if;
  return target;
end $$;
-- Only unpaid, generated drafts can be combined. Preserve the original records for review.
create function public.merge_service_drafts(p_ids uuid[],p_total numeric)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  target uuid;
  cnt int;
  variants int;
  total numeric;
  original public.landlord_cost_groups%rowtype;
begin
  perform 1 from public.landlord_cost_groups where id=any(p_ids) order by id for update;
  perform 1 from public.landlord_cost_group_items where group_id=any(p_ids) order by id for update;
  select count(*),sum(g.planned_total),count(distinct (g.property_id,g.unit_id,g.landlord_id,
    g.payee_name,g.currency,g.period_year,g.period_month,g.due_date,g.service_frequency))
  into cnt,total,variants
  from public.landlord_cost_groups g
  where g.id=any(p_ids) and g.status='draft' and g.paid_total=0 and not g.is_archived
    and g.merged_into is null and g.payee_name is not null and g.service_frequency is not null
    and g.landlord_id=public.service_group_owner(g.property_id,g.unit_id)
    and g.planned_total>0 and g.due_date is not null and g.currency='CZK'
    and not exists(select from public.landlord_cost_payments p where p.group_id=g.id)
    and (select sum(i.amount) from public.landlord_cost_group_items i
      where i.group_id=g.id and not i.is_archived)=g.planned_total
    and not exists(select from public.landlord_cost_group_items i where i.group_id=g.id
      and (i.is_archived or i.service_month is distinct from make_date(g.period_year,g.period_month,1)
        or i.service_month is null or i.source_type='manual'));
  if cnt<2 or cnt<>cardinality(p_ids) or variants<>1 or total is distinct from p_total then
    raise exception 'Nelze sloučit nekompatibilní nebo uhrazené návrhy.';
  end if;
  select * into original from public.landlord_cost_groups where id=p_ids[1];
  insert into public.landlord_cost_groups(landlord_id,property_id,unit_id,name,period_year,period_month,due_date,
      payee_name,periodicity,service_frequency,planned_total)
    select original.landlord_id,original.property_id,original.unit_id,string_agg(name,' + ' order by name),
      original.period_year,original.period_month,original.due_date,original.payee_name,'one_time',original.service_frequency,total
    from public.landlord_cost_groups where id=any(p_ids) returning id into target;
  update public.landlord_cost_group_items set is_archived=true where group_id=any(p_ids);
  insert into public.landlord_cost_group_items(group_id,source_type,property_service_id,unit_service_id,
    label,amount,is_rebillable,split_to_units,split_basis,period_from,period_to,service_month,note,sort_order)
    select target,source_type,property_service_id,unit_service_id,label,amount,is_rebillable,
      split_to_units,split_basis,period_from,period_to,service_month,note,sort_order
    from public.landlord_cost_group_items where group_id=any(p_ids);
  update public.landlord_cost_groups set is_archived=true,status='zruseno',merged_into=target where id=any(p_ids);
  get diagnostics cnt = row_count;
  if cnt<>cardinality(p_ids) then raise exception 'Obnovte přehled.'; end if;
  return target;
end $$;
revoke execute on function public.merge_service_drafts(uuid[],numeric) from public,anon;
grant execute on function public.merge_service_drafts(uuid[],numeric) to authenticated;
revoke execute on function public.service_group_owner(uuid,uuid),public.save_service_group(uuid,uuid,uuid,uuid,text,text,int,uuid[]),
  public.plan_service_payment(uuid,uuid,uuid[],uuid[],date,numeric) from public,anon;
grant execute on function public.service_group_owner(uuid,uuid),public.save_service_group(uuid,uuid,uuid,uuid,text,text,int,uuid[]),
  public.plan_service_payment(uuid,uuid,uuid[],uuid[],date,numeric) to authenticated;
commit;
