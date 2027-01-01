-- Uses only PGlite fixtures. The caller rolls back the entire test.
do $$
declare
 admin_id uuid:=gen_random_uuid(); writer uuid:=gen_random_uuid(); uid uuid;
 asset uuid:=gen_random_uuid(); provider text:=replace(asset::text,'-','');
 folder_path text:='HindustanJanmat/2027/January'; name text:=folder_path||'/assigned-cover';
 token uuid:=gen_random_uuid(); digest text:=repeat('f',64); answer jsonb; receipt jsonb;
 restored text:=replace(gen_random_uuid()::text,'-','');
begin
 foreach uid in array array[admin_id,writer] loop
   insert into auth.users(id,email) values(uid,uid::text||'@example.invalid');
   insert into public.user_roles(user_id,role) values(uid,(case when uid=admin_id then 'admin' else 'journalist' end)::public.app_role);
   update public.profiles set is_active=true where id=uid;
 end loop;
 if has_function_privilege('authenticated','public.hj_image_change(uuid,uuid,bigint,text,boolean,uuid,text,jsonb)','execute')
    or has_function_privilege('anon','public.hj_media_removal(uuid,uuid,bigint,boolean,text)','execute')
    or has_table_privilege('authenticated','private.hj_image_changes','select')
 then raise exception 'Private media operations exposed';end if;
 set local role service_role;
 insert into public.media_upload_requests(requested_by,expected_public_id,resource_type,folder,expires_at,original_name,content_hash)
   values(writer,name,'image',folder_path,now()+interval '1 hour','old.jpg',repeat('e',64));
 begin
   insert into public.media_upload_requests(requested_by,expected_public_id,resource_type,folder,expires_at,content_hash)
     values(admin_id,name||'-again','image',folder_path,now()+interval '1 hour',repeat('e',64));
   raise exception 'Parallel duplicate accepted';
 exception when sqlstate 'HJ409' then null;end;
 insert into public.media_assets(id,cloudinary_public_id,cloudinary_asset_id,resource_type,secure_url,format,folder,version,bytes,width,height,uploaded_by,credit)
   values(asset,name,provider,'image','https://res.cloudinary.com/test/image/authenticated/v1/'||name||'.jpg','jpg',folder_path,1,100,640,480,writer,'Original credit');
 update public.media_upload_requests set media_asset_id=asset,completed_at=now() where expected_public_id=name;
 begin perform public.hj_image_change(writer,asset,1,digest,false,token,'reserve',null);
   raise exception 'Writer authorized';
 exception when insufficient_privilege then null;end;
 begin perform public.hj_image_change(admin_id,asset,1,repeat('e',64),false,token,'reserve',null);
   raise exception 'Duplicate replacement accepted';
 exception when sqlstate 'HJ409' then null;end;
 answer:=public.hj_image_change(admin_id,asset,1,digest,false,token,'reserve',null);
 if answer->>'token'<>token::text then raise exception 'Wrong lease';end if;
 begin perform public.hj_claim_media(admin_id,asset);raise exception 'Delete raced a pending image';
 exception when sqlstate 'HJ423' then null;end;
 begin perform public.hj_image_change(admin_id,asset,1,digest,false,gen_random_uuid(),'reserve',null);
   raise exception 'Simultaneous replacement accepted';
 exception when sqlstate 'HJ423' then null;end;
 reset role;
 set local role authenticated;
 perform set_config('request.jwt.claim.sub',writer::text,true);
 if cardinality(public.hj_pending_images(array[asset]))<>0 then raise exception 'Writer saw change status';end if;
 perform set_config('request.jwt.claim.sub',admin_id::text,true);
 if public.hj_pending_images(array[asset])<>array[asset] then raise exception 'Admin could not see pending change';end if;
 perform set_config('request.jwt.claim.sub','',true);
 reset role;
 set local role service_role;
 update private.hj_image_changes set started_at=now()-interval '2 minutes' where media_id=asset;
 answer:=public.hj_image_change(admin_id,asset,1,digest,false,gen_random_uuid(),'resume',null);
 if answer->>'token'<>token::text or not (answer->>'resumed')::boolean then raise exception 'Missing retry'; end if;
 update public.profiles set avatar_media_id=asset where id=writer;
 receipt:=jsonb_build_object('public_id',name,'asset_id',provider,'asset_folder',folder_path,'format','jpg','version',2,
    'width',900,'height',600,'bytes',130,'type','authenticated','resource_type','image',
    'secure_url','https://res.cloudinary.com/test/image/authenticated/v2/'||name||'.jpg');
 begin perform public.hj_image_change(admin_id,asset,1,digest,false,token,'commit',receipt||jsonb_build_object('asset_id',restored));
   raise exception 'Mismatched ID accepted';
 exception when sqlstate 'HJ412' then null;end;
 perform public.hj_image_change(admin_id,asset,1,digest,false,token,'commit',receipt);
 if not exists(select from public.media_assets m join public.media_catalog c on m.id=c.media_id
   join public.profiles p on p.avatar_media_id=m.id where m.id=asset and p.id=writer and m.version=2 and m.width=900
   and m.uploaded_by=writer and m.credit='Original credit' and m.cloudinary_asset_id=provider
   and m.cloudinary_public_id=name and c.filename='assigned-cover.jpg' and c.original_name='old.jpg' and c.content_hash=digest)
 then raise exception 'Replacement broke references, credits or filename';end if;
 if not exists(select from public.audit_logs where entity_id=asset and actor_id=admin_id and action='update' and 'version'=any(changed_fields))
 then raise exception 'No replacement audit';end if;
 begin perform public.hj_media_removal(admin_id,asset,1,true,provider);raise exception 'Stale delete accepted';
 exception when sqlstate 'HJ412' then null;end;
 if public.hj_media_removal(admin_id,asset,2,true,provider) is not null then raise exception 'Profile deleted';end if;
 token:=gen_random_uuid();
 perform public.hj_image_change(admin_id,asset,2,digest,true,token,'reserve',null);
 receipt:=receipt||jsonb_build_object('asset_id',restored,'version',3,'secure_url','https://res.cloudinary.com/test/image/authenticated/v3/'||name||'.jpg');
 perform public.hj_image_change(admin_id,asset,2,digest,true,token,'commit',receipt);
 if not exists(select from public.media_assets where id=asset and cloudinary_asset_id=restored and cloudinary_public_id=name and version=3) then raise exception 'Restore failed';end if;
 update public.profiles set avatar_media_id=null where id=writer;
 perform public.hj_media_removal(admin_id,asset,3,true,restored);
 if exists(select from public.media_assets where id=asset) or exists(select from private.hj_image_changes where media_id=asset)
 then raise exception 'Missing record remained';end if;
 reset role;
end $$;
