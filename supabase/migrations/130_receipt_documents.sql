begin;
create table if not exists hb_rent.receipt_docs(
 id uuid primary key default gen_random_uuid(),receipt uuid not null references hb_rent.receipts,
 owner_id uuid not null,issued timestamptz not null default now(),actor uuid not null,
 number text not null unique,filename text not null,snapshot jsonb not null,pdf bytea not null,
 previous uuid references hb_rent.receipt_docs,voided timestamptz,
 check(octet_length(pdf) between 100 and 1000000));
create unique index if not exists receipt_current on hb_rent.receipt_docs(receipt) where voided is null;
create table if not exists hb_rent.receipt_mail(
 id uuid primary key,doc uuid not null references hb_rent.receipt_docs,actor uuid not null,
 recipient text not null,subject text not null,body text not null,qr boolean not null,
 started timestamptz not null default clock_timestamp(),finished timestamptz,provider text,
 state text not null default 'pending' check(state in ('pending','accepted','failed','unknown')));
create index if not exists receipt_mail_by_doc on hb_rent.receipt_mail(doc,started);
alter table hb_rent.receipt_docs enable row level security;
alter table hb_rent.receipt_mail enable row level security;
revoke all on hb_rent.receipt_docs,hb_rent.receipt_mail from public,anon,authenticated;

create or replace function hb_rent.invalidate_receipt_doc() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if (old.amount,old.paid,old.method,old.note) is distinct from (new.amount,new.paid,new.method,new.note) then
  update hb_rent.receipt_docs set voided=clock_timestamp() where receipt=new.id and voided is null;
 end if;
 return new;
end $$;
revoke all on function hb_rent.invalidate_receipt_doc() from public,anon,authenticated;
drop trigger if exists receipt_revision on hb_rent.receipts;
create trigger receipt_revision after update on hb_rent.receipts for each row execute function hb_rent.invalidate_receipt_doc();

-- Metadata shared by attachment lists. PDF bytes never travel with a list.
create or replace function public.receipt_files(kind text, entity uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'number',d.number,'filename',d.filename,'issued',d.issued,
 'voided',d.voided,'actor',d.actor,'receipt',r.id,'period',d.snapshot->>'period','payer',d.snapshot->>'payer',
 'unit',d.snapshot->>'unit','amount',d.snapshot->>'amount','kind',d.snapshot->>'kind',
 'sent',(select count(*) from hb_rent.receipt_mail m where m.doc=d.id and state='accepted'),
 'last',(select max(finished) from hb_rent.receipt_mail m where m.doc=d.id and state='accepted'))
 order by d.issued desc),'[]')
 from hb_rent.receipt_docs d join hb_rent.receipts r on r.id=d.receipt
 join hb_rent.review b on b.id=r.bill and b.owner_id=d.owner_id
 where hb_rent.owns(b.owner_id) and entity=case kind
 when 'receipt' then r.id when 'rent_bill' then b.id when 'contracts' then b.contract_id
 when 'contract_evidence_sheets' then b.sheet_id when 'subject' then b.tenant_id
 when 'units' then b.unit_id when 'unit' then b.unit_id end
$$;
revoke all on function public.receipt_files(text,uuid) from public,anon;
grant execute on function public.receipt_files(text,uuid) to authenticated;

create or replace function public.receipt_pdf(doc_id uuid) returns text
language sql stable security definer set search_path='' as $$
 select encode(d.pdf,'base64') from hb_rent.receipt_docs d join hb_rent.receipts r on r.id=d.receipt
 join hb_rent.review b on b.id=r.bill and b.owner_id=d.owner_id where d.id=doc_id and hb_rent.owns(b.owner_id)
$$;
revoke all on function public.receipt_pdf(uuid) from public,anon;
grant execute on function public.receipt_pdf(uuid) to authenticated;

-- Called only by the server after verification of the signed-in user.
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
  return jsonb_build_object('source',src,'current',d.id,'issued',d.issued,'number',d.number,'filename',d.filename,
   'snapshot',d.snapshot,'contact',contact,'balance',b.balance,'due',b.due,'eligible',b.valid and b.confirmed and b.archived is not true,
   'bank',(select jsonb_build_object('iban',s.iban,'vs',s.vs) from hb_rent.settings s where s.contract_id=b.contract_id
    and s.owner_id=b.owner_id and s.tenant_id=b.tenant_id and exists(select from public.bank_accounts a where a.subject_id=b.owner_id
    and a.is_archived is not true and upper(replace(a.iban,' ',''))=s.iban)),
   'history',coalesce((select jsonb_agg(to_jsonb(h) order by h.at desc) from (
    select dd.id,dd.number,dd.issued at,'issued' state,dd.actor,null::text address,null::text subject,null::text body
     from hb_rent.receipt_docs dd where dd.receipt=rid and dd.owner_id=b.owner_id
    union all select dd.id,dd.number,dd.voided,'voided',null,null,null,null from hb_rent.receipt_docs dd
     where dd.receipt=rid and dd.owner_id=b.owner_id and dd.voided is not null
    union all select dd.id,dd.number,coalesce(m.finished,m.started),m.state,m.actor,m.recipient,m.subject,m.body
     from hb_rent.receipt_mail m join hb_rent.receipt_docs dd on dd.id=m.doc where dd.receipt=rid and dd.owner_id=b.owner_id
   ) h),'[]'));
 end if;
 if b.valid is not true or not b.confirmed or b.archived is true or src is distinct from p->'expected'
 then raise exception 'Úhrada se změnila. Obnovte detail.';end if;
 if op='issue' then
  if d.id is not null then return to_jsonb(d.id);end if;
  select id into previous_id from hb_rent.receipt_docs where receipt=rid and owner_id=b.owner_id order by issued desc limit 1;
  insert into hb_rent.receipt_docs(receipt,owner_id,actor,number,filename,snapshot,pdf,previous)
  values(rid,b.owner_id,who,p->>'number',p->>'filename',src,decode(p->>'pdf','base64'),previous_id) returning id into previous_id;
  return to_jsonb(previous_id);
 end if;
 if op='send' and d.id is not null and d.id=(p->>'doc')::uuid and b.balance=(p->>'balance')::numeric then
  update hb_rent.receipt_mail set state='unknown',finished=clock_timestamp()
   where doc=d.id and state='pending' and started<=now()-interval '2 minutes';
  if exists(select from hb_rent.receipt_mail where doc=d.id and state='pending' and started>now()-interval '2 minutes')
   then raise exception 'Odesílání už probíhá.';end if;
  if (select count(*) from hb_rent.receipt_mail where actor=who and started>now()-interval '1 hour')>=60
   then raise exception 'Překročen limit odesílání.';end if;
  ticket:=(p->>'ticket')::uuid;
  insert into hb_rent.receipt_mail(id,doc,actor,recipient,subject,body,qr)
   values(ticket,d.id,who,p->>'to',p->>'subject',p->>'body',(p->>'qr')::boolean);
  return jsonb_build_object('pdf',encode(d.pdf,'base64'),'filename',d.filename);
 end if;
 raise exception 'Obnovte potvrzení a zkontrolujte úhradu.';
end $$;
revoke all on function public.receipt_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.receipt_command(uuid,uuid,text,jsonb) to service_role;
commit;
