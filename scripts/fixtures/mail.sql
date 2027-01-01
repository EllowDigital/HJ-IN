do $$
declare admin uuid;s public.hj_subscribers; m public.hj_mail;job jsonb;
begin
 set local role service_role;
 select user_id into admin from public.user_roles where role='admin' limit 1;
 perform public.hj_subscribe('reader@example.invalid','hi','{}',1);
 select * into strict s from public.hj_subscribers where email='reader@example.invalid';
 if s.status<>'pending' then raise exception 'No opt in';end if;
 job=public.hj_claim_delivery();
 if job->'message'->>'kind' is distinct from 'confirmation' or public.hj_claim_delivery() is not null then raise exception 'Double claim';end if;
 update public.hj_deliveries set provider_id='example-event',status='sent' where id=(job->'job'->>'id')::uuid;
 perform public.hj_delivery_event('evt','example-event','email.delivered');
 perform public.hj_delivery_event('evt','example-event','email.delivered');
 if (select count(*) from public.hj_mail_events where kind='email.delivered')<>1 then raise exception 'Event duplicated';end if;
 if public.hj_consent_action(s.id,gen_random_uuid(),'confirm') or not public.hj_consent_action(s.id,s.pending_id,'confirm') then raise exception 'Consent error';end if;
 insert into public.hj_mail(actor,kind,subject,lang,state,content) values(admin,'daily','Daily','hi','draft','{}') returning * into m;
 if public.hj_send(admin,m.id,m.updated_at,now())<>1 then raise exception 'Mail count';end if;
 if not public.hj_consent_action(s.id,s.pending_id,'unsubscribe') then raise exception 'Unsubscribe failed';end if;
 update public.hj_mail_limits set window_at=now()-interval '1 hour' where slot=-1;
 job=public.hj_claim_delivery();
 if job->'message'->'content'->>'system' is distinct from 'unsubscribe' then raise exception 'Missing unsubscribe receipt';end if;
 update public.hj_deliveries set status='sent' where id=(job->'job'->>'id')::uuid;
 update public.hj_mail_limits set window_at=now()-interval '1 hour' where slot=-1;
 job=public.hj_claim_delivery(); if job is not null or not exists(select from public.hj_deliveries where status='skipped') then raise exception 'Unsubscribe ignored % %',job,(select jsonb_agg(status) from public.hj_deliveries);end if;
 perform public.hj_delivery_event('evt2','example-event','email.complained');
 if not exists(select from public.hj_suppression where email=s.email) then raise exception 'Complaint ignored';end if;
 update public.hj_subscribers set requested_at=now()-interval '1 day' where id=s.id;
 perform public.hj_subscribe(s.email,'en','{}',2);
 if exists(select from public.hj_subscribers where id=s.id and (status<>'suppressed' or pending_id is not null)) then raise exception 'Complaint suppression bypassed'; end if;
 if public.hj_consent_action(s.id,s.pending_id,'confirm') then raise exception 'Old consent reused';end if;
 insert into public.hj_mail(actor,kind,subject,lang,state,content) values(admin,'direct','Newsroom','en','draft','{"to":["first@example.invalid"],"cc":["copy@example.invalid"]}') returning * into m;
 perform public.hj_send(admin,m.id,m.updated_at,now());
 update public.hj_deliveries set status='sent',provider_id='copy-event' where message_id=m.id;
 perform public.hj_delivery_event('evt3','copy-event','email.bounced',array['copy@example.invalid','stranger@example.invalid']);
 if not exists(select from public.hj_suppression where email='copy@example.invalid') or exists(select from public.hj_suppression where email in ('first@example.invalid','stranger@example.invalid')) then raise exception 'Unrelated recipient suppressed';end if;
 perform public.hj_delivery_event('evt4','copy-event','email.opened');
 perform public.hj_delivery_event('evt5','copy-event','email.opened');
 if public.hj_message_stats(m.id)->>'opens'<>'1' then raise exception 'Duplicate engagement';end if;
 reset role;
end$$;

do $$
declare admin uuid;writer uuid;m public.hj_mail;receipt uuid;dest text:='receipt@example.invalid';at_time timestamptz;
begin
 if has_function_privilege('anon','public.hj_auth_hook_key()','execute') or has_function_privilege('authenticated','public.hj_auth_hook_key()','execute')
   or has_function_privilege('authenticated','public.hj_mail_story(uuid)','execute') or has_function_privilege('anon','public.hj_mail_reminders()','execute')
   or has_function_privilege('authenticated','public.hj_provider_event(text,text,text,text[])','execute') then raise exception 'Public mail access';end if;
 set local role service_role;
 select user_id into admin from public.user_roles where role='admin' limit 1;
 select user_id into writer from public.user_roles where role='journalist' limit 1;
 insert into public.hj_preferences(user_id,page,choice,value) values(admin,'/admin/profile','mail','on');
 insert into public.contact_messages(name,email,subject,message) values
 ('Reader',dest,'Reader enquiry','Do not echo my message'),('Reader',upper(dest),'Again','No second receipt');
 if (select count(*) from public.hj_deliveries where recipient=dest)<>1 or exists(select from public.hj_mail where content::text like '%Do not echo%') then raise exception 'Receipt abuse';end if;
 if not exists(select from public.hj_mail where actor=admin and content->>'kind'='contact') then raise exception 'Admin enquiry missing';end if;
 insert into public.hj_mail(actor,kind,subject,lang,state,content) values(admin,'direct','Future','en','draft','{"to":["schedule@example.invalid"]}') returning * into m;
 perform public.hj_send(admin,m.id,m.updated_at,now()+interval '4 hours');
 select * into strict m from public.hj_mail where id=m.id;
 at_time=now()+interval '2 days';
 begin perform public.hj_change_schedule(writer,m.id,m.updated_at,at_time,null);raise exception 'Nonadmin rescheduled';exception when others then if sqlerrm<>'Admin required' then raise;end if;end;
 perform public.hj_change_schedule(admin,m.id,m.updated_at,at_time,null);
 if not exists(select from public.hj_deliveries where message_id=m.id and available_at=at_time) then raise exception 'Local schedule unchanged';end if;
 begin perform public.hj_change_schedule(admin,m.id,m.updated_at,null,null);raise exception 'Stale cancel succeeded';exception when no_data_found then null;end;
 select * into strict m from public.hj_mail where id=m.id;
 perform public.hj_change_schedule(admin,m.id,m.updated_at,null,null);
 if not exists(select from public.hj_deliveries where message_id=m.id and status='skipped' and provider_state='cancelled') then raise exception 'Cancel ignored';end if;

 insert into public.hj_mail(actor,kind,subject,lang,state,content,provider_schedule) values(admin,'direct','Provider','en','draft','{"to":["schedule@example.invalid"],"cc":["copy2@example.invalid"],"articles":[]}',true) returning * into m;
 perform public.hj_send(admin,m.id,m.updated_at,now()+interval '3 hours');
 if not exists(select from public.hj_deliveries where message_id=m.id and available_at<=now()) then raise exception 'Missing provider handoff';end if;
 update public.hj_deliveries set provider_id='remote',status='pending',available_at='infinity',provider_state='scheduled',attempts=1 where message_id=m.id returning id into receipt;
 select * into strict m from public.hj_mail where id=m.id;
 perform public.hj_change_schedule(admin,m.id,m.updated_at,at_time,'remote');
 if not exists(select from public.hj_deliveries where id=receipt and available_at='infinity' and status='pending') then raise exception 'Second send possible';end if;
 perform public.hj_provider_event('poll/remote/sent','remote','email.sent','{}');
 perform public.hj_provider_event('poll/remote/sent','remote','email.sent','{}');
 if not exists(select from public.hj_deliveries where id=receipt and status='sent') or (select count(*) from public.hj_mail_events where delivery=receipt)<>1 then raise exception 'Provider synchronization failed';end if;
 perform public.hj_provider_event('poll/remote/bounce','remote','email.bounced','{}');
 if exists(select from public.hj_suppression where email in ('schedule@example.invalid','copy2@example.invalid')) then raise exception 'Guessed group bounce';end if;
 perform public.hj_provider_event('signed-address','remote','email.bounced',array['copy2@example.invalid']);
 if not exists(select from public.hj_suppression where email='copy2@example.invalid') then raise exception 'Verified suppression missing';end if;
 reset role;
end$$;

do $$
declare uid uuid;
begin
 select user_id into strict uid from public.user_roles where role='senior_journalist';
 update auth.users set invited_at=now()-interval '2 days' where id=uid;
 set local role service_role;
 perform public.hj_mail_reminders();
 perform public.hj_mail_reminders();
 if not public.hj_invitation_pending(uid) or (select count(*) from public.hj_mail where actor=uid and content->>'system'='invitation_reminder')<>1 then raise exception 'Missing or repeated invitation reminder';end if;
 perform public.hj_login(uid,gen_random_uuid());
 perform public.hj_login(uid,gen_random_uuid());
 if public.hj_invitation_pending(uid) or (select count(*) from public.hj_mail where actor=uid and content->>'system'='welcome')<>1 then raise exception 'Missing or repeated welcome';end if;
 reset role;
end$$;
