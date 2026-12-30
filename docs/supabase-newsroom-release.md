# Supabase newsroom release record

These statements came from the connected project's migration history. They are a versioned record for review and provisioning an equivalent environment. Check dependencies and existing versions before use. Do not replay them against the already migrated project.

The media inventory and setting values are data operations specific to each installation. The [newsroom guide](newsroom.md) covers reconciliation and recovery.

## 20261229165655 hindi_story_numbers_history_and_publishing

```sql
-- Additive transition. Requires the existing article_categories / article_locations release.
set local lock_timeout = '4s';
alter table public.articles add column article_number bigint generated always as identity (start with 1001 no cycle),
  add constraint articles_number_key unique(article_number);
grant select(article_number) on public.articles to anon, authenticated;

-- Keep historical rows intact. The old translation RPC runs as invoker and now fails RLS.
create policy hindi_edition on public.articles as restrictive for all to anon, authenticated
  using (language='hi') with check (language='hi');
create index articles_hindi_desk on public.articles (status,updated_at desc,id desc) where language='hi';

create table public.article_aliases(
  kind text not null check(kind in ('uuid','slug')),
  alias text not null,
  article_id uuid not null references public.articles(id) on delete cascade,
  primary key(kind,alias)
);
create index aliases_target on public.article_aliases(article_id);
alter table public.article_aliases enable row level security;
revoke all on public.article_aliases from public,anon,authenticated;
grant select on public.article_aliases to anon, authenticated;
create policy visible_aliases on public.article_aliases for select to anon, authenticated
  using(exists(select 1 from public.articles a where a.id=article_id and a.language='hi' and a.status='published' and a.published_at<=now()));
insert into public.article_aliases select 'slug',slug,id from public.articles where language='hi';
insert into public.article_aliases
  select 'uuid',e.id::text,h.id from public.articles e join public.articles h using(translation_group_id)
  where h.language='hi' and e.language='en' and e.status='published';
insert into public.article_aliases
  select 'slug',e.slug,h.id from public.articles e join public.articles h using(translation_group_id)
  where h.language='hi' and e.language='en' and e.status='published' on conflict do nothing;

create table public.article_revisions(
  revision bigint generated always as identity primary key,
  article_id uuid not null references public.articles(id) on delete cascade,
  saved_at timestamptz not null default now(),
  snapshot jsonb not null
);
create index revisions_by_story on public.article_revisions(article_id,revision desc);
alter table public.article_revisions enable row level security;
revoke all on public.article_revisions from public,anon,authenticated;
grant select on public.article_revisions to authenticated;
create policy editorial_history on public.article_revisions for select to authenticated using
  (public.can_edit_article(article_id) and exists(select 1 from public.articles a where a.id=article_id and a.language='hi'));

create function private.keep_story_history() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op='UPDATE' then
    if new.article_number is distinct from old.article_number then raise exception 'Permanent article number'; end if;
    if old.language='hi' then
      insert into public.article_revisions(article_id,snapshot) values (old.id,
        (to_jsonb(old)-'search_vector'-'translation_group_id'-'language') ||
        jsonb_build_object(
          'categories',array(select category_id from public.article_categories where article_id=old.id),
          'locations',coalesce((select jsonb_agg(to_jsonb(l)-'id'-'created_at'-'updated_at'-'article_id') from public.article_locations l where l.article_id=old.id),'[]'),
          'tags',array(select tag_id from public.article_tags where article_id=old.id),
          'media',array(select media_asset_id from public.article_media where article_id=old.id)));
    end if;
  end if;
  return new;
end $$;
revoke all on function private.keep_story_history() from public, anon, authenticated;
create trigger history_before_update before update on public.articles for each row execute function private.keep_story_history();
create function private.reserve_story_slug() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.language='hi' then
    insert into public.article_aliases(kind,alias,article_id) values('slug',new.slug,new.id) on conflict do nothing;
    if not exists(select 1 from public.article_aliases where kind='slug' and alias=new.slug and article_id=new.id)
      then raise exception 'Reserved historical slug' using errcode='23505'; end if;
  end if;
  return new;
end $$;
revoke all on function private.reserve_story_slug() from public,anon,authenticated;
create trigger reserve_story_slug after insert or update of slug on public.articles for each row execute function private.reserve_story_slug();

-- Legacy required fields get an insert-only compatibility default. Keep existing metadata.
create function private.hindi_name_default() returns trigger language plpgsql set search_path='' as $$
begin
  new.name_en=coalesce(new.name_en,new.name_hi);
  return new;
end $$;
revoke all on function private.hindi_name_default() from public,anon,authenticated;
create trigger hindi_name_default before insert on public.categories for each row execute function private.hindi_name_default();
create trigger hindi_name_default before insert on public.tags for each row execute function private.hindi_name_default();
create trigger hindi_name_default before insert on public.authors for each row execute function private.hindi_name_default();

create function public.save_hindi_article(_article jsonb,_tags uuid[],_media uuid[]) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare target uuid; video uuid; result jsonb;
begin
  if not private.has_staff_role(array['journalist','editor','admin','super_admin']::public.app_role[]) then
    raise exception 'Staff only' using errcode='42501';
  end if;
  if coalesce(_article->>'title','') !~ '[ऀ-ॿ]' or coalesce(_article->>'slug','') !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
     or (_article->>'status'='scheduled' and (_article->>'scheduled_at')::timestamptz<=now())
    then raise exception 'Invalid Hindi article'; end if;
  if _article->>'id' is not null then
    perform 1 from public.articles where id=(_article->>'id')::uuid and language='hi' and public.can_edit_article(id) for update;
    if not found then raise exception 'Article unavailable' using errcode='42501'; end if;
  end if;
  target=public.save_editorial_article((_article-'translation_group_id'-'article_number') || '{"language":"hi"}'::jsonb,_tags,_media);
  if _article ? 'video_id' then
    video=(_article->>'video_id')::uuid;
    if video is not null and not exists(select 1 from public.media_assets where id=video and status='ready' and resource_type='video')
      then raise exception 'Invalid video'; end if;
    delete from public.article_media where article_id=target and purpose='video' and media_asset_id is distinct from video;
    if video is not null then
      insert into public.article_media(article_id,media_asset_id,purpose) values(target,video,'video') on conflict do nothing;
    end if;
  end if;
  select jsonb_build_object('id',id,'article_number',article_number,'updated_at',updated_at,'published_at',published_at) into strict result from public.articles where id=target;
  return result;
end $$;
revoke all on function public.save_hindi_article(jsonb,uuid[],uuid[]) from public,anon;
grant execute on function public.save_hindi_article(jsonb,uuid[],uuid[]) to authenticated;
```

## 20261229165828 hindi_media_catalog_and_search

```sql
set local lock_timeout = '4s';
-- Track names separately from immutable Cloudinary delivery IDs and private originals.
alter table public.media_upload_requests
  add column original_name text check(length(original_name) between 1 and 255),
  add column content_hash text check(content_hash ~ '^[a-f0-9]{64}$');
create sequence private.upload_serial no cycle;
create function public.next_upload_serial() returns bigint language sql security invoker set search_path='' as $$
 select nextval('private.upload_serial') $$;
revoke all on function public.next_upload_serial() from public,anon,authenticated;
grant usage on sequence private.upload_serial to service_role;
grant execute on function public.next_upload_serial() to service_role;
create table public.media_catalog(
  media_id uuid primary key references public.media_assets(id) on delete cascade,
  filename text not null unique check (length(filename) between 1 and 255),
  original_name text,
  title text not null default '' check (length(title)<=300),
  content_hash text check(content_hash ~ '^[a-f0-9]{64}$')
);
alter table public.media_catalog enable row level security;
revoke all on public.media_catalog from public,anon,authenticated;
grant select on public.media_catalog to authenticated;
grant update(filename,title) on public.media_catalog to authenticated;
grant all on public.media_catalog to service_role;
create policy catalog_staff on public.media_catalog for select to authenticated
  using(private.has_staff_role(array['journalist','editor','admin','super_admin']::public.app_role[]));
create policy catalog_editor on public.media_catalog for update to authenticated
  using (exists(select 1 from public.media_assets m where m.id=media_id and m.status='ready' and
  (private.has_staff_role(array['editor','admin','super_admin']::public.app_role[]) or
   (m.uploaded_by=auth.uid() and private.has_staff_role(array['journalist']::public.app_role[])))))
  with check (exists(select 1 from public.media_assets m where m.id=media_id and m.status='ready' and
    lower(right(filename,length(m.format)+1))='.'||lower(m.format) and filename ~ '^[a-z0-9][a-z0-9-]*[.][a-z0-9]+$'));
create index catalog_hash on public.media_catalog(content_hash) where content_hash is not null;
insert into public.media_catalog(media_id,filename,title)
  select id,'janmat-media-'||row_number() over(order by created_at,id)||'.'||lower(format),coalesce(alt_text_hi,'')
  from public.media_assets;
create function private.catalog_uploaded_asset() returns trigger language plpgsql set search_path='' as $$
begin
  insert into public.media_catalog(media_id,filename,original_name,content_hash)
    select new.id,regexp_replace(new.cloudinary_public_id,'^.*/','')||'.'||lower(new.format),r.original_name,r.content_hash
    from public.media_upload_requests r where r.expected_public_id=new.cloudinary_public_id and r.requested_by=new.uploaded_by;
  return new;
end $$;
revoke all on function private.catalog_uploaded_asset() from public,anon,authenticated;
create trigger catalog_upload after insert on public.media_assets for each row execute function private.catalog_uploaded_asset();

create index catalog_trgm on public.media_catalog using gin
  ((lower(filename||' '||coalesce(original_name,'')||' '||title)) extensions.gin_trgm_ops);
create index media_labels_trgm on public.media_assets using gin
  ((lower(coalesce(alt_text_hi,'')||' '||coalesce(caption_hi,'')||' '||coalesce(credit,''))) extensions.gin_trgm_ops) where status='ready';

create function public.edit_media_details(_id uuid,_filename text,_title text,_alt text,_caption text,_credit text) returns void
language plpgsql security invoker set search_path='' as $$
begin
  if length(_alt)>500 or length(_caption)>2000 or length(_credit)>500 then raise exception 'Metadata too long'; end if;
  update public.media_assets set alt_text_hi=_alt,caption_hi=_caption,credit=_credit where id=_id and status='ready';
  if not found then raise exception 'Media unavailable'; end if;
  update public.media_catalog set filename=_filename,title=_title where media_id=_id;
  if not found then raise exception 'No catalog access'; end if;
end $$;
revoke all on function public.edit_media_details(uuid,text,text,text,text,text) from public,anon;
grant execute on function public.edit_media_details(uuid,text,text,text,text,text) to authenticated;

create function public.search_hindi_media(_filters jsonb) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare result jsonb; q text=lower(btrim(coalesce(_filters->>'q',''))); pattern text;
begin
  if not private.has_staff_role(array['journalist','editor','admin','super_admin']::public.app_role[]) then
    raise exception 'Staff only' using errcode='42501'; end if;
  pattern='%'||replace(replace(replace(q,'!','!!'),'%','!%'),'_','!_')||'%';
  with links as (
    select id article_id,featured_media_id media_id from public.articles where featured_media_id is not null
    union select id,social_media_id from public.articles where social_media_id is not null
    union select article_id,media_asset_id from public.article_media
  ), refs as (
    select l.media_id,a.id,a.article_number,a.title,
      (lower(a.title) like pattern escape '!' or a.article_number::text=q or
       exists(select 1 from public.article_categories ac join public.categories c on c.id=ac.category_id where ac.article_id=a.id and lower(c.name_hi) like pattern escape '!') or
       exists(select 1 from public.article_tags atg join public.tags t on t.id=atg.tag_id where atg.article_id=a.id and lower(t.name_hi) like pattern escape '!')) matched,
      ((coalesce(_filters->>'article','')='' or a.article_number::text=_filters->>'article')
       and (coalesce(_filters->>'category','')='' or exists(select 1 from public.article_categories c where c.article_id=a.id and c.category_id=nullif(_filters->>'category','')::uuid))
       and (coalesce(_filters->>'location','')='' or exists(select 1 from public.article_locations g where g.article_id=a.id and
         lower(_filters->>'location') in (lower(g.country),lower(g.state),lower(g.district),lower(g.city))))) filtered
    from links l join public.articles a on a.id=l.article_id where a.language='hi'
  ), usage as (
    select media_id, bool_or(matched) matched,bool_or(filtered) filtered,
      jsonb_agg(jsonb_build_object('number',article_number,'title',title) order by article_number desc) stories
    from refs group by media_id
  ), candidates as (
    select m.id,m.secure_url,m.resource_type,m.bytes,m.width,m.height,m.format,m.created_at,m.uploaded_by,
      m.alt_text_hi,m.caption_hi,m.credit,c.title,c.filename,c.original_name,coalesce(u.stories,'[]') stories,
      (u.media_id is not null or exists(select 1 from public.authors a where a.avatar_media_id=m.id)
       or exists(select 1 from public.profiles p where p.avatar_media_id=m.id)
       or exists(select 1 from public.site_settings s where s.logo_media_id=m.id or s.favicon_media_id=m.id)) as "inUse"
    from public.media_assets m join public.media_catalog c on c.media_id=m.id left join usage u on u.media_id=m.id
    where m.status='ready' and (coalesce(_filters->>'type','all')='all' or m.resource_type=_filters->>'type')
      and (coalesce(_filters->>'article','')||coalesce(_filters->>'category','')||coalesce(_filters->>'location','')='' or u.filtered)
      and (coalesce(_filters->>'uploader','')='' or m.uploaded_by=nullif(_filters->>'uploader','')::uuid)
      and (coalesce(_filters->>'date','')='' or (m.created_at at time zone 'Asia/Kolkata')::date=nullif(_filters->>'date','')::date)
      and m.bytes between coalesce((_filters->>'min')::bigint,0) and coalesce((_filters->>'max')::bigint,52428800)
      and (q='' or lower(c.filename||' '||coalesce(c.original_name,'')||' '||c.title) like pattern escape '!'
        or lower(coalesce(m.alt_text_hi,'')||' '||coalesce(m.caption_hi,'')||' '||coalesce(m.credit,'')) like pattern escape '!'
        or lower(m.cloudinary_public_id) like pattern escape '!' or to_char(m.created_at at time zone 'Asia/Kolkata','YYYY-MM-DD')=q or u.matched)
  ), hits as (
    select * from candidates where coalesce(_filters->>'used','')='' or "inUse"=nullif(_filters->>'used','')::boolean
  )
  select jsonb_build_object('count',(select count(*) from hits),'rows',coalesce((select jsonb_agg(x) from
    (select * from hits order by created_at desc,id limit 20 offset 20*least(10000,greatest(0,(_filters->>'page')::int))) x),'[]')) into result;
  return result;
end $$;
revoke all on function public.search_hindi_media(jsonb) from public,anon;
grant execute on function public.search_hindi_media(jsonb) to authenticated;
```

## 20261229165906 published_story_totals_and_hourly_schedule

```sql
-- Bounded public projection. Never expose individual daily analytics rows.
create table public.article_popularity (
 article_id uuid primary key references public.articles(id) on delete cascade,
 views bigint not null default 0 check(views>=0)
);
alter table public.article_popularity enable row level security;
revoke all on public.article_popularity from public, anon, authenticated;
grant select on public.article_popularity to anon, authenticated;
grant all on public.article_popularity to service_role;
create policy published_totals on public.article_popularity for select to anon,authenticated
using(exists(select 1 from public.articles a where a.id=article_id and a.language='hi' and a.status='published' and a.published_at<=now()));
create function private.update_story_total() returns trigger language plpgsql set search_path='' as $$
begin
 insert into public.article_popularity(article_id,views) values(new.article_id,new.view_count)
 on conflict(article_id) do update set views=greatest(0,public.article_popularity.views+excluded.views-coalesce(old.view_count,0));
 return new;
end $$;
revoke all on function private.update_story_total() from public,anon,authenticated;
create trigger total_after_count after insert or update of view_count on public.article_view_stats
 for each row execute function private.update_story_total();
insert into public.article_popularity(article_id,views)
 select article_id,sum(view_count) from public.article_view_stats group by article_id;

do $$ begin
 if not exists(select 1 from public.articles where status='scheduled') and exists(
  select 1 from cron.job where jobname='hindustan-janmat-publish-due' and schedule='0 * * * *'
  and command='SELECT public.publish_due_articles();' and not active) then
  perform cron.alter_job((select jobid from cron.job where jobname='hindustan-janmat-publish-due'), active:=true);
 end if;
end $$;
```

## 20261230042829 cloudinary_calendar_asset_folders

```sql
-- Expand accepted paths for rolling upgrades. Existing requests and tombstones remain valid.
alter table public.media_assets add constraint media_assets_calendar_path
  check (folder ~ '^HindustanJanmat/[0-9]{4}/(January|February|March|April|May|June|July|August|September|October|November|December)$' or folder like 'hindustan-janmat/%');
alter table public.media_assets drop constraint media_assets_folder_check;
alter table public.media_assets rename constraint media_assets_calendar_path to media_assets_folder_check;
alter table public.media_upload_requests add constraint media_upload_requests_calendar_path
  check (folder ~ '^HindustanJanmat/[0-9]{4}/(January|February|March|April|May|June|July|August|September|October|November|December)$' or folder like 'hindustan-janmat/%');
alter table public.media_upload_requests drop constraint media_upload_requests_folder_check;
alter table public.media_upload_requests rename constraint media_upload_requests_calendar_path to media_upload_requests_folder_check;
```

## 20261230044142 recoverable_hindi_article_trash

```sql
set local lock_timeout='4s';
-- A recoverable trash state keeps the story number, revisions and every foreign key.
alter table public.articles add column trashed_at timestamptz,
  add constraint trash_requires_archive check (trashed_at is null or status='archived'),
  add constraint hindi_headline check(language <> 'hi' or title ~ '[ऄ-ह]');
grant select(trashed_at) on public.articles to authenticated;
create function private.protect_article_trash() returns trigger language plpgsql set search_path='' as $$
begin
 if new.trashed_at is not null or (tg_op='UPDATE' and old.trashed_at is not null) then
   if not private.has_staff_role(array['admin','super_admin']::public.app_role[]) then
     raise exception 'Admin required for trash' using errcode='42501';
   end if;
   if tg_op='INSERT' or (old.trashed_at is not null and (new.trashed_at is not null or new.status<>'draft')) then
     raise exception 'Restore the article to drafts first';
   end if;
 end if;
 return new;
end $$;
revoke all on function private.protect_article_trash() from public,anon,authenticated;
create trigger protect_article_trash before insert or update on public.articles
 for each row execute function private.protect_article_trash();
```
