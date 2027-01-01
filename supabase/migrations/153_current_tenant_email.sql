begin;
do $fix$
declare src text:=pg_get_functiondef('hb_rent.writable_board(uuid)'::regprocedure);
 prev text:=$a$'contact',coalesce(pref.destination,s.destination,btrim(t.email))$a$;
 fresh text:=$a$'contact',btrim(t.email)$a$;
begin
 if position(fresh in src)>0 then return;end if;
 if position(prev in src)=0 then raise exception 'Ověřte instalaci verze 210b.';end if;
 execute replace(src,prev,fresh);
end $fix$;
-- Only the authenticated server route calls this after verifying the user.
create or replace function public.statement_batch(who uuid,target uuid,op text,p jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare info jsonb; last_mail jsonb; bill_row hb_rent.review;
begin
 if op not in ('read','send') or op is null then raise exception 'Neplatná operace.';end if;
 -- statement_command validates the actor and locks the owner until commit.
 info:=public.statement_command(who,target,'read','{}');
 select jsonb_build_object('state',s.status,'recipient',s.recipient,'issued',s.issued,'provider',s.provider)
 into last_mail from hb_rent.statements s where s.bill=target and not s.annual
 and s.status in ('accepted','pending','unknown','failed')
 order by case when s.status in ('unknown','pending') then 0
 when s.status='accepted' and lower(btrim(s.recipient))=lower(btrim(info#>>'{src,email}')) then 1
 when s.status='accepted' then 2 else 3 end,s.issued desc limit 1;
 if op='read' then return jsonb_build_object('src',info->'src','mail',last_mail);end if;
 if last_mail->>'state' in ('pending','unknown') or (last_mail->>'state'='accepted' and
   (lower(btrim(last_mail->>'recipient'))=lower(btrim(info#>>'{src,email}')) or
    nullif(last_mail->>'recipient','') is null or p->>'changedRecipient' is distinct from last_mail->>'recipient')) then raise exception 'Odeslání již evidujeme.';end if;
 perform 1 from hb_rent.bills where id=target for update;
 select * into strict bill_row from hb_rent.review where id=target;
 if bill_row.balance is null or bill_row.balance<=0 or bill_row.due is null or
    exists(select from hb_rent.closed_el where sheet=bill_row.sheet_id) or
    (p->>'annual')::boolean is distinct from false or p->>'dispatch' is not null or
    nullif(btrim(info#>>'{src,email}'),'') is null or btrim(info#>>'{src,email}') is distinct from p->>'to'
 then raise exception 'Zkontrolujte adresu a zůstatek.';end if;
 return public.statement_command(who,target,'send',p);
end$$;
revoke all on function public.statement_batch(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.statement_batch(uuid,uuid,text,jsonb) to service_role;

commit;
select position('changedRecipient' in pg_get_functiondef('public.statement_batch(uuid,uuid,text,jsonb)'::regprocedure))>0 as kontrola_adresy,
 position('''contact'',btrim(t.email)' in pg_get_functiondef('hb_rent.writable_board(uuid)'::regprocedure))>0 as email_najemnika;
