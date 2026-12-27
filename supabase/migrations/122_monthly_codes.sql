-- Accept both monthly codes without rewriting historical contracts.
begin;
create or replace function hb_rent.sync_contract(k uuid) returns void language plpgsql set search_path='' as $$
begin
 insert into hb_rent.bills(contract_id,unit_id,owner_id,tenant_id,sheet_id,period,rent,services,due)
 select c.id,c.unit_id,c.landlord_id,c.tenant_id,e.id,m::date,e.rent_amount,e.services_total,
 case when c.den_platby ~ '^([1-9]|[12][0-9]|3[01])$' then
 least(m::date-1,(m-interval '1 month')::date+c.den_platby::int-1) end
 from public.contracts c join public.contract_evidence_sheets e on c.id=e.contract_id
 cross join lateral generate_series(date_trunc('month',greatest(c.datum_zacatek,e.valid_from))::timestamp,
 least(c.datum_konec,e.valid_to,(current_date+interval '12 months')::date)::timestamp,interval '1 month') m
 where c.id=k and c.is_archived is not true and c.periodicita_najmu in ('mesic','mesicne')
 and e.status in ('active','archived') and e.is_archived is not true and e.valid_from is not null
 and e.valid_from<=coalesce(e.valid_to,'infinity') and e.total_amount=e.rent_amount+e.services_total and e.total_amount>0
 and greatest(c.datum_zacatek,e.valid_from)<=least(c.datum_konec,e.valid_to,'infinity'::date)
 order by e.valid_from desc on conflict do nothing;
end $$;

create or replace view hb_rent.ledger as
select b.*,c.cislo_smlouvy, u.display_name as unit_name,t.display_name as tenant_name,
 c.datum_zacatek,c.datum_konec,e.sheet_number,
 coalesce(r.paid,0) as paid,r.last_paid,r.history,
 b.rent+b.services-coalesce(r.paid,0) as balance,
 (b.period>=greatest(c.datum_zacatek,e.valid_from) and
 (b.period+interval '1 month - 1 day')::date<=least(c.datum_konec,e.valid_to,'infinity'::date)) as full_month,
 (e.status in ('active','archived') and e.is_archived is not true and
 e.valid_from is not null and greatest(c.datum_zacatek,e.valid_from)<b.period+interval '1 month'
 and least(c.datum_konec,e.valid_to,'infinity'::date)>=b.period
 and c.periodicita_najmu in ('mesic','mesicne') and (b.reason is not null or (e.rent_amount=b.rent and e.services_total=b.services))) as valid
from hb_rent.bills b join public.contracts c on c.id=b.contract_id and c.landlord_id=b.owner_id and c.unit_id=b.unit_id and c.tenant_id=b.tenant_id
join public.units u on u.id=b.unit_id and u.landlord_id=b.owner_id and u.property_id=c.property_id
join public.subjects t on t.id=b.tenant_id
join public.contract_evidence_sheets e on e.id=b.sheet_id and e.contract_id=c.id
left join lateral(select sum(amount) paid,max(paid) last_paid,jsonb_agg(jsonb_build_object('amount',amount,'date',paid) order by paid) history from hb_rent.receipts where bill=b.id) r on true
where c.is_archived is not true and u.is_archived is not true and t.is_archived is not true;
create or replace view hb_rent.eligible as
with clock as (select (now() at time zone 'Europe/Prague')::date as today)
select l.id,l.period,l.due,l.balance,s.channel,s.destination,s.iban,s.vs
from hb_rent.ledger l join hb_rent.settings s using(contract_id,owner_id,tenant_id)
join public.subjects t on t.id=l.tenant_id
join public.subjects o on o.id=l.owner_id and o.auth_user_id=s.actor and o.is_archived is not true
join public.contracts c on c.id=l.contract_id and c.stav='aktivni' and c.periodicita_najmu in ('mesic','mesicne')
cross join clock
where extract(day from today)=1 and l.period=(today+interval '1 month')::date
and l.confirmed and l.valid and l.due<l.period
and not exists(select from hb_rent.ledger prev where prev.unit_id=l.unit_id and prev.owner_id=l.owner_id and prev.tenant_id=l.tenant_id and prev.period<l.period and prev.due is null) and l.balance>0 and l.due>=today and s.channel in ('email','whatsapp')
and s.destination=case s.channel when 'email' then btrim(t.email) else regexp_replace(t.phone,'[ +()-]','','g') end
and exists(select from public.bank_accounts a where a.subject_id=l.owner_id and a.is_archived is not true and upper(replace(a.iban,' ',''))=s.iban)
and (select count(*)=3 and bool_and(h.confirmed and h.valid) and count(*) filter(where h.balance=0 and h.last_paid>h.due)>=2
 from (select x.* from hb_rent.ledger x where x.owner_id=l.owner_id and x.unit_id=l.unit_id and x.tenant_id=l.tenant_id and x.due<today
 order by x.due desc,x.period desc,x.id limit 3) h);

commit;
