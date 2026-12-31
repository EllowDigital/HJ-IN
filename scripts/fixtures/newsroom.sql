do $$
declare
 owner_id uuid:=gen_random_uuid(); founder uuid:=gen_random_uuid(); writer uuid:=gen_random_uuid(); reviewer uuid:=gen_random_uuid(); manager uuid:=gen_random_uuid(); guest uuid:=gen_random_uuid(); senior uuid:=gen_random_uuid();
 cat uuid:=gen_random_uuid(); author uuid:=gen_random_uuid(); other uuid:=gen_random_uuid(); role_name text; uid uuid; result jsonb; payload jsonb; sid uuid; old_no bigint;
begin
 foreach uid in array array[owner_id,founder,writer,reviewer,manager,guest,senior] loop
  insert into auth.users(id,email) values(uid,uid::text||'@example.invalid');
  role_name=case uid when owner_id then 'super_admin' when founder then 'admin' when writer then 'journalist' when reviewer then 'editor' when manager then 'managing_editor' when senior then 'senior_journalist' else 'contributor' end;
  insert into public.user_roles(user_id,role) values(uid,role_name::public.app_role);
  update public.profiles set is_active=true where id=uid;
 end loop;
 insert into public.staff_bootstrap(id,completed_user_id) values(true,owner_id) on conflict(id) do update set completed_user_id=owner_id;
 insert into public.categories(id,name_hi,name_en,slug) values(cat,'समाचार','News','smoke-category');
 insert into public.authors(id,profile_id,name_hi,name_en,slug) values(author,writer,'पत्रकार','Reporter','smoke-writer'),(other,reviewer,'संपादक','Editor','smoke-editor');
 begin update public.user_roles set role='admin' where user_id=owner_id;raise exception 'Owner demotion succeeded';exception when insufficient_privilege then null;end;
 begin update public.profiles set is_active=false where id=owner_id;raise exception 'Owner suspended';exception when insufficient_privilege then null;end;
 begin perform public.manage_staff_access(founder,reviewer,'super_admin',true);raise exception 'Founder promotion succeeded';exception when others then if sqlerrm not like 'Cannot manage equal%' then raise;end if;end;
 if has_table_privilege('authenticated','articles','update') or has_function_privilege('authenticated','public.hj_story(uuid,text,jsonb)','execute') then raise exception 'Direct write grants';end if;
 set local role service_role;
 payload=jsonb_build_object('title','समाचार','language','hi','slug','first-story','category_id',cat,'author_id',author,'credits',jsonb_build_array(jsonb_build_object('id',author,'kind','primary','visible',true)),'content','{"version":1,"blocks":[{"type":"paragraph","content":[{"type":"text","text":"समाचार"}]}]}'::jsonb,'tags','[]'::jsonb,'media','[]'::jsonb,'editorial','{}'::jsonb);
 begin perform public.hj_story(writer,'save',payload||jsonb_build_object('author_id',other));raise exception 'Impersonation succeeded';exception when insufficient_privilege then null;end;
 result=public.hj_story(writer,'submit',payload);
 sid=(result->>'id')::uuid;old_no=(result->>'article_number')::bigint;
 result=public.hj_story(manager,'assign',jsonb_build_object('id',sid,'expected_updated_at',result->>'updated_at','reviewer',reviewer));
 result=public.hj_story(reviewer,'review',jsonb_build_object('id',sid,'expected_updated_at',result->>'updated_at'));
 result=public.hj_story(reviewer,'check',jsonb_build_object('id',sid,'expected_updated_at',result->>'updated_at'));
 result=public.hj_story(reviewer,'approve',jsonb_build_object('id',sid,'expected_updated_at',result->>'updated_at'));
 result=public.hj_story(founder,'publish',jsonb_build_object('id',sid,'expected_updated_at',result->>'updated_at'));
 if not exists(select from public.articles where id=sid and author_id=author and created_by=writer and article_number=old_no and status='published') then raise exception 'Wrong public version';end if;
 result=public.hj_story(writer,'save',payload||jsonb_build_object('id',sid,'expected_updated_at',result->>'updated_at','title','नया संस्करण'));
 if (select title from public.articles where id=sid)<>'समाचार' or exists(select from public.hj_desk where article_id=sid and approved_revision is not null) then raise exception 'Draft leaked';end if;
 result=public.hj_story(founder,'schedule',jsonb_build_object('id',sid,'expected_updated_at',result->>'updated_at','release_at',now()+interval '1 hour','note','Breaking update'));
 update public.hj_desk set release_at=now()-interval '1 second' where article_id=sid;
 if public.publish_due_articles()<>1 then raise exception 'Schedule failed';end if;
 if public.publish_due_articles()<>0 then raise exception 'Double publication';end if;
 if (select title from public.articles where id=sid)<>'नया संस्करण' then raise exception 'Wrong replacement';end if;
reset role;
end$$;
