-- In-memory only. Rehearse a completed upload, interrupted removal, retry and restricted history.
do $$
declare
 admin_id uuid:=gen_random_uuid(); writer uuid:=gen_random_uuid(); uid uuid;
 asset uuid:=gen_random_uuid(); provider text:=replace(asset::text,'-','');
 folder_path text:='HindustanJanmat/2027/January'; name text:=folder_path||'/cover-06';
begin
 foreach uid in array array[admin_id,writer] loop
   insert into auth.users(id,email) values(uid,uid::text||'@example.invalid');
   insert into public.user_roles(user_id,role) values(uid,(case when uid=admin_id then 'admin' else 'journalist' end)::public.app_role);
   update public.profiles set is_active=true where id=uid;
 end loop;
 set local role service_role;
 insert into public.media_upload_requests(requested_by,expected_public_id,resource_type,folder,expires_at)
   values(writer,name,'image',folder_path,now()+interval '1 hour');
 insert into public.media_assets(id,cloudinary_public_id,cloudinary_asset_id,resource_type,secure_url,format,folder,version,bytes,width,height,uploaded_by)
   values(asset,name,provider,'image','https://res.cloudinary.com/test/image/authenticated/v1/'||name||'.jpg','jpg',folder_path,1,100,640,480,writer);
 update public.media_upload_requests set media_asset_id=asset,completed_at=now() where expected_public_id=name;
 if not exists(select from public.media_catalog where media_id=asset) then raise exception 'Missing catalog row';end if;
 begin perform public.hj_claim_media(writer,asset); raise exception 'Writer could remove media';exception when insufficient_privilege then null;end;
 update public.profiles set avatar_media_id=asset where id=writer;
 if public.hj_claim_media(admin_id,asset) is not null then raise exception 'Avatar was claimed';end if;
 update public.profiles set avatar_media_id=null where id=writer;
 if public.hj_claim_media(admin_id,asset) is distinct from provider then raise exception 'Orphan not claimed';end if;
 if public.hj_claim_media(admin_id,asset) is distinct from provider then raise exception 'Retry failed';end if;
 begin perform public.hj_finish_media(admin_id,asset,'wrong');raise exception 'Stale id accepted';exception when others then if sqlerrm<>'Cleanup target changed' then raise;end if;end;
 perform public.hj_finish_media(admin_id,asset,provider);
 if exists(select from public.media_assets where id=asset) or exists(select from public.media_catalog where media_id=asset)
 or exists(select from public.media_upload_requests where expected_public_id=name) then raise exception 'Orphan remains';end if;
 if not exists(select from public.audit_logs where entity_type='media_assets' and action='delete' and entity_id=asset and actor_id=admin_id) then raise exception 'No deletion receipt';end if;
 reset role;
end $$;
