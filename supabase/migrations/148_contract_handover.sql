begin;
-- Planning never changes either balance. Only an actual receipt can settle the other bill.
create table if not exists hb_rent.handovers (
 id uuid primary key default gen_random_uuid(),
 source_id uuid not null references hb_rent.bills, target_id uuid not null references hb_rent.bills,
 source_contract uuid not null, target_contract uuid not null, source_tenant uuid not null, target_tenant uuid not null,
 amount numeric(14,2) not null check(amount>0), actor uuid not null, created timestamptz not null default now(),
 allocation uuid unique references hb_rent.allocations, proof text, cancelled timestamptz, cancelled_by uuid,
 check(source_contract<>target_contract)
);
alter table hb_rent.handovers enable row level security;
revoke all on hb_rent.handovers from public,anon,authenticated;
create unique index if not exists handover_pending on hb_rent.handovers(source_id,target_id)
 where cancelled is null and allocation is null;

create or replace function public.rent_handover(p_op text,p jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 who uuid:=auth.uid(); today date:=(now() at time zone 'Europe/Prague')::date;
 s hb_rent.review; d hb_rent.review; h hb_rent.handovers; r hb_rent.receipts;
 src uuid; dst uuid; available numeric; aid uuid; ref text:=btrim(p->>'proof');
begin
 if who is null then raise exception 'Přihlaste se.';end if;
 if p_op='list' then
 return (select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'source',x.source_id,'target',x.target_id,
 'amount',x.amount,'created',x.created,'proof',x.proof,'allocation',x.allocation,'cancelled',coalesce(x.cancelled,a.reversed))
 order by x.created desc),'[]') from hb_rent.handovers x
 join hb_rent.bills b on b.id=x.source_id and b.contract_id=x.source_contract and b.tenant_id=x.source_tenant
 join hb_rent.bills t on t.id=x.target_id and t.contract_id=x.target_contract and t.tenant_id=x.target_tenant
 left join hb_rent.allocations a on a.id=x.allocation
 where (p->>'contract')::uuid in (b.contract_id,t.contract_id)
 and (hb_rent.owns(b.owner_id) or hb_rent.settler(b.contract_id,who))
 and (hb_rent.owns(t.owner_id) or hb_rent.settler(t.contract_id,who)));
 end if;
 if p_op='plan' then
 src:=(p->>'source')::uuid;dst:=(p->>'target')::uuid;
 elsif p_op in ('cancel','apply') then
 select * into h from hb_rent.handovers where id=(p->>'id')::uuid and cancelled is null for update;
 src:=h.source_id;dst:=h.target_id;
 else raise exception 'Neznámá operace.';end if;
 perform 1 from hb_rent.bills where id in(src,dst) and (hb_rent.owns(owner_id) or hb_rent.settler(contract_id,who)) order by id for update;
 if (select count(*) from hb_rent.bills where id in(src,dst) and (hb_rent.owns(owner_id) or hb_rent.settler(contract_id,who)))<>2
 then raise exception 'Předpisy nejsou dostupné.';end if;
 perform 1 from public.contracts where id in (select contract_id from hb_rent.bills where id in(src,dst)) order by id for share;
 select * into strict s from hb_rent.review where id=src;
 select * into strict d from hb_rent.review where id=dst;
 if s.unit_id<>d.unit_id or s.owner_id<>d.owner_id or s.contract_id=d.contract_id
 or (p_op<>'plan' and (s.contract_id,d.contract_id,s.tenant_id,d.tenant_id) is distinct from
 (h.source_contract,h.target_contract,h.source_tenant,h.target_tenant))
 then raise exception 'Změněná vazba smluv.';end if;
 if p_op='cancel' and h.allocation is null then
 update hb_rent.handovers set cancelled=clock_timestamp(),cancelled_by=who where id=h.id;
 return to_jsonb(h.id);end if;
 if exists(select from hb_rent.closed_el where sheet in(s.sheet_id,d.sheet_id))
 or exists(select from hb_rent.annual_decisions where owner_id=s.owner_id and unit_id=s.unit_id and
 ((tenant_id=s.tenant_id and yr=extract(year from s.period)) or (tenant_id=d.tenant_id and yr=extract(year from d.period))))
 then raise exception 'Uzavřené období.';end if;
 if p_op='cancel' then
 update hb_rent.allocations set reversed=clock_timestamp(),reversed_by=who where id=h.allocation and reversed is null;
 if not found then raise exception 'Započtení už bylo zrušeno.';end if;
 update hb_rent.handovers set cancelled=clock_timestamp(),cancelled_by=who where id=h.id;
 return to_jsonb(h.id);end if;
 if not (s.datum_konec+1=d.datum_zacatek or d.datum_konec+1=s.datum_zacatek) is true
 or s.archived or d.archived or (s.valid and d.valid and s.confirmed and d.confirmed) is not true
 or d.due is null or (d.period<s.period and d.due>today)
 then raise exception 'Vyberte platné předpisy bezprostředně navazujících smluv.';end if;
 if p_op='plan' then
 available:=(p->>'amount')::numeric;
 if available is null or available<=0 or available<>round(available,2) or available>d.balance
 or (s.datum_zacatek<d.datum_zacatek and available> -s.balance)
 or available + coalesce((select sum(amount) from hb_rent.handovers where target_id=dst and cancelled is null and allocation is null),0)>d.balance
 then raise exception 'Ověřte částku, existující návrhy a zůstatky.';end if;
 insert into hb_rent.handovers(source_id,target_id,source_contract,target_contract,source_tenant,target_tenant,amount,actor)
 values(src,dst,s.contract_id,d.contract_id,s.tenant_id,d.tenant_id,available,who) returning id into aid;
 return to_jsonb(aid);end if;
 if h.allocation is not null or h.amount>least(-s.balance,d.balance) then raise exception 'Ověřte volný přeplatek a nedoplatek.';end if;
 if s.tenant_id<>d.tenant_id and (coalesce(length(ref),0) not between 5 and 300 or (p->>'verified') is distinct from 'true')
 then raise exception 'Doložte souhlas s použitím úhrady.';end if;
 select * into r from hb_rent.receipts where bill=src and id=(p->>'receipt')::uuid and paid<=today for update;
 if not found then raise exception 'Chybí původní úhrada.';end if;
 select sum(amount) into available from hb_rent.receipts where bill=src and (paid,created_at,id)<=(r.paid,r.created_at,r.id);
 available:=least(r.amount,greatest(0,available-s.rent-s.services+coalesce((s.bonus->>'earned')::numeric,0)))
 -coalesce((select sum(amount) from hb_rent.allocations where receipt=r.id and reversed is null),0);
 if h.amount>available then raise exception 'Tato úhrada nemá dostatek volných prostředků.';end if;
 insert into hb_rent.allocations(receipt,source_id,target_id,amount,paid,actor) values(r.id,src,dst,h.amount,r.paid,who) returning id into aid;
 update hb_rent.handovers set allocation=aid,proof=ref where id=h.id;
 if exists(select from hb_rent.review where id=src and balance>0) then raise exception 'Započtení by vytvořilo nový dluh.';end if;
 return to_jsonb(aid);
end $$;
revoke all on function public.rent_handover(text,jsonb) from public,anon;
grant execute on function public.rent_handover(text,jsonb) to authenticated;
commit;
