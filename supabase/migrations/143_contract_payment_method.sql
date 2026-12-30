alter table public.contracts add column if not exists preferred_payment_method text
 check (preferred_payment_method in ('cash','transfer','mixed'));

-- Změna účtu nesmí ponechat aktivní QR s jiným cílem.
create or replace function hb_rent.check_contract_bank() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.landlord_account_id is distinct from old.landlord_account_id and exists (
 select from hb_rent.settings s where s.contract_id=new.id and not exists (
 select from public.bank_accounts a where a.id=new.landlord_account_id and a.subject_id=new.landlord_id
 and a.is_archived is not true and upper(replace(a.iban,' ',''))=s.iban))
 then raise exception 'Nejdříve aktualizujte účet QR v nastavení plateb.'; end if;
 return new;
end $$;
drop trigger if exists check_contract_bank on public.contracts;
create trigger check_contract_bank before update of landlord_account_id on public.contracts
 for each row execute function hb_rent.check_contract_bank();

-- Testy nepatří do historie ostrých dokumentů ani do automatické rozesílky.
create table if not exists hb_rent.statement_tests(
 ticket uuid primary key, actor uuid not null, bill uuid not null,
 created timestamptz not null default now(), state text not null default 'pending');
alter table hb_rent.statement_tests enable row level security;
create or replace function public.statement_test(who uuid,target uuid,op text,p jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if op='test_finish' and p->>'state' in ('accepted','failed','unknown') then
  update hb_rent.statement_tests set state=p->>'state'
   where ticket=(p->>'ticket')::uuid and actor=who and bill=target and state='pending';
  if not found then raise exception 'Test nenalezen.'; end if;
 elsif op='test' then
  perform pg_advisory_xact_lock(hashtext(who::text));
  if (public.statement_command(who,target,'read','{}')->'src') is distinct from p->'expected'
   or (select count(*) from hb_rent.statement_tests where actor=who and created>now()-interval '1 hour')>=15
   then raise exception 'Ověřte údaje a limit testů.'; end if;
  insert into hb_rent.statement_tests(ticket,actor,bill) values((p->>'ticket')::uuid,who,target);
 else raise exception 'Neznámá operace.'; end if;
 return true;
end $$;
revoke all on function public.statement_test(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.statement_test(uuid,uuid,text,jsonb) to service_role;
