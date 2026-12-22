-- SEC-12, lokální návrh po 100 a 114. Původní politiky nadále rozhodují o operacích.
-- Přidáváme povinné ověření vztahu k vlastníkovi, samotný e-mail nestačí.
begin;
alter table public.properties enable row level security;
alter table public.units enable row level security;

create function public.has_property_identity(target uuid)
returns boolean language sql stable security invoker set search_path = ''
as $$
  select (select auth.uid()) is not null
    and coalesce((select auth.jwt()) ->> 'is_anonymous', 'false') = 'false'
    and exists (
      select 1 from public.subjects landlord
      where landlord.id = target and landlord.is_archived is not true
        and (landlord.auth_user_id = (select auth.uid()) or exists (
          select 1 from public.subject_delegates d
          join public.subjects actor on actor.id = d.delegate_subject_id
          where d.subject_id = target and actor.is_archived is not true
            and actor.auth_user_id = (select auth.uid())
        ))
    )
$$;
revoke all on function public.has_property_identity(uuid) from public, anon;
grant execute on function public.has_property_identity(uuid) to authenticated;

create policy properties_identity_role on public.properties
  as restrictive for all to public using (current_user = 'authenticated');
create policy properties_identity_scope on public.properties
  as restrictive for all to authenticated
  using (public.has_property_identity(landlord_id))
  with check (public.has_property_identity(landlord_id));

create policy units_identity_role on public.units
  as restrictive for all to public using (current_user = 'authenticated');
-- Viditelnost nadřazené nemovitosti se posuzuje s RLS volajícího.
create policy units_identity_scope on public.units
  as restrictive for all to authenticated
  using (exists (select 1 from public.properties p where p.id = units.property_id))
  with check (exists (select 1 from public.properties p where p.id = units.property_id));
commit;
