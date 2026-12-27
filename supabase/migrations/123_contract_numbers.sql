begin;
alter table public.properties add column if not exists contract_prefix text
 check (contract_prefix ~ '^[A-Z]{2,8}$');

create table if not exists public.contract_number_history (
 id uuid primary key default gen_random_uuid(),
 contract_id uuid not null references public.contracts(id) on delete cascade,
 previous_number text, new_number text, changed_at timestamptz not null default now()
);
create index if not exists contract_number_history_lookup on public.contract_number_history(contract_id,changed_at);
alter table public.contract_number_history enable row level security;
revoke all on public.contract_number_history from public, anon, authenticated;
grant select on public.contract_number_history to authenticated;
drop policy if exists contract_number_read on public.contract_number_history;
create policy contract_number_read on public.contract_number_history for select to authenticated
 using (exists(select from public.contracts c where c.id=contract_id));

create or replace function hb_rent.record_contract_number() returns trigger
 language plpgsql security definer set search_path='' as $$
begin
 insert into public.contract_number_history(contract_id,previous_number,new_number)
 values(new.id,old.cislo_smlouvy,new.cislo_smlouvy);
 return new;
end $$;
revoke all on function hb_rent.record_contract_number() from public, anon, authenticated;
drop trigger if exists record_contract_number on public.contracts;
create trigger record_contract_number after update of cislo_smlouvy on public.contracts
 for each row when (old.cislo_smlouvy is distinct from new.cislo_smlouvy)
 execute function hb_rent.record_contract_number();
commit;
