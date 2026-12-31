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
 if (select count(*) from public.hj_mail_events)<>1 then raise exception 'Event duplicated';end if;
 if public.hj_consent_action(s.id,gen_random_uuid(),'confirm') or not public.hj_consent_action(s.id,s.pending_id,'confirm') then raise exception 'Consent error';end if;
 insert into public.hj_mail(actor,kind,subject,lang,state,content) values(admin,'daily','Daily','hi','draft','{}') returning * into m;
 if public.hj_send(admin,m.id,m.updated_at,now())<>1 then raise exception 'Mail count';end if;
 if not public.hj_consent_action(s.id,s.pending_id,'unsubscribe') then raise exception 'Unsubscribe failed';end if;
 update public.hj_mail_limits set window_at=now()-interval '1 hour' where slot=-1;
 job=public.hj_claim_delivery(); if job is not null or not exists(select from public.hj_deliveries where status='skipped') then raise exception 'Unsubscribe ignored % %',job,(select jsonb_agg(status) from public.hj_deliveries);end if;
 perform public.hj_delivery_event('evt2','example-event','email.complained');
 if not exists(select from public.hj_suppression where email=s.email) then raise exception 'Complaint ignored';end if;
 insert into public.hj_mail(actor,kind,subject,lang,state,content) values(admin,'direct','Newsroom','en','draft','{"to":["first@example.invalid"],"cc":["copy@example.invalid"]}') returning * into m;
 perform public.hj_send(admin,m.id,m.updated_at,now());
 update public.hj_deliveries set status='sent',provider_id='copy-event' where message_id=m.id;
 perform public.hj_delivery_event('evt3','copy-event','email.bounced',array['copy@example.invalid','stranger@example.invalid']);
 if not exists(select from public.hj_suppression where email='copy@example.invalid') or exists(select from public.hj_suppression where email in ('first@example.invalid','stranger@example.invalid')) then raise exception 'Unrelated recipient suppressed';end if;
 reset role;
end$$;
