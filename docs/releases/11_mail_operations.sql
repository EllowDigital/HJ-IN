-- Local release proposal for the managed database owner. Rehearse after 10 in one transaction.
-- Existing private tables keep their grants, RLS and foreign keys. No original content is replaced.
set local lock_timeout='4s';
alter table public.hj_mail add column provider_schedule boolean not null default false;
alter table public.hj_deliveries add column provider_state text,
  add column last_checked_at timestamptz;
create unique index hj_invitation_once on public.hj_mail(actor,(content->>'system')) where content->>'system' in ('welcome','invitation_reminder');
create index hj_pollable on public.hj_deliveries(last_checked_at nulls first) where provider_id is not null;
create index hj_delivery_lookup on public.hj_deliveries(recipient,updated_at desc);
create index hj_mail_created on public.hj_mail(created_at desc,kind);
create index hj_mail_template on public.hj_mail((content->>'template'));
create index hj_notice_deadline on public.hj_notifications(article_id,user_id,kind,created_at desc);

-- Supabase stores this independent credential in Vault. Resolve only the fixed entry,
-- never an arbitrary vault name. A missing extension/entry leaves the Auth hook closed.
create function public.hj_auth_hook_key() returns text language plpgsql security definer set search_path='' as $$
declare key_value text;
begin
 if to_regclass('vault.decrypted_secrets') is null then return null;end if;
 execute 'select decrypted_secret from vault.decrypted_secrets where name=$1' into key_value using 'hj_supabase_send_email_hook';
 return key_value;
end$$;
revoke all on function public.hj_auth_hook_key() from public,anon,authenticated;
grant execute on function public.hj_auth_hook_key() to service_role;

-- Enrich only authorized, opted-in notifications. An event reference avoids copying
-- editorial notes into the mailbox and ties the send to the right article revision.
create or replace function private.hj_alert() returns trigger language plpgsql set search_path='' as $$
declare addr text;msg uuid;ev public.hj_events;action text:=new.kind;locale text;
begin
 if not exists(select from public.hj_preferences where user_id=new.user_id and page='/admin/profile' and choice='mail' and value='on') then return null;end if;
 select lower(email) into addr from public.profiles where id=new.user_id and is_active;
 if addr is null then return null;end if;
 select value into locale from public.hj_preferences where user_id=new.user_id and page='/admin/profile' and choice='language';
 if new.article_id is not null then
   select * into ev from public.hj_events where article_id=new.article_id and kind=new.kind order by created_at desc limit 1;
   if new.kind='submit' and ev.details->>'to'='resubmitted' then action='resubmit';end if;
   if new.kind='published' and exists(select from public.hj_versions where article_id=new.article_id and revision=ev.revision and nullif(trim(body->'editorial'->>'correction'),'') is not null) then action='correction';end if;
 end if;
 insert into public.hj_mail(actor,kind,subject,content,lang,state,send_at)
 values(new.user_id,'notification','Hindustan Janmat · '||replace(action,'_',' '),
   jsonb_build_object('text',new.body,'story',new.article_id,'kind',action)
    || case when ev.id is null then '{}'::jsonb else jsonb_build_object('event',ev.id) end,
   case when locale='hi' then 'hi' else 'en' end,'queued',now()) returning id into msg;
 insert into public.hj_deliveries(message_id,recipient) values(msg,addr);
 return null;
end$$;

create function public.hj_mail_story(_message uuid) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object(
   'number',a.article_number,'headline',coalesce(v.body->>'title',a.title),
   'author',case when m.lang='en' then coalesce(w.name_en,w.name_hi) else w.name_hi end,
   'editor',p.full_name,'category',case when m.lang='en' then coalesce(c.name_en,c.name_hi) else c.name_hi end,
   'at',e.created_at,'deadline',coalesce(e.details->>'deadline',d.deadline::text),
   'release',case when e.kind='schedule' then d.release_at end,
   'published',case when e.kind='published' and a.status='published' and a.trashed_at is null then a.published_at end,
   'feedback',case when e.kind in ('comment','changes','reject') then left(e.note,1200) end)
 from public.hj_mail m join public.hj_events e on e.id=(m.content->>'event')::uuid and e.article_id=(m.content->>'story')::uuid
 join public.hj_desk d on d.article_id=e.article_id join public.articles a on a.id=d.article_id
 left join public.hj_versions v on v.article_id=d.article_id and v.revision=e.revision
 left join public.categories c on c.id=coalesce((v.body->>'category_id')::uuid,a.category_id)
 left join public.authors w on w.id=coalesce((v.body->>'author_id')::uuid,a.author_id)
 left join public.profiles p on p.id=d.reviewer
 where m.id=_message and m.kind='notification' and e.kind not in ('save','quick','note','lock','unlock')
 and private.hj_staff(m.actor) is not null
 and (m.actor in (d.writer,d.reviewer,a.created_by) or private.hj_allowed(m.actor,'assign'))
 and (e.kind<>'deadline' or (d.stage in ('draft','changes_requested') and d.deadline=(e.details->>'deadline')::timestamptz))
$$;

-- These receipts have immutable server-defined copy. Never echo a public submission into an email.
create function private.hj_receipt(_kind text,_email text,_lang text,_actor uuid default null) returns void language plpgsql set search_path='' as $$
declare msg uuid;address text:=lower(btrim(_email));
begin
 if address is null or _kind not in ('contact_receipt','unsubscribe','suspension','removal','invitation_reminder','welcome')
   or exists(select from public.hj_suppression where email=address) then return;end if;
 if _kind='contact_receipt' then
   perform pg_advisory_xact_lock(8756131,hashtext(address));
   if exists(select from public.hj_deliveries d join public.hj_mail m on m.id=d.message_id
     where d.recipient=address and d.updated_at>now()-interval '1 day' and m.content->>'system'=_kind) then return;end if;
 end if;
 insert into public.hj_mail(actor,kind,subject,content,lang,state,send_at)
 values(_actor,'direct','Hindustan Janmat · '||replace(_kind,'_',' '),jsonb_build_object('system',_kind),_lang,'queued',now()) on conflict do nothing returning id into msg;
 if msg is null then return;end if;
 insert into public.hj_deliveries(message_id,recipient) values(msg,address);
end$$;
create function private.hj_mail_activity() returns trigger language plpgsql security definer set search_path='' as $$
declare locale text;
begin
 if tg_table_name='contact_messages' then
   perform private.hj_receipt('contact_receipt',new.email,case when new.message ~ '[ऀ-ॿ]' then 'hi' else 'en' end);
   insert into public.hj_notifications(user_id,kind,body)
    select user_id,'contact','New reader enquiry' from public.user_roles where role in ('super_admin','admin') and private.hj_staff(user_id) is not null;
 elsif tg_table_name='hj_subscribers' then
   if new.status='unsubscribed' and old.status is distinct from new.status then
     perform private.hj_receipt('unsubscribe',new.email,new.lang);
   end if;
 elsif tg_table_name='hj_logins' then
   if exists(select from auth.users where id=new.user_id and invited_at is not null and invited_at>now()-interval '14 days')
      and private.hj_staff(new.user_id) is not null then
     select value into locale from public.hj_preferences where user_id=new.user_id and page='/admin/profile' and choice='language';
     perform private.hj_receipt('welcome',(select email from public.profiles where id=new.user_id),case when locale='hi' then 'hi' else 'en' end,new.user_id);
   end if;
 elsif tg_table_name='user_roles' then
   select value into locale from public.hj_preferences where user_id=old.user_id and page='/admin/profile' and choice='language';
   perform private.hj_receipt('removal',(select email from public.profiles where id=old.user_id),case when locale='hi' then 'hi' else 'en' end,old.user_id);
 elsif tg_table_name='profiles' then
   if old.is_active and not new.is_active and exists(select from public.user_roles where user_id=new.id) then
     select value into locale from public.hj_preferences where user_id=new.id and page='/admin/profile' and choice='language';
     perform private.hj_receipt('suspension',new.email,case when locale='hi' then 'hi' else 'en' end,new.id);
   elsif old.is_active and new.is_active and (new.full_name,new.designation,new.avatar_media_id,new.contact_phone,new.staff_location,new.biography) is distinct from
        (old.full_name,old.designation,old.avatar_media_id,old.contact_phone,old.staff_location,old.biography) then
     insert into public.hj_notifications(user_id,kind,body) values(new.id,'profile','Profile changed');
   end if;
 elsif tg_table_name='hj_events' then
   if new.kind='schedule_failed' then
     insert into public.hj_notifications(user_id,kind,body,article_id)
     select distinct uid,new.kind,'Scheduled publication failed',new.article_id
     from (select scheduled_by as uid from public.hj_desk where article_id=new.article_id
           union select user_id from public.user_roles where role in ('admin','super_admin','managing_editor')) targets
     where private.hj_staff(uid) is not null and not exists(select from public.hj_notifications where user_id=uid and kind=new.kind and article_id=new.article_id and created_at>now()-interval '6 hours');
   elsif new.kind in ('trash','restore_trash') then
     insert into public.hj_notifications(user_id,kind,body,article_id)
       select distinct uid,new.kind,replace(new.kind,'_',' ')||' · #'||a.article_number,new.article_id
       from public.articles a join public.hj_desk d on d.article_id=a.id
       cross join lateral unnest(array[d.writer,d.reviewer,a.created_by]) uid
       where a.id=new.article_id and uid<>new.actor and private.hj_staff(uid) is not null;
   elsif new.kind='save_author' and new.details->>'profile' is not null then
     insert into public.hj_notifications(user_id,kind,body)
     select (new.details->>'profile')::uuid,'author','Author profile updated'
     where private.hj_staff((new.details->>'profile')::uuid) is not null;
   end if;
 end if;
 return null;
end$$;
create trigger hj_welcome_mail after insert on public.hj_logins for each row execute function private.hj_mail_activity();
create trigger hj_removed_mail after delete on public.user_roles for each row execute function private.hj_mail_activity();
create trigger hj_contact_mail after insert on public.contact_messages for each row execute function private.hj_mail_activity();
create trigger hj_consent_mail after update of status on public.hj_subscribers for each row execute function private.hj_mail_activity();
create trigger hj_profile_mail after update on public.profiles for each row execute function private.hj_mail_activity();
create trigger hj_event_mail after insert on public.hj_events for each row when(new.kind in ('schedule_failed','save_author','trash','restore_trash')) execute function private.hj_mail_activity();

create function public.hj_invitation_pending(_uid uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from auth.users u join public.profiles p on u.id=p.id
 where u.id=_uid and u.invited_at between now()-interval '7 days' and now()-interval '24 hours'
 and u.last_sign_in_at is null and u.email_confirmed_at is null and lower(u.email)=lower(p.email)
 and private.hj_staff(u.id) is not null and not exists(select from public.hj_logins where user_id=u.id))
$$;
revoke all on function public.hj_invitation_pending(uuid) from public,anon,authenticated;
grant execute on function public.hj_invitation_pending(uuid) to service_role;
create function public.hj_mail_reminders() returns int language plpgsql security definer set search_path='' as $$
declare task public.hj_desk;n int:=0;person record;
begin
 if not pg_try_advisory_xact_lock(2930113) then return 0;end if;
 for person in
   select u.id,p.email,coalesce(pref.value,'en') as locale from auth.users u
   join public.profiles p on p.id=u.id
   left join public.hj_preferences pref on pref.user_id=u.id and pref.page='/admin/profile' and pref.choice='language'
   where u.invited_at between now()-interval '7 days' and now()-interval '24 hours'
   and public.hj_invitation_pending(u.id)
   and not exists(select from public.hj_mail where actor=u.id and content->>'system'='invitation_reminder')
   order by u.invited_at limit 25 loop
   perform private.hj_receipt('invitation_reminder',person.email,case when person.locale='hi' then 'hi' else 'en' end,person.id);
 end loop;
 for task in select * from public.hj_desk d where d.stage in ('draft','changes_requested') and private.hj_staff(d.writer) is not null
   and d.deadline>now() and d.deadline<=now()+interval '24 hours'
   and not exists(select from public.hj_events e where e.kind='deadline' and e.article_id=d.article_id
      and (e.details->>'deadline')::timestamptz=d.deadline and e.details->>'writer'=d.writer::text)
   order by d.deadline limit 50 for update skip locked loop
   insert into public.hj_events(article_id,revision,kind,details) values(task.article_id,task.revision,'deadline',jsonb_build_object('deadline',task.deadline,'writer',task.writer));
   insert into public.hj_notifications(user_id,kind,article_id,body) values(task.writer,'deadline',task.article_id,'Reporting deadline approaching');
   n=n+1;
 end loop;
 return n;
end$$;

-- Only future direct messages without an attachment or story can be handed to Resend early.
-- Marketing stays in the local outbox for the consent and suppression checks at send time.
create function private.hj_prepare_schedule() returns trigger language plpgsql set search_path='' as $$
begin
 if new.provider_schedule and old.state='draft' and new.state='queued' then
   if new.kind<>'direct' or new.attachment is not null or new.send_at<=now() or new.send_at>now()+interval '30 days'
    or jsonb_array_length(new.content->'articles')>0 then raise exception 'Invalid remote schedule';end if;
   update public.hj_deliveries set available_at=now() where message_id=new.id and status='pending';
 end if;
 return null;
end$$;
create trigger hj_schedule_prepare after update of state on public.hj_mail for each row execute function private.hj_prepare_schedule();

create function public.hj_change_schedule(_actor uuid,_id uuid,_version timestamptz,_at timestamptz,_provider text) returns void language plpgsql set search_path='' as $$
declare m public.hj_mail;
begin
 if not private.hj_allowed(_actor,'manage_newsletters') then raise exception 'Admin required';end if;
 if _at is not null and (_at<=now() or _at>now()+interval '366 days') then raise exception 'Invalid date';end if;
 select * into strict m from public.hj_mail where id=_id and updated_at=_version and send_at>now() and state='queued' for update;
 perform 1 from public.hj_deliveries where message_id=_id for update;
 if not found or m.provider_schedule is distinct from (_provider is not null) or exists(
    select from public.hj_deliveries where message_id=_id and
      (status<>'pending' or provider_id is distinct from _provider or
      (_provider is null and attempts<>0) or (_provider is not null and provider_state is distinct from 'scheduled'))
    ) then raise exception 'Already sending';end if;
 update public.hj_deliveries set
   status=case when _at is null then 'skipped' else 'pending' end,
   provider_state=case when _at is null then 'cancelled' else provider_state end,
   available_at=case when _provider is not null then 'infinity'::timestamptz else coalesce(_at,available_at) end,
   updated_at=clock_timestamp() where message_id=_id;
 update public.hj_mail set state=case when _at is null then 'archived' else 'queued' end,send_at=_at,updated_at=clock_timestamp() where id=_id;
 insert into public.hj_events(actor,kind,details) values(_actor,case when _at is null then 'mail_cancel' else 'mail_reschedule' end,jsonb_build_object('id',_id,'at',_at));
end$$;

-- Store a provider observation exactly once. A snapshot of a multi-recipient failure
-- does not identify an address. Wait for a verified recipient event in that case.
create function public.hj_provider_event(_id text,_provider text,_event text,_to text[]) returns boolean language plpgsql set search_path='' as $$
declare d public.hj_deliveries;state_name text:=substr(_event,7);c jsonb;addresses text[]:=coalesce(_to,'{}');multiple boolean;
begin
 if _id is null or length(_id)>240 or _event not in ('email.sent','email.delivered','email.scheduled','email.delivery_delayed','email.failed','email.bounced','email.complained','email.suppressed','email.opened','email.clicked','email.canceled','email.cancelled') then return true;end if;
 select * into d from public.hj_deliveries where provider_id=_provider for update;
 -- Auth email and other traffic are intentionally absent from the newsroom log.
 if not found then return true;end if;
 update public.hj_deliveries set last_checked_at =clock_timestamp() where id=d.id;
 if exists(select from public.hj_mail_events where id=_id) then return true;end if;
 if d.provider_state='cancelled' then return true;end if;
 if d.status in ('bounced','complained','skipped') and _event in ('email.bounced','email.complained','email.suppressed')
   and not exists(select from unnest(case when cardinality(addresses)=0 then array[d.recipient] else addresses end) x where not exists(select from public.hj_suppression where email=x)) then return true;end if;
 select content into c from public.hj_mail where id=d.message_id;
 multiple=coalesce(jsonb_array_length(c->'to'),0)+coalesce(jsonb_array_length(c->'cc'),0)+coalesce(jsonb_array_length(c->'bcc'),0)>1;
 if multiple and cardinality(addresses)<>1 then addresses=array[''];end if;
 perform public.hj_delivery_event(_id,_provider,_event,addresses);
 if d.status in ('skipped','failed','complained','bounced') then return true;end if;
 if state_name in ('canceled','cancelled') and d.status='pending' then
   update public.hj_deliveries set status='skipped',provider_state='cancelled',updated_at=clock_timestamp() where id=d.id;
   update public.hj_mail set state='archived',send_at=null,updated_at=clock_timestamp() where id=d.message_id and provider_schedule;
 elsif state_name in ('sent','opened','clicked','delivery_delayed') and d.status='pending' then
   update public.hj_deliveries set status='sent',provider_state=state_name,updated_at=clock_timestamp() where id=d.id;
 elsif state_name<>'scheduled' and (d.status<>'delivered' or state_name in ('bounced','complained','clicked','opened')) then
   update public.hj_deliveries set provider_state=state_name where id=d.id;
 end if;
 return true;
end$$;
create function private.hj_attempt_record() returns trigger language plpgsql set search_path='' as $$
begin
 if new.status='sending' and new.attempts>old.attempts then
   insert into public.hj_mail_events(id,delivery,kind) values('attempt/'||gen_random_uuid(),new.id,'attempt.'||new.attempts);
 elsif new.status is distinct from old.status and new.status in ('pending','failed','skipped') and old.status='sending' then
   insert into public.hj_mail_events(id,delivery,kind) values('result/'||gen_random_uuid(),new.id,coalesce(new.provider_state,new.error,new.status));
 end if;
 return null;
end$$;
create trigger hj_attempt_record after update of status,attempts on public.hj_deliveries for each row execute function private.hj_attempt_record();

create or replace function public.hj_mail_counts() returns jsonb language sql stable set search_path='' as $$
 select coalesce(jsonb_object_agg(k,n),'{}') from (
   select case when provider_state='cancelled' then 'cancelled'
          when status='pending' and (provider_state='scheduled' or (available_at>now() and attempts=0)) then 'scheduled'
          else status end k,count(*) n from public.hj_deliveries group by 1
 ) t
$$;
revoke all on function private.hj_receipt(text,text,text,uuid),private.hj_mail_activity(),private.hj_prepare_schedule(),private.hj_attempt_record(),public.hj_mail_story(uuid),public.hj_mail_reminders(),public.hj_change_schedule(uuid,uuid,timestamptz,timestamptz,text),public.hj_provider_event(text,text,text,text[]) from public,anon,authenticated;
grant execute on function private.hj_receipt(text,text,text,uuid),private.hj_mail_activity(),private.hj_prepare_schedule(),private.hj_attempt_record(),public.hj_mail_story(uuid),public.hj_mail_reminders(),public.hj_change_schedule(uuid,uuid,timestamptz,timestamptz,text),public.hj_provider_event(text,text,text,text[]) to service_role;
notify pgrst,'reload schema';
