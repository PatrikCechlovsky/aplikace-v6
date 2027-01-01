begin;
-- Older bills must be due. A later confirmed bill can be prepaid.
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
 if src.tenant_id is null or src.unit_id is null or src.archived or dst.archived or not (src.confirmed and dst.confirmed and src.valid and dst.valid) is true
 or dst.period=src.period or dst.due is null or (dst.period<src.period and dst.due>today) or p_amount is null or p_amount<=0 or p_amount<>round(p_amount,2)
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
create or replace function hb_rent.previous_payments(target uuid, as_of date)
returns jsonb language sql stable set search_path='' as $$
 with prior as (
  select r.due,r.valid,r.confirmed,r.period<b.period as earlier,
   r.archived is not true and not exists(select from hb_rent.closed_el ce where ce.sheet=r.sheet_id)
   and not exists(select from hb_rent.annual_decisions d where d.owner_id=r.owner_id and d.unit_id=r.unit_id
     and d.tenant_id=r.tenant_id and d.yr=extract(year from r.period)) as transferable,
   r.balance + coalesce((select sum(p.amount) from hb_rent.coverage p
      where p.bill=r.id and p.paid>as_of),0) as rest
  from hb_rent.bills b join hb_rent.review r
   on r.owner_id=b.owner_id and r.unit_id=b.unit_id and r.tenant_id=b.tenant_id
   and r.id<>b.id and (r.period<b.period or r.balance<0)
  where b.id=target
 )
 select jsonb_build_object(
   'applied',coalesce((select sum(a.amount) from hb_rent.allocations a
     where a.target_id=target and a.reversed is null and a.paid<=as_of),0),
   'overdue',coalesce(sum(rest) filter(where earlier and confirmed and valid and due<as_of and rest>0),0),
   'credit',coalesce(-sum(rest) filter(where transferable and confirmed and valid and rest<0),0),
   'incomplete',count(*) filter(where earlier and (due is null or (due<as_of and (valid is not true or confirmed is not true or rest is null))))>0,
   'count',count(*) filter(where earlier and confirmed and valid))
 from prior
$$;
revoke all on function hb_rent.previous_payments(uuid,date) from public,anon,authenticated;


-- Preserve the installed write function, including any local guards.
do $migration$
declare
 definition text:=pg_get_functiondef('public.rent_write(uuid,text,jsonb)'::regprocedure);
 old_condition text:=$old$if amt>b.balance and b.balance>0 and p->>'allowCredit'='true' then$old$;
 new_condition text:=$new$if amt>b.balance and p->>'allowCredit'='true' and
   (b.balance>0 or (p->>'extraPayment'='true' and exists(
     select from hb_rent.review v where v.id=p_id and v.balance<=0 and v.confirmed and v.valid
       and v.archived is not true and not exists(select from hb_rent.closed_el c where c.sheet=v.sheet_id)
       and not exists(select from hb_rent.annual_decisions d where d.owner_id=v.owner_id
         and d.unit_id=v.unit_id and d.tenant_id=v.tenant_id and d.yr=extract(year from v.period))
   ))) then$new$;
begin
 if position(new_condition in definition)>0 then return;end if;
 if position(old_condition in definition)=0 then raise exception 'Ověřte instalovanou verzi rent_write před změnou.';end if;
 execute replace(definition,old_condition,new_condition);
end $migration$;
commit;
select position('extraPayment' in pg_get_functiondef('public.rent_write(uuid,text,jsonb)'::regprocedure))>0 as dalsi_uhrada,
position('dst.period=src.period' in pg_get_functiondef('public.rent_allocate(uuid,uuid,uuid,numeric,uuid)'::regprocedure))>0 as obema_smery,
position('''applied''' in pg_get_functiondef('hb_rent.previous_payments(uuid,date)'::regprocedure))>0 as zapocteno_na_predpis;
