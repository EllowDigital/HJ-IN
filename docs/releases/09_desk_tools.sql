create function public.hj_batch(_actor uuid,_changes jsonb,_action text,_note text) returns integer language plpgsql set search_path='' as $$
declare x jsonb;n int:=0;
begin
 perform pg_advisory_xact_lock_shared(827346219);
 if not private.hj_allowed(_actor,'unpublish') or _action not in ('archive','unpublish') or jsonb_array_length(_changes) not between 1 and 20 or nullif(trim(_note),'') is null then raise exception 'Batch denied';end if;
 for x in select value from jsonb_array_elements(_changes) order by value->>'id' loop
 perform public.hj_story(_actor,_action,jsonb_build_object('id',x->>'id','expected_updated_at',x->>'version','note',_note));
 n=n+1;
 end loop;
 return n;
end$$;
revoke all on function public.hj_batch(uuid,jsonb,text,text) from public,anon,authenticated;
grant execute on function public.hj_batch(uuid,jsonb,text,text) to service_role;
create function public.hj_stage_counts() returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_object_agg(stage,n),'{}') from (select stage,count(*) n from public.hj_desk d join public.articles a on a.id=d.article_id where a.trashed_at is null group by stage) t
$$;
revoke all on function public.hj_stage_counts() from public,anon;
grant execute on function public.hj_stage_counts() to authenticated,service_role;
create index hj_events_access on public.hj_events(kind,created_at desc);
create function private.hj_staff_status() returns trigger language plpgsql set search_path='' as $$
begin
 if new.is_active is distinct from old.is_active or new.suspended_at is distinct from old.suspended_at then
 insert into public.hj_events(actor,kind,details) values(nullif(current_setting('hj.actor',true),'')::uuid,'staff_status',jsonb_build_object('user',new.id,'active',new.is_active,'suspended',new.suspended_at is not null));
 if new.is_active then insert into public.hj_notifications(user_id,kind,body) values(new.id,'activation','Staff access activated.');end if;
 end if;
 return new;
end$$;
create trigger hj_staff_status after update of is_active,suspended_at on public.profiles for each row execute function private.hj_staff_status();
revoke all on function private.hj_staff_status() from public,anon,authenticated;
grant execute on function private.hj_staff_status() to service_role;
-- Authenticated staff may read only their own and assigned work. Reassigning a reviewer must remove access.
alter policy assigned_desk on public.hj_desk using(private.has_staff_role(array['admin','super_admin','managing_editor']::public.app_role[]) or (writer=(select auth.uid()) and private.has_staff_role(array['editor','journalist']::public.app_role[])) or (reviewer=(select auth.uid()) and private.has_staff_role(array['editor']::public.app_role[])));
-- Supabase schema cache refreshes only after the release commits.
notify pgrst,'reload schema';
