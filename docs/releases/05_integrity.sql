grant usage on schema private to service_role;
CREATE OR REPLACE FUNCTION private.protect_article_trash()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
 if new.trashed_at is not null or (tg_op='UPDATE' and old.trashed_at is not null) then
   if current_user<>'service_role' and current_user<>'postgres' or not private.hj_allowed(nullif(current_setting('hj.actor',true),'')::uuid,'delete') then
     raise exception 'Admin required for trash' using errcode='42501';
   end if;
   if tg_op='INSERT' or (old.trashed_at is not null and (new.trashed_at is not null or new.status<>'draft')) then
     raise exception 'Restore the article to drafts first';
   end if;
 end if;
 return new;
end $function$
 ;
create function public.hj_trash(_actor uuid,_id uuid,_version timestamptz,_restore boolean) returns void language plpgsql set search_path='' as $$
declare a public.articles;d public.hj_desk;
begin
 perform pg_advisory_xact_lock_shared(827346219);
 if not private.hj_allowed(_actor,case when _restore then 'restore' else 'delete' end) then raise exception 'Admin required';end if;
 select * into strict d from public.hj_desk where article_id=_id for update;
 select * into strict a from public.articles where id=_id and (trashed_at is not null)=_restore and (updated_at=_version or d.updated_at=_version) for update;
 perform set_config('hj.actor',_actor::text,true);
 update public.articles set status=case when _restore then 'draft' else 'archived' end::public.article_status,trashed_at=case when _restore then null else clock_timestamp() end,scheduled_at=null,updated_by=_actor where id=_id;
 update public.hj_desk set stage=case when _restore then 'draft' else 'archived' end,release_at=null,approved_revision=null,approved_by=null,checked=false,override_note=null,scheduled_by=null,lock_owner=null,lock_until=null,updated_at=clock_timestamp() where article_id=_id;
 insert into public.hj_events(actor,article_id,revision,kind) values(_actor,_id,d.revision,case when _restore then 'restore_trash' else 'trash' end);
end$$;
revoke all on function public.hj_trash(uuid,uuid,timestamptz,boolean) from public,anon,authenticated;
grant execute on function public.hj_trash(uuid,uuid,timestamptz,boolean) to service_role;
do $$declare t text;op text;begin
 foreach t in array array['categories','tags','breaking_news'] loop
 foreach op in array array['insert','update','delete'] loop
 execute format('create policy hj_admin_%s on public.%I as restrictive for %s to authenticated %s (private.has_staff_role(array[''admin'',''super_admin'']::public.app_role[]))',op,t,op,case when op='insert' then 'with check' else 'using' end);
 end loop;end loop;
end$$;

-- Reads only the caller's verification state. No factor secrets or target argument.
create function private.hj_secure_session() returns boolean language sql stable security definer set search_path='' as $$
 select coalesce((select auth.jwt()->>'aal')='aal2',false) or not exists(select from auth.mfa_factors where user_id=(select auth.uid()) and status='verified')
$$;
revoke all on function private.hj_secure_session() from public,anon;
grant execute on function private.hj_secure_session() to authenticated,service_role;
do $$declare t text;begin
 foreach t in array array['profiles','user_roles','articles','authors','categories','tags','breaking_news','media_assets','media_catalog','site_settings','audit_logs','contact_messages','hj_desk','hj_notifications','hj_preferences','hj_permissions'] loop
 execute format('create policy hj_mfa on public.%I as restrictive for all to authenticated using ((select private.hj_secure_session())) with check ((select private.hj_secure_session()))',t);
 end loop;
end$$;
