# Newsroom access and deletion controls

This record mirrors the two applied Supabase migrations from 30 December 2026. Use the connected project's migration history as the source of truth. An equivalent installation needs the [earlier newsroom release](supabase-newsroom-release.md) first. Check each version before provisioning, run each migration once in its own transaction, and stop on any failure. Both versions are already installed on the connected database.

## Staff and analytics

- The three Super Admin seats include suspended and inactive members. The server checks capacity before inviting or promoting someone. The database reserves a unique seat even during concurrent writes. Demotion releases a seat. Self-service role changes are forbidden.
- Deactivation and suspension both deny access. Suspension also records the date. Staff deletion removes the workspace role, disables the profile and retains Auth identity, article attribution and audit history. A Super Admin can grant membership again. Manage public author details separately from newsroom contact details.
- The dashboard shows recent activity to administrators. Changes log actor, entity, operation and time. Tracked updates record field names without copying private field values. Only an active Super Admin can clear audit history. A cleanup entry remains afterward.
- Analytics requires an editor or administrator. Select the last 7, 30 or 90 days or two UTC dates. Use the date slider or expand Daily figures to inspect sparse totals. A date without an event is counted as zero. The report uses the existing aggregate queries.

## Content lifecycle

Archive a story to unpublish it and keep it in the main article list. Moving an article to Trash preserves revisions and allows restoration as a draft. In Articles → Trash, review a selection or the complete trash across all filters. Empty Trash checks a snapshot of up to 5,000 rows. For larger sets, delete selected batches first.

A typed DELETE confirms permanent removal of the selected Hindi articles, revisions, aliases, category and tag links, locations, attached media links and per-story statistics. Aggregate counters and audit entries remain. The server checks administrator status and article versions again inside the same transaction. A changed selection aborts the operation. Linked English records and any shared translation group survive.

Media removal is optional. Review the checkbox carefully because it includes media from previous revisions. Current articles, other revisions, authors, staff portraits and publication branding protect shared assets. Database locks block new references while a provider deletion is pending. The first request handles up to four files. The open Trash screen continues in groups of four for the exact files from that confirmation. If the tab closes before completion, the remaining claims stay locked. Review **Media library → Incomplete deletions** for remaining work. Inspect any older entries before confirming them individually. No provider operation runs when a migration is applied.

A retry checks the immutable provider ID, account, public ID, resource type, delivery type, version and project folder before requesting deletion and CDN invalidation. Database cleanup requires verified absence. If the provider cannot confirm removal, keep the pending record and retry after resolving the error. Never rename, re-upload or manually delete a pending database row to clear the list. Independently retained backups and CDN propagation are subject to provider retention settings.

## Backup, verification and recovery

1. Before a release or a permanent cleanup, record the Git revision, database migration versions, resource counts, active staff and occupied seats. Confirm a usable database recovery point and retention window in the Supabase dashboard. Use an encrypted, access-restricted logical backup when a managed recovery point is unavailable. Follow the [Supabase backup and restore guide](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore). Include private schema objects, ownership, policies, roles, sequences, Auth dependencies, extensions and scheduled jobs. Do not check exports, connection strings or credentials into Git.
2. Inventory Cloudinary by immutable asset ID, public ID, version, folder, delivery type, format, metadata and tags. Verify an independent backup of originals where retention permits. Back up any Supabase Storage objects separately. A database snapshot contains references to these files. Keep backup access limited and test expiry and deletion policies.
3. Rehearse restoration to an isolated project with outbound mail, scheduled publication and production credentials disabled. Restore schema, roles and data according to the provider guide. Restore missing originals from approved backups, then reconcile IDs and signed delivery before reconnecting any public client. Compare totals, bilingual pairs, foreign keys, unique story numbers, seat counts, RLS grants, media references, publication settings and pending removals. Check one draft, one published URL and one signed thumbnail. Record elapsed time and the oldest recovered write.
4. For a faulty UI release, roll the application forward with a corrective commit or revert only the affected application changes. Leave the additive schema, seats and audit protections in place. A legacy client cannot clear protected logs. Preserve newer writes and prepare a reviewed forward migration if schema repair is required. Never overwrite a live database with an older snapshot. Reconcile authorized permanent deletions against the recovered copy before any cutover.
5. Verify the following read-only checks with an authorized database operator. Each query should return zero rows.

```sql
select r.id from public.user_roles r
full join private.hj_super_admin_seats s on s.role_id=r.id
where (r.role is not distinct from 'super_admin') <> (s.role_id is not null);

select translation_group_id,language from public.articles
group by 1,2 having count(*)>1;

select am.article_id from public.article_media am
left join public.media_assets m on m.id=am.media_asset_id
where m.status is distinct from 'ready';

select id from public.media_assets where status='ready'
and folder !~ '^HindustanJanmat/[0-9]{4}/(January|February|March|April|May|June|July|August|September|October|November|December)$';

select p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname like 'hj\_%'
and (has_function_privilege('anon',p.oid,'execute')
  or has_function_privilege('authenticated',p.oid,'execute'));
```

## Release verification

The database rollback exercise created temporary users, staff roles, a photo record and a linked Hindi and English article pair. It verified inactive seat counting, rejection of a fourth account, privilege checks, suspension and reactivation, stale edits, protected images, trash restoration, duplicate and stale selection rejection, selected and complete purges, preservation of the English translation, and database cleanup with a matching asset ID. A saved article snapshot was reconstructed and reinserted as a draft. A separate authenticated exercise covered creation, editing, audit field tracking and removal of categories, tags, authors and breaking headlines. It also checked journalist restrictions and preservation of an English label when the Hindi field changed. All fixture writes were rolled back. This exercise did not perform a full disaster recovery or delete a real provider file.

## Recorded migrations

### 20261230094945 newsroom_profile_access_and_super_admin_seats

```sql
-- Additive newsroom controls. No account, article or media record is removed on install.
set local lock_timeout='4s';
set local statement_timeout='25s';
alter table public.profiles
 add column designation text not null default '' check (length(designation)<=120),
 add column contact_phone text not null default '' check (length(contact_phone)<=40),
 add column biography text not null default '' check (length(biography)<=2000),
 add column staff_location text not null default '' check (length(staff_location)<=160),
 add column suspended_at timestamptz,
 add constraint hj_suspension_inactive check(suspended_at is null or not is_active);
alter table public.audit_logs add column changed_fields text[] not null default '{}';
create index hj_audit_by_actor_time on public.audit_logs(actor_id,created_at desc);
create index hj_active_articles_updated on public.articles(updated_at desc,id desc) where language='hi' and trashed_at is null;
create index hj_trash_order on public.articles(updated_at desc,id desc) where language='hi' and trashed_at is not null;

-- A unique seat is stronger than a count made from a transaction snapshot.
lock table public.user_roles in share row exclusive mode;
create table private.hj_super_admin_seats(
 role_id uuid primary key references public.user_roles(id) on delete cascade,
 seat smallint not null unique check(seat between 1 and 3)
);
alter table private.hj_super_admin_seats enable row level security;
revoke all on private.hj_super_admin_seats from public,anon,authenticated,service_role;
insert into private.hj_super_admin_seats(role_id,seat)
 select id,row_number() over(order by id) from public.user_roles where role='super_admin';
create function private.hj_assign_seat() returns trigger
 language plpgsql security definer set search_path='' as $$
begin
 if new.role='super_admin' then
   if exists(select 1 from private.hj_super_admin_seats where role_id=new.id) then return new; end if;
   for i in 1..3 loop
     insert into private.hj_super_admin_seats(role_id,seat) values(new.id,i) on conflict do nothing;
     if found then return new; end if;
   end loop;
   raise exception 'Maximum of three Super Admin accounts' using errcode='23514';
 elsif tg_op='UPDATE' and old.role='super_admin' then
   delete from private.hj_super_admin_seats where role_id=new.id;
 end if;
 return new;
end $$;
revoke all on function private.hj_assign_seat() from public,anon,authenticated;
create trigger hj_assign_seat after insert or update of role on public.user_roles for each row execute function private.hj_assign_seat();

-- Supply metadata to the existing audit trigger. No message, password, token or story body is copied.
create function private.hj_change_fields() returns trigger language plpgsql set search_path='' as $$
declare keys text[];
begin
 select array_agg(k order by k) into keys from jsonb_object_keys(to_jsonb(new)) k
 where k not in ('updated_at','search_vector') and (to_jsonb(new)->k) is distinct from (to_jsonb(old)->k);
 perform set_config('hj.fields_'||tg_table_name,jsonb_build_object('id',new.id,'keys',keys)::text,true);
 return new;
end $$;
create function private.hj_audit_metadata() returns trigger language plpgsql set search_path='' as $$
declare ctx jsonb;
begin
 if new.actor_id is null then
   new.actor_id:=coalesce(auth.uid(),nullif(current_setting('hj.actor',true),'')::uuid);
 end if;
 if new.action='update' and new.entity_type in ('articles','profiles','authors','categories','user_roles','media_assets','site_settings','tags','breaking_news','contact_messages') then
   ctx:=nullif(current_setting('hj.fields_'||new.entity_type,true),'')::jsonb;
   if ctx->>'id'=new.entity_id::text and jsonb_typeof(ctx->'keys')='array' then
     new.changed_fields:=array(select jsonb_array_elements_text(ctx->'keys'));
   end if;
 end if;
 return new;
end $$;
create trigger hj_audit_metadata before insert on public.audit_logs for each row execute function private.hj_audit_metadata();
do $$
declare t text;
begin
 foreach t in array array['articles','profiles','authors','categories','user_roles','media_assets','site_settings','tags','breaking_news','contact_messages'] loop
   execute format('create trigger zz_hj_fields before update on public.%I for each row execute function private.hj_change_fields()',t);
 end loop;
end $$;
create trigger hj_audit_profiles after update on public.profiles for each row execute function public.audit_news_change();
create trigger hj_audit_contacts after update or delete on public.contact_messages for each row execute function public.audit_news_change();

create function public.hj_staff_action(_actor uuid,_target uuid,_action text,_role public.app_role,
 _active boolean,_assignment uuid,_version timestamptz)
returns void language plpgsql security invoker set search_path='' as $$
declare actor public.app_role; target public.user_roles%rowtype;
begin
 perform pg_advisory_xact_lock(827346219);
 select r.role into actor from public.user_roles r join public.profiles p on p.id=r.user_id
 where r.user_id=_actor and p.is_active for update of r,p;
 select * into target from public.user_roles where user_id=_target for update;
 if actor is null or actor not in ('admin','super_admin') or _target=_actor or _target is null
 or _role is null or _active is null or _action is null or _action not in ('set','remove','suspend')
 or (actor='admin' and (target.id is null or target.role in ('admin','super_admin') or _role in ('admin','super_admin'))) then
   raise exception 'Protected staff account' using errcode='42501';
 end if;
 if target.id is distinct from _assignment or target.updated_at is distinct from _version then
   raise exception 'Staff access changed' using errcode='40001';
 end if;
 perform set_config('hj.actor',_actor::text,true);
 if _action='remove' then
   if target.id is null or target.role is distinct from _role or target.role='super_admin' then raise exception 'Protected staff account' using errcode='42501'; end if;
   delete from public.user_roles where id=target.id;
   update public.profiles set is_active=false,suspended_at=null where id=_target;
 else
   if _action='suspend' and (target.id is null or target.role<>_role or _active) then raise exception 'Invalid suspension'; end if;
   if _active then update public.profiles set suspended_at=null where id=_target and suspended_at is not null; end if;
   perform public.manage_staff_access(_actor,_target,_role,_active);
   if _action='suspend' then update public.profiles set suspended_at=now() where id=_target; end if;
 end if;
end $$;
revoke all on function public.hj_staff_action(uuid,uuid,text,public.app_role,boolean,uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.hj_staff_action(uuid,uuid,text,public.app_role,boolean,uuid,timestamptz) to service_role;

create function public.hj_save_profile(_actor uuid,_target uuid,_version timestamptz,_name text,
 _designation text,_phone text,_bio text,_location text,_photo uuid)
returns timestamptz language plpgsql security invoker set search_path='' as $$
declare actor public.app_role; target public.app_role; saved timestamptz;
begin
 perform pg_advisory_xact_lock(827346219);
 select r.role into actor from public.user_roles r join public.profiles p on p.id=r.user_id where r.user_id=_actor and p.is_active for share of r,p;
 select role into target from public.user_roles where user_id=_target for share;
 if actor is null or target is null or (_actor<>_target and not (actor='super_admin' or (actor='admin' and target in ('editor','journalist'))))
 then raise exception 'Profile access denied' using errcode='42501'; end if;
 if coalesce(length(trim(_name)),0)=0 then raise exception 'Name required'; end if;
 if _photo is not null and not exists(select 1 from public.media_assets where id=_photo and resource_type='image' and status='ready' for share)
 then raise exception 'Choose a ready photo'; end if;
 perform set_config('hj.actor',_actor::text,true);
 update public.profiles set full_name=trim(_name),designation=trim(_designation),contact_phone=trim(_phone),
 biography=trim(_bio),staff_location=trim(_location),avatar_media_id=_photo
 where id=_target and updated_at=_version returning updated_at into saved;
 if not found then raise exception 'Profile was changed' using errcode='40001'; end if;
 return saved;
end $$;
revoke all on function public.hj_save_profile(uuid,uuid,timestamptz,text,text,text,text,text,uuid) from public,anon,authenticated;
grant execute on function public.hj_save_profile(uuid,uuid,timestamptz,text,text,text,text,text,uuid) to service_role;

-- Cleanup is a single Super Admin decision. Log the operation even after the history is empty.
create function private.hj_protect_logs() returns trigger language plpgsql set search_path='' as $$
begin
 if current_user in ('anon','authenticated','service_role') and current_setting('hj.maintenance',true) is distinct from 'confirmed' then
   raise exception 'Protected audit trail' using errcode='42501';
 end if;
 return old;
end $$;
create trigger hj_protect_logs before delete on public.audit_logs for each row execute function private.hj_protect_logs();
create function public.hj_clear_audit(_actor uuid) returns bigint language plpgsql security invoker set search_path='' as $$
declare removed bigint;
begin
 if not exists(select 1 from public.user_roles r join public.profiles p on p.id=r.user_id where r.user_id=_actor and r.role='super_admin' and p.is_active for share of p,r) then
   raise exception 'Super Admin required' using errcode='42501';
 end if;
 perform set_config('hj.maintenance','confirmed',true);
 delete from public.audit_logs where created_at<=statement_timestamp();
 get diagnostics removed=row_count;
 perform set_config('hj.maintenance','',true);
 insert into public.audit_logs(actor_id,action,entity_type,entity_id) values(_actor,'history_cleared','audit_logs',_actor);
 return removed;
end $$;
revoke all on function public.hj_clear_audit(uuid) from public,anon,authenticated;
grant execute on function public.hj_clear_audit(uuid) to service_role;
revoke all on function private.hj_protect_logs(),private.hj_audit_metadata(),private.hj_change_fields() from public,anon,authenticated;
notify pgrst,'reload schema';
```

### 20261230095258 newsroom_confirmed_trash_and_media_cleanup

```sql
-- Only a versioned confirmation can purge the Hindi trash. No existing rows removed on install.
set local lock_timeout='4s';
set local statement_timeout='25s';
create policy hj_no_direct_purge on public.articles as restrictive for delete to authenticated using(false);
create policy hj_active_profile_change on public.profiles as restrictive for update to authenticated
 using(private.has_staff_role(array['journalist','editor','admin','super_admin']::public.app_role[]))
 with check (id=(select auth.uid()));
create index hj_revision_media on public.article_revisions using gin ((snapshot->'media'));
create index hj_revision_cover on public.article_revisions ((snapshot->>'featured_media_id'));
create index hj_revision_social on public.article_revisions ((snapshot->>'social_media_id'));

create function public.hj_claim_media(_actor uuid,_id uuid)
returns text language plpgsql security invoker set search_path='' as $$
declare asset public.media_assets%rowtype;
begin
 if not exists(select 1 from public.user_roles r join public.profiles p on p.id=r.user_id where r.user_id=_actor and r.role in ('admin','super_admin') and p.is_active for share of p,r) then
   raise exception 'Admin required' using errcode='42501';
 end if;
 perform set_config('hj.actor',_actor::text,true);
 select * into asset from public.media_assets where id=_id and status in ('ready','deleting','deleted') for update;
 if not found or coalesce(asset.cloudinary_asset_id,'')='' then raise exception 'Missing asset'; end if;
 if exists(select 1 from public.article_revisions where snapshot->>'featured_media_id'=_id::text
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
create function public.hj_finish_media(_actor uuid,_id uuid,_asset_id text)
returns void language plpgsql security invoker set search_path='' as $$
begin
 if _asset_id is null or not exists(select 1 from public.media_assets where id=_id and status='deleting' and cloudinary_asset_id=_asset_id for update)
   or public.hj_claim_media(_actor,_id) is distinct from _asset_id then
   raise exception 'Cleanup target changed';
 end if;
 delete from public.media_upload_requests where media_asset_id=_id;
 delete from public.media_assets where id=_id and status='deleting' and cloudinary_asset_id=_asset_id;
 if not found then raise exception 'Cleanup failed'; end if;
end $$;

create function public.hj_purge_trash(_actor uuid,_items jsonb,_empty boolean,_with_media boolean)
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
  where a.language='hi' and a.trashed_at is not null and a.status='archived' and exists(
   select 1 from jsonb_to_recordset(_items) as v(id uuid,version timestamptz) where v.id=a.id and v.version=a.updated_at)
  order by a.id for update of a
 ) locked;
 n:=coalesce(cardinality(ids),0);
 if n<>jsonb_array_length(_items) or (_empty and n<>(select count(*) from public.articles where language='hi' and trashed_at is not null)) then
   raise exception 'Trash selection changed' using errcode='40001';
 end if;
 if _with_media then
  select array_agg(distinct m order by m) into candidates from (
   select featured_media_id m from public.articles where id=any(ids)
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
revoke all on function public.hj_claim_media(uuid,uuid), public.hj_finish_media(uuid,uuid,text), public.hj_purge_trash(uuid,jsonb,boolean,boolean) from public,anon,authenticated;
grant execute on function public.hj_claim_media(uuid,uuid), public.hj_finish_media(uuid,uuid,text), public.hj_purge_trash(uuid,jsonb,boolean,boolean) to service_role;
notify pgrst,'reload schema';
```
