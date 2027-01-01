-- Extend the existing service-only purge checks to both editions and additional references.
create or replace function public.hj_claim_media(_actor uuid,_id uuid)
returns text language plpgsql security invoker set search_path='' as $$
declare asset public.media_assets%rowtype;
begin
 if not exists(select 1 from public.user_roles r join public.profiles p on p.id=r.user_id where r.user_id=_actor and r.role in ('admin','super_admin') and p.is_active for share of p,r) then
   raise exception 'Admin required' using errcode='42501';
 end if;
 perform set_config('hj.actor',_actor::text,true);
 select * into asset from public.media_assets where id=_id and status in ('ready','deleting','deleted') for update;
 if not found or coalesce(asset.cloudinary_asset_id,'')='' then raise exception 'Missing asset'; end if;
 if exists(select from public.hj_version_media where media_id=_id)
   or exists(select from public.hj_mail where attachment=_id)
   or exists(select 1 from public.article_revisions where snapshot->>'featured_media_id'=_id::text
     or snapshot->>'social_media_id'=_id::text or (snapshot->'media') ? _id::text)
   or exists(select 1 from public.articles where featured_media_id=_id or social_media_id=_id)
   or exists(select 1 from public.article_media where media_asset_id=_id)
   or exists(select 1 from public.profiles where avatar_media_id=_id)
   or exists(select 1 from public.authors where avatar_media_id=_id)
   or exists(select 1 from public.site_settings where logo_media_id=_id or favicon_media_id=_id)
 then return null; end if;
 if asset.status<>'deleting' then
   update public.media_assets set status='deleting' where id=_id;
 end if;
 return asset.cloudinary_asset_id;
end $$;

create or replace function public.hj_purge_trash(_actor uuid,_items jsonb,_empty boolean,_with_media boolean)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 n integer; ids uuid[]; groups uuid[]; candidates uuid[]; claimed uuid[]:='{}'; item uuid;
begin
 if not exists(select 1 from public.user_roles r join public.profiles p on p.id=r.user_id where r.user_id=_actor and r.role in ('admin','super_admin') and p.is_active for share of p,r) then
   raise exception 'Admin required' using errcode='42501';
 end if;
 if _items is null or jsonb_typeof(_items)<>'array' or jsonb_array_length(_items) not between 1 and 5000 or _empty is null or _with_media is null then
   raise exception 'Invalid selection';
 end if;
 perform set_config('hj.actor',_actor::text,true);
 if _empty then lock table public.articles in share row exclusive mode; end if;
 select array_agg(locked.id), array_agg(locked.translation_group_id) into ids,groups from (
  select a.id,a.translation_group_id from public.articles a
  where a.trashed_at is not null and a.status='archived' and exists(
   select 1 from jsonb_to_recordset(_items) as v(id uuid,version timestamptz) where v.id=a.id and v.version=a.updated_at)
  order by a.id for update of a
 ) locked;
 n:=coalesce(cardinality(ids),0);
 if n<>jsonb_array_length(_items) or (_empty and n<>(select count(*) from public.articles where trashed_at is not null)) then
   raise exception 'Trash selection changed' using errcode='40001';
 end if;
 if _with_media then
  select array_agg(distinct m order by m) into candidates from (
   select media_id m from public.hj_version_media where article_id=any(ids)
   union all select featured_media_id m from public.articles where id=any(ids)
   union all select social_media_id from public.articles where id=any(ids)
   union all select media_asset_id from public.article_media where article_id=any(ids)
   union all select (snapshot->>'featured_media_id')::uuid from public.article_revisions where article_id=any(ids)
   union all select (snapshot->>'social_media_id')::uuid from public.article_revisions where article_id=any(ids)
   union all select jsonb_array_elements_text(snapshot->'media')::uuid from public.article_revisions where article_id=any(ids)
  ) candidate where m is not null;
 end if;
 delete from public.articles where id=any(ids);
 delete from public.article_translation_groups g where g.id=any(groups)
  and not exists(select from public.articles a where a.translation_group_id=g.id);
 foreach item in array coalesce(candidates,'{}'::uuid[]) loop
  if public.hj_claim_media(_actor,item) is not null then claimed:=array_append(claimed,item); end if;
 end loop;
 return jsonb_build_object('deleted',n,'media',claimed,'kept',coalesce(cardinality(candidates),0)-cardinality(claimed));
end $$;

create function private.hj_mail_image() returns trigger language plpgsql set search_path='' as $$
begin
 if new.attachment is not null and not exists(select from public.media_assets where id=new.attachment and resource_type='image' and status='ready' for share) then raise exception 'Unavailable attachment';end if;
 return new;
end$$;
create trigger hj_mail_image before insert or update of attachment on public.hj_mail for each row execute function private.hj_mail_image();

-- Only the verified session ID is used to deduplicate alerts.
create table public.hj_logins(session_id uuid primary key,user_id uuid not null references public.profiles,created_at timestamptz default now());
alter table public.hj_logins enable row level security;
revoke all on public.hj_logins from public,anon,authenticated;
grant select,insert on public.hj_logins to service_role;
create function public.hj_login(_actor uuid,_session uuid) returns void language plpgsql set search_path='' as $$
begin
 if private.hj_staff(_actor) is null then raise exception 'Staff required';end if;
 insert into public.hj_logins(session_id,user_id) values(_session,_actor) on conflict do nothing;
 if found then
 insert into public.hj_events(actor,kind) values(_actor,'staff_login');
 insert into public.hj_notifications(user_id,kind,body) values(_actor,'security','New newsroom sign-in. If this was not you, change your password and notify an administrator.');
 end if;
end$$;
revoke all on function public.hj_login(uuid,uuid),private.hj_mail_image() from public,anon,authenticated;
grant execute on function public.hj_login(uuid,uuid),private.hj_mail_image() to service_role;

-- Rank before pagination, using anonymous article RLS.
create function public.hj_rank(_q text,_lang text,_categories uuid[],_author uuid,_from timestamptz,_until timestamptz,_geo jsonb,_offset int,_limit int)
 returns jsonb language sql stable security invoker set search_path='' as $$
 with term as (select plainto_tsquery('simple',left(_q,120)) query), matches as (
 select a.id,a.published_at,ts_rank_cd(a.search_vector,t.query) score from public.articles a cross join term t
 where a.language::text=_lang and a.status='published' and a.published_at<=now() and (a.language='hi' or a.edition_ready) and a.search_vector@@t.query
 and (_from is null or a.published_at>=_from) and (_until is null or a.published_at<_until)
 and (_categories is null or exists(select from public.article_categories c where c.article_id=a.id and category_id=any(_categories)))
 and (_author is null or exists(select from public.article_authors c where c.article_id=a.id and c.author_id=_author and c.visible))
 and (_geo->>'coverage' is null or a.coverage_level=_geo->>'coverage' or (a.coverage_level='none' and a.location_scope::text=case _geo->>'coverage' when 'local' then 'city' when 'state' then 'state' end))
 and (not (_geo ?| array['country','state','district','city']) or exists(select from public.article_locations l where l.article_id=a.id
 and (not _geo?'country' or l.country=_geo->>'country') and (not _geo?'state' or l.state=_geo->>'state')
 and (not _geo?'district' or l.district=_geo->>'district') and (not _geo?'city' or l.city=_geo->>'city')))
 ), batch as (select * from matches order by score desc,published_at desc,id desc offset greatest(_offset,0) limit least(greatest(_limit,1),60))
 select jsonb_build_object('total',(select count(*) from matches),'ids',coalesce((select jsonb_agg(id order by score desc,published_at desc,id desc) from batch),'[]'))
$$;
revoke all on function public.hj_rank(text,text,uuid[],uuid,timestamptz,timestamptz,jsonb,int,int) from public;
grant execute on function public.hj_rank(text,text,uuid[],uuid,timestamptz,timestamptz,jsonb,int,int) to anon,authenticated;
notify pgrst,'reload schema';
