begin;
-- Separate opt-in per existing delegation. Revoking the plan grant revokes this too.
alter table hb_rent.plan_grants add column if not exists edit_el_text boolean not null default false;

-- Keep private notes outside the financial snapshot returned to plan readers.
create table if not exists hb_rent.el_text_changes(
 id uuid primary key default gen_random_uuid(),sheet uuid not null,owner_id uuid not null,
 actor uuid not null,changed timestamptz not null default now(),prior jsonb not null,result jsonb not null);
alter table hb_rent.el_text_changes enable row level security;
revoke all on hb_rent.el_text_changes from public,anon,authenticated;
create index if not exists el_text_changes_sheet on hb_rent.el_text_changes(sheet,changed);
create or replace function public.edit_el_text(target uuid, item uuid default null,
 stamp timestamptz default null, label text default null, memo text default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare c public.contracts; prev public.contract_evidence_sheet_services; updated public.contract_evidence_sheet_services;
begin
 select x.* into c from public.contracts x
 join public.contract_evidence_sheets s on s.contract_id=x.id
 join public.units u on u.id=x.unit_id and u.landlord_id=x.landlord_id and u.property_id=x.property_id
 where s.id=target and s.status in ('active','archived') and auth.uid() is not null
 and hb_rent.can_plan(x.landlord_id,x.property_id)
 and (hb_rent.owns(x.landlord_id) or exists(
 select from hb_rent.plan_grants g
 join public.subject_delegates d on d.id=g.link_id and d.subject_id=g.owner_id and d.delegate_subject_id=g.delegate_id
 join public.subjects a on a.id=g.delegate_id and a.auth_user_id=g.account_id and a.is_archived is not true
 where g.edit_el_text and g.account_id=auth.uid() and g.owner_id=x.landlord_id and g.property_id=x.property_id
 and (to_jsonb(d)->>'is_archived')::boolean is not true))
 for update of x,s;
 if not found then raise exception 'Oprava textu není povolena.'; end if;
 if item is null then return target; end if;
 if nullif(btrim(label),'') is null or length(label)>250 or length(memo)>4000 then
 raise exception 'Zkontrolujte název (1–250 znaků) a poznámku (nejvýše 4000 znaků).';end if;
 select * into prev from public.contract_evidence_sheet_services
 where id=item and sheet_id=target and is_archived is not true and updated_at=stamp for update;
 if not found then raise exception 'Obnovte seznam služeb.'; end if;
 update public.contract_evidence_sheet_services set service_name=btrim(label),
 el_options=el_options||jsonb_build_object('note',coalesce(memo,''),'payerSide','tenant'),
 updated_at=clock_timestamp() where id=item returning * into strict updated;
 if (to_jsonb(prev)-array['updated_at','service_name','el_options']) is distinct from
 (to_jsonb(updated)-array['updated_at','service_name','el_options']) then raise exception 'Změna mimo text služby.';end if;
 insert into hb_rent.el_text_changes(sheet,owner_id,actor,prior,result)
 values(target,c.landlord_id,auth.uid(),
 jsonb_build_object('id',prev.id,'service_name',prev.service_name,'note',prev.el_options->>'note','payer',prev.el_options->>'payerSide'),
 jsonb_build_object('id',updated.id,'service_name',updated.service_name,'note',updated.el_options->>'note','payer','tenant'));
 return item;
end $$;
revoke all on function public.edit_el_text(uuid,uuid,timestamptz,text,text) from public,anon;
grant execute on function public.edit_el_text(uuid,uuid,timestamptz,text,text) to authenticated;

create or replace function hb_rent.el_payer() returns trigger language plpgsql set search_path='' as $$
begin
 new.el_options:=coalesce(new.el_options,'{}'::jsonb)||'{"payerSide":"tenant"}'::jsonb;
 return new;
end $$;
drop trigger if exists el_payer on public.contract_evidence_sheet_services;
create trigger el_payer before insert or update of el_options on public.contract_evidence_sheet_services
 for each row execute function hb_rent.el_payer();
create or replace function public.el_text_log(target uuid)
returns table(changed_at timestamptz,author text,old_name text,new_name text,old_note text,new_note text)
language plpgsql security definer set search_path='' as $$
begin
 perform public.edit_el_text(target);
 return query select ev.changed,coalesce((select a.display_name::text from public.subjects a
 where a.auth_user_id=ev.actor order by a.id limit 1),'Účet '||left(ev.actor::text,8)),
 ev.prior->>'service_name',ev.result->>'service_name',ev.prior->>'note',ev.result->>'note'
 from hb_rent.el_text_changes ev join public.contract_evidence_sheets s on ev.sheet=s.id
 join public.contracts c on s.contract_id=c.id and c.landlord_id=ev.owner_id
 where ev.sheet=target order by ev.changed desc;
end $$;
revoke all on function public.el_text_log(uuid) from public,anon;
grant execute on function public.el_text_log(uuid) to authenticated;

-- Keep supplier-side payer consistent for newly created and copied services.
create or replace function hb_rent.supplier_payer() returns trigger language plpgsql set search_path='' as $$
begin
 new.payer_side:='landlord';
 return new;
end $$;
do $$
declare tab text;
begin
 foreach tab in array array['unit_services','property_services'] loop
 if exists(select from information_schema.columns where table_schema='public' and table_name=tab and column_name='payer_side') then
 execute format('drop trigger if exists supplier_payer on public.%I',tab);
 execute format('create trigger supplier_payer before insert or update of payer_side on public.%I for each row execute function hb_rent.supplier_payer()',tab);
 end if;
 end loop;
end $$;
commit;
