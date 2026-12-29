begin;
create or replace function public.statement_files(kind text, entity uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object(
 'id',s.id,'bill',b.id,'issued',s.issued,'actor',s.actor,'status',s.status,
 'number',s.snapshot->>'number','unit',b.unit_name,'period',to_char(b.period,'YYYY-MM'))
 order by s.issued desc),'[]'::jsonb)
 from hb_rent.statements s join hb_rent.review b on b.id=s.bill
 and b.owner_id=s.owner_id and b.unit_id=s.unit_id and b.tenant_id=s.tenant_id
 and extract(year from b.period)=s.yr
 where not s.annual and b.archived is not true
 and entity=case kind when 'rent_bill' then b.id when 'contract_evidence_sheets' then b.sheet_id end
 and (hb_rent.owns(b.owner_id) or hb_rent.settler(b.contract_id,auth.uid()))
$$;
revoke all on function public.statement_files(text,uuid) from public,anon;
grant execute on function public.statement_files(text,uuid) to authenticated;
commit;
select to_regprocedure('public.statement_files(text,uuid)') is not null as prilohy,
 count(*) filter(where not annual) as predpisy_pdf,
 count(*) filter(where not annual and status='accepted') as prijato_sluzbou from hb_rent.statements;
