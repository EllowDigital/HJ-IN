-- Rollback-only test for the November controls and the newsroom policies.
do $$
declare
 manager uuid:=gen_random_uuid(); senior uuid:=gen_random_uuid(); contributor uuid:=gen_random_uuid(); developer uuid:=gen_random_uuid();
 a uuid:=gen_random_uuid(); e uuid:=gen_random_uuid(); j uuid:=gen_random_uuid(); uid uuid;
 parent uuid:=gen_random_uuid(); child uuid:=gen_random_uuid(); tag1 uuid:=gen_random_uuid(); tag2 uuid:=gen_random_uuid();
 author uuid:=gen_random_uuid(); story uuid; payload jsonb; saved jsonb; items jsonb; original_no bigint;
 upgraded boolean:=to_regclass('public.hj_desk') is not null;
begin
 foreach uid in array array[a,e,j] loop
   insert into auth.users(id,email) values(uid,uid::text||'@example.invalid');
   insert into public.user_roles(user_id,role) values(uid,(case uid when a then 'admin' when e then 'editor' else 'journalist' end)::public.app_role);
   update public.profiles set is_active=true where id=uid;
 end loop;
 if upgraded then
   foreach uid in array array[manager,senior,contributor,developer] loop
     insert into auth.users(id,email) values(uid,uid::text||'@example.invalid');
     insert into public.user_roles(user_id,role) values(uid,(case uid when manager then 'managing_editor'
        when senior then 'senior_journalist' when contributor then 'contributor' else 'super_admin' end)::public.app_role);
     update public.profiles set is_active=true where id=uid;
   end loop;
 end if;
 insert into public.authors(id,name_hi,name_en,slug) values(author,'लेखक','Writer','tax-writer');
 if has_function_privilege('anon','public.hj_reorder_categories(jsonb)','execute') then raise exception 'Public reorder';end if;
 set local role authenticated;
 foreach uid in array array[j,senior,contributor] loop
   if not upgraded and uid<>j then continue;end if;
   perform set_config('request.jwt.claim.sub',uid::text,true);
   begin insert into public.tags(name_hi,name_en,slug) values('खेल','खेल','sports-denied');
     raise exception 'Writer created a tag';exception when insufficient_privilege then null;end;
   begin insert into public.categories(name_hi,name_en,slug) values('स्थानीय','स्थानीय','local-denied');
     raise exception 'Writer created a category';exception when insufficient_privilege then null;end;
   begin perform public.hj_reorder_categories('[]'::jsonb);
     raise exception 'Writer reordered categories';exception when insufficient_privilege then null;end;
 end loop;
 perform set_config('request.jwt.claim.sub',e::text,true);
 insert into public.categories(id,name_hi,name_en,slug,display_order) values(parent,'शिक्षा','शिक्षा','education',-999);
 insert into public.categories(id,name_hi,name_en,slug,display_order,parent_id) values(child,'रोजगार','रोजगार','jobs',-999,parent);
 insert into public.tags(id,name_hi,name_en,slug) values(tag1,' उत्तर  प्रदेश ','उत्तर प्रदेश','up'),(tag2,'लखनऊ','लखनऊ','lucknow');
 insert into public.tags(name_hi,name_en,slug) values('SBI','SBI','sbi'),('SBI डेटा लीक','SBI डेटा लीक','sbi-data-leak');
 begin insert into public.tags(name_hi,name_en,slug) values(' sBi ','sBi','sbi-again');
   raise exception 'Case-only duplicate accepted';exception when unique_violation then null;end;
 begin insert into public.categories(name_hi,name_en,slug) values('SBI','SBI','english-only');
   raise exception 'Hindi category requirement lost';exception when check_violation then null;end;
 if (select name_hi from public.tags where id=tag1) is distinct from 'उत्तर प्रदेश' then raise exception 'Whitespace normalization';end if;
 begin insert into public.tags(name_hi,name_en,slug) values('उत्तर'||chr(8204)||chr(160)||'प्रदेश','उत्तर प्रदेश','up-copy');
   raise exception 'Duplicate accepted';exception when unique_violation then null;end;
 begin insert into public.categories(name_hi,name_en,slug) values('शिक्षा ','शिक्षा','education-copy');
   raise exception 'Category duplicate accepted';exception when unique_violation then null;end;
 begin insert into public.categories(name_hi,name_en,slug) values('सुर्ख़ियाँ','सुर्ख़ियाँ','latest');
   raise exception 'Reserved category slug accepted';exception when check_violation then null;end;
 if upgraded then
  update public.tags set name_hi='बदलाव' where id=tag1;
  if found then raise exception 'Editor can rename saved tag';end if;
  perform set_config('request.jwt.claim.sub',manager::text,true);
  insert into public.tags(name_hi,name_en,slug) values('खेल','खेल','sports');
  insert into public.categories(name_hi,name_en,slug) values('समाचार','समाचार','news');
  begin perform public.hj_reorder_categories('[]'::jsonb);
    raise exception 'Managing editor reordered categories';exception when insufficient_privilege then null;end;
  perform set_config('request.jwt.claim.sub',developer::text,true);
  update public.tags set is_active=false where slug='sports';
  if not found then raise exception 'Developer could not deactivate tag';end if;
 end if;
 perform set_config('request.jwt.claim.sub',a::text,true);
 update public.tags set name_hi='लखनऊ नगर' where id=tag2;
 if (select name_en from public.tags where id=tag2) is distinct from 'लखनऊ नगर' then raise exception 'Stale tag fallback';end if;
 update public.tags set name_en='Lucknow' where id=tag2;
 update public.tags set name_hi='लखनऊ' where id=tag2;
 if (select name_en from public.tags where id=tag2) is distinct from 'Lucknow' then raise exception 'Translation overwritten';end if;
 select jsonb_agg(jsonb_build_object('id',id,'version',updated_at) order by id desc) into items from public.categories where id in(parent,child);
 perform public.hj_reorder_categories(items);
 if (select display_order from public.categories where id=greatest(parent,child)) >= (select display_order from public.categories where id=least(parent,child))
 then raise exception 'Order not saved';end if;
 begin perform public.hj_reorder_categories(jsonb_set(items,'{0,version}',to_jsonb('2000-01-01T00:00:00Z'::text)));
   raise exception 'Stale move allowed';exception when serialization_failure then null;end;
 if not upgraded then
  payload:=jsonb_build_object('title','शिक्षा समाचार','slug','education-story','category_id',parent,'author_id',author,'secondary_categories',jsonb_build_array(child),
    'content','{"version":1,"blocks":[{"type":"paragraph","content":[{"type":"text","text":"शिक्षा समाचार"}]}]}'::jsonb,'status','draft');
  saved:=public.save_hindi_article(payload,array[tag1,tag2,tag1],'{}');
  story:=(saved->>'id')::uuid; original_no:=(saved->>'article_number')::bigint;
  if (select count(*) from public.article_tags where article_id=story)<>2 or (select count(*) from public.article_categories where article_id=story)<>2 then raise exception 'Draft lost links';end if;
  reset role;set local role anon;
  if exists(select from public.article_tags where article_id=story) or exists(select from public.article_categories where article_id=story) then raise exception 'Draft links are public';end if;
  reset role;set local role authenticated;
  payload:=payload||jsonb_build_object('id',story,'expected_updated_at',saved->>'updated_at','status','published','published_at',now(),'title','शिक्षा समाचार अपडेट');
  saved:=public.save_hindi_article(payload,array[tag1,tag2],'{}');
  if (saved->>'article_number')::bigint is distinct from original_no then raise exception 'Article number changed';end if;
  begin delete from public.tags where id=tag1;raise exception 'Linked tag deleted';exception when foreign_key_violation then null;end;
  begin delete from public.categories where id=child;raise exception 'Linked category deleted';exception when foreign_key_violation then null;end;
  reset role;set local role anon;
  if (select count(*) from public.article_tags where article_id=story)<>2 or (select count(*) from public.article_categories where article_id=story)<>2 then raise exception 'Anonymous publication missing links';end if;
  reset role;set local role authenticated;
  payload:=payload||jsonb_build_object('expected_updated_at',saved->>'updated_at','secondary_categories','[]'::jsonb);
  perform public.save_hindi_article(payload,array[tag2],'{}');
  if exists(select from public.article_tags where article_id=story and tag_id=tag1) or exists(select from public.article_categories where article_id=story and category_id=child) then raise exception 'Removed link still assigned';end if;
  begin delete from public.tags where id=tag1;raise exception 'Revision tag deleted';exception when foreign_key_violation then null;end;
  begin delete from public.categories where id=child;raise exception 'Revision category deleted';exception when foreign_key_violation then null;end;
 end if;
 reset role;
end $$;
