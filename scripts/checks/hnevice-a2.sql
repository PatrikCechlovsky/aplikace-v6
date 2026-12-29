-- Pouze čtení. Žádné e-maily, identifikátory účtů ani osobní údaje nájemníků.
with pata as (
 select distinct o.id,o.auth_user_id from public.contracts c join public.subjects o on o.id=c.landlord_id
 where c.cislo_smlouvy='CSA-514/20-2026-04-30' and o.is_archived is not true
)
select c.cislo_smlouvy as smlouva, u.display_name as jednotka, p.display_name as nemovitost,
 o.display_name as pronajimatel, o.auth_user_id is not null as ma_ucet,
 exists(select from pata a where a.auth_user_id=o.auth_user_id) as stejny_ucet_jako_csa,
 exists(select from public.subject_delegates d join public.subjects z on z.id=d.delegate_subject_id
 join pata a on a.auth_user_id=z.auth_user_id where d.subject_id=o.id and z.is_archived is not true
 and (to_jsonb(d)->>'is_archived')::boolean is not true) as zastupce_z_csa,
 (u.landlord_id=c.landlord_id and u.property_id=c.property_id and p.landlord_id=c.landlord_id) as vazby_souhlasi,
 (c.is_archived is true or u.is_archived is true or o.is_archived is true or t.is_archived is true or e.is_archived is true) as archiv,
 e.sheet_number as el,e.status,e.valid_from,e.valid_to,c.den_platby,
 (select count(*) from hb_rent.bills b where b.sheet_id=e.id) as predpisy,
 (select count(*) from hb_rent.bills b where b.sheet_id=e.id and b.confirmed) as schvalene
from public.contracts c left join public.units u on u.id=c.unit_id
left join public.properties p on p.id=c.property_id left join public.subjects o on o.id=c.landlord_id
left join public.subjects t on t.id=c.tenant_id left join public.contract_evidence_sheets e on e.contract_id=c.id
where c.cislo_smlouvy like 'HNE-2-%' or u.display_name='Apartmán č. 2'
order by c.datum_zacatek desc,e.sheet_number;
