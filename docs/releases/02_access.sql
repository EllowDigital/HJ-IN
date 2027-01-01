-- Additive newsroom release for review and staging. Requires 20261230095258.
set local lock_timeout='4s';
do $$begin
 if not exists (select from public.staff_bootstrap b join public.profiles p on p.id=b.completed_user_id join public.user_roles r on r.user_id=p.id where r.role='super_admin' and p.is_active)
 and exists(select from public.user_roles) then raise exception 'Verify original owner before upgrade'; end if;
end$$;

create function private.hj_protect_owner() returns trigger language plpgsql set search_path='' as $$
declare owner_id uuid; target uuid;
begin
 select completed_user_id into owner_id from public.staff_bootstrap where id;
 if tg_table_name='staff_bootstrap' then
   if old.completed_user_id is not null and (tg_op='DELETE' or new.completed_user_id is distinct from old.completed_user_id) then raise exception 'Owner identity is permanent';end if;
 else
   perform pg_advisory_xact_lock(827346219);
   target=coalesce(to_jsonb(old)->>'user_id',to_jsonb(old)->>'id')::uuid;
   if target=owner_id then
    if tg_table_name='user_roles' or tg_op='DELETE' or
       coalesce(nullif(current_setting('hj.actor',true),'')::uuid,auth.uid()) is distinct from target
       or (to_jsonb(new)-array['full_name','designation','contact_phone','biography','staff_location','avatar_media_id','updated_at']) is distinct from
          (to_jsonb(old)-array['full_name','designation','contact_phone','biography','staff_location','avatar_media_id','updated_at'])
    then raise exception 'Protected Developer' using errcode='42501'; end if;
   end if;
   if exists(select from public.user_roles r join public.profiles p on p.id=r.user_id where p.id=target and p.is_active and r.role='super_admin')
    and (tg_op='DELETE' or to_jsonb(new)->>'role'<>'super_admin' or to_jsonb(new)->>'is_active'='false')
    and not exists(select from public.user_roles r join public.profiles p on p.id=r.user_id where p.id<>target and p.is_active and r.role='super_admin')
    then raise exception 'Last active Super Admin';end if;
 end if;
 if tg_op='DELETE' then return old;end if;return new;
end$$;
revoke all on function private.hj_protect_owner() from public,anon,authenticated;
create trigger guard_owner before delete or update on public.staff_bootstrap for each row execute function private.hj_protect_owner();
create trigger guard_owner before delete or update on public.user_roles for each row execute function private.hj_protect_owner();
create trigger guard_owner before delete or update on public.profiles for each row execute function private.hj_protect_owner();
revoke update(full_name,avatar_media_id) on public.profiles from authenticated;
CREATE OR REPLACE FUNCTION public.hj_save_profile(_actor uuid, _target uuid, _version timestamp with time zone, _name text, _designation text, _phone text, _bio text, _location text, _photo uuid)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare actor public.app_role; target public.app_role; saved timestamptz;
begin
 perform pg_advisory_xact_lock(827346219);
 select r.role into actor from public.user_roles r join public.profiles p on p.id=r.user_id where r.user_id=_actor and p.is_active for share of r,p;
 select role into target from public.user_roles where user_id=_target for share;
 if actor is null or target is null or (_actor<>_target and not (actor='super_admin' or (actor='admin' and target not in ('admin','super_admin'))))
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
end $function$
;
create table public.hj_permissions(
 user_id uuid references public.user_roles(user_id) on delete cascade,permission text check(permission in ('publish','schedule','approve','reject')),
 allowed boolean not null, actor uuid not null references public.profiles,changed_at timestamptz not null default now(),primary key(user_id,permission));
create table public.hj_preferences(user_id uuid references public.profiles on delete cascade, page text check(length(page) between 1 and 140), choice text check(length(choice) between 1 and 64),value text not null check(length(value)<=180), updated_at timestamptz default now(), primary key(user_id,page,choice));
create table public.hj_notifications(id uuid primary key default gen_random_uuid(),user_id uuid not null references public.profiles on delete cascade,kind text not null,article_id uuid references public.articles on delete cascade,body text not null,created_at timestamptz default now(),read_at timestamptz);
create index hj_notice_recents on public.hj_notifications(user_id,created_at desc);
create table public.hj_events(id uuid primary key default gen_random_uuid(),actor uuid references public.profiles,article_id uuid references public.articles on delete set null,revision bigint,kind text not null,note text,details jsonb not null default '{}',created_at timestamptz not null default clock_timestamp());
create index hj_events_story on public.hj_events(article_id,created_at desc);
create index hj_events_time on public.hj_events(created_at desc);
create function private.hj_staff(uid uuid) returns text language sql stable set search_path='' as $$
 select r.role::text from public.user_roles r join public.profiles p on p.id=r.user_id where p.is_active and p.suspended_at is null and p.id=uid
$$;
create function private.hj_allowed(uid uuid,perm text) returns boolean language sql stable set search_path='' as $$
 select coalesce(case when who in ('admin','super_admin') then perm<>'system' or who='super_admin'
 when who in ('editor','managing_editor') then coalesce((select allowed from public.hj_permissions where user_id=uid and permission=perm),defaults->who ? perm)
 else defaults->who ? perm end,false)
 from (select private.hj_staff(uid) who,'{"super_admin":["view","create","edit_own","submit","media_upload","edit_all","assign","analytics","edit_assigned","review","approve","reject","publish","schedule","unpublish","delete","restore","manage_authors","assign_authors","manage_users","manage_roles","manage_media","manage_newsletters","manage_settings","view_audit","system"],"admin":["view","create","edit_own","submit","media_upload","edit_all","assign","analytics","edit_assigned","review","approve","reject","publish","schedule","unpublish","delete","restore","manage_authors","assign_authors","manage_users","manage_roles","manage_media","manage_newsletters","manage_settings","view_audit"],"managing_editor":["view","create","edit_own","submit","media_upload","edit_all","assign","analytics","edit_assigned","review","approve","reject"],"editor":["view","create","edit_own","submit","media_upload","edit_assigned","review","approve","reject"],"senior_journalist":["view","create","edit_own","submit","media_upload"],"journalist":["view","create","edit_own","submit","media_upload"],"contributor":["view","create","edit_own","submit","media_upload"]}'::jsonb defaults) x
$$;
create function private.hj_role_notice() returns trigger language plpgsql set search_path='' as $$
declare staff_id uuid:=coalesce(new.user_id,old.user_id);
begin
 if tg_op='UPDATE' and new.role=old.role then return new;end if;
 delete from public.hj_permissions where user_id=staff_id;
 insert into public.hj_notifications(user_id,kind,body) values(staff_id,'role','Your newsroom role changed.');
 insert into public.hj_events(actor,kind,details) values(nullif(current_setting('hj.actor',true),'')::uuid,'role',jsonb_build_object('user',staff_id,'before',old.role,'after',new.role));return null;
end$$;
create trigger hj_role_notice after insert or update or delete on public.user_roles for each row execute function private.hj_role_notice();
create function public.hj_permission(_actor uuid,_target uuid,_permission text,_allowed boolean) returns void language plpgsql set search_path='' as $$
begin
 perform pg_advisory_xact_lock(827346219);
 if not private.hj_allowed(_actor,'manage_roles') or coalesce(private.hj_staff(_target),'') not in ('editor','managing_editor') or _target=_actor then raise exception 'Permission denied';end if;
 insert into public.hj_permissions values(_target,_permission,_allowed,_actor,now()) on conflict(user_id,permission) do update set actor=_actor,allowed=_allowed,changed_at=now();
 insert into public.hj_events(actor,kind,details) values(_actor,'permission',jsonb_build_object('user',_target,'right',_permission,'allowed',_allowed));
 insert into public.hj_notifications(user_id,kind,body) values(_target,'permission','Permission changed · '||_permission);
end$$;
revoke all on function public.hj_permission(uuid,uuid,text,boolean),private.hj_role_notice(),private.hj_staff(uuid),private.hj_allowed(uuid,text) from public,anon,authenticated;
grant execute on function public.hj_permission(uuid,uuid,text,boolean),private.hj_role_notice(),private.hj_staff(uuid),private.hj_allowed(uuid,text) to service_role;
-- Never extend editor powers by making every non-journalist an administrator.
create or replace function private.has_staff_role(_roles public.app_role[]) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.user_roles r join public.profiles p on p.id=r.user_id where p.id=(select auth.uid()) and p.is_active and p.suspended_at is null and
 (r.role=any(_roles) or (r.role in ('senior_journalist','contributor') and 'journalist'=any(_roles))
 or (r.role='managing_editor' and 'editor'=any(_roles))))
$$;
do $$declare t text;begin
 foreach t in array array['hj_permissions','hj_preferences','hj_notifications','hj_events'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant select,insert,update,delete on public.%I to service_role',t);
 end loop;
end$$;
revoke update,delete,truncate on public.hj_events from service_role;
grant select on public.hj_preferences,public.hj_notifications,public.hj_permissions to authenticated;
create policy preferences_own on public.hj_preferences for select to authenticated using(user_id=(select auth.uid()));
create policy notices_own on public.hj_notifications for select to authenticated using(user_id=(select auth.uid()));
create policy own_permissions on public.hj_permissions for select to authenticated using(user_id=(select auth.uid()));
