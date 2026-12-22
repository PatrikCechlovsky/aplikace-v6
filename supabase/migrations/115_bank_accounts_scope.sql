-- SEC-11. Po 099 a 114. Vyžaduje ověřené RLS subjects a subject_delegates.
-- Oprávnění cílového subjektu ani shoda e-mailu nedokládají identitu volajícího.
begin;
alter table public.bank_accounts enable row level security;

create function public.can_access_bank_subject(target uuid)
returns boolean language sql stable security invoker set search_path = ''
as $$
  select (select auth.uid()) is not null
    and coalesce((select auth.jwt()) ->> 'is_anonymous', 'false') = 'false'
    and exists (
      select 1 from public.subjects actor
      where actor.auth_user_id = (select auth.uid())
        and actor.is_archived is not true
        and (actor.id = target or exists (
          select 1 from public.subject_delegates d
          join public.subjects owner_subject on owner_subject.id = d.subject_id
          where d.subject_id = target and d.delegate_subject_id = actor.id
            and owner_subject.is_archived is not true
        ))
    )
$$;
revoke all on function public.can_access_bank_subject(uuid) from public, anon;
grant execute on function public.can_access_bank_subject(uuid) to authenticated;

drop policy if exists bank_accounts_select on public.bank_accounts;
drop policy if exists bank_accounts_insert on public.bank_accounts;
drop policy if exists bank_accounts_update on public.bank_accounts;
drop policy if exists bank_accounts_delete on public.bank_accounts;

-- Restriktivní kontrola se uplatní i při existenci jiné povolující politiky.
create policy bank_accounts_role on public.bank_accounts
  as restrictive for all to public
  using (current_user = 'authenticated') with check (current_user = 'authenticated');
create policy bank_accounts_scope on public.bank_accounts
  as restrictive for all to authenticated
  using (public.can_access_bank_subject(subject_id))
  with check (public.can_access_bank_subject(subject_id));
-- Povolující část je podmíněna výše uvedenými restriktivními pravidly.
create policy bank_accounts_member on public.bank_accounts
  for all to authenticated
  using (public.can_access_bank_subject(subject_id))
  with check (public.can_access_bank_subject(subject_id));
commit;
