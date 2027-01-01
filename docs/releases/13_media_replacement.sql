-- Managed release proposal. May also be installed after the historical newsroom
-- controls on a four-role workspace. No changes to article or media keys.
-- The reservation survives a server restart between Cloudinary and PostgreSQL.
create table private.hj_image_changes (
  media_id uuid primary key references public.media_assets(id) on delete restrict,
  token uuid not null unique,
  wanted_hash text not null unique check(wanted_hash ~ '^[a-f0-9]{64}$'),
  restore boolean not null,
  started_at timestamptz not null default clock_timestamp()
);
alter table private.hj_image_changes enable row level security;
revoke all on private.hj_image_changes from public, anon, authenticated;
grant select,insert,update,delete on private.hj_image_changes to service_role;

-- Serialize new transfers by fingerprint, including in-flight uploads in another tab.
-- Do not add a unique index over old catalog rows that may contain duplicates.
create index if not exists hj_pending_media_hash on public.media_upload_requests(content_hash,expires_at)
 where media_asset_id is null and content_hash is not null;
create function private.hj_media_upload_guard() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 if new.content_hash is null then return new; end if;
 perform pg_advisory_xact_lock(hashtextextended(new.content_hash,731));
 if exists(select from public.media_catalog c join public.media_assets m on m.id=c.media_id
            where c.content_hash=new.content_hash and m.status='ready')
    or exists(select from public.media_upload_requests r where r.content_hash=new.content_hash
              and r.media_asset_id is null and r.expires_at>now())
    or exists(select from private.hj_image_changes where wanted_hash=new.content_hash)
 then raise exception 'File already uploaded or in progress' using errcode='HJ409'; end if;
 return new;
end $$;
revoke all on function private.hj_media_upload_guard() from public,anon,authenticated;
create trigger hj_upload_guard before insert on public.media_upload_requests
 for each row execute function private.hj_media_upload_guard();

-- Keep the old rendition available while the operation runs. The existing
-- deletion and trash functions may not claim a reserved row.
create function private.hj_image_busy() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if old.status is distinct from new.status and
    exists(select from private.hj_image_changes where media_id=old.id)
 then raise exception 'Image replacement in progress' using errcode='HJ423'; end if;
 return new;
end $$;
revoke all on function private.hj_image_busy() from public,anon,authenticated;
create trigger hj_image_busy before update of status on public.media_assets
 for each row execute function private.hj_image_busy();

-- Only called after a fresh provider check. Match the version shown at
-- confirmation time. A record-only removal has no external delete phase.
create function public.hj_media_removal(_actor uuid,_id uuid,_version bigint,_missing boolean,_asset_id text)
returns text language plpgsql security invoker set search_path='' as $$
declare claimed text;
begin
 if _missing is null or not exists(select from public.media_assets where id=_id and status='ready'
   and version=_version and cloudinary_asset_id=_asset_id for update)
 then raise exception 'Media changed' using errcode='HJ412'; end if;
 claimed:=public.hj_claim_media(_actor,_id);
 if claimed is null then return null; end if;
 if claimed<>_asset_id then raise exception 'Media changed' using errcode='HJ412';end if;
 if _missing then perform public.hj_finish_media(_actor,_id,claimed); end if;
 return claimed;
end $$;
revoke all on function public.hj_media_removal(uuid,uuid,bigint,boolean,text) from public,anon,authenticated;
grant execute on function public.hj_media_removal(uuid,uuid,bigint,boolean,text) to service_role;

-- Only a current administrator can see which of the requested images need recovery.
create function public.hj_pending_images(_ids uuid[])
returns uuid[] language sql stable security definer set search_path='' as $$
  select array(select media_id from private.hj_image_changes
    where private.has_staff_role(array['admin','super_admin']::public.app_role[])
    and cardinality(_ids)<=100 and media_id=any(_ids))
$$;
revoke all on function public.hj_pending_images(uuid[]) from public,anon;
grant execute on function public.hj_pending_images(uuid[]) to authenticated;

create function public.hj_image_change(_actor uuid,_id uuid,_version bigint,_hash text,
 _restore boolean,_token uuid,_action text,_asset jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 m public.media_assets%rowtype;
 job private.hj_image_changes%rowtype;
begin
 if not exists(select from public.user_roles r join public.profiles p on p.id=r.user_id
    where r.user_id=_actor and r.role in ('admin','super_admin') and p.is_active for share of p,r)
 then raise exception 'Active admin required' using errcode='42501'; end if;
 if _hash is null or _hash !~ '^[a-f0-9]{64}$' or _restore is null or _token is null
 then raise exception 'Invalid reservation'; end if;
 perform set_config('hj.actor',_actor::text,true);
 select * into m from public.media_assets where id=_id and status='ready' and resource_type='image'
    and delivery_type in ('authenticated','upload') and version=_version for update;
 if not found or not exists(select from public.media_catalog where media_id=_id)
 then raise exception 'Refresh image' using errcode='HJ412'; end if;
 select * into job from private.hj_image_changes where media_id=_id for update;
 if _action in ('reserve','resume') then
   if _action='resume' and job.token is null then raise exception 'No pending change' using errcode='HJ412'; end if;
   if job.token is not null then
     if job.started_at>clock_timestamp()-interval '90 seconds'
       or job.wanted_hash<>_hash or (_action<>'resume' and job.restore<>_restore)
     then raise exception 'Image change in progress' using errcode='HJ423'; end if;
     -- The same file can complete a lost response without another overwrite.
     update private.hj_image_changes set started_at=clock_timestamp() where media_id=_id;
     return jsonb_build_object('token',job.token,'restore',job.restore,'resumed',true);
   end if;
   perform pg_advisory_xact_lock(hashtextextended(_hash,731));
   if exists(select from public.media_catalog c join public.media_assets a on a.id=c.media_id
      where c.content_hash=_hash and a.status='ready' and (not _restore or c.media_id<>_id))
     or exists(select from public.media_upload_requests r where r.content_hash=_hash
      and r.media_asset_id is null and r.expires_at>now())
     or exists(select from private.hj_image_changes where wanted_hash=_hash)
   then raise exception 'Duplicate image' using errcode='HJ409'; end if;
   insert into private.hj_image_changes(media_id,token,wanted_hash,restore) values(_id,_token,_hash,_restore);
   return jsonb_build_object('token',_token,'restore',_restore,'resumed',false);
 end if;
 if job.token is distinct from _token or job.wanted_hash<>_hash or job.restore<>_restore
 then raise exception 'Reservation changed' using errcode='HJ412'; end if;
 if _action='commit' then
   if not coalesce(
     _asset->>'public_id'=m.cloudinary_public_id and _asset->>'type'=m.delivery_type and
     _asset->>'resource_type'='image' and _asset->>'asset_folder'=m.folder and
     _asset->>'asset_id' ~ '^[a-f0-9]{32}$' and (_restore or _asset->>'asset_id'=m.cloudinary_asset_id) and
     (_asset->>'version')::bigint>m.version and (_asset->>'bytes')::bigint between 1 and 10485760 and
     (_asset->>'width')::int>0 and (_asset->>'height')::int>0 and
     replace(_asset->>'format','jpeg','jpg')=replace(m.format,'jpeg','jpg') and
     _asset->>'secure_url' like 'https://res.cloudinary.com/%' and
     split_part(_asset->>'secure_url','/',4)=split_part(m.secure_url,'/',4),false)
   then raise exception 'Mismatched provider receipt' using errcode='HJ412'; end if;
   update public.media_assets set secure_url=_asset->>'secure_url',version=(_asset->>'version')::bigint,
     cloudinary_asset_id=_asset->>'asset_id',bytes=(_asset->>'bytes')::bigint,
     width=(_asset->>'width')::int,height=(_asset->>'height')::int,updated_at=now() where id=_id;
   update public.media_catalog set content_hash=_hash where media_id=_id;
 elsif _action is distinct from 'release' then raise exception 'Invalid action';
 end if;
 delete from private.hj_image_changes where media_id=_id;
 return to_jsonb(_token);
end $$;
revoke all on function public.hj_image_change(uuid,uuid,bigint,text,boolean,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.hj_image_change(uuid,uuid,bigint,text,boolean,uuid,text,jsonb) to service_role;
notify pgrst,'reload schema';
