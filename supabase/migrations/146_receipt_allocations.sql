begin;
-- Allocation changes bill coverage, never the incoming payment or its document.
create table if not exists hb_rent.allocations (
 id uuid primary key default gen_random_uuid(), receipt uuid not null, source_id uuid not null,
 target_id uuid not null, amount numeric(14,2) not null check(amount>0), paid date not null,
 actor uuid not null, created timestamptz not null default now(), reversed timestamptz, reversed_by uuid,
 check(source_id<>target_id)
);
alter table hb_rent.allocations enable row level security;
revoke all on hb_rent.allocations from public,anon,authenticated;
create index if not exists alloc_src on hb_rent.allocations(source_id);
create index if not exists alloc_dst on hb_rent.allocations(target_id);
create index if not exists alloc_receipt on hb_rent.allocations(receipt);
create or replace view hb_rent.coverage as
 select r.bill,r.paid,r.amount-coalesce((select sum(a.amount) from hb_rent.allocations a where a.receipt=r.id and a.reversed is null),0) amount
 from hb_rent.receipts r
 union all select target_id,paid,amount from hb_rent.allocations where reversed is null;
revoke all on hb_rent.coverage from public,anon,authenticated;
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
 select coalesce(sum(amount),0) into early from hb_rent.coverage where bill=x.id and paid<=cutoff;
 select coalesce(sum(greatest(0,debts[j]-coalesce((select sum(amount) from hb_rent.coverage where bill=prior_ids[j] and paid<=cutoff),0))),0)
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
 v.datum_zacatek,v.datum_konec,v.sheet_number,v.paid+coalesce(m.delta,0) as paid,coalesce(m.last_date,v.last_paid) last_paid,v.history,v.balance-coalesce(m.delta,0)-coalesce((q.bonus->>'earned')::numeric,0) as balance,
 v.full_month,v.valid,v.approved_at,v.property_id,v.property_name,v.owner_name,q.bonus,
 v.paid direct_paid,coalesce(m.delta,0) allocated,coalesce(m.events,'[]'::jsonb) allocations
 from hb_rent.before_bonus v left join lateral(select hb_rent.bonus_value(t.bill) bonus from hb_rent.bonus_terms t where t.bill=v.id offset 0) q on true
 left join lateral (
 select sum(case when a.target_id=v.id then a.amount else -a.amount end) filter(where a.reversed is null) delta,
 max(a.paid) filter(where a.reversed is null and a.target_id=v.id and (v.last_paid is null or a.paid>v.last_paid)) last_date,
 jsonb_agg(jsonb_build_object('id',a.id,'receipt',a.receipt,'incoming',a.target_id=v.id,
 'amount',a.amount,'date',a.paid,'created',a.created,'reversed',a.reversed,
 'period',other.period) order by a.created desc) events
 from hb_rent.allocations a left join hb_rent.bills other on other.id=case when a.target_id=v.id then a.source_id else a.target_id end
 where a.source_id=v.id or a.target_id=v.id
 ) m on true;

create or replace function hb_rent.previous_payments(target uuid, as_of date)
returns jsonb language sql stable set search_path='' as $$
 with prior as (
  select r.due,r.valid,r.confirmed,
   r.balance + coalesce((select sum(p.amount) from hb_rent.coverage p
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


-- Remove an active assignment before changing its basis. Original audit entries survive reversal.
create or replace function hb_rent.guard_allocations() returns trigger
language plpgsql security definer set search_path='' as $$
declare k uuid;
begin
 if tg_table_name='bills' then k:=old.id;
 elsif tg_table_name='receipts' then k:=old.bill;
 else k:=old.bill;end if;
 if exists(select from hb_rent.allocations where reversed is null and (source_id=k or target_id=k))
 then raise exception 'Nejdřív zrušte započtení u předpisu.';end if;
 if tg_op='DELETE' then return old;end if;return new;
end $$;
drop trigger if exists guard_allocations on hb_rent.receipts;
create trigger guard_allocations before update of amount,paid,bill or delete on hb_rent.receipts for each row execute function hb_rent.guard_allocations();
drop trigger if exists guard_allocations on hb_rent.bills;
create trigger guard_allocations before update or delete on hb_rent.bills for each row execute function hb_rent.guard_allocations();
drop trigger if exists guard_allocations on hb_rent.bonus_terms;
create trigger guard_allocations before update or delete on hb_rent.bonus_terms for each row execute function hb_rent.guard_allocations();

create or replace function public.rent_allocate(p_source uuid,p_target uuid,p_receipt uuid,p_amount numeric,p_undo uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare src hb_rent.review; dst hb_rent.review; a hb_rent.allocations; r hb_rent.receipts;
 who uuid:=auth.uid(); today date:=(now() at time zone 'Europe/Prague')::date; available numeric;
begin
 if who is null then raise exception 'Přihlaste se.';end if;
 if p_undo is not null then
 select * into a from hb_rent.allocations where id=p_undo and reversed is null;
 p_source:=a.source_id;p_target:=a.target_id;
 end if;
 perform 1 from hb_rent.bills where id in (p_source,p_target)
 and (hb_rent.owns(owner_id) or hb_rent.settler(contract_id,who)) order by id for update;
 if (select count(*) from hb_rent.bills where id in (p_source,p_target)
 and (hb_rent.owns(owner_id) or hb_rent.settler(contract_id,who)))<>2 then raise exception 'Předpisy nejsou dostupné.';end if;
 select * into strict src from hb_rent.review where id=p_source;
 select * into strict dst from hb_rent.review where id=p_target;
 if (src.owner_id,src.tenant_id,src.unit_id) is distinct from (dst.owner_id,dst.tenant_id,dst.unit_id)
 or exists(select from hb_rent.closed_el where sheet in(src.sheet_id,dst.sheet_id))
 or exists(select from hb_rent.annual_decisions where owner_id=src.owner_id and unit_id=src.unit_id and tenant_id=src.tenant_id and yr in (extract(year from src.period),extract(year from dst.period)))
 then raise exception 'Odlišná vazba nebo uzavřené období.';end if;
 if p_undo is not null then
 update hb_rent.allocations set reversed=clock_timestamp(),reversed_by=who where id=p_undo and reversed is null;
 if not found then raise exception 'Započtení už bylo zrušeno.';end if;
 return p_undo;
 end if;
 if src.archived or dst.archived or not (src.confirmed and dst.confirmed and src.valid and dst.valid) is true
 or dst.period>=src.period or dst.due is null or dst.due>today or p_amount is null or p_amount<=0 or p_amount<>round(p_amount,2)
 or p_amount>least(-src.balance,dst.balance) then raise exception 'Ověřte částku, splatnost a zůstatky.';end if;
 select * into r from hb_rent.receipts where bill=p_source and id=p_receipt and paid<=today for update;
 if not found then raise exception 'Chybí původní úhrada.';end if;
 -- Only the part in excess at the time of this receipt can be assigned.
 select sum(amount) into available from hb_rent.receipts where bill=p_source and (paid,created_at,id)<=(r.paid,r.created_at,r.id);
 available:=least(r.amount,greatest(0,available-src.rent-src.services+coalesce((src.bonus->>'earned')::numeric,0)))
 -coalesce((select sum(amount) from hb_rent.allocations where receipt=r.id and reversed is null),0);
 if p_amount>available then raise exception 'Tato úhrada nemá dostatek volných prostředků.';end if;
 insert into hb_rent.allocations(receipt,source_id,target_id,amount,paid,actor)
 values(r.id,p_source,p_target,p_amount,r.paid,who) returning * into a;
 if exists(select from hb_rent.review where id=p_source and balance>0) then raise exception 'Započtení by vytvořilo nový dluh.';end if;
 return a.id;
end $$;
revoke all on function public.rent_allocate(uuid,uuid,uuid,numeric,uuid) from public,anon;
grant execute on function public.rent_allocate(uuid,uuid,uuid,numeric,uuid) to authenticated;
commit;
select to_regprocedure('public.rent_allocate(uuid,uuid,uuid,numeric,uuid)') is not null zapocteni,
 count(*) filter(where reversed is null) aktivni from hb_rent.allocations;
