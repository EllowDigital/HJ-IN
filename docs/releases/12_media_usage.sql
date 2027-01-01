-- Managed release proposal. Keep the existing search contract while protecting the complete
-- article history, profiles, branding and mail attachments before pagination and selection.
create index if not exists hj_mail_attachment_idx on public.hj_mail(attachment) where attachment is not null;
create function private.hj_media_retention(_id uuid)
returns text stable language sql security definer set search_path='' as $$
 select case
 when not coalesce(private.has_staff_role(array['admin','super_admin']::public.app_role[]),false) then null
 when exists(select from public.authors where avatar_media_id=_id) then 'Author photo'
 when exists(select from public.profiles where avatar_media_id=_id) then 'Staff photo'
 when exists(select from public.site_settings where logo_media_id=_id or favicon_media_id=_id) then 'Site branding'
 when exists(select from public.hj_mail where attachment=_id) then 'Mail attachment'
 when exists(select from public.hj_version_media where media_id=_id) then 'Newsroom revision'
 when exists(select from public.article_revisions where snapshot->>'featured_media_id'=_id::text
  or snapshot->>'social_media_id'=_id::text or (snapshot->'media') ? _id::text) then 'Story history'
 when exists(select from public.articles where featured_media_id=_id or social_media_id=_id)
   or exists(select from public.article_media where media_asset_id=_id) then 'Article'
 end
$$;
revoke all on function private.hj_media_retention(uuid) from public,anon,authenticated;
grant execute on function private.hj_media_retention(uuid) to authenticated;

create or replace function public.search_hindi_media(_filters jsonb) returns jsonb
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
    from links l join public.articles a on a.id=l.article_id
  ), usage as (
    select media_id, bool_or(matched) matched,bool_or(filtered) filtered,
      jsonb_agg(jsonb_build_object('number',article_number,'title',title) order by article_number desc) stories
    from refs group by media_id
  ), candidates as materialized (
    select m.id,m.secure_url,m.resource_type,m.bytes,m.width,m.height,m.format,m.created_at,m.uploaded_by,
      m.alt_text_hi,m.caption_hi,m.credit,c.title,c.filename,c.original_name,coalesce(u.stories,'[]') stories,
      private.hj_media_retention(m.id) as retention,
      (u.media_id is not null or exists(select 1 from public.authors a where a.avatar_media_id=m.id)
       or exists(select 1 from public.profiles p where p.avatar_media_id=m.id)
       or exists(select 1 from public.site_settings s where s.logo_media_id=m.id or s.favicon_media_id=m.id)) as linked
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
    select *, (linked or retention is not null) as "inUse"
    from candidates where coalesce(_filters->>'used','')='' or (linked or retention is not null)=nullif(_filters->>'used','')::boolean
  )
  select jsonb_build_object('count',(select count(*) from hits),'rows',coalesce((select jsonb_agg(x) from
    (select * from hits order by created_at desc,id limit 20 offset 20*least(10000,greatest(0,(_filters->>'page')::int))) x),'[]')) into result;
  return result;
end $$;
revoke all on function public.search_hindi_media(jsonb) from public,anon;
grant execute on function public.search_hindi_media(jsonb) to authenticated;
notify pgrst,'reload schema';
