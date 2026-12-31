-- Privileged aggregation only. Keep working headlines out of the live article.
alter table public.hj_desk add column working_title text;
update public.hj_desk d set working_title=coalesce(
 (select body->>'title' from public.hj_versions v where v.article_id=d.article_id and v.revision=d.revision), a.title)
from public.articles a where a.id=d.article_id;
create function private.hj_working_title() returns trigger
language plpgsql set search_path='' as $$
begin
 select coalesce(v.body->>'title',a.title) into new.working_title
 from public.articles a left join public.hj_versions v on v.article_id=a.id and v.revision=new.revision
 where a.id=new.article_id;
 return new;
end$$;
revoke all on function private.hj_working_title() from public,anon,authenticated;
grant execute on function private.hj_working_title() to service_role;
create trigger hj_working_title before insert or update of revision on public.hj_desk
for each row execute function private.hj_working_title();
create index hj_deadlines on public.hj_desk(deadline) where deadline is not null;

-- The calendar uses newsroom time regardless of the server or browser timezone.
create function public.hj_plan(_actor uuid,_month date,_page int) returns jsonb
language plpgsql stable set search_path='' as $$
declare first_day timestamptz; last_day timestamptz; result jsonb;
begin
 if not private.hj_allowed(_actor,'assign') or _page not between 0 and 10000 or extract(day from _month)<>1
 then raise exception 'Planner requires an assigning editor' using errcode='42501';end if;
 first_day=_month::timestamp at time zone 'Asia/Kolkata';
 last_day=(_month+interval '1 month') at time zone 'Asia/Kolkata';
 with dates as (
  select d.article_id,d.writer,d.deadline as at_time,'deadline' as kind
   from public.hj_desk d where d.deadline>=first_day and d.deadline<last_day
   and d.stage not in ('published','unpublished','archived','rejected','withdrawn','scheduled')
  union all
  select d.article_id,d.writer,coalesce(d.release_at,a.scheduled_at),'scheduled'
   from public.hj_desk d join public.articles a on a.id=d.article_id where d.stage='scheduled'
   and coalesce(d.release_at,a.scheduled_at)>=first_day and coalesce(d.release_at,a.scheduled_at)<last_day
  union all
  select a.id,d.writer,a.published_at,'published' from public.articles a join public.hj_desk d on d.article_id=a.id
   where a.status='published' and (a.language='hi' or a.edition_ready) and a.published_at>=first_day and a.published_at<last_day
 ), entries as (
  select t.*,a.article_number as number,case when t.kind='published' then a.title else d.working_title end as title,
   coalesce(p.full_name,'Unassigned') as name
   from dates t join public.articles a on a.id=t.article_id join public.hj_desk d on d.article_id=a.id
   left join public.profiles p on p.id=t.writer where a.trashed_at is null
 ), batch as (
  select * from entries order by at_time,article_id,kind offset _page*30 limit 30
 ), staff as (
  select name,writer,count(*) filter(where kind='published') as published,
    count(*) filter(where kind='scheduled') as scheduled,count(*) filter(where kind='deadline') as deadlines,
    count(*) filter(where kind='deadline' and at_time<now()) as overdue
   from entries group by writer,name
 )
 select jsonb_build_object('total',(select count(*) from entries),
  'rows',coalesce((select jsonb_agg(batch order by at_time,article_id,kind) from batch),'[]'),
  'team',coalesce((select jsonb_agg(staff order by overdue desc,name,writer) from staff),'[]')) into result;
 return result;
end$$;

create function public.hj_announce(_actor uuid,_id uuid,_body text) returns int language plpgsql set search_path='' as $$
declare n int;
begin
 perform pg_advisory_xact_lock_shared(827346219);
 if not private.hj_allowed(_actor,'manage_users') or coalesce(length(trim(_body)),0) not between 1 and 1000
 then raise exception 'Announcement denied' using errcode='42501';end if;
 insert into public.hj_events(id,actor,kind,note) values(_id,_actor,'announcement',trim(_body)) on conflict do nothing;
 if not found then return 0;end if;
 insert into public.hj_notifications(user_id,kind,body)
 select r.user_id,'announcement',trim(_body) from public.user_roles r where private.hj_staff(r.user_id) is not null;
 get diagnostics n=row_count;
 return n;
end$$;

-- Count unique deliveries with provider events, never infer an open from a send.
create function public.hj_message_stats(_id uuid) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object(
  'delivered',count(*) filter(where status='delivered'),
  'failed',count(*) filter(where status in ('bounced','failed','complained')),
  'opens',count(*) filter(where exists(select from public.hj_mail_events e where e.delivery=d.id and e.kind='email.opened')),
  'clicks',count(*) filter(where exists(select from public.hj_mail_events e where e.delivery=d.id and e.kind='email.clicked')))
 from public.hj_deliveries d where d.message_id=_id
$$;
revoke all on function public.hj_plan(uuid,date,int),public.hj_announce(uuid,uuid,text),public.hj_message_stats(uuid) from public,anon,authenticated;
grant execute on function public.hj_plan(uuid,date,int),public.hj_announce(uuid,uuid,text),public.hj_message_stats(uuid) to service_role;
notify pgrst,'reload schema';
