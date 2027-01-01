begin;
-- Keep the installed payment, correction and approval branches intact.
do $patch$
declare
 code text:=pg_get_functiondef('public.rent_write(uuid,text,jsonb)'::regprocedure);
 first_guard text:='perform 1 from public.contracts where id=p_id and hb_rent.owns(landlord_id) for update;';
 second_guard text:='where c.id=p_id and hb_rent.owns(c.landlord_id) and c.is_archived is not true';
 new_first text:=$a$perform 1 from public.contracts where id=p_id and is_archived is not true
  and (hb_rent.owns(landlord_id) or hb_rent.settler(id,auth.uid())) for update;$a$;
 new_second text:='where c.id=p_id and (hb_rent.owns(c.landlord_id) or hb_rent.settler(c.id,auth.uid())) and c.is_archived is not true';
 insertion text:='insert into hb_rent.bills(contract_id,unit_id,owner_id,tenant_id,sheet_id,period,rent,services,due,reason)';
 checks text:=$a$if exists(select from hb_rent.bills where contract_id=p_id and period=m)
  then raise exception 'Pro tento měsíc již předpis existuje.';end if;
  if exists(select from hb_rent.annual_decisions d join public.contracts c on c.id=p_id
   where d.owner_id=c.landlord_id and d.unit_id=c.unit_id and d.tenant_id=c.tenant_id and d.yr=extract(year from m))
  then raise exception 'Vyúčtování za toto období je uzavřené.';end if;
  $a$;
begin
 if position(new_first in code)>0 and position(new_second in code)>0 and position(checks in code)>0 then return;end if;
 if position(first_guard in code)=0 or position(second_guard in code)=0 or position(insertion in code)=0
 or array_length(string_to_array(code,insertion),1)<>2 or position('extraPayment' in code)=0
 then raise exception 'Neznámá verze rent_write. Ověřte instalaci migrace 147.';end if;
 execute replace(replace(replace(code,first_guard,new_first),second_guard,new_second),insertion,checks||insertion);
end $patch$;
commit;
select position('hb_rent.settler(c.id,auth.uid())' in pg_get_functiondef('public.rent_write(uuid,text,jsonb)'::regprocedure))>0 as zastupce,
 position('extraPayment' in pg_get_functiondef('public.rent_write(uuid,text,jsonb)'::regprocedure))>0 as dalsi_uhrada;
