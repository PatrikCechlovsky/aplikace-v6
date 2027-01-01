begin;
create table if not exists hb_rent.cost_grants(
 property_id uuid not null,owner_id uuid not null,delegate_id uuid not null,account_id uuid not null,link_id uuid not null,
 record_payment boolean not null,primary key(property_id,owner_id,delegate_id,account_id,link_id));
create table if not exists hb_rent.access_events(
 changed timestamptz not null default clock_timestamp(),actor uuid,owner_id uuid,link_id uuid,property_id uuid,prior jsonb,rights jsonb);
alter table hb_rent.cost_grants enable row level security;
alter table hb_rent.access_events enable row level security;
revoke all on hb_rent.cost_grants,hb_rent.access_events from public,anon,authenticated;

-- The server derives owner, login and live link. No client-supplied account ID.
create or replace function public.finance_permissions(o uuid,a uuid,prop uuid default null,change_set jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare who uuid; link uuid; result jsonb; old_row jsonb; flags jsonb; manager boolean;
begin
 if auth.uid() is null or coalesce(auth.jwt()->>'is_anonymous','false')<>'false' then raise exception 'Přihlaste se.';end if;
 manager:=hb_rent.owns(o) or exists(select from public.app_admins where user_id=auth.uid());
 select s.auth_user_id,d.id into strict who,link from public.subject_delegates d
 join public.subjects s on s.id=d.delegate_subject_id and s.is_archived is not true
 join public.subjects h on h.id=d.subject_id and h.is_archived is not true
 where d.subject_id=o and d.delegate_subject_id=a and (to_jsonb(d)->>'is_archived')::boolean is not true
 and (manager or s.auth_user_id=auth.uid()) for update of d;
 if who is null then return '[]';end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'property',p.display_name,'link',link,'manager',manager,
 'read',r.link_id is not null or coalesce(g.settlement,false),'plan',g.link_id is not null,
 'text',coalesce(g.edit_el_text,false),'manage',coalesce(g.settlement,false),
 'costs',k.link_id is not null,'pay',coalesce(k.record_payment,false)) order by p.display_name,p.id),'[]') into result
 from public.properties p
 left join hb_rent.plan_grants g on (g.property_id,g.owner_id,g.delegate_id,g.account_id,g.link_id)=(p.id,o,a,who,link)
 left join hb_rent.bill_read_grants r on (r.property_id,r.owner_id,r.delegate_id,r.account_id,r.link_id)=(p.id,o,a,who,link)
 left join hb_rent.cost_grants k on (k.property_id,k.owner_id,k.delegate_id,k.account_id,k.link_id)=(p.id,o,a,who,link)
 where p.landlord_id=o and (to_jsonb(p)->>'is_archived')::boolean is not true;
 if change_set is null then return result;end if;
 if not manager then raise exception 'Oprávnění mění pouze vlastník nebo administrátor.';end if;
 select v into old_row from jsonb_array_elements(result) v where v->>'id'=prop::text;
 flags:=change_set->'rights';
 if old_row is null or old_row is distinct from change_set->'expected' then raise exception 'Oprávnění se změnila. Obnovte seznam.';end if;
 if flags is null or exists(select from unnest(array['read','plan','text','manage','costs','pay']) k where jsonb_typeof(flags->k) is distinct from 'boolean')
 or (flags @> '{"manage":true}' and not flags @> '{"read":true,"plan":true}')
 or (flags @> '{"text":true}' and not flags @> '{"plan":true}')
 or (flags @> '{"pay":true}' and not flags @> '{"costs":true}') then raise exception 'Neplatná kombinace oprávnění.';end if;
 delete from hb_rent.plan_grants where owner_id=o and property_id=prop and link_id=link;
 delete from hb_rent.bill_read_grants where owner_id=o and property_id=prop and link_id=link;
 delete from hb_rent.cost_grants where owner_id=o and property_id=prop and link_id=link;
 if flags @> '{"plan":true}' then
 insert into hb_rent.plan_grants(property_id,owner_id,delegate_id,account_id,link_id,settlement,edit_el_text)
 values(prop,o,a,who,link,(flags->>'manage')::boolean,(flags->>'text')::boolean);end if;
 if flags @> '{"read":true}' then insert into hb_rent.bill_read_grants(property_id,owner_id,delegate_id,account_id,link_id) values(prop,o,a,who,link);end if;
 if flags @> '{"costs":true}' then insert into hb_rent.cost_grants values(prop,o,a,who,link,(flags->>'pay')::boolean);end if;
 insert into hb_rent.access_events(actor,owner_id,link_id,property_id,prior,rights) values(auth.uid(),o,link,prop,old_row,flags);
 return public.finance_permissions(o,a);
end$$;
revoke all on function public.finance_permissions(uuid,uuid,uuid,jsonb) from public,anon;
grant execute on function public.finance_permissions(uuid,uuid,uuid,jsonb) to authenticated;

create or replace function public.cost_access(target uuid,writing boolean default false) returns boolean
language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and coalesce(auth.jwt()->>'is_anonymous','false')='false' and exists(
 select from public.landlord_cost_groups b join public.subjects h on h.id=b.landlord_id and h.is_archived is not true
 left join public.units u on u.id=b.unit_id and u.landlord_id=h.id and u.is_archived is not true
 join public.properties p on p.id=coalesce(b.property_id,u.property_id) and p.landlord_id=h.id
 where b.id=target and (to_jsonb(p)->>'is_archived')::boolean is not true
 and (h.auth_user_id=auth.uid() or exists(select from public.app_admins where user_id=auth.uid()) or exists(
 select from hb_rent.cost_grants g join public.subject_delegates d on d.id=g.link_id and d.subject_id=g.owner_id and d.delegate_subject_id=g.delegate_id
 join public.subjects a on a.id=g.delegate_id and a.auth_user_id=g.account_id and a.is_archived is not true
 where g.account_id=auth.uid() and g.property_id=p.id and g.owner_id=h.id and (not writing or g.record_payment)
 and (to_jsonb(d)->>'is_archived')::boolean is not true)))
$$;
revoke all on function public.cost_access(uuid,boolean) from public,anon;
grant execute on function public.cost_access(uuid,boolean) to authenticated;
drop policy if exists scoped_cost_read on public.landlord_cost_groups;
create policy scoped_cost_read on public.landlord_cost_groups for select to authenticated using(public.cost_access(id));
drop policy if exists scoped_cost_read on public.landlord_cost_group_items;
create policy scoped_cost_read on public.landlord_cost_group_items for select to authenticated using(public.cost_access(group_id));
drop policy if exists scoped_cost_read on public.landlord_cost_payments;
create policy scoped_cost_read on public.landlord_cost_payments for select to authenticated using(public.cost_access(group_id));

alter table public.landlord_cost_payments add column if not exists recorded_by uuid;
create or replace function public.record_cost(target uuid,expected numeric,planned numeric,paid date,price numeric,vs text,memo text)
returns uuid language plpgsql security definer set search_path='' as $$
declare b public.landlord_cost_groups; receipt uuid; actual numeric;
begin
 if not public.cost_access(target,true) then raise exception 'Chybí oprávnění k úhradě.';end if;
 select * into strict b from public.landlord_cost_groups where id=target and not is_archived
 and status in ('k_uhrade','po_splatnosti','castecne_uhrazeno') for update;
 select coalesce(sum(amount),0) into actual from public.landlord_cost_payments where group_id=target and not is_archived;
 if not public.cost_access(target,true) or b.paid_total is distinct from expected or actual<>expected or b.planned_total is distinct from planned
 then raise exception 'Změněná nebo nesouhlasící úhrada. Obnovte seznam.';end if;
 if paid is null or paid>(now() at time zone 'Europe/Prague')::date or price is null or price<=0 or price<>round(price,2)
 or price+actual>planned or coalesce(vs,'')!~'^[0-9]{0,10}$' then raise exception 'Zkontrolujte datum, částku a VS.';end if;
 insert into public.landlord_cost_payments(group_id,paid_at,amount,currency,payee_name,variable_symbol,note,recorded_by)
 values(target,paid,price,b.currency,to_jsonb(b)->>'payee_name',nullif(vs,''),nullif(trim(memo),''),auth.uid()) returning id into receipt;
 update public.landlord_cost_groups set paid_total=actual+price,updated_at=now(),
 status=case when actual+price=planned then 'uhrazeno' else 'castecne_uhrazeno' end where id=target;
 return receipt;
end$$;
revoke all on function public.record_cost(uuid,numeric,numeric,date,numeric,text,text) from public,anon;
grant execute on function public.record_cost(uuid,numeric,numeric,date,numeric,text,text) to authenticated;
create or replace function public.approve_cost(target uuid,planned numeric)
returns void language plpgsql security definer set search_path='' as $$
begin
 update public.landlord_cost_groups b set status='k_uhrade',updated_at=now()
 where b.id=target and public.cost_access(b.id,true) and not b.is_archived and b.status='draft'
 and planned>0 and b.planned_total=planned and b.paid_total=0
 and not exists(select from public.landlord_cost_payments where group_id=b.id and not is_archived);
 if not found then raise exception 'Návrh nelze schválit.';end if;
end$$;
revoke all on function public.approve_cost(uuid,numeric) from public,anon;
grant execute on function public.approve_cost(uuid,numeric) to authenticated;
-- Delegates may change the delivery mode, never the destination account.
create or replace function public.rent_preference(p_id uuid,p jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare c public.contracts; dest text; choice text:=p->>'mode';
begin
 select * into c from public.contracts where id=p_id and (hb_rent.owns(landlord_id) or hb_rent.settler(id,auth.uid())) and is_archived is not true for update;
 if not found or choice is null or choice not in ('manual','monthly','off')
 or c.tenant_id is distinct from (p->>'tenant')::uuid then raise exception 'Ověřte smlouvu a oprávnění pronajímatele.';end if;
 if choice='monthly' then
  select btrim(email) into dest from public.subjects where id=c.tenant_id and is_archived is not true;
  if dest is null or dest is distinct from btrim(p->>'contact') or p->>'consent' is distinct from 'true'
   or dest !~ '^[^ ,;<>@[:space:]]+@[^ ,;<>@[:space:]]+[.][^ ,;<>@[:space:]]+$'
  then raise exception 'Ověřte e-mail na kartě nájemníka a potvrďte souhlas.';end if;
 end if;
 if not hb_rent.owns(c.landlord_id) then
  if choice<>'off' and (coalesce(p->>'iban','')<>coalesce((select s.iban from hb_rent.settings s where s.contract_id=p_id),'')
     or coalesce(p->>'vs','')<>coalesce((select s.vs from hb_rent.settings s where s.contract_id=p_id),''))
    then raise exception 'Změnu účtu nebo VS provádí pronajímatel.';end if;
  update hb_rent.settings set channel='off',destination=null where contract_id=p_id;
 elsif choice<>'off' and (nullif(p->>'iban','') is not null or nullif(p->>'vs','') is not null) then
  if coalesce(p->>'vs','') !~ '^[0-9]{1,10}$' or nullif(p->>'iban','') is null then raise exception 'Doplňte IBAN i VS.';end if;
  perform public.rent_action(p_id,'settings',p||jsonb_build_object('channel','off'));
 else
  update hb_rent.settings set channel='off',destination=null where contract_id=p_id;
 end if;
 insert into hb_rent.delivery_preferences(contract_id,owner_id,tenant_id,mode,destination,actor)
 values(c.id,c.landlord_id,c.tenant_id,choice,dest,auth.uid())
 on conflict(contract_id) do update set owner_id=excluded.owner_id,tenant_id=excluded.tenant_id,mode=excluded.mode,
 destination=excluded.destination,actor=excluded.actor,changed=clock_timestamp();
end $$;
revoke all on function public.rent_preference(uuid,jsonb) from public,anon;
grant execute on function public.rent_preference(uuid,jsonb) to authenticated;

-- Legacy bank policies allow delegates to maintain accounts. Keep the financial role independent.
do $bank$
declare op text;
begin
 foreach op in array array['insert','update','delete'] loop
 execute format('drop policy if exists %I on public.bank_accounts','bank_owner_'||op);
 execute format('create policy %I on public.bank_accounts as restrictive for %s to authenticated %s (coalesce(auth.jwt()->>''is_anonymous'',''false'')=''false'' and (exists(select from public.subjects s where s.id=bank_accounts.subject_id and s.auth_user_id=auth.uid() and s.is_archived is not true) or exists(select from public.app_admins where user_id=auth.uid())))',
 'bank_owner_'||op,op,case when op='insert' then 'with check' else 'using' end);
 end loop;
end $bank$;
-- Recheck the actor on each scheduled run, including revocation of delegation.
create or replace view hb_rent.eligible as
with clock as (select (now() at time zone 'Europe/Prague')::date as today)
select l.id,l.period,l.due,l.balance,s.channel,s.destination,s.iban,s.vs,false as monthly,o.auth_user_id as sender_id
from hb_rent.ledger l join hb_rent.settings s using(contract_id,owner_id,tenant_id)
join public.subjects t on t.id=l.tenant_id
join public.subjects o on o.id=l.owner_id and o.auth_user_id=s.actor and o.is_archived is not true
join public.contracts c on c.id=l.contract_id and c.stav='aktivni' and c.periodicita_najmu in ('mesic','mesicne')
cross join clock
where not exists(select from hb_rent.delivery_preferences where contract_id=l.contract_id)
and not exists(select from hb_rent.bonus_terms bt where bt.bill=l.id) and extract(day from today)=1 and l.period=(today+interval '1 month')::date
and l.confirmed and l.valid and l.due<l.period
and not exists(select from hb_rent.ledger prev where prev.unit_id=l.unit_id and prev.owner_id=l.owner_id and prev.tenant_id=l.tenant_id and prev.period<l.period and prev.due is null) and l.balance>0 and l.due>=today and s.channel in ('email','whatsapp')
and s.destination=case s.channel when 'email' then btrim(t.email) else regexp_replace(t.phone,'[ +()-]','','g') end
and exists(select from public.bank_accounts a where a.subject_id=l.owner_id and a.is_archived is not true and upper(replace(a.iban,' ',''))=s.iban)
and (select count(*)=3 and bool_and(h.confirmed and h.valid) and count(*) filter(where h.balance=0 and h.last_paid>h.due)>=2
 from (select x.* from hb_rent.ledger x where x.owner_id=l.owner_id and x.unit_id=l.unit_id and x.tenant_id=l.tenant_id and x.due<today
 order by x.due desc,x.period desc,x.id limit 3) h)
union all
select l.id,l.period,l.due,l.balance,'email'::text,p.destination,s.iban,s.vs,true,p.actor
from hb_rent.ledger l
join hb_rent.delivery_preferences p using(contract_id,owner_id,tenant_id)
join public.subjects o on o.id=l.owner_id and (o.auth_user_id=p.actor or hb_rent.settler(l.contract_id,p.actor)) and o.is_archived is not true
join public.subjects t on t.id=l.tenant_id and t.is_archived is not true and btrim(t.email)=p.destination
join public.contracts c on c.id=l.contract_id and c.stav='aktivni' and c.is_archived is not true
left join hb_rent.settings s on s.contract_id=l.contract_id and s.owner_id=l.owner_id and s.tenant_id=l.tenant_id
cross join clock
where p.mode='monthly' and extract(day from today)=1 and l.period=(today+interval '1 month')::date
 and l.confirmed and l.valid and l.balance>0 and l.due>=today and l.due<l.period
 and not exists(select from hb_rent.closed_el where sheet=l.sheet_id)
 and not exists(select from hb_rent.statements z where z.bill=l.id and not z.annual and z.status in ('accepted','pending','unknown'));
-- Extend only the two authorization predicates. Keep revision, document, receipt and audit checks.
do $edit$
declare src text:=pg_get_functiondef('public.rent_write(uuid,text,jsonb)'::regprocedure);
 prev text:=$a$p_op in ('pay','correct','draft','confirm') and hb_rent.settler(contract_id,auth.uid())$a$;
 revised text:=$a$p_op in ('pay','correct','draft','confirm','edit') and hb_rent.settler(contract_id,auth.uid())$a$;
begin
 if position(revised in src)>0 then return;end if;
 if array_length(string_to_array(src,prev),1)<>3 or position('hb_rent.adjustments' in src)=0 or position('extraPayment' in src)=0 then
 raise exception 'Ověřte instalaci verze 208.';end if;
 execute replace(src,prev,revised);
end $edit$;
commit;
