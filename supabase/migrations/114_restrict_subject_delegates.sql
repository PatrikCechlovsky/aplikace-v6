-- SEC-05: doplnění omezení k původním povolujícím politikám 007.
-- Pouze návrh pro izolované ověření. Před nasazením ověřit RLS subjects
-- a app_admins, zejména zda neodkazují zpět na subject_delegates.
begin;
alter table public.subject_delegates enable row level security;

create policy delegates_no_guest on public.subject_delegates
  as restrictive for all to public
  using (current_user = 'authenticated'
    and (select auth.uid()) is not null
    and coalesce((select auth.jwt()) ->> 'is_anonymous', 'false') = 'false');

-- Bezpečnostní kontext volajícího zachovává RLS na zdrojových tabulkách.
create function public.may_manage_delegates(target uuid)
returns boolean language sql stable security invoker set search_path = ''
as $$
  select exists (select 1 from public.app_admins where user_id = (select auth.uid()))
    or exists (
      select 1 from public.subjects s
      where s.id = target and s.auth_user_id = (select auth.uid())
        and s.is_archived is not true
    )
$$;
revoke all on function public.may_manage_delegates(uuid) from public, anon;
grant execute on function public.may_manage_delegates(uuid) to authenticated;

create policy delegates_visible on public.subject_delegates
  as restrictive for select to authenticated
  using (public.may_manage_delegates(subject_id)
    or exists (
      select 1 from public.subjects s
      where s.id = delegate_subject_id and s.auth_user_id = (select auth.uid())
        and s.is_archived is not true
    ));
create policy delegates_insert_owner on public.subject_delegates
  as restrictive for insert to authenticated
  with check (public.may_manage_delegates(subject_id));
create policy delegates_update_owner on public.subject_delegates
  as restrictive for update to authenticated
  using (public.may_manage_delegates(subject_id))
  with check (public.may_manage_delegates(subject_id));
create policy delegates_delete_owner on public.subject_delegates
  as restrictive for delete to authenticated
  using (public.may_manage_delegates(subject_id));
commit;
