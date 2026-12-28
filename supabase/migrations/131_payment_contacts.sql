begin;
create table if not exists hb_rent.payment_contacts(
 owner_id uuid primary key, person uuid not null, email text, phone text
);
alter table hb_rent.payment_contacts enable row level security;
revoke all on hb_rent.payment_contacts from public,anon,authenticated;
alter table hb_rent.receipt_mail add column if not exists sender text,
 add column if not exists reply_to text, add column if not exists contact_snapshot jsonb;

create or replace function hb_rent.contact_choices(o uuid)
returns table(person uuid,label text,email text,phone text)
language sql stable set search_path='' as $$
 select s.id,coalesce(nullif(btrim(concat_ws(' ',to_jsonb(s)->>'first_name',to_jsonb(s)->>'last_name')),''),nullif(to_jsonb(s)->>'company_name',''),s.display_name),
 nullif(btrim(s.email),''),nullif(btrim(s.phone),'')
 from public.subjects s where s.is_archived is not true and (s.id=o or exists(
 select from public.subject_delegates d where d.subject_id=o and d.delegate_subject_id=s.id
 and (to_jsonb(d)->>'is_archived')::boolean is not true))
$$;
revoke all on function hb_rent.contact_choices(uuid) from public,anon,authenticated;

create or replace function hb_rent.payment_reply(o uuid) returns jsonb
language sql stable set search_path='' as $$
 select jsonb_build_object('person',c.person,'name',c.label,'email',coalesce(p.email,c.email),'phone',coalesce(p.phone,c.phone))
 from hb_rent.contact_choices(o) c left join hb_rent.payment_contacts p on p.owner_id=o and p.person=c.person
 where c.person=o or p.person is not null order by (p.person is not null) desc limit 1
$$;
revoke all on function hb_rent.payment_reply(uuid) from public,anon,authenticated;

create or replace function public.payment_contact(p_owner uuid, settings jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare target uuid; mail text; tel text;
begin
 if hb_rent.owns(p_owner) is not true then raise exception 'Kontakt může nastavit pouze pronajímatel.';end if;
 if settings is not null then
  target:=(settings->>'person')::uuid;
  mail:=nullif(btrim(settings->>'email'),'');
  tel:=nullif(btrim(settings->>'phone'),'');
  if not exists(select from hb_rent.contact_choices(p_owner) where person=target)
   or length(mail)>254 or mail !~ '^[^[:space:],;<>@]+@[^[:space:],;<>@]+[.][^[:space:],;<>@]+$'
   or tel !~ '^[+0-9 ().-]{3,40}$' then raise exception 'Zkontrolujte kontakt, e-mail a telefon.';end if;
  insert into hb_rent.payment_contacts values(p_owner,target,mail,tel)
   on conflict(owner_id) do update set person=excluded.person,email=excluded.email,phone=excluded.phone;
 end if;
 return jsonb_build_object('choices',(select jsonb_agg(to_jsonb(c) order by (person=p_owner) desc,label) from hb_rent.contact_choices(p_owner) c),
 'reply',hb_rent.payment_reply(p_owner),'settings',(select to_jsonb(p) from hb_rent.payment_contacts p
 where owner_id=p_owner and exists(select from hb_rent.contact_choices(p_owner) c where c.person=p.person)));
end $$;
revoke all on function public.payment_contact(uuid,jsonb) from public,anon;
grant execute on function public.payment_contact(uuid,jsonb) to authenticated;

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
  return jsonb_build_object('reply',hb_rent.payment_reply(b.owner_id),'source',src,'current',d.id,'issued',d.issued,'number',d.number,'filename',d.filename,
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
select to_regprocedure('public.payment_contact(uuid,jsonb)') is not null as kontakt,
 to_regprocedure('hb_rent.payment_reply(uuid)') is not null as odpoved,
 exists(select from information_schema.columns where table_schema='hb_rent' and table_name='receipt_mail' and column_name='sender') as historie;
