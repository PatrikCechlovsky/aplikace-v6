begin;
-- Preserve the imported A2 total. The agreed price is per occupant.
update public.contract_evidence_sheet_services s
set unit_type='person',quantity=5,unit_price=140
from public.contract_evidence_sheets e join public.contracts c on c.id=e.contract_id
where s.sheet_id=e.id and c.cislo_smlouvy='HNE-2-2026-05-20'
 and e.valid_from in ('2026-06-01','2026-07-01') and e.total_persons=5
 and s.service_name='Užívání společných prostor' and s.unit_type='flat'
 and s.quantity=1 and s.unit_price=700 and s.total_amount=700 and not s.is_archived;

-- Keep the caller's existing EL / tenant permissions and RLS.
create or replace function public.sheet_people(target uuid, selected uuid[], previous_ids uuid[], expected_status text)
returns int language plpgsql security invoker set search_path='' as $$
declare e public.contract_evidence_sheets; tenant uuid; n int:=1+cardinality(selected); cost numeric;
begin
 select * into strict e from public.contract_evidence_sheets where id=target and not is_archived
 and status in ('active','draft') and status=expected_status for update;
 select tenant_id into strict tenant from public.contracts where id=e.contract_id and is_archived is not true;
 if n is null or (e.status='active' and e.total_persons is distinct from n) then
 raise exception 'Aktivní EL má % osob včetně nájemníka. Pro změnu počtu vytvořte kopii EL.',e.total_persons;end if;
 if (select array_agg(tenant_user_id order by tenant_user_id) from public.contract_evidence_sheet_users where sheet_id=target and not is_archived)
 is distinct from (select array_agg(x order by x) from unnest(previous_ids) x)
 then raise exception 'Osoby se změnily. Obnovte EL.';end if;
 if (select count(*) from public.tenant_users where tenant_id=tenant and id=any(selected) and not is_archived)<>n-1
 then raise exception 'Ověřte seznam osob nájemníka.';end if;
 delete from public.contract_evidence_sheet_users where sheet_id=target and not is_archived and not (tenant_user_id=any(selected));
 insert into public.contract_evidence_sheet_users(sheet_id,tenant_user_id,first_name,last_name,birth_date,note)
 select target,u.id,u.first_name,u.last_name,u.birth_date,u.note from public.tenant_users u
 where u.tenant_id=tenant and u.id=any(selected) and not u.is_archived and not exists(
 select from public.contract_evidence_sheet_users x where x.sheet_id=target and not x.is_archived and x.tenant_user_id=u.id);
 if (select count(*) from public.contract_evidence_sheet_users where sheet_id=target and not is_archived)<>n-1
 then raise exception 'Nelze uložit všechny osoby.';end if;
 if e.status='draft' then
 update public.contract_evidence_sheet_services set quantity=n,total_amount=round(unit_price*n,2)
 where sheet_id=target and not is_archived and unit_type='person';
 select coalesce(sum(total_amount),0) into cost from public.contract_evidence_sheet_services where sheet_id=target and not is_archived;
 update public.contract_evidence_sheets set total_persons=n,services_total=cost,total_amount=cost+coalesce(rent_amount,0) where id=target;
 if not found then raise exception 'Nelze uložit počet osob.';end if;
 end if;
 return n;
end $$;
revoke all on function public.sheet_people(uuid,uuid[],uuid[],text) from public,anon;
grant execute on function public.sheet_people(uuid,uuid[],uuid[],text) to authenticated;
commit;
select e.sheet_number,e.total_persons,s.quantity,s.unit_price,s.total_amount,e.services_total,e.total_amount as celkem
from public.contract_evidence_sheet_services s join public.contract_evidence_sheets e on e.id=s.sheet_id
join public.contracts c on c.id=e.contract_id where c.cislo_smlouvy='HNE-2-2026-05-20'
and s.service_name='Užívání společných prostor' order by e.sheet_number;
