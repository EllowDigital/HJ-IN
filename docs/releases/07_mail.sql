-- All addresses, consent, message snapshots and provider events stay server-side.
create table public.hj_subscribers(
 id uuid primary key default gen_random_uuid(),email text unique not null check(email=lower(trim(email)) and length(email) between 3 and 254),
 status text not null default 'pending' check(status in ('pending','active','unsubscribed','suppressed')),
 lang text default 'hi' not null check(lang in ('hi','en')), categories uuid[] not null default '{}',
 pending_id uuid,pending_lang text,pending_categories uuid[],requested_at timestamptz,cycle uuid not null default gen_random_uuid(),created_at timestamptz not null default now(),updated_at timestamptz not null default now());
create index hj_segments on public.hj_subscribers(lang,status);
create table public.hj_consent(id uuid primary key default gen_random_uuid(),subscriber uuid not null references public.hj_subscribers,kind text not null,source text not null,created_at timestamptz not null default now(),details jsonb default '{}');
create index hj_consent_history on public.hj_consent(subscriber,created_at);
create table public.hj_suppression(email text primary key,reason text not null,created_at timestamptz default now());
create table public.hj_mail(
 id uuid primary key default gen_random_uuid(),actor uuid references public.profiles,kind text not null check(kind in ('direct','daily','weekly','breaking','custom','confirmation','notification','template','test')),
 subject text not null,content jsonb not null,lang text not null check(lang in ('hi','en')),
 state text not null check(state in ('draft','queued','archived','template')),send_at timestamptz,created_at timestamptz default clock_timestamp(),updated_at timestamptz default clock_timestamp(),attachment uuid references public.media_assets on delete restrict);
create index hj_mail_time on public.hj_mail(updated_at desc);
create table public.hj_deliveries(
 id uuid primary key default gen_random_uuid(),message_id uuid not null references public.hj_mail,subscriber uuid references public.hj_subscribers,cycle uuid,recipient text not null,
 status text not null default 'pending' check(status in ('pending','sending','sent','delivered','failed','bounced','complained','skipped')),
 provider_id text unique,attempts int not null default 0,error text,available_at timestamptz not null default now(),started_at timestamptz,updated_at timestamptz not null default now(),unique(message_id,recipient));
create index hj_mail_due on public.hj_deliveries(available_at) where status in ('pending','sending');
create index hj_mail_status on public.hj_deliveries(status);
create table public.hj_mail_events(id text primary key,delivery uuid not null references public.hj_deliveries,kind text not null,created_at timestamptz not null default clock_timestamp());
create index hj_delivery_history on public.hj_mail_events(delivery,created_at);
create table public.hj_mail_limits(slot int primary key,window_at timestamptz not null,hits int not null);
do $$declare t text;begin
 foreach t in array array['hj_mail','hj_consent','hj_subscribers','hj_suppression','hj_deliveries','hj_mail_events','hj_mail_limits'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant select,insert,update on public.%I to service_role',t);
 end loop;
end$$;
revoke update on public.hj_mail_events,public.hj_consent from service_role;

create function public.hj_subscribe(_email text,_lang text,_categories uuid[],_slot int,_actor uuid default null) returns void language plpgsql set search_path='' as $$
declare n int;s public.hj_subscribers;msg uuid;conf uuid:=gen_random_uuid();
begin
 if _actor is null then
 insert into public.hj_mail_limits values(_slot,date_trunc('hour',now()),1)
 on conflict(slot) do update set hits=case when hj_mail_limits.window_at=excluded.window_at then least(9,hj_mail_limits.hits+1) else 1 end,window_at=excluded.window_at returning hits into n;
 if n>8 then return;end if;
 elsif not private.hj_allowed(_actor,'manage_newsletters') then raise exception 'Admin required';end if;
 if exists(select from public.hj_suppression where email=_email) then return;end if;
 if _lang not in ('hi','en') or cardinality(_categories)>30 or exists(select from unnest(_categories) x where not exists(select from public.categories where id=x and is_active)) then raise exception 'Invalid selection';end if;
 insert into public.hj_subscribers(email) values(_email) on conflict do nothing;
 select * into strict s from public.hj_subscribers where email=_email for update;
 if s.status='suppressed' or (_actor is not null and s.status<>'pending') or s.requested_at>now()-interval '1 hour' then return;end if;
 update public.hj_subscribers set pending_id=conf,pending_lang=_lang,pending_categories=_categories,requested_at=now(),updated_at=now() where id=s.id;
 insert into public.hj_consent(subscriber,kind,source,details) values(s.id,'requested',coalesce(_actor::text,'reader'),jsonb_build_object('lang',_lang,'categories',_categories));
 insert into public.hj_mail(actor,kind,subject,content,lang,state,send_at) values(_actor,'confirmation',case when _lang='hi' then 'सदस्यता की पुष्टि करें' else 'Confirm your newsletter preferences' end,'{}',_lang,'queued',now()) returning id into msg;
 insert into public.hj_deliveries(message_id,subscriber,cycle,recipient) values(msg,s.id,conf,s.email);
end$$;
create function public.hj_consent_action(_id uuid,_cycle uuid,_action text) returns boolean language plpgsql set search_path='' as $$
declare s public.hj_subscribers;
begin
 select * into s from public.hj_subscribers where id=_id for update;
 if not found or _cycle is null or s.status='suppressed' then return false;end if;
 if _action='confirm' and s.pending_id=_cycle and s.requested_at>now()-interval '48 hours' and not exists(select from public.hj_suppression where email=s.email) then
 update public.hj_subscribers set status='active',lang=pending_lang,categories=pending_categories,cycle=_cycle,pending_id=null,updated_at=now() where id=s.id;
 elsif _action='unsubscribe' and s.cycle=_cycle then
 if s.status='unsubscribed' then return true;end if;
 update public.hj_subscribers set status='unsubscribed',pending_id=null,updated_at=now() where id=s.id;
 else return false;end if;
 insert into public.hj_consent(subscriber,kind,source,details) values(s.id,_action,'signed link',jsonb_build_object('lang',s.pending_lang,'categories',s.pending_categories));
 return true;
end$$;

create function public.hj_send(_actor uuid,_id uuid,_version timestamptz,_at timestamptz) returns int language plpgsql set search_path='' as $$
declare m public.hj_mail;n int;category uuid;dest text;
begin
 if not private.hj_allowed(_actor,'manage_newsletters') then raise exception 'Admin required';end if;
 select * into strict m from public.hj_mail where id=_id and state='draft' and updated_at=_version for update;
 if _at is null or _at>now()+interval '366 days' then raise exception 'Invalid schedule';end if;
 if m.kind in ('direct','test') then
 dest=m.content->'to'->>0;if dest is null then raise exception 'Address required';end if;
 insert into public.hj_deliveries(message_id,recipient,available_at) values(_id,dest,_at);
 elsif m.kind in ('daily','weekly','custom','breaking') then
 category=(m.content->>'category')::uuid;
 insert into public.hj_deliveries(message_id,recipient,subscriber,cycle,available_at)
 select _id,s.email,s.id,s.cycle,_at from public.hj_subscribers s where s.status='active' and s.lang=m.lang
 and (cardinality(s.categories)=0 or category=any(s.categories))
 and not exists(select from public.hj_suppression where email=s.email);
 else raise exception 'Invalid message kind';end if;
 get diagnostics n=row_count;
 if n<1 then raise exception 'No subscribers match';end if;
 update public.hj_mail set state='queued',send_at=_at,updated_at=clock_timestamp() where id=m.id;
 insert into public.hj_events(actor,kind,details) values(_actor,'queue_mail',jsonb_build_object('id',_id,'recipients',n,'at',_at));
 return n;
end$$;
create function public.hj_claim_delivery() returns jsonb language plpgsql set search_path='' as $$
declare job public.hj_deliveries;m public.hj_mail;s public.hj_subscribers;block boolean;
begin
 -- A rolling database guard limits all workers combined.
 if not pg_try_advisory_xact_lock(18954142) then return null;end if;
 if exists(select from public.hj_mail_limits where slot=-1 and window_at>clock_timestamp()-interval '600 milliseconds') then return null;end if;
 for job in select * from public.hj_deliveries where status in ('pending','sending') and available_at<=clock_timestamp() order by available_at,id limit 25 for update skip locked loop
 select * into strict m from public.hj_mail where id=job.message_id;
 block=m.state<>'queued' or exists(select from public.hj_suppression where email=job.recipient or email in (select jsonb_array_elements_text(m.content->'to') union select jsonb_array_elements_text(m.content->'cc') union select jsonb_array_elements_text(m.content->'bcc')));
 if job.subscriber is not null then
 select * into strict s from public.hj_subscribers where id=job.subscriber;
 if m.kind='confirmation' then block=block or s.pending_id is distinct from job.cycle or s.requested_at<now()-interval '48 hours';
 else block=block or s.status<>'active' or s.lang<>m.lang or s.cycle is distinct from job.cycle or (cardinality(s.categories)>0 and not coalesce((m.content->>'category')::uuid=any(s.categories),false));end if;
 end if;
 if m.kind='notification' then block=block or private.hj_staff(m.actor) is null or not exists(select from public.hj_preferences where user_id=m.actor and page='/admin/profile' and choice='mail' and value='on');end if;
 if block then update public.hj_deliveries set status='skipped',updated_at=clock_timestamp() where id=job.id;continue;end if;
 if job.attempts>=5 or job.started_at<now()-interval '23 hours' then update public.hj_deliveries set status='failed',error='Retry window closed',updated_at=clock_timestamp() where id=job.id;continue;end if;
 insert into public.hj_mail_limits values(-1,clock_timestamp(),1) on conflict(slot) do update set window_at=excluded.window_at;
 update public.hj_deliveries set status='sending',attempts=attempts+1,started_at=coalesce(started_at,clock_timestamp()),available_at=clock_timestamp()+interval '3 minutes',updated_at=clock_timestamp() where id=job.id returning * into job;
 return jsonb_build_object('job',to_jsonb(job),'message',to_jsonb(m));
 end loop;
 return null;
end$$;
create function public.hj_delivery_event(_id text,_provider text,_event text,_to text[] default '{}') returns boolean language plpgsql set search_path='' as $$
declare d public.hj_deliveries; target text;affected text[];
begin
 select * into d from public.hj_deliveries where provider_id=_provider for update;
 if not found then return false;end if;
 insert into public.hj_mail_events(id,delivery,kind) values(_id,d.id,_event) on conflict do nothing;
 if not found then return true;end if;
 target=case _event when 'email.bounced' then 'bounced' when 'email.complained' then 'complained' when 'email.delivered' then 'delivered' when 'email.failed' then 'failed' when 'email.suppressed' then 'skipped' else null end;
 if target is not null and d.status not in ('bounced','complained') and (d.status<>'delivered' or target in ('bounced','complained')) then
 update public.hj_deliveries set status=target,updated_at=clock_timestamp() where id=d.id;end if;
 if target in ('bounced','complained','skipped') then
 -- Intersect provider destinations with the immutable envelope. Never infer an
 -- unrelated address from the event or suppress the first To for a CC bounce.
 select array_agg(distinct address) into affected from public.hj_mail m
 cross join lateral (
   select d.recipient as address union select jsonb_array_elements_text(m.content->'to')
   union select jsonb_array_elements_text(m.content->'cc')
   union select jsonb_array_elements_text(m.content->'bcc')
 ) candidates
 where m.id=d.message_id and (address=any(_to) or (cardinality(_to)=0 and address=d.recipient));
 insert into public.hj_suppression(email,reason) select unnest(affected),_event on conflict do nothing;
 update public.hj_subscribers set status='suppressed',pending_id=null,updated_at=now() where email=any(affected);
 insert into public.hj_consent(subscriber,kind,source) select id,target,'provider' from public.hj_subscribers where email=any(affected);
 end if;
 return true;
end$$;

create function private.hj_alert() returns trigger language plpgsql set search_path='' as $$
declare addr text;msg uuid;
begin
 if not exists(select from public.hj_preferences where user_id=new.user_id and page='/admin/profile' and choice='mail' and value='on') then return null;end if;
 select lower(email) into addr from public.profiles where id=new.user_id and is_active;
 if addr is null then return null;end if;
 insert into public.hj_mail(actor,kind,subject,content,lang,state,send_at) values(new.user_id,'notification','Hindustan Janmat · '||replace(new.kind,'_',' '),jsonb_build_object('text',new.body,'story',new.article_id),'en','queued',now()) returning id into msg;
 insert into public.hj_deliveries(message_id,recipient) values(msg,addr);
 return null;
end$$;
create trigger hj_alert after insert on public.hj_notifications for each row execute function private.hj_alert();

create function public.hj_mail_counts() returns jsonb language sql stable set search_path='' as $$
 select coalesce(jsonb_object_agg(k,n),'{}') from (select case when status='pending' and available_at>now() and attempts=0 then 'scheduled' else status end k,count(*) n from public.hj_deliveries group by 1) t
$$;
revoke all on function private.hj_alert(),public.hj_mail_counts(),public.hj_delivery_event(text,text,text,text[]),public.hj_claim_delivery(),public.hj_send(uuid,uuid,timestamptz,timestamptz),public.hj_consent_action(uuid,uuid,text),public.hj_subscribe(text,text,uuid[],int,uuid) from public,anon,authenticated;
grant execute on function private.hj_alert(),public.hj_mail_counts(),public.hj_delivery_event(text,text,text,text[]),public.hj_claim_delivery(),public.hj_send(uuid,uuid,timestamptz,timestamptz),public.hj_consent_action(uuid,uuid,text),public.hj_subscribe(text,text,uuid[],int,uuid) to service_role;
