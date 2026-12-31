-- Run as one transaction after the roles and ownership release.
set local lock_timeout='4s';
create unique index hj_one_profile on public.authors(profile_id) where profile_id is not null;
create unique index hj_author_handle on public.authors(lower(slug));
alter table public.authors add column public_profile jsonb not null default '{}',add column merged_into uuid references public.authors,add column verified boolean not null default false;
grant select(public_profile,merged_into,verified) on public.authors to anon;
create table public.hj_contacts(author_id uuid primary key references public.authors on delete cascade,email text,show_email boolean not null default false);
create table public.article_authors(article_id uuid references public.articles on delete cascade,author_id uuid references public.authors,position int not null check(position>=0),credit text not null check(credit in ('primary','coauthor','contributor','reporting','editorial','photo','video','agency','translation')),visible boolean not null,primary key(article_id,author_id),unique(article_id,position),check((position=0)=(credit='primary')),check(position>0 or visible));
create index hj_author_articles on public.article_authors(author_id,article_id) where visible;
insert into public.article_authors select id,author_id,0,'primary',true from public.articles where author_id is not null;
alter table public.articles add column edition_ready boolean not null default false,add column editorial jsonb not null default '{}';
grant select(edition_ready,editorial) on public.articles to anon;
-- Older English copies stay hidden until explicitly approved and released.
alter policy hindi_edition on public.articles using (language='hi' or edition_ready or (select auth.uid()) is not null) with check(false);
create table public.hj_desk(
 article_id uuid primary key references public.articles on delete cascade,
 stage text not null check(stage in ('draft','submitted','under_review','changes_requested','resubmitted','approved','scheduled','published','rejected','on_hold','withdrawn','unpublished','archived')),
 revision bigint not null default 0,approved_revision bigint,reviewed_by uuid references public.profiles,approved_by uuid references public.profiles,published_by uuid references public.profiles,
 writer uuid references public.profiles,reviewer uuid references public.profiles,priority text not null default 'normal' check(priority in ('low','normal','high','urgent')),deadline timestamptz,
 checked boolean not null default false,release_at timestamptz,scheduled_by uuid references public.profiles,override_note text,
 lock_owner uuid references public.profiles,lock_until timestamptz,
 updated_at timestamptz not null default clock_timestamp());
create index hj_queue on public.hj_desk(stage,deadline);
create index hj_review on public.hj_desk(reviewer,stage);
create index hj_writing on public.hj_desk(writer,stage);
create index hj_due on public.hj_desk(release_at) where stage='scheduled';
create table public.hj_versions(article_id uuid references public.hj_desk on delete cascade,revision bigint,actor uuid not null references public.profiles,body jsonb not null,saved_at timestamptz not null default clock_timestamp(),primary key(article_id,revision));
create table public.hj_version_media(article_id uuid,revision bigint,media_id uuid references public.media_assets on delete restrict,foreign key(article_id,revision) references public.hj_versions on delete cascade,primary key(article_id,revision,media_id));
create index hj_protected_files on public.hj_version_media(media_id);
create function private.hj_protect_work() returns trigger language plpgsql set search_path='' as $$
begin
 if new.status<>'ready' and exists(select from public.hj_version_media where media_id=old.id) then raise exception 'Media in an editorial version';end if;return new;
end$$;
create trigger hj_work_media before update of status on public.media_assets for each row execute function private.hj_protect_work();
insert into public.hj_desk(article_id,stage,writer,updated_at) select id,case when language='en' and status='published' and not edition_ready then 'draft' when status='in_review' then 'submitted' else status::text end,created_by,updated_at from public.articles;
do $$declare t text;begin
 foreach t in array array['hj_contacts','article_authors','hj_desk','hj_versions','hj_version_media'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated',t);
  execute format('grant select,insert,update,delete on public.%I to service_role',t);
 end loop;
end$$;
revoke update,delete,truncate on public.hj_versions from service_role;
grant select on public.article_authors to anon,authenticated;
create policy public_credits on public.article_authors for select to anon,authenticated using(visible and exists(select from public.articles a where a.id=article_id and a.status='published' and a.published_at<=now() and (a.language='hi' or a.edition_ready)));
-- Keep historical bylines accessible without exposing staff IDs or private addresses.
create policy credited_profiles on public.authors for select to anon,authenticated using(exists(select from public.article_authors c where c.author_id=authors.id));
grant select on public.hj_desk to authenticated;
create policy assigned_desk on public.hj_desk for select to authenticated using(private.has_staff_role(array['admin','super_admin','managing_editor']::public.app_role[]) or ((writer=(select auth.uid()) or reviewer=(select auth.uid())) and private.has_staff_role(array['editor','journalist']::public.app_role[])));
alter policy articles_editor_read on public.articles using(private.has_staff_role(array['admin','super_admin','managing_editor']::public.app_role[]) or (private.has_staff_role(array['editor','journalist']::public.app_role[]) and (created_by=(select auth.uid()) or exists(select from public.hj_desk d where d.article_id=articles.id))));
alter policy articles_public on public.articles using (status='published' and published_at<=now() and (scheduled_at is null or scheduled_at<=now()) and (language='hi' or edition_ready));
revoke insert,update,delete on public.articles,public.article_authors,public.article_categories,public.article_tags,public.article_locations,public.article_media,public.article_translation_groups,public.authors from anon,authenticated;
alter policy editorial_history on public.article_revisions using (exists(select from public.hj_desk d where d.article_id=article_revisions.article_id));
revoke execute on function public.create_article_translation(uuid),public.save_editorial_article(jsonb,uuid[],uuid[]),public.save_hindi_article(jsonb,uuid[],uuid[]) from public,authenticated,anon;
-- Writes through older link RPCs cannot modify the materialized edition.
create or replace function public.can_edit_article(_article_id uuid) returns boolean language sql stable set search_path='' as $$
 select exists(select from public.hj_desk where article_id=_article_id)
$$;
-- Preserve the old normalization logic in a service-only, actor-bound writer.
CREATE OR REPLACE FUNCTION private.hj_apply(_actor uuid,_article jsonb, _tags uuid[], _media uuid[])
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE a public.articles; target uuid; group_id uuid; old_version timestamptz; selected uuid[]; loc jsonb; coverage text;
BEGIN
 target=coalesce((_article->>'id')::uuid,gen_random_uuid());
 SELECT updated_at,translation_group_id INTO old_version,group_id FROM public.articles WHERE id=target FOR UPDATE;
 IF FOUND AND (_article->>'expected_updated_at')::timestamptz IS DISTINCT FROM old_version THEN RAISE EXCEPTION 'Article changed elsewhere. Reload before saving.'; END IF;
 IF group_id IS NULL THEN group_id=(_article->>'translation_group_id')::uuid; IF group_id IS NULL THEN INSERT INTO public.article_translation_groups(created_by) VALUES(_actor) RETURNING id INTO group_id; END IF; END IF;
 a=jsonb_populate_record(NULL::public.articles,_article);
 coverage=coalesce(a.coverage_level,CASE a.location_scope WHEN 'state' THEN 'state' WHEN 'city' THEN 'local' ELSE 'none' END);
 IF _article ? 'locations' THEN
  IF jsonb_typeof(_article->'locations') <> 'array' OR jsonb_array_length(_article->'locations')>20 THEN RAISE EXCEPTION 'Choose at most 20 coverage locations.'; END IF;
  IF coverage <> 'none' AND jsonb_array_length(_article->'locations')=0 THEN RAISE EXCEPTION 'Add a coverage location.'; END IF;
  IF coverage='none' AND jsonb_array_length(_article->'locations')>0 THEN RAISE EXCEPTION 'No-specific-coverage articles cannot have locations.'; END IF;
  FOR loc IN SELECT value FROM jsonb_array_elements(_article->'locations') LOOP
   IF coalesce(btrim(loc->>'country'),'')='' OR (coverage IN ('state','district','local') AND coalesce(btrim(loc->>'state'),'')='') OR (coverage='district' AND coalesce(btrim(loc->>'district'),'')='') OR (coverage='local' AND coalesce(btrim(loc->>'city'),'')='') THEN RAISE EXCEPTION 'Complete the required coverage fields.'; END IF;
  END LOOP;
 END IF;
 IF _article ? 'secondary_categories' THEN
  IF jsonb_typeof(_article->'secondary_categories') <> 'array' OR jsonb_array_length(_article->'secondary_categories')>20 THEN RAISE EXCEPTION 'Choose at most 20 secondary categories.'; END IF;
  SELECT array_agg(DISTINCT value::uuid) INTO selected FROM jsonb_array_elements_text(_article->'secondary_categories');
  IF EXISTS(SELECT 1 FROM unnest(coalesce(selected,'{}'::uuid[])) x WHERE NOT EXISTS(SELECT 1 FROM public.categories c WHERE c.id=x AND c.is_active)) THEN RAISE EXCEPTION 'Choose active secondary categories.'; END IF;
 END IF;
 INSERT INTO public.articles(id,translation_group_id,language,title,subtitle,slug,excerpt,content,featured_media_id,social_media_id,category_id,author_id,status,is_featured,is_breaking,seo_title,seo_description,published_at,scheduled_at,location_scope,location_state,location_city,coverage_level,created_by,updated_by)
 VALUES(target,group_id,a.language,a.title,a.subtitle,a.slug,a.excerpt,a.content,a.featured_media_id,a.social_media_id,a.category_id,a.author_id,a.status,coalesce(a.is_featured,false),coalesce(a.is_breaking,false),a.seo_title,a.seo_description,a.published_at,a.scheduled_at,coalesce(a.location_scope,'none'),a.location_state,a.location_city,coverage,_actor,_actor)
 ON CONFLICT(id) DO UPDATE SET language=excluded.language,title=excluded.title,subtitle=excluded.subtitle,slug=excluded.slug,excerpt=excluded.excerpt,content=excluded.content,featured_media_id=excluded.featured_media_id,social_media_id=excluded.social_media_id,category_id=excluded.category_id,author_id=excluded.author_id,status=excluded.status,is_featured=excluded.is_featured,is_breaking=excluded.is_breaking,seo_title=excluded.seo_title,seo_description=excluded.seo_description,published_at=excluded.published_at,scheduled_at=excluded.scheduled_at,location_scope=excluded.location_scope,location_state=excluded.location_state,location_city=excluded.location_city,coverage_level=CASE WHEN _article ? 'coverage_level' THEN excluded.coverage_level ELSE public.articles.coverage_level END,updated_by=_actor;
 IF _article ? 'secondary_categories' THEN
  DELETE FROM public.article_categories WHERE article_id=target AND category_id<>a.category_id;
  INSERT INTO public.article_categories(article_id,category_id) SELECT target,x FROM unnest(coalesce(selected,'{}'::uuid[])) x WHERE x<>a.category_id ON CONFLICT DO NOTHING;
 END IF;
 IF _article ? 'locations' THEN
  DELETE FROM public.article_locations WHERE article_id=target;
  INSERT INTO public.article_locations(article_id,country,state,district,city) SELECT DISTINCT target,btrim(value->>'country'),nullif(btrim(value->>'state'),''),nullif(btrim(value->>'district'),''),nullif(btrim(value->>'city'),'') FROM jsonb_array_elements(_article->'locations');
 END IF;
 DELETE FROM public.article_tags WHERE article_id=target;
 INSERT INTO public.article_tags(article_id,tag_id) SELECT target,x FROM (SELECT DISTINCT unnest(_tags) x) tags;
 RETURN target;
END; $function$
;
revoke all on function private.hj_apply(uuid,jsonb,uuid[],uuid[]) from public,anon,authenticated;
grant execute on function private.hj_apply(uuid,jsonb,uuid[],uuid[]) to service_role;
create function private.hj_credit(_id uuid,_credits jsonb) returns void language plpgsql set search_path='' as $$
begin
 delete from public.article_authors where article_id=_id;
 insert into public.article_authors(article_id,author_id,position,credit,visible)
 select _id,(c->>'id')::uuid,i-1,c->>'kind',(c->>'visible')::boolean from jsonb_array_elements(_credits) with ordinality x(c,i);
end$$;
create function private.hj_publish(_id uuid,_actor uuid,_when timestamptz) returns void language plpgsql set search_path='' as $$
declare d public.hj_desk; a public.articles; b jsonb; video uuid;
begin
 select * into strict d from public.hj_desk where article_id=_id for update;
 select * into strict a from public.articles where id=_id and trashed_at is null for update;
 select body into strict b from public.hj_versions where article_id=_id and revision=d.revision;
 if d.stage='scheduled' and (d.scheduled_by is distinct from _actor or not private.hj_allowed(_actor,'schedule')) then raise exception 'Scheduler access changed';end if;
 if not private.hj_allowed(_actor,'publish') or (d.approved_revision is distinct from d.revision and not (private.hj_allowed(_actor,'assign_authors') and coalesce(length(trim(d.override_note)),0)>0)) then raise exception 'Unapproved version';end if;
 if b->>'video_id' is null and not jsonb_path_exists(b,'$.content.blocks.**.text ? (@ like_regex "[^[:space:]]")') then raise exception 'Write the story first';end if;
 if not exists(select from public.authors where id=(b->>'author_id')::uuid and is_active) or exists(select from jsonb_array_elements(b->'credits') c where not exists(select from public.authors where id=(c->>'id')::uuid and is_active)) then raise exception 'Inactive author';end if;
 perform private.hj_apply(_actor,b||jsonb_build_object('id',_id,'status','published','expected_updated_at',a.updated_at,'published_at',coalesce(a.published_at,_when),'scheduled_at',null),array(select jsonb_array_elements_text(b->'tags')::uuid),'{}');
 update public.articles set edition_ready=true,editorial=coalesce(b->'editorial','{}')-'references' where id=_id;
 perform private.hj_credit(_id,b->'credits');
 video=(b->>'video_id')::uuid;
 delete from public.article_media where article_id=_id and purpose in ('video','gallery');
 insert into public.article_media(article_id,media_asset_id,purpose,display_order) select _id,x.value::uuid,'gallery',x.i from jsonb_array_elements_text(b->'editorial'->'gallery') with ordinality x(value,i) on conflict do nothing;
 if video is not null then insert into public.article_media(article_id,media_asset_id,purpose) values(_id,video,'video') on conflict do nothing;end if;
 update public.hj_desk set stage='published',published_by=_actor,release_at=null,updated_at=clock_timestamp(),lock_owner=null,lock_until=null where article_id=_id;
 insert into public.hj_events(actor,article_id,revision,kind,note) values(_actor,_id,d.revision,'published',d.override_note);
 insert into public.hj_notifications(user_id,kind,article_id,body)
 select distinct uid,'published',_id,'Article published · #'||a.article_number
 from unnest(array[d.writer,d.reviewer,a.created_by]) uid where uid is not null and uid<>_actor and private.hj_staff(uid) is not null;
end$$;
revoke all on function private.hj_credit(uuid,jsonb),private.hj_publish(uuid,uuid,timestamptz) from public,anon,authenticated;
grant execute on function private.hj_credit(uuid,jsonb),private.hj_publish(uuid,uuid,timestamptz) to service_role;
