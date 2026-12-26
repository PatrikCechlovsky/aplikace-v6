-- Apply after 119. Existing service dates and payment snapshots are never rewritten.
begin;
alter table public.service_groups
  add column valid_from date, add column valid_to date,
  add column periodicity_id uuid references public.generic_types(id),
  add column billing_periodicity_id uuid references public.generic_types(id),
  add column previous_id uuid unique references public.service_groups(id),
  add column archived boolean not null default false,
  add column needs_review boolean not null default true,
  add column note text, add column payment_method text,
  add column account text, add column vs text check (vs ~ '^[0-9]{1,10}$'),
  add column ss text check (ss ~ '^[0-9]{1,10}$'),
  add column ks text check (ks ~ '^[0-9]{1,4}$'),
  add check (valid_to is null or valid_from is null or valid_to >= valid_from);
with lines as (
  select m.group_id,s.valid_from,s.valid_to,s.periodicity_id,s.billing_periodicity_id,s.is_archived
    from public.service_group_members m join public.property_services s on s.id=m.property_service_id
  union all
  select m.group_id,s.valid_from,s.valid_to,s.periodicity_id,s.billing_periodicity_id,s.is_archived
    from public.service_group_members m join public.unit_services s on s.id=m.unit_service_id
), matching as (
  select group_id,min(valid_from) f,min(valid_to) t,min(periodicity_id::text)::uuid freq,
    min(billing_periodicity_id::text)::uuid billing from lines group by group_id
  having count(distinct (valid_from,valid_to,periodicity_id,billing_periodicity_id))=1
    and not bool_or(is_archived is true) and coalesce(min(valid_to)>=min(valid_from),true)
)
update public.service_groups g set valid_from=f,valid_to=t,periodicity_id=freq,
  billing_periodicity_id=billing,needs_review=false from matching where group_id=g.id;

drop index public.service_group_property;
drop index public.service_group_unit;
create unique index service_group_version on public.service_groups
  ((property_id is null),coalesce(property_id,unit_id),lower(btrim(name)),coalesce(valid_from,'-infinity'::date));
grant update(valid_from,valid_to,periodicity_id,billing_periodicity_id,archived,needs_review,note,
  payment_method,account,vs,ss,ks) on public.service_groups to authenticated;

-- One transaction covers the version, its service instances and all memberships.
create function public.write_service_group(p_group jsonb,p_items jsonb,p_action text)
returns uuid language plpgsql security invoker set search_path='' as $$
declare
  g public.service_groups := jsonb_populate_record(null::public.service_groups,p_group);
  old_group public.service_groups%rowtype;
  target uuid;
  sid uuid;
  source_id uuid;
  affected int;
  changed int;
  line jsonb;
  ids uuid[] := '{}';
  amount_value numeric;
  prop boolean := g.property_id is not null;
  is_copy boolean := p_action='copy';
begin
  if public.service_group_owner(g.property_id,g.unit_id) is null or
     p_action is null or p_action not in ('create','update','copy','archive','restore','dissolve') then
    raise exception 'Neplatný objekt nebo operace.';
  end if;
  if p_action<>'create' then
    select * into old_group from public.service_groups where id=g.id and revision=g.revision
      and property_id is not distinct from g.property_id and unit_id is not distinct from g.unit_id for update;
    if not found then raise exception 'Skupina se změnila. Obnovte seznam.'; end if;
    if p_action='dissolve' then
      if old_group.previous_id is not null or exists(select from public.service_groups where previous_id=g.id) then
        raise exception 'Navazující verze lze pouze archivovat.';
      end if;
      delete from public.service_groups where id=g.id;
      return g.id;
    end if;
    if old_group.archived and p_action<>'restore' then raise exception 'Nejprve obnovte skupinu.'; end if;
    if p_action in ('archive','restore') then
      update public.service_groups set archived=(p_action='archive'),revision=gen_random_uuid() where id=g.id;
      if not found then raise exception 'Skupinu nelze změnit.'; end if;
      select count(*) into affected from public.service_group_members where group_id=g.id;
      update public.property_services set is_archived=(p_action='archive')
        where property_id=g.property_id and id in (select property_service_id from public.service_group_members where group_id=g.id);
      get diagnostics changed = row_count;
      affected:=affected-changed;
      update public.unit_services set is_archived=(p_action='archive')
        where unit_id=g.unit_id and id in (select unit_service_id from public.service_group_members where group_id=g.id);
      get diagnostics changed = row_count;
      if changed<>affected then raise exception 'Nelze změnit všechny položky.'; end if;
      return g.id;
    end if;
    if is_copy then
      if old_group.needs_review or old_group.valid_to is null or g.valid_from is distinct from old_group.valid_to+1 then
        raise exception 'Kopie musí začínat následující den po konci původní skupiny.';
      end if;
    elsif (old_group.previous_id is not null and g.valid_from is distinct from old_group.valid_from)
       or exists(select from public.service_groups where previous_id=g.id) then
      raise exception 'Předchozí verzi ani začátek pokračování nelze změnit.';
    end if;
  end if;
  if coalesce(jsonb_array_length(p_items),0)=0 then raise exception 'Vyberte položky.'; end if;
  if p_action='update' then
    target:=g.id;
    update public.service_groups set name=btrim(g.name),payee=btrim(g.payee),due_day=g.due_day,
      valid_from=g.valid_from,valid_to=g.valid_to,periodicity_id=g.periodicity_id,
      billing_periodicity_id=g.billing_periodicity_id,note=g.note,payment_method=g.payment_method,
      account=g.account,vs=g.vs,ss=g.ss,ks=g.ks,revision=gen_random_uuid(),needs_review=false where id=target;
    delete from public.service_group_members where group_id=target;
  else
    insert into public.service_groups(property_id,unit_id,name,payee,due_day,previous_id,valid_from,valid_to,
      periodicity_id,billing_periodicity_id,note,payment_method,account,vs,ss,ks,needs_review)
    values(g.property_id,g.unit_id,btrim(g.name),btrim(g.payee),g.due_day,case when is_copy then g.id end,
      g.valid_from,g.valid_to,g.periodicity_id,g.billing_periodicity_id,g.note,g.payment_method,g.account,g.vs,g.ss,g.ks,false)
    returning id into target;
  end if;
  for line in select value from jsonb_array_elements(p_items) loop
    source_id:=(line->>'id')::uuid;
    amount_value:=(line->>'amount')::numeric;
    if amount_value is null or amount_value<0 or amount_value<>round(amount_value,2) then
      raise exception 'Neplatná částka služby.';
    end if;
    if source_id is not null and source_id=any(ids) then raise exception 'Duplicitní služba.'; end if;
    if source_id is not null then ids:=array_append(ids,source_id); end if;
    if is_copy and source_id is not null and not exists(select from public.service_group_members
      where group_id=g.id and coalesce(property_service_id,unit_service_id)=source_id) then
      raise exception 'Položka nepatří do původní skupiny.';
    end if;
    if source_id is not null and not is_copy and exists(select from public.service_group_members
        where coalesce(property_service_id,unit_service_id)=source_id) then raise exception 'Služba je již zařazena.'; end if;
    if prop then
      if source_id is null then
        insert into public.property_services(property_id,service_id,name,payer_side)
        values(g.property_id,(line->>'service_id')::uuid,nullif(btrim(line->>'name'),''),'landlord') returning id into sid;
      elsif is_copy then
        insert into public.property_services(property_id,service_id,name,category_id,billing_type_id,unit_id,vat_rate_id,payer_side,note)
        select property_id,service_id,name,category_id,billing_type_id,unit_id,vat_rate_id,payer_side,note
          from public.property_services where id=source_id and property_id=g.property_id and is_archived is not true returning id into sid;
      else sid:=source_id;
      end if;
      update public.property_services set amount=amount_value,valid_from=g.valid_from,valid_to=g.valid_to,
        periodicity_id=g.periodicity_id,billing_periodicity_id=g.billing_periodicity_id,
        is_rebillable=coalesce((line->>'is_rebillable')::boolean,false),
        split_to_units=coalesce((line->>'split_to_units')::boolean,false),
        split_basis=nullif(line->>'split_basis','')
        where id=sid and property_id=g.property_id and is_archived is not true;
    else
      if source_id is null then
        insert into public.unit_services(unit_id,service_id,name,payer_side)
        values(g.unit_id,(line->>'service_id')::uuid,nullif(btrim(line->>'name'),''),'landlord') returning id into sid;
      elsif is_copy then
        insert into public.unit_services(unit_id,service_id,name,category_id,billing_type_id,service_unit_id,vat_rate_id,payer_side,note)
        select unit_id,service_id,name,category_id,billing_type_id,service_unit_id,vat_rate_id,payer_side,note
          from public.unit_services where id=source_id and unit_id=g.unit_id and is_archived is not true returning id into sid;
      else sid:=source_id;
      end if;
      update public.unit_services set amount=amount_value,valid_from=g.valid_from,valid_to=g.valid_to,
        periodicity_id=g.periodicity_id,billing_periodicity_id=g.billing_periodicity_id,
        is_rebillable=coalesce((line->>'is_rebillable')::boolean,false),
        split_to_units=false,
        split_basis=nullif(line->>'split_basis','')
        where id=sid and unit_id=g.unit_id and is_archived is not true;
    end if;
    if not found then raise exception 'Služba chybí nebo je nepřístupná.'; end if;
    insert into public.service_group_members(group_id,property_service_id,unit_service_id)
      values(target,case when prop then sid end,case when not prop then sid end);
  end loop;
  return target;
end $$;
revoke execute on function public.write_service_group(jsonb,jsonb,text) from public,anon;
grant execute on function public.write_service_group(jsonb,jsonb,text) to authenticated;

-- Updates from the standalone service editor must not change grouped terms.
-- The group writer temporarily unlinks the items within the same transaction.
create function public.guard_service_terms() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if new.is_archived is distinct from old.is_archived and exists(
    select from public.service_group_members m join public.service_groups g on g.id=m.group_id
      where ((tg_table_name='property_services' and m.property_service_id=old.id)
        or (tg_table_name='unit_services' and m.unit_service_id=old.id))
      and g.archived is distinct from coalesce(new.is_archived,false))
  then raise exception 'Archivujte celou skupinu.'; end if;
  if (new.valid_from,new.valid_to,new.periodicity_id,new.billing_periodicity_id,new.amount,
      new.is_rebillable,new.split_to_units,new.split_basis,new.name,new.service_id)
    is distinct from
     (old.valid_from,old.valid_to,old.periodicity_id,old.billing_periodicity_id,old.amount,
      old.is_rebillable,old.split_to_units,old.split_basis,old.name,old.service_id)
    and exists(select from public.service_group_members where
      (tg_table_name='property_services' and property_service_id=old.id)
      or (tg_table_name='unit_services' and unit_service_id=old.id))
  then raise exception 'Položky upravujte v detailu skupiny.'; end if;
  return new;
end $$;
revoke execute on function public.guard_service_terms() from public,anon;
create trigger property_group_terms before update on public.property_services
  for each row execute function public.guard_service_terms();
create trigger unit_group_terms before update on public.unit_services
  for each row execute function public.guard_service_terms();

-- Freeze bank details on the draft. Preserve the plan/merge entry points and grants from 119.
alter table public.landlord_cost_groups add column payment_terms jsonb;
create or replace function public.plan_service_payment(p_property uuid,p_unit uuid,p_groups uuid[],p_revisions uuid[],p_month date,p_total numeric)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  owner_id uuid := public.service_group_owner(p_property,p_unit);
  target uuid;
  title text;
  recipient text;
  terms jsonb;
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
  if exists(select from public.service_groups where id=any(p_groups) and (archived or needs_review))
    or (select count(distinct (account,vs,ss,ks,payment_method)) from public.service_groups where id=any(p_groups))<>1
  then raise exception 'Ověřte stav skupin a shodu platebních údajů.'; end if;
  select jsonb_strip_nulls(jsonb_build_object('account',account,'vs',vs,'ss',ss,'ks',ks,'method',payment_method))
    into terms from public.service_groups where id=any(p_groups) limit 1;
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
  update public.landlord_cost_groups set payment_terms=terms,planned_total=total,service_frequency=frequency where id=target;
  if not found then raise exception 'Návrh nelze uložit.'; end if;
  return target;
end $$;
-- Only unpaid, generated drafts can be combined. Preserve the original records for review.
create or replace function public.merge_service_drafts(p_ids uuid[],p_total numeric)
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
    g.payee_name,g.currency,g.period_year,g.period_month,g.due_date,g.service_frequency,g.payment_terms))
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
      payee_name,periodicity,service_frequency,planned_total,payment_terms)
    select original.landlord_id,original.property_id,original.unit_id,string_agg(name,' + ' order by name),
      original.period_year,original.period_month,original.due_date,original.payee_name,'one_time',original.service_frequency,total,original.payment_terms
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
notify pgrst,'reload schema';
commit;
