begin;
alter table hb_rent.receipt_docs add column if not exists verification_hash text;
create unique index if not exists receipt_verification_key on hb_rent.receipt_docs(verification_hash);
create index if not exists receipt_file_digest on hb_rent.receipt_docs(sha256(pdf));

create table if not exists hb_rent.verification_limits(
 bucket text primary key, minute timestamptz not null, hits integer not null
);
alter table hb_rent.verification_limits enable row level security;
revoke all on hb_rent.verification_limits from public,anon,authenticated;
create index if not exists verification_expiry on hb_rent.verification_limits(minute);

create or replace function public.verify_receipt(client_bucket text, key_hash text, file_hash text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare n integer; result jsonb;
begin
 if client_bucket is null or client_bucket !~ '^[0-9a-f]{64}$'
 or (key_hash is null and file_hash is null)
 or key_hash !~ '^[0-9a-f]{64}$' or file_hash !~ '^[0-9a-f]{64}$'
 then return '{"state":"unknown"}';end if;
 delete from hb_rent.verification_limits where minute < now()-interval '2 minutes';
 insert into hb_rent.verification_limits as l values(client_bucket,date_trunc('minute',now()),1)
 on conflict(bucket) do update set minute=excluded.minute,
 hits=case when l.minute=excluded.minute then l.hits+1 else 1 end returning hits into n;
 if n>30 then return '{"state":"limited"}';end if;
 select jsonb_build_object(
 'state',case when d.voided is null then 'valid'
 when exists(select from hb_rent.receipt_docs newer where newer.previous=d.id) then 'replaced' else 'void' end,
 'number',d.number,'issued',(d.issued at time zone 'Europe/Prague')::date,
 'date',d.snapshot->>'date','period',d.snapshot->>'period','amount',d.snapshot->'amount','kind',d.snapshot->>'kind',
 'matches',sha256(d.pdf)=decode(file_hash,'hex'))
 into result from hb_rent.receipt_docs d
 where (key_hash is not null and d.verification_hash=key_hash)
 or (key_hash is null and sha256(d.pdf)=decode(file_hash,'hex')) limit 1;
 return coalesce(result,'{"state":"unknown"}'::jsonb);
end $$;
revoke all on function public.verify_receipt(text,text,text) from public,anon,authenticated;
grant execute on function public.verify_receipt(text,text,text) to service_role;

create or replace function public.receipt_command(who uuid,rid uuid,op text,p jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare b hb_rent.review%rowtype; r hb_rent.receipts%rowtype; d hb_rent.receipt_docs%rowtype;
 src jsonb; contact text; prior numeric; previous_id uuid; ticket uuid;
begin
 select * into strict r from hb_rent.receipts where id=rid for update;
 select * into strict b from hb_rent.review where id=r.bill;
 if who is null or not exists(select from public.subjects where id=b.owner_id and auth_user_id=who and is_archived is not true)
 then raise exception 'Nedostupná úhrada.';end if;
 select * into d from hb_rent.receipt_docs where receipt=rid and owner_id=b.owner_id and voided is null for update;
 if op='finish' then
  update hb_rent.receipt_mail m set state=p->>'state',provider=p->>'provider',finished=clock_timestamp()
  where m.id=(p->>'ticket')::uuid and m.actor=who and state='pending' and p->>'state' in ('accepted','failed','unknown')
   and exists(select from hb_rent.receipt_docs dd where dd.id=m.doc and dd.receipt=rid and dd.owner_id=b.owner_id);
  if not found then raise exception 'Pokus neexistuje.';end if;
  return 'true';
 end if;
 select coalesce(sum(amount),0) into prior from hb_rent.receipts where bill=b.id and (paid,created_at,id)<(r.paid,r.created_at,r.id);
 select jsonb_build_object('payer',coalesce(nullif(btrim(concat_ws(' ',to_jsonb(t)->>'first_name',to_jsonb(t)->>'last_name')),''),nullif(to_jsonb(t)->>'company_name',''),t.display_name),
 'recipient',coalesce(nullif(btrim(concat_ws(' ',to_jsonb(o)->>'first_name',to_jsonb(o)->>'last_name')),''),nullif(to_jsonb(o)->>'company_name',''),o.display_name),
 'surname',coalesce(nullif(to_jsonb(t)->>'last_name',''),t.display_name),'unit',b.unit_name,'property',b.property_name,
 'date',r.paid,'amount',r.amount,'period',b.period,'method',r.method,'receipt',rid,
 'kind',case when prior+r.amount<b.rent+b.services then 'Částečná úhrada' when prior>0 then 'Doplatek' else 'Úplná úhrada' end),
 t.email into src,contact from public.subjects t, public.subjects o where t.id=b.tenant_id and o.id=b.owner_id;
 if op='read' then
  return jsonb_build_object('verification',true,'reply',hb_rent.payment_reply(b.owner_id),'source',src,'current',d.id,'issued',d.issued,'number',d.number,'filename',d.filename,
   'snapshot',d.snapshot,'contact',contact,'balance',b.balance,'due',b.due,'eligible',b.valid and b.confirmed and b.archived is not true,
   'bank',(select jsonb_build_object('iban',s.iban,'vs',s.vs) from hb_rent.settings s where s.contract_id=b.contract_id
    and s.owner_id=b.owner_id and s.tenant_id=b.tenant_id and exists(select from public.bank_accounts a where a.subject_id=b.owner_id
    and a.is_archived is not true and upper(replace(a.iban,' ',''))=s.iban)),
   'history',coalesce((select jsonb_agg(to_jsonb(h) order by h.at desc) from (
    select dd.id,dd.number,dd.issued at,'issued' state,dd.actor,null::text address,null::text subject,null::text body,null::text sender,null::text reply_to,null::jsonb contact_snapshot
     from hb_rent.receipt_docs dd where dd.receipt=rid and dd.owner_id=b.owner_id
    union all select dd.id,dd.number,dd.voided,'voided',null,null,null,null,null,null,null from hb_rent.receipt_docs dd
     where dd.receipt=rid and dd.owner_id=b.owner_id and dd.voided is not null
    union all select dd.id,dd.number,coalesce(m.finished,m.started),m.state,m.actor,m.recipient,m.subject,m.body,m.sender,m.reply_to,m.contact_snapshot
     from hb_rent.receipt_mail m join hb_rent.receipt_docs dd on dd.id=m.doc where dd.receipt=rid and dd.owner_id=b.owner_id
   ) h),'[]'));
 end if;
 if b.valid is not true or not b.confirmed or b.archived is true or src is distinct from p->'expected'
 then raise exception 'Úhrada se změnila. Obnovte detail.';end if;
 if op='issue' then
  if d.id is not null then return to_jsonb(d.id);end if;
  if coalesce(p->>'verification_hash','') !~ '^[0-9a-f]{64}$' then raise exception 'Obnovte aplikaci.';end if;
  select id into previous_id from hb_rent.receipt_docs where receipt=rid and owner_id=b.owner_id order by issued desc limit 1;
  insert into hb_rent.receipt_docs(receipt,owner_id,actor,number,filename,snapshot,pdf,previous,verification_hash)
  values(rid,b.owner_id,who,p->>'number',p->>'filename',src,decode(p->>'pdf','base64'),previous_id,p->>'verification_hash') returning id into previous_id;
  return to_jsonb(previous_id);
 end if;
 if op='send' and d.id is not null and d.id=(p->>'doc')::uuid and b.balance=(p->>'balance')::numeric then
  update hb_rent.receipt_mail set state='unknown',finished=clock_timestamp()
   where doc=d.id and state='pending' and started<=now()-interval '2 minutes';
  if exists(select from hb_rent.receipt_mail where doc=d.id and state='pending' and started>now()-interval '2 minutes')
   then raise exception 'Odesílání už probíhá.';end if;
  if (select count(*) from hb_rent.receipt_mail where actor=who and started>now()-interval '1 hour')>=60
   then raise exception 'Překročen limit odesílání.';end if;
  if hb_rent.payment_reply(b.owner_id) is distinct from p->'reply' or nullif(p->>'sender','') is null
   then raise exception 'Kontakt se změnil. Obnovte potvrzení.';end if;
  ticket:=(p->>'ticket')::uuid;
  insert into hb_rent.receipt_mail(id,doc,actor,recipient,subject,body,qr,sender,reply_to,contact_snapshot)
   values(ticket,d.id,who,p->>'to',p->>'subject',p->>'body',(p->>'qr')::boolean,p->>'sender',p->'reply'->>'email',p->'reply');
  return jsonb_build_object('pdf',encode(d.pdf,'base64'),'filename',d.filename);
 end if;
 raise exception 'Obnovte potvrzení a zkontrolujte úhradu.';
end $$;
revoke all on function public.receipt_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.receipt_command(uuid,uuid,text,jsonb) to service_role;
commit;
select to_regprocedure('public.verify_receipt(text,text,text)') is not null as overeni,
 not has_function_privilege('anon','public.verify_receipt(text,text,text)','execute')
 and not has_function_privilege('authenticated','public.verify_receipt(text,text,text)','execute') as pouze_server,
 count(*) as potvrzeni,count(verification_hash) as s_qr from hb_rent.receipt_docs;
