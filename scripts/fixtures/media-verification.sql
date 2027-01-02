-- Rolled back. Covers both an image and a video on the original and upgraded desk.
do $$
declare
 manager uuid:=gen_random_uuid(); reporter uuid:=gen_random_uuid(); uid uuid;
 image_id uuid:=gen_random_uuid(); clip uuid:=gen_random_uuid(); file_id uuid;
 run_id uuid:=gen_random_uuid(); other uuid:=gen_random_uuid(); reply jsonb;
 folder_path text:='HindustanJanmat/2027/January'; kind text; ext text; path text;
begin
 foreach uid in array array[manager,reporter] loop
   insert into auth.users(id,email) values(uid,uid::text||'@example.invalid');
   insert into public.user_roles(user_id,role) values(uid,(case when uid=manager then 'admin' else 'journalist' end)::public.app_role);
   update public.profiles set is_active=true where id=uid;
 end loop;
 if has_function_privilege('authenticated','public.hj_media_verification(uuid,text,uuid[],boolean,uuid,jsonb)','execute')
    or has_function_privilege('anon','public.hj_media_verification(uuid,text,uuid[],boolean,uuid,jsonb)','execute')
    or has_table_privilege('authenticated','private.hj_media_checks','update')
 then raise exception 'Verification access exposed';end if;
 set local role service_role;
 foreach file_id in array array[image_id,clip] loop
   kind:=case when file_id=image_id then 'image' else 'video' end;
   ext:=case when file_id=image_id then 'jpg' else 'mp4' end;
   path:=folder_path||'/'||kind||'-test';
   insert into public.media_upload_requests(requested_by,expected_public_id,resource_type,folder,expires_at)
     values(reporter,path,kind,folder_path,now()+interval '1 hour');
   insert into public.media_assets(id,cloudinary_public_id,cloudinary_asset_id,resource_type,secure_url,format,folder,version,bytes,width,height,uploaded_by)
     values(file_id,path,replace(file_id::text,'-',''),kind,'https://res.cloudinary.com/test/'||kind||'/authenticated/v1/'||path||'.'||ext,ext,folder_path,1,60,400,240,reporter);
 end loop;
 -- A completed server upload already verified the provider receipt.
 update public.media_upload_requests set media_asset_id=image_id,completed_at=now() where expected_public_id=folder_path||'/image-test';
 reply:=public.hj_media_verification(reporter,'read',array[image_id],false,run_id,null);
 if reply->0->>'status' is distinct from 'present' then raise exception 'Finalized upload was rechecked'; end if;
 reply:=public.hj_media_verification(reporter,'claim',array[image_id,clip],false,run_id,null);
 if not reply @> jsonb_build_array(jsonb_build_object('id',image_id,'status','present'),jsonb_build_object('id',clip,'status','unchecked'))
 then raise exception 'Existing image was claimed or new video skipped'; end if;
 reply:=public.hj_media_verification(manager,'claim',array[clip],true,other,null);
 if reply->0->>'status' is distinct from 'busy' then raise exception 'Duplicate provider request';end if;
 begin
   perform public.hj_media_verification(reporter,'save',array[clip],false,other,jsonb_build_array(jsonb_build_object('id',clip,'version',1,'status','present')));
   raise exception 'Foreign claim accepted';
 exception when sqlstate 'HJ412' then null;end;
 perform public.hj_media_verification(reporter,'save',array[clip],false,run_id,jsonb_build_array(jsonb_build_object('id',clip,'version',1,'status','present')));
 update private.hj_media_checks set checked_at=now()-interval '5 years' where media_id in (image_id,clip);
 reply:=public.hj_media_verification(manager,'claim',array[clip,image_id],false,other,null);
 if exists(select from jsonb_array_elements(reply) x where x->>'status'<>'present')
   or exists(select from private.hj_media_checks where media_id in (clip,image_id) and lease is not null)
 then raise exception 'Saved verification expired';end if;
 begin
   perform public.hj_media_verification(reporter,'claim',array[image_id],true,other,null);
   raise exception 'Reporter forced a check';
 exception when insufficient_privilege then null;end;
 reply:=public.hj_media_verification(manager,'claim',array[image_id,clip],true,other,null);
 if exists(select from jsonb_array_elements(reply) x where x->>'status'<>'unchecked')
 then raise exception 'Explicit check skipped a file';end if;
 perform public.hj_media_verification(manager,'save',array[image_id,clip],true,other,
   jsonb_build_array(jsonb_build_object('id',clip,'version',1,'status','missing'),jsonb_build_object('id',image_id,'version',1,'status','failed')));
 update private.hj_media_checks set checked_at=now()-interval '1 year' where media_id in (image_id,clip);
 reply:=public.hj_media_verification(reporter,'claim',array[image_id,clip],false,run_id,null);
 if not reply @> jsonb_build_array(jsonb_build_object('id',image_id,'status','failed'),jsonb_build_object('id',clip,'status','missing'))
 then raise exception 'Failed manual scan triggered another automatic request';end if;
 update public.media_assets set version=2 where id=image_id;
 reply:=public.hj_media_verification(reporter,'claim',array[image_id],false,run_id,null);
 if reply->0->>'status' is distinct from 'unchecked' then raise exception 'Old verification applied to new version';end if;
 update private.hj_media_checks set lease_until=clock_timestamp()-interval '1 second' where media_id=image_id;
 reply:=public.hj_media_verification(manager,'claim',array[image_id],false,other,null);
 if reply->0->>'status' is distinct from 'unchecked' then raise exception 'Abandoned check did not recover';end if;
 begin
   perform public.hj_media_verification(manager,'save',array[image_id],false,other,jsonb_build_array(jsonb_build_object('id',image_id,'version',1,'status','present')));
   raise exception 'Stale receipt was accepted';
 exception when sqlstate 'HJ412' then null;end;
 perform public.hj_media_verification(manager,'save',array[image_id],false,other,jsonb_build_array(jsonb_build_object('id',image_id,'version',2,'status','failed')));
 reply:=public.hj_media_verification(manager,'claim',array[image_id],false,run_id,null);
 if reply->0->>'status' is distinct from 'failed' then raise exception 'No retry cooldown for a failed check';end if;
 update private.hj_media_checks set checked_at=now()-interval '6 minutes' where media_id=image_id;
 reply:=public.hj_media_verification(manager,'claim',array[image_id],false,run_id,null);
 if reply->0->>'status' is distinct from 'unchecked' then raise exception 'Unverified file could not be retried';end if;
 update public.media_assets set status='deleted' where id=clip;
 if public.hj_media_verification(manager,'read',array[clip],false,other,null)<>'[]'::jsonb then raise exception 'Deleted media re-entered inventory';end if;
 reset role;
 perform set_config('request.jwt.claim.sub',manager::text,true);
 set local role authenticated;
 if public.hj_media_revision_links(array[clip,image_id]) is distinct from jsonb_build_object(clip::text,'',image_id::text,'')
 then raise exception 'Unrelated file identified as protected';end if;
 perform set_config('request.jwt.claim.sub',reporter::text,true);
 begin perform public.hj_media_revision_links(array[image_id]);
   raise exception 'Non-admin received revision labels';
 exception when insufficient_privilege then null;end;
 reset role;
end $$;
