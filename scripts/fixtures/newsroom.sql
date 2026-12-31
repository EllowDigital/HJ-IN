do $$
declare
 owner_id uuid:=gen_random_uuid(); founder uuid:=gen_random_uuid(); writer uuid:=gen_random_uuid(); reviewer uuid:=gen_random_uuid(); manager uuid:=gen_random_uuid(); guest uuid:=gen_random_uuid(); senior uuid:=gen_random_uuid();
 cover uuid:=gen_random_uuid();film uuid:=gen_random_uuid();photo uuid:=gen_random_uuid();portrait uuid:=gen_random_uuid();
 cat uuid:=gen_random_uuid(); author uuid:=gen_random_uuid(); other uuid:=gen_random_uuid(); role_name text; uid uuid; result jsonb; payload jsonb; sid uuid; old_no bigint; external_id uuid; linked uuid; event_count bigint; second jsonb; authorized boolean;
begin
 foreach uid in array array[owner_id,founder,writer,reviewer,manager,guest,senior] loop
  insert into auth.users(id,email) values(uid,uid::text||'@example.invalid');
  role_name=case uid when owner_id then 'super_admin' when founder then 'admin' when writer then 'journalist' when reviewer then 'editor' when manager then 'managing_editor' when senior then 'senior_journalist' else 'contributor' end;
  insert into public.user_roles(user_id,role) values(uid,role_name::public.app_role);
  update public.profiles set is_active=true where id=uid;
 end loop;
 insert into public.staff_bootstrap(id,completed_user_id) values(true,owner_id) on conflict(id) do update set completed_user_id=owner_id;
 insert into public.categories(id,name_hi,name_en,slug) values(cat,'समाचार','News','smoke-category');
 foreach uid in array array[cover,film,photo,portrait] loop
 insert into public.media_assets(id,cloudinary_public_id,cloudinary_asset_id,resource_type,secure_url,format,folder,version,bytes,width,height,uploaded_by)
 values(uid,'HindustanJanmat/2026/December/'||uid,uid::text,case when uid=film then 'video' else 'image' end,
 'https://res.cloudinary.com/example.invalid/'||uid,case when uid=film then 'mp4' else 'jpg' end,'HindustanJanmat/2026/December',1,100,640,480,writer);
 end loop;
 insert into public.authors(id,profile_id,name_hi,name_en,slug) values(author,writer,'पत्रकार','Reporter','smoke-writer'),(other,reviewer,'संपादक','Editor','smoke-editor');
 update public.authors set avatar_media_id=portrait where id=author;
 begin update public.user_roles set role='admin' where user_id=owner_id;raise exception 'Owner demotion succeeded';exception when insufficient_privilege then null;end;
 begin update public.profiles set is_active=false where id=owner_id;raise exception 'Owner suspended';exception when insufficient_privilege then null;end;
 begin perform public.manage_staff_access(founder,reviewer,'super_admin',true);raise exception 'Founder promotion succeeded';exception when others then if sqlerrm not like 'Cannot manage equal%' then raise;end if;end;
 if has_table_privilege('authenticated','articles','update') or has_function_privilege('authenticated','public.hj_story(uuid,text,jsonb)','execute') then raise exception 'Direct write grants';end if;
 set local role service_role;
 payload=jsonb_build_object('title','समाचार','language','hi','slug','first-story','category_id',cat,'author_id',author,'credits',jsonb_build_array(jsonb_build_object('id',author,'kind','primary','visible',true)),'content','{"version":1,"blocks":[{"type":"paragraph","content":[{"type":"text","text":"समाचार"}]}]}'::jsonb,'tags','[]'::jsonb,'media','[]'::jsonb,'editorial','{}'::jsonb);
 begin perform public.hj_story(writer,'save',payload||jsonb_build_object('author_id',other));raise exception 'Impersonation succeeded';exception when insufficient_privilege then null;end;
 payload=payload||jsonb_build_object('featured_media_id',cover,'video_id',film,'editorial',jsonb_build_object('gallery',jsonb_build_array(photo)));
 result=public.hj_story(writer,'submit',payload);
 if public.hj_claim_media(founder,photo) is not null then raise exception 'Gallery image deletion was allowed';end if;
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
 if (select count(*) from public.article_media where article_id=sid and purpose in ('gallery','video'))<>2 then raise exception 'Missing video or gallery';end if;
 if (select title from public.articles where id=sid)<>'नया संस्करण' then raise exception 'Wrong replacement';end if;

 -- Additional authors, translation identity, denial of self approval, stale writes and consent.
 external_id=public.hj_author(founder,jsonb_build_object('name_hi','अतिथि','name_en','Guest','slug','guest-author','is_active',true,'public_profile','{}'::jsonb,'email','external@example.invalid','show_email',false,'verified',false));
 if exists(select from public.authors where id=external_id and public_profile ? 'email') then raise exception 'Contact published';end if;
 second=payload||jsonb_build_object('language','en','translation_of',sid,'slug','first-english','title','English edition','editorial',jsonb_build_object('references','private note'),'credits',jsonb_build_array(jsonb_build_object('id',author,'kind','primary','visible',true),jsonb_build_object('id',other,'kind','coauthor','visible',true),jsonb_build_object('id',external_id,'kind','translation','visible',false)));
 result=public.hj_story(founder,'submit',second);
 linked=(result->>'id')::uuid;
 if not exists(select from public.articles x join public.articles y using(translation_group_id) where x.id=linked and y.id=sid and x.article_number<>old_no) then raise exception 'Wrong translation key';end if;
 begin perform public.hj_story(writer,'publish',jsonb_build_object('id',linked,'expected_updated_at',result->>'updated_at'));raise exception 'Unauthorized publication';exception when insufficient_privilege then null;end;
 begin perform public.hj_story(manager,'assign',jsonb_build_object('id',linked,'expected_updated_at',null,'writer',guest));raise exception 'Missing conflict check';exception when serialization_failure then null;end;
 result=public.hj_story(manager,'assign',jsonb_build_object('id',linked,'expected_updated_at',result->>'updated_at','reviewer',reviewer,'writer',guest));
 result=public.hj_story(reviewer,'review',jsonb_build_object('id',linked,'expected_updated_at',result->>'updated_at'));
 result=public.hj_story(reviewer,'check',jsonb_build_object('id',linked,'expected_updated_at',result->>'updated_at'));
 begin perform public.hj_story(reviewer,'approve',jsonb_build_object('id',linked,'expected_updated_at',result->>'updated_at'));raise exception 'Editor approved own article';exception when others then if sqlerrm<>'Independent approval required' then raise;end if;end;
 begin perform public.hj_story(founder,'approve',jsonb_build_object('id',linked,'expected_updated_at',result->>'updated_at'));raise exception 'Creator approved own article';exception when others then if sqlerrm<>'Independent approval required' then raise;end if;end;
 begin perform public.hj_story(reviewer,'reject',jsonb_build_object('id',linked,'expected_updated_at',result->>'updated_at'));raise exception 'Rejection with no reason';exception when others then if sqlerrm<>'Feedback required' then raise;end if;end;
 perform public.hj_permission(founder,manager,'publish',true);
 result=public.hj_story(manager,'approve',jsonb_build_object('id',linked,'expected_updated_at',result->>'updated_at'));
 reset role;
 set local role anon;
 if exists(select id from public.articles where id=linked) then raise exception 'Premature English release';end if;
 reset role;
 set local role service_role;
 result=public.hj_story(manager,'publish',jsonb_build_object('id',linked,'expected_updated_at',result->>'updated_at'));
 if (select count(*) from public.article_authors where article_id=linked)<>3 then raise exception 'Missing contribution';end if;
 if exists(select from public.articles where id=linked and editorial ? 'references') then raise exception 'Private source leaked';end if;
 if not exists(select from public.hj_contributions(array[author]) where total=2) then raise exception 'Wrong contributions';end if;
 insert into public.hj_preferences(user_id,page,choice,value) values(writer,'/admin/desk','size','20'),(senior,'/admin/desk','size','50');
 reset role;
 set local role anon;
 if (select count(*) from public.media_assets where id=any(array[cover,film,photo,portrait]))<>4 then raise exception 'Public asset access missing';end if;
 perform id,slug,name_hi,name_en,designation,bio_hi,bio_en,verified,public_profile,avatar_media_id,merged_into from public.authors where id=author;
 perform id,language,slug,article_number,title,subtitle,excerpt,category_id,author_id,featured_media_id,location_scope,location_state,location_city,coverage_level,published_at,updated_at,is_featured,is_breaking,translation_group_id,editorial,content,social_media_id,seo_title,seo_description from public.articles where id=linked;
 if not exists(select from public.article_categories where article_id=linked) then raise exception 'English category unavailable';end if;
 if (select count(*) from public.article_authors where article_id=linked)<>2 then raise exception 'Internal credit exposed';end if;
 if not exists(select id from public.articles where id=linked and language='en') then raise exception 'English not visible';end if;
 if (public.hj_rank('English','en',null,null,null,null,'{}',0,12)->>'total')::int<>1 then raise exception 'Ranking unavailable';end if;
 if not exists(select id from public.authors where id=author) then raise exception 'Public profile unavailable';end if;
 if has_table_privilege('anon','hj_contacts','select') or has_table_privilege('anon','hj_versions','select') or has_table_privilege('authenticated','hj_mail','select') then raise exception 'Excessive read grants';end if;
 reset role;
 perform set_config('request.jwt.claim.sub',writer::text,true);
 set local role authenticated;
 if has_column_privilege('authenticated','public.articles','author_id','UPDATE') or has_column_privilege('authenticated','public.authors','slug','UPDATE') then raise exception 'Unexpected raw column grant';end if;
 if public.hj_stage_counts() is distinct from (select coalesce(jsonb_object_agg(stage,n),'{}') from (select stage,count(*) as n from public.hj_desk group by stage) x) then raise exception 'Stage count not scoped';end if;
 if exists(select from public.hj_desk where article_id=linked) then raise exception 'Assignment leaked';end if;
 if (select count(*) from public.hj_preferences)<>1 then raise exception 'Preferences crossed accounts';end if;
 begin update public.articles set author_id=other where id=sid;raise exception 'Raw byline mutation';exception when insufficient_privilege then null;end;
 reset role;
 insert into auth.mfa_factors(user_id,status) values(writer,'verified');
 set local role authenticated;
 if exists(select from public.hj_desk) then raise exception 'Missing AAL check';end if;
 perform set_config('hj.fixture.aal','aal2',true);
 if not exists(select from public.hj_desk where article_id=sid) then raise exception 'Assigned writer denied';end if;
 reset role;
 set local role service_role;
 if (select working_title from public.hj_desk where article_id=sid)<>'नया संस्करण' then raise exception 'Old working title';end if;
 begin perform public.hj_plan(writer,date_trunc('month',now())::date,0);raise exception 'Writer saw the whole team';exception when insufficient_privilege then null;end;
 if (public.hj_plan(manager,date_trunc('month',now() at time zone 'Asia/Kolkata')::date,0)->>'total')::int<1 then raise exception 'Missing publications';end if;
 begin perform public.hj_announce(reviewer,sid,'Team');raise exception 'Editor announced';exception when insufficient_privilege then null;end;
 if public.hj_announce(founder,sid,'Editorial update')<1 or public.hj_announce(founder,sid,'Editorial update')<>0 then raise exception 'Duplicate announcement';end if;
 perform public.hj_trash(founder,linked,(select updated_at from public.articles where id=linked),false);
 perform public.hj_trash(founder,linked,(select updated_at from public.articles where id=linked),true);
 if not exists(select from public.articles where id=linked and status='draft' and trashed_at is null) then raise exception 'Restore failed';end if;

 -- A contributor works on the assigned edition and cannot impersonate its original byline.
 select jsonb_build_object('id',linked,'expected_updated_at',updated_at) into result from public.hj_desk where article_id=linked;
 begin perform public.hj_story(guest,'save',second||result||jsonb_build_object('author_id',other));raise exception 'Assigned byline replaced';exception when insufficient_privilege then null;end;
 result=public.hj_story(guest,'submit',second||result);
 result=public.hj_story(manager,'review',jsonb_build_object('id',linked,'expected_updated_at',result->>'updated_at'));
 result=public.hj_story(manager,'changes',jsonb_build_object('id',linked,'expected_updated_at',result->>'updated_at','note','Check attribution'));
 result=public.hj_story(guest,'submit',second||jsonb_build_object('id',linked,'expected_updated_at',result->>'updated_at','title','Attribution confirmed'));
 if result->>'stage'<>'resubmitted' then raise exception 'Lost correction cycle';end if;
 result=public.hj_story(manager,'review',jsonb_build_object('id',linked,'expected_updated_at',result->>'updated_at'));
 result=public.hj_story(manager,'check',jsonb_build_object('id',linked,'expected_updated_at',result->>'updated_at'));
 result=public.hj_story(manager,'approve',jsonb_build_object('id',linked,'expected_updated_at',result->>'updated_at'));
 result=public.hj_story(guest,'save',second||jsonb_build_object('id',linked,'expected_updated_at',result->>'updated_at','title','Further changes'));
 if result->>'stage'<>'draft' or exists(select from public.hj_desk where article_id=linked and (checked or approved_revision is not null)) then raise exception 'Approval survived material edit';end if;
 result=public.hj_story(guest,'lock',jsonb_build_object('id',linked,'expected_updated_at',result->>'updated_at'));
 begin perform public.hj_story(manager,'restore',jsonb_build_object('id',linked,'expected_updated_at',result->>'updated_at','revision',1));raise exception 'Lock ignored';exception when lock_not_available then null;end;
 result=public.hj_story(guest,'unlock',jsonb_build_object('id',linked,'expected_updated_at',result->>'updated_at'));
 result=public.hj_story(guest,'restore',jsonb_build_object('id',linked,'expected_updated_at',result->>'updated_at','revision',1));
 if (select body->>'title' from public.hj_versions where article_id=linked order by revision desc limit 1)<>'English edition' then raise exception 'Revision restore failed';end if;

 reset role;

end$$;
