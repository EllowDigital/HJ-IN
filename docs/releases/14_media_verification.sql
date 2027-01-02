-- Managed release proposal. Works on the historical newsroom baseline, with or
-- without the image replacement procedures. Never infer availability from 'ready'.
create table private.hj_media_checks (
  media_id uuid primary key references public.media_assets(id) on delete cascade,
  asset_id text not null,
  public_id text not null,
  resource_type text not null,
  delivery_type text not null,
  version bigint not null,
  outcome text check (outcome in ('present','missing','failed')),
  reason text not null default '' check(length(reason)<=300),
  checked_at timestamptz,
  verified_once boolean not null default false,
  lease uuid,
  lease_until timestamptz,
  check ((lease is null)=(lease_until is null))
);
alter table private.hj_media_checks enable row level security;
revoke all on private.hj_media_checks from public,anon,authenticated;
grant select,insert,update,delete on private.hj_media_checks to service_role;

-- Read saved status separately from the provider work. Recheck the same identity
-- under lock when claiming a batch so two sessions cannot authorize the same work.
create function public.hj_media_verification(_actor uuid,_action text,_ids uuid[],_force boolean,
  _run uuid,_results jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 m public.media_assets%rowtype;
 c private.hj_media_checks%rowtype;
 answer jsonb:='[]'::jsonb;
 admin boolean; matching boolean; reusable boolean; busy boolean; item jsonb; state text;
begin
 select r.role in ('admin','super_admin') into admin
 from public.user_roles r join public.profiles p on p.id=r.user_id
 where r.user_id=_actor and p.is_active for share of p,r;
 if admin is null or (_force and not admin) then raise exception 'Active staff required' using errcode='42501';end if;
 if _action is null or _action not in ('read','claim','save') or _force is null or _run is null or
    _ids is null or cardinality(_ids) not between 1 and 100 or (_action<>'read' and cardinality(_ids)>10)
 then raise exception 'Invalid verification request';end if;
 for m in select * from public.media_assets where id=any(_ids) and status='ready' order by id for share loop
   if _action<>'read' then
     perform pg_advisory_xact_lock(hashtextextended(m.id::text,1037));
   end if;
   select * into c from private.hj_media_checks where media_id=m.id;
   matching:=c.media_id is not null and c.asset_id=m.cloudinary_asset_id and c.public_id=m.cloudinary_public_id
     and c.resource_type=m.resource_type and c.delivery_type=m.delivery_type and c.version=m.version;
   busy:=matching and c.lease is not null and c.lease_until>clock_timestamp();
   reusable:=matching and c.outcome is not null and (c.verified_once or c.outcome in ('present','missing')
              or c.checked_at>clock_timestamp()-interval '5 minutes');
   if _action='save' then
     select value into item from jsonb_array_elements(_results) where value->>'id'=m.id::text;
     if not matching or c.lease is distinct from _run or (item->>'version')::bigint is distinct from m.version
        or item->>'status' is null or item->>'status' not in ('present','missing','failed')
     then raise exception 'Stale verification' using errcode='HJ412';end if;
     update private.hj_media_checks set outcome=item->>'status',reason=left(coalesce(item->>'reason',''),300),
       verified_once=verified_once or (item->>'status'='present'),checked_at=clock_timestamp(),
       lease=null,lease_until=null where media_id=m.id returning * into c;
     state:=c.outcome;
   elsif busy then
     state:='busy';
   elsif reusable and not _force then
     state:=c.outcome;
   else
     state:='unchecked';
     if _action='claim' then
       if not matching then
         delete from private.hj_media_checks where media_id=m.id;
         insert into private.hj_media_checks(media_id,asset_id,public_id,resource_type,delivery_type,version)
         values(m.id,m.cloudinary_asset_id,m.cloudinary_public_id,m.resource_type,m.delivery_type,m.version);
       end if;
       update private.hj_media_checks set lease=_run,lease_until=clock_timestamp()+interval '45 seconds'
       where media_id=m.id;
     end if;
   end if;
   answer:=answer||jsonb_build_array(jsonb_build_object('id',m.id,'version',m.version,'status',state,
     'reason',case when state='failed' then c.reason else '' end));
 end loop;
 return answer;
end $$;
revoke all on function public.hj_media_verification(uuid,text,uuid[],boolean,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.hj_media_verification(uuid,text,uuid[],boolean,uuid,jsonb) to service_role;

-- The authenticated upload finalizer already reads the provider receipt. Save
-- that result in the same transaction, so opening the library costs no extra read.
create function private.hj_media_receipt() returns trigger language plpgsql security invoker set search_path='' as $$
declare target uuid;
begin
 if tg_table_name='media_upload_requests' then
   target:=new.media_asset_id;
 else
   -- Only the server's verified replacement commit sets these fields while
   -- holding a reservation. Other changes must be checked as new identities.
   if to_regclass('private.hj_image_changes') is null then return new; end if;
   if not exists(select from private.hj_image_changes where media_id=new.id) then return new; end if;
   target:=new.id;
 end if;
 insert into private.hj_media_checks(media_id,asset_id,public_id,resource_type,delivery_type,version,outcome,checked_at,verified_once)
 select id,cloudinary_asset_id,cloudinary_public_id,resource_type,delivery_type,version,'present',clock_timestamp(),true
 from public.media_assets where id=target and status='ready'
 on conflict(media_id) do update set asset_id=excluded.asset_id,public_id=excluded.public_id,
  resource_type=excluded.resource_type,delivery_type=excluded.delivery_type,version=excluded.version,
  outcome='present',reason='',verified_once=true,checked_at=excluded.checked_at,lease=null,lease_until=null;
 return new;
end $$;
revoke all on function private.hj_media_receipt() from public,anon,authenticated;
create trigger hj_verified_upload after update of media_asset_id on public.media_upload_requests for each row
 when (old.media_asset_id is null and new.media_asset_id is not null and new.completed_at is not null)
 execute function private.hj_media_receipt();
create trigger hj_verified_replacement after update of version on public.media_assets for each row
 when (new.version<>old.version) execute function private.hj_media_receipt();
-- Resolve retained history for a whole inventory page in a single request.
-- Use the administrator's existing read policies. Never return snapshot content.
create function public.hj_media_revision_links(_ids uuid[]) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
begin
 if not coalesce(private.has_staff_role(array['admin','super_admin']::public.app_role[]),false)
 then raise exception 'Active admin required' using errcode='42501';end if;
 if _ids is null or cardinality(_ids) not between 1 and 100 then raise exception 'Invalid selection';end if;
 return (select coalesce(jsonb_object_agg(i.id::text,coalesce(link.label,'')),'{}'::jsonb)
   from unnest(_ids) i(id)
   left join lateral (
     select 'Revision '||r.revision||coalesce(' of #'||a.article_number,'') label
     from public.article_revisions r left join public.articles a on a.id=r.article_id
     where r.snapshot->>'featured_media_id'=i.id::text or r.snapshot->>'social_media_id'=i.id::text
        or (r.snapshot->'media') ? i.id::text
     order by r.saved_at,r.revision limit 1
   ) link on true);
end $$;
revoke all on function public.hj_media_revision_links(uuid[]) from public,anon;
grant execute on function public.hj_media_revision_links(uuid[]) to authenticated;
notify pgrst,'reload schema';
