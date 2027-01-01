-- Merge by redirect, preserving original credit identity on every historic edition.
create index hj_author_aliases on public.authors(merged_into) where merged_into is not null;
create unique index hj_author_contact on public.hj_contacts(lower(email)) where email is not null;
create function public.hj_author(_actor uuid,_data jsonb) returns uuid language plpgsql set search_path='' as $$
declare a public.authors;prev public.authors; admin boolean; dest uuid:=(_data->>'merge')::uuid;target uuid:=(_data->>'id')::uuid;
begin
 perform pg_advisory_xact_lock(827346219);
 if private.hj_staff(_actor) is null then raise exception 'Staff only';end if;
 admin=private.hj_allowed(_actor,'manage_authors');
 if target is not null then
  select * into strict prev from public.authors where id=target and merged_into is null and updated_at=(_data->>'updated_at')::timestamptz for update;
  if not admin and (prev.profile_id is distinct from _actor or not prev.is_active) then raise exception 'Author denied' using errcode='42501';end if;
  if prev.profile_id is distinct from _actor and exists(select from public.staff_bootstrap where completed_user_id=prev.profile_id) then raise exception 'Protected Developer';end if;
 elsif not admin then raise exception 'Administrator required';end if;
 if dest is not null then
  if not admin or target is null or target=dest or prev.profile_id is not null or exists(select from public.authors where merged_into=target)
  or not exists(select from public.authors where id=dest and is_active and merged_into is null) or
  exists(select from public.hj_versions v join public.hj_desk d using(article_id,revision) where d.stage not in ('published','archived') and v.body->'credits' @> jsonb_build_array(jsonb_build_object('id',target))) then raise exception 'Resolve assignments before merging';end if;
  update public.authors set merged_into=dest,is_active=false,public_profile=public_profile-'email',verified=false where id=target;
  insert into public.hj_events(actor,kind,details) values(_actor,'merge_author',jsonb_build_object('from',target,'to',dest));
  return dest;
 end if;
 a=jsonb_populate_record(null::public.authors,_data);
 if not admin then
  a.name_hi=prev.name_hi;a.name_en=prev.name_en;a.profile_id=prev.profile_id;a.slug=prev.slug;a.designation=prev.designation;a.is_active=prev.is_active;
  a.verified=prev.verified and (a.public_profile->'social') is not distinct from (prev.public_profile->'social');
 end if;
 if a.profile_id is not null and (private.hj_staff(a.profile_id) is null or (a.profile_id<>_actor and exists(select from public.staff_bootstrap where completed_user_id=a.profile_id))) then raise exception 'Cannot link this account';end if;
 if a.avatar_media_id is not null and not exists(select from public.media_assets where id=a.avatar_media_id and resource_type='image' and status='ready' for share) then raise exception 'Invalid image';end if;
 a.public_profile=a.public_profile-'email';
 if (_data->>'show_email')::boolean and nullif(_data->>'email','') is not null then a.public_profile=a.public_profile||jsonb_build_object('email',_data->>'email');end if;
 target=coalesce(target,gen_random_uuid());
 insert into public.authors(id,name_hi,name_en,designation,slug,bio_hi,bio_en,avatar_media_id,profile_id,is_active,verified,public_profile)
 values(target,a.name_hi,a.name_en,a.designation,a.slug,a.bio_hi,a.bio_en,a.avatar_media_id,a.profile_id,a.is_active,a.verified,a.public_profile)
 on conflict(id) do update set name_hi=excluded.name_hi,name_en=excluded.name_en,designation=excluded.designation,slug=excluded.slug,bio_hi=excluded.bio_hi,bio_en=excluded.bio_en,avatar_media_id=excluded.avatar_media_id,profile_id=excluded.profile_id,is_active=excluded.is_active,verified=excluded.verified,public_profile=excluded.public_profile;
 insert into public.hj_contacts(author_id,email,show_email) values(target,nullif(_data->>'email',''),(_data->>'show_email')::boolean) on conflict(author_id) do update set email=excluded.email,show_email=excluded.show_email;
 insert into public.hj_events(actor,kind,details) values(_actor,'save_author',jsonb_build_object('id',target,'active',a.is_active,'verified',a.verified,'profile',a.profile_id));
 return target;
end$$;
create function public.hj_contributions(_ids uuid[]) returns table(author_id uuid,total bigint,last_date timestamptz) language sql stable set search_path='' as $$
 select coalesce(p.merged_into,p.id),count(distinct a.id),max(a.published_at)
 from public.authors p join public.article_authors c on p.id=c.author_id join public.articles a on a.id=c.article_id
 where coalesce(p.merged_into,p.id)=any(_ids) and a.status='published' and a.trashed_at is null and (a.language='hi' or a.edition_ready) and a.published_at<=now()
 group by coalesce(p.merged_into,p.id)
$$;
revoke all on function public.hj_author(uuid,jsonb),public.hj_contributions(uuid[]) from public,anon,authenticated;
grant execute on function public.hj_author(uuid,jsonb),public.hj_contributions(uuid[]) to service_role;
create policy hj_author_image on public.media_assets for select to anon,authenticated using(status='ready' and resource_type='image' and exists(select from public.authors au where au.avatar_media_id=media_assets.id));
