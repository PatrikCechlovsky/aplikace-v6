-- SEC-03: oprávnění pouze pro kontrolu shody konkrétního subjektu.
-- Bez automatického udělení. Zápis spravuje pouze důvěryhodný správce DB.
begin;

create table public.subject_duplicate_access (
  user_id uuid not null references auth.users(id) on delete cascade,
  subject_id uuid not null references public.subjects(id) on delete cascade,
  expires_at timestamptz,
  primary key (user_id, subject_id)
);
alter table public.subject_duplicate_access enable row level security;
revoke all on public.subject_duplicate_access from public, anon, authenticated;
grant select on public.subject_duplicate_access to authenticated;

create policy duplicate_access_self on public.subject_duplicate_access
  for select to authenticated using (
    user_id = (select auth.uid())
    and (expires_at is null or expires_at > now())
    and coalesce((select auth.jwt()) ->> 'is_anonymous', 'false') = 'false'
  );

-- Jediný snímek oprávnění i dat. NULL znamená odmítnutí, false žádnou shodu.
-- Oprávnění k zápisu nesmí samo rozšířit rozsah na cizí záznamy.
create function public.check_subject_duplicates(
  p_ic text, p_email text, p_exclude uuid
) returns boolean
language sql stable security invoker
set search_path = ''
as $$
  with permitted as (
    select a.subject_id
    from public.subject_duplicate_access a
    where a.user_id = (select auth.uid())
      and (a.expires_at is null or a.expires_at > now())
  )
  select case
    -- RPC lze volat i mimo Next.js. Neplatný vstup nikdy nepotvrdí shodu.
    when (p_ic is null and p_email is null)
      or (p_ic is not null and p_ic !~ '^[0-9]{8}$')
      or (p_email is not null and (length(p_email) > 254
        or p_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'))
      then null
    when not exists (
      select 1 from public.subjects actor
      join public.subject_permissions sp on sp.subject_id = actor.id
      join public.permission_types pt on pt.code = sp.permission_code
      where actor.auth_user_id = (select auth.uid())
        and actor.is_user is true and actor.is_archived is not true
        and pt.active is true and pt.code in ('manage_full', 'admin_full')
    ) or not exists (select 1 from permitted) then null
    else exists (
      select 1 from permitted a
      join public.subjects s on s.id = a.subject_id
      where s.id is distinct from p_exclude
        and ((p_ic is not null and s.ic = p_ic)
          or (p_email is not null and lower(btrim(s.email)) = p_email))
    )
  end;
$$;

revoke all on function public.check_subject_duplicates(text,text,uuid) from public, anon;
grant execute on function public.check_subject_duplicates(text,text,uuid) to authenticated;
commit;
