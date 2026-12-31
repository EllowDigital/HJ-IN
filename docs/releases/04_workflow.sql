-- All mutations receive a verified server-side actor. No service credentials are sent to a browser.
create function public.hj_story(_actor uuid,_action text,_payload jsonb) returns jsonb language plpgsql set search_path='' as $$
declare
 r text; a public.articles; d public.hj_desk; b jsonb:=_payload; old_body jsonb; original boolean; editable boolean;
 target uuid:=(_payload->>'id')::uuid; linked uuid; admin boolean; manager boolean; reviewer boolean;
 note text:=nullif(btrim(_payload->>'note'),''); state text; next_state text; user_target uuid;
 now_at timestamptz:=clock_timestamp(); credits jsonb; media uuid; source public.articles;
begin
 perform pg_advisory_xact_lock_shared(827346219);
 r=private.hj_staff(_actor);if r is null then raise exception 'Staff only' using errcode='42501'; end if;
 perform set_config('hj.actor',_actor::text,true);
 admin=private.hj_allowed(_actor,'assign_authors');manager=private.hj_allowed(_actor,'assign');
 original=target is null;
 if original then
  if _action not in ('save','submit') or r='contributor' then raise exception 'Assignment required'; end if;
  if b->>'translation_of' is not null then
   select * into strict source from public.articles where id=(b->>'translation_of')::uuid and trashed_at is null and language<>b->>'language' and (manager or created_by=_actor or status='published' or exists(select from public.hj_desk where article_id=articles.id and writer=_actor));
  end if;
  d.stage='draft';d.revision=0;d.writer=_actor;
 else
  select * into strict d from public.hj_desk where article_id=target for update;
  select * into strict a from public.articles where id=target for update;
  if a.trashed_at is not null and _action<>'restore_trash' then raise exception 'Trashed';end if;
  if (_payload->>'expected_updated_at')::timestamptz is distinct from d.updated_at then raise exception 'Story changed elsewhere' using errcode='40001';end if;
  select body into old_body from public.hj_versions where article_id=target and revision=d.revision;
 end if;
 reviewer=manager or (private.hj_allowed(_actor,'review') and d.reviewer is not distinct from _actor);
 editable=reviewer or d.writer is not distinct from _actor or a.created_by is not distinct from _actor;
 if not editable then raise exception 'Story not assigned' using errcode='42501';end if;
 if d.lock_until>now_at and d.lock_owner<>_actor and _action not in ('comment','note','request') then raise exception 'Another editor holds the lock' using errcode='55P03';end if;
 state=d.stage;next_state=state;
 if _action in ('save','submit','restore','quick') then
  if state='scheduled' then raise exception 'Withdraw the schedule first';end if;
  if _action='restore' then
    select body into strict b from public.hj_versions where article_id=target and revision=(_payload->>'revision')::bigint;
  elsif _action='quick' then
   if not admin or state<>'draft' or old_body is null then raise exception 'Open full editor';end if;
   b=old_body||jsonb_build_object('title',_payload->>'title','is_breaking',_payload->'is_breaking','is_featured',_payload->'is_featured');
  end if;
  if not original and (b->>'language') is distinct from a.language then raise exception 'Edition change denied';end if;
  if coalesce(b->>'language','') not in ('hi','en') or coalesce(b->>'slug','')!~'^[a-z0-9]+(-[a-z0-9]+)*$' or length(btrim(coalesce(b->>'title','')))=0 then raise exception 'Invalid article';end if;
  if not admin then
   if original then
    select id into linked from public.authors where profile_id=_actor and is_active;
    if linked is null then raise exception 'Link an author first';end if;
    credits=jsonb_build_array(jsonb_build_object('id',linked,'kind','primary','visible',true));
   else
    linked=coalesce((old_body->>'author_id')::uuid,a.author_id);
    credits=coalesce(old_body->'credits',(select jsonb_agg(jsonb_build_object('id',author_id,'kind',credit,'visible',visible) order by position) from public.article_authors where article_id=target),'[]'::jsonb);
   end if;
   if (b->>'author_id')::uuid is distinct from linked or b->'credits' is distinct from credits then raise exception 'Byline is locked' using errcode='42501'; end if;
  else credits=coalesce(b->'credits','[]');end if;
  if (credits->0->>'id') is distinct from (b->>'author_id') or jsonb_array_length(credits)>20 or
   (select count(distinct x->>'id') from jsonb_array_elements(credits) x)<>jsonb_array_length(credits) or
   exists(select from jsonb_array_elements(credits) with ordinality x(v,i) where (i=1)<>(v->>'kind'='primary') or not exists(select from public.authors where id=(v->>'id')::uuid and is_active))
   or (jsonb_array_length(credits)>0 and (credits->0->>'visible')::boolean is distinct from true)
   or (_action='submit' and jsonb_array_length(credits)=0) then raise exception 'Invalid credits'; end if;
  b=(b-array['expected_updated_at','status','scheduled_at','published_at','translation_of','note'])||jsonb_build_object('credits',credits);
  if original then
    target=private.hj_apply(_actor,b||jsonb_build_object('status','draft','translation_group_id',source.translation_group_id),array(select jsonb_array_elements_text(b->'tags')::uuid),'{}');
    insert into public.hj_desk(article_id,writer,stage) values(target,_actor,'draft') returning * into d;
    select * into strict a from public.articles where id=target;
  end if;
  b=b||jsonb_build_object('id',target);
  if b is distinct from old_body then
   d.revision=d.revision+1;
   insert into public.hj_versions(article_id,revision,actor,body) values(target,d.revision,_actor,b);
   for media in select distinct id from (select jsonb_array_elements_text(b->'media')::uuid id union select (b->>'video_id')::uuid union select (b->>'featured_media_id')::uuid union select (b->>'social_media_id')::uuid union select jsonb_array_elements_text(b->'editorial'->'gallery')::uuid) x where id is not null loop
    perform 1 from public.media_assets where id=media and status='ready' and resource_type=case when media=(b->>'video_id')::uuid then 'video' else 'image' end for share;
    if not found then raise exception 'Missing media';end if;
    insert into public.hj_version_media values(target,d.revision,media);
   end loop;
   d.checked=false;d.approved_by=null;d.approved_revision=null;d.reviewed_by=null;d.override_note=null;
   next_state='draft';
  end if;
  if _action='submit' then
   if next_state not in ('draft','changes_requested','rejected','withdrawn','on_hold','unpublished') then raise exception 'Submission unavailable';end if;
   next_state=case when state in ('changes_requested','rejected') or exists(select from public.hj_events where article_id=target and kind='changes') then 'resubmitted' else 'submitted' end;
  end if;
  if a.status<>'published' and not original and (b is distinct from old_body or _action='submit') then
    perform private.hj_apply(_actor,b||jsonb_build_object('expected_updated_at',a.updated_at,'status',case when next_state='draft' then 'draft' else 'in_review' end,'published_at',a.published_at),array(select jsonb_array_elements_text(b->'tags')::uuid),'{}');
  end if;
  if original and _action='submit' then update public.articles set status='in_review' where id=target;end if;
 elsif _action='assign' and manager then
  if not (_payload ? 'writer' or _payload ? 'reviewer') then raise exception 'Assignment required';end if;
  d.writer=coalesce((_payload->>'writer')::uuid,d.writer);
  d.reviewer=(_payload->>'reviewer')::uuid;
  if private.hj_staff(d.writer) is null or (d.reviewer is not null and not private.hj_allowed(d.reviewer,'review')) then raise exception 'Invalid assignment';end if;
  d.priority=coalesce(_payload->>'priority','normal');d.deadline=(_payload->>'deadline')::timestamptz;
 elsif _action in ('comment','note','request') and note is not null then
  if _action='note' and not reviewer then raise exception 'Private editorial note';end if;
 elsif _action='lock' then d.lock_until=now_at+interval '10 minutes';d.lock_owner=_actor;
 elsif _action='unlock' and d.lock_owner=_actor then d.lock_until=null;d.lock_owner=null;
 elsif _action='review' and reviewer and state in ('submitted','resubmitted','on_hold') then
  d.reviewed_by=_actor;next_state='under_review';
 elsif _action='check' and reviewer and state='under_review' then d.checked=true;
 elsif _action in ('changes','reject','approve') and reviewer and state='under_review' then
  if _action<>'approve' and note is null then raise exception 'Feedback required';end if;
  if _action='approve' then
    if not private.hj_allowed(_actor,'approve') or not d.checked or d.revision=0 or _actor in (a.created_by,d.writer) or exists(select from public.hj_versions where article_id=target and revision=d.revision and (actor=_actor or exists(select from jsonb_array_elements(body->'credits') x join public.authors u on u.id=(x->>'id')::uuid where u.profile_id=_actor))) then raise exception 'Independent approval required';end if;
    d.approved_by=_actor;d.approved_revision=d.revision;next_state='approved';
  elsif _action='changes' then next_state='changes_requested';
  elsif private.hj_allowed(_actor,'reject') then next_state='rejected';
  else raise exception 'Rejection denied';end if;
 elsif _action='hold' and reviewer and state in ('submitted','under_review','resubmitted') then next_state='on_hold';
 elsif _action='withdraw' and (d.writer=_actor or manager) and state in ('submitted','under_review','approved','resubmitted','scheduled','on_hold') then
  next_state='withdrawn';d.release_at=null;d.scheduled_by=null;d.approved_revision=null;d.approved_by=null;d.override_note=null;
  if a.status='scheduled' then update public.articles set status='draft',scheduled_at=null where id=target;end if;
 elsif _action in ('publish','schedule') and reviewer and private.hj_allowed(_actor,'publish') then
  if d.revision<1 or state in ('scheduled','published','archived') then raise exception 'Save a working version first';end if;
  if state<>'approved' or d.approved_revision is distinct from d.revision then
    if not admin or note is null then raise exception 'Approval or recorded override required';end if;
    d.override_note=note;
  end if;
  if _action='schedule' then
    d.release_at=(_payload->>'release_at')::timestamptz;
    if not private.hj_allowed(_actor,'schedule') or d.release_at is null or d.release_at<=now_at then raise exception 'Invalid schedule';end if;
    d.scheduled_by=_actor;next_state='scheduled';
  end if;
 elsif _action in ('unpublish','archive') and admin and note is not null then
  next_state=case when _action='archive' then 'archived' else 'unpublished' end;
  d.release_at=null;d.approved_revision=null;d.override_note=null;
  update public.articles set status=case when _action='archive' then 'archived' else 'draft' end::public.article_status,scheduled_at=null,updated_by=_actor where id=target;
 else raise exception 'Transition denied' using errcode='42501';end if;
 if _action not in ('comment','note','request') then
  update public.hj_desk set stage=next_state,revision=d.revision,reviewer=d.reviewer,writer=d.writer,deadline=d.deadline,priority=d.priority,
  approved_revision=d.approved_revision,approved_by=d.approved_by,reviewed_by=d.reviewed_by,checked=d.checked,release_at=d.release_at,scheduled_by=d.scheduled_by,override_note=d.override_note,
  lock_owner=case when _action='submit' then null else d.lock_owner end,lock_until=case when _action='submit' then null else d.lock_until end,updated_at=clock_timestamp() where article_id=target;
 end if;
 if _action='publish' then perform private.hj_publish(target,_actor,now());end if;
 insert into public.hj_events(actor,article_id,revision,kind,note,details) values(_actor,target,d.revision,_action,note,jsonb_build_object('from',state,'to',case when _action='publish' then 'published' else next_state end,'reviewer',d.reviewer,'writer',d.writer,'deadline',d.deadline));
 if _action not in ('save','lock','unlock','note','quick','publish') then
  insert into public.hj_notifications(user_id,kind,article_id,body)
  select distinct u,_action,target,replace(_action,'_',' ')||' · #'||a.article_number from
  (select unnest(array[d.writer,d.reviewer,a.created_by]) u union select user_id from public.user_roles where role in ('managing_editor','admin','super_admin') and _action in ('request','submit')) targets
  where u is not null and u<>_actor and private.hj_staff(u) is not null;
 end if;
 return (select jsonb_build_object('id',x.id,'article_number',x.article_number,'published_at',x.published_at,'updated_at',w.updated_at,'stage',w.stage,'revision',w.revision) from public.hj_desk w join public.articles x on x.id=w.article_id where w.article_id=target);
end$$;
revoke all on function public.hj_story(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.hj_story(uuid,text,jsonb) to service_role;

-- Retain the existing hourly job and grandfather previously scheduled rows.
create or replace function public.publish_due_articles() returns integer language plpgsql set search_path='' as $$
declare a record;done integer=0;
begin
 for a in select d.article_id,d.scheduled_by,d.release_at,d.revision from public.hj_desk d where d.stage='scheduled' and d.release_at<=now() order by d.release_at limit 100 for update skip locked loop
  begin
   perform private.hj_publish(a.article_id,a.scheduled_by,a.release_at);done=done+1;
  exception when others then
   insert into public.hj_events(article_id,revision,kind,details) values(a.article_id,a.revision,'schedule_failed',jsonb_build_object('code',sqlstate));
  end;
 end loop;
 for a in select id,scheduled_at from public.articles where status='scheduled' and scheduled_at<=now() order by scheduled_at limit (100-done) for update skip locked loop
  begin
   update public.articles set status='published',published_at=coalesce(published_at,a.scheduled_at) where id=a.id;
   update public.hj_desk set stage='published',updated_at=clock_timestamp() where article_id=a.id;done=done+1;
  exception when others then
   insert into public.hj_events(article_id,kind,details) values(a.id,'schedule_failed',jsonb_build_object('code',sqlstate));
  end;
 end loop;
 return done;
end$$;
notify pgrst,'reload schema';
