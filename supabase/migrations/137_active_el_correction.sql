begin;
-- Only the existing service on an active sheet. No change of tenant, catalog link or dates.
create or replace function public.correct_el_line(target uuid, change jsonb default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare c public.contracts; e public.contract_evidence_sheets; l public.contract_evidence_sheet_services;
 old_line public.contract_evidence_sheet_services; new_line public.contract_evidence_sheet_services;
 b hb_rent.bills; cost numeric; qty numeric;
begin
 select x.* into c from public.contracts x
 join public.contract_evidence_sheets s on s.contract_id=x.id
 join public.units u on u.id=x.unit_id and u.landlord_id=x.landlord_id and u.property_id=x.property_id
 join public.subjects t on t.id=x.tenant_id
 where s.id=target and hb_rent.can_plan(x.landlord_id,x.property_id) and x.is_archived is not true
 and t.is_archived is not true and u.is_archived is not true for update of x;
 if not found or auth.uid() is null then raise exception 'Oprava není pro tento účet dostupná.';end if;
 select * into e from public.contract_evidence_sheets where id=target and contract_id=c.id
 and status='active' and is_archived is not true for update;
 if not found then raise exception 'Obnovte evidenční list.';end if;
 perform 1 from hb_rent.bills where contract_id=c.id order by id for update;
 if exists(select from hb_rent.bills x where x.sheet_id=target and
 (x.contract_id<>c.id or x.owner_id<>c.landlord_id or x.tenant_id<>c.tenant_id or x.unit_id<>c.unit_id
 or x.confirmed or x.approved_at is not null or x.reason is not null
 or x.rent is distinct from e.rent_amount or x.services is distinct from e.services_total
 or not exists(select from hb_rent.review v where v.id=x.id and v.valid and v.full_month)
 or exists(select from hb_rent.receipts where bill=x.id)
 or exists(select from hb_rent.delivery where bill=x.id)
 or exists(select from hb_rent.statements where bill=x.id)))
 or exists(select from hb_rent.statements s where s.annual and s.owner_id=c.landlord_id and s.unit_id=c.unit_id
 and s.tenant_id=c.tenant_id and s.yr between extract(year from e.valid_from) and coalesce(extract(year from e.valid_to),9999))
 then raise exception 'EL má schválený nebo upravený předpis, úhradu či dokument. Pro změnu použijte kopii EL.';end if;
 if change is null then return target;end if;
 l:=jsonb_populate_record(null::public.contract_evidence_sheet_services,change);
 perform 1 from public.contract_evidence_sheet_services where sheet_id=target order by id for update;
 select * into old_line from public.contract_evidence_sheet_services
 where id=l.id and sheet_id=target and is_archived is not true and updated_at=l.updated_at;
 if not found or old_line.service_id is distinct from l.service_id or old_line.service_name is distinct from l.service_name
 then raise exception 'Služba se změnila. Obnovte seznam.';end if;
 if l.unit_price is null or l.unit_price<0 or l.unit_price>=1000000000 or l.unit_price<>round(l.unit_price,2)
 or l.unit_type is null or l.unit_type not in ('flat','person')
 or (l.payment_period is not null and l.payment_period<>'mesicne' and l.payment_period is distinct from old_line.payment_period)
 or (l.settlement_period is not null and l.settlement_period<>'pausalni' and not exists(
 select from public.generic_types where category='service_periodicities' and code=l.settlement_period))
 then raise exception 'Zkontrolujte cenu a periodicitu. Předpis je měsíční.';end if;
 qty:=case when l.unit_type='person' then greatest(1,e.total_persons) when old_line.unit_type='person' then 1 else old_line.quantity end;
 update public.contract_evidence_sheet_services set unit_type=l.unit_type,unit_price=l.unit_price,quantity=qty,
 total_amount=round(qty*l.unit_price,2),payment_period=l.payment_period,settlement_period=l.settlement_period,
 valid_from=e.valid_from,valid_to=e.valid_to,el_options=coalesce(l.el_options,old_line.el_options),updated_at=clock_timestamp()
 where id=old_line.id and sheet_id=target returning * into strict new_line;
 select coalesce(sum(total_amount),0) into cost from public.contract_evidence_sheet_services
 where sheet_id=target and is_archived is not true;
 if cost is distinct from e.services_total-old_line.total_amount+new_line.total_amount
 then raise exception 'Rozpis nesouhlasí s celkem na EL. Nejprve ověřte částky.';end if;
 if cost is distinct from e.services_total then
 update public.contract_evidence_sheets set services_total=cost,total_amount=rent_amount+cost where id=target;
 for b in select * from hb_rent.bills where sheet_id=target loop
 update hb_rent.bills set services=cost where id=b.id;
 insert into hb_rent.plan_events(sheet,owner_id,actor,operation,prior,result)
 values(target,c.landlord_id,auth.uid(),'edit',to_jsonb(b),to_jsonb(b)||jsonb_build_object('services',cost));
 end loop;
 end if;
 insert into hb_rent.plan_events(sheet,owner_id,actor,operation,prior,result)
 values(target,c.landlord_id,auth.uid(),'service',to_jsonb(old_line),to_jsonb(new_line));
 return new_line.id;
end $$;
revoke all on function public.correct_el_line(uuid,jsonb) from public,anon;
grant execute on function public.correct_el_line(uuid,jsonb) to authenticated;
commit;
