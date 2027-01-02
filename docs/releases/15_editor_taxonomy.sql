-- Local release proposal. Rehearse as one transaction after the historical
-- controls or after step 14. No existing label, slug, story or ID is rewritten.
set local lock_timeout='4s';

create function private.hj_clean_term(value text) returns text
language sql immutable strict parallel safe set search_path='' as $$
 select normalize(btrim(regexp_replace(
    translate(normalize(value,NFC),
      chr(8203)||chr(8204)||chr(8205)||chr(8288)||chr(65279),''),
    '[[:space:]' || chr(160)||chr(5760)||chr(8192)||'-'||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||']+', ' ', 'g')),NFC)
$$;
revoke all on function private.hj_clean_term(text) from public,anon;
grant execute on function private.hj_clean_term(text) to authenticated,service_role;

-- Also serializes new writes for installations with historical collisions.
create function private.hj_check_term() returns trigger language plpgsql security definer set search_path='' as $$
declare k text; clash boolean;
begin
 if (tg_op='INSERT' or new.slug is distinct from old.slug) and
    (new.slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or (tg_table_name='categories' and new.slug='latest')) then
   raise exception 'Invalid URL slug' using errcode='23514';
 end if;
 if tg_op='UPDATE' and new.name_hi=old.name_hi then return new; end if;
 new.name_hi:=private.hj_clean_term(new.name_hi);
 -- Keep the required fallback in sync, leaving separately translated names alone.
 if tg_op='UPDATE' and old.name_en=old.name_hi and new.name_en=old.name_en then
    new.name_en:=new.name_hi;
 end if;
 k:=lower(new.name_hi);
 if tg_op='UPDATE' and k=lower(private.hj_clean_term(old.name_hi)) then return new; end if;
 if (tg_table_name='categories' and new.name_hi !~ '[ऄ-हक़-ॡ]') or
    (tg_table_name='tags' and new.name_hi !~ '[a-zA-Zऄ-हक़-ॡ]') or
    length(new.name_hi)>200 or new.name_hi ~ '[,<>]' then
   raise exception 'Invalid category or tag name' using errcode='23514';
 end if;
 perform pg_advisory_xact_lock(hashtextextended(tg_table_name||':'||k,0));
 execute format('select exists(select from public.%I where lower(private.hj_clean_term(name_hi))=$1 and id<>$2)',tg_table_name)
 into clash using k,new.id;
 if clash then raise exception 'Name in use' using errcode='23505';end if;
 return new;
end $$;
revoke all on function private.hj_check_term() from public,anon,authenticated;

do $$
declare t text; collisions boolean;
begin
 foreach t in array array['categories','tags'] loop
   execute format('create trigger hj_term_name before insert or update of name_hi,slug on public.%I for each row execute function private.hj_check_term()',t);
   execute format('select exists(select from public.%I group by lower(private.hj_clean_term(name_hi)) having count(*)>1)',t) into collisions;
   if collisions then raise warning 'Historical duplicate names in %. Preserve existing links and review before enabling the unique index.',t; end if;
   execute format('create %s index hj_%s_term on public.%I (lower(private.hj_clean_term(name_hi)))',
      case when collisions then '' else 'unique' end,t,t);
   -- Retain the permissive staff policy, MFA, and the stricter V2 update/delete rules.
   if exists(select from pg_policies where schemaname='public' and tablename=t and policyname='hj_admin_insert') then
     execute format('alter policy hj_admin_insert on public.%I with check(private.has_staff_role(array[''editor'',''admin'',''super_admin'']::public.app_role[]))',t);
   end if;
 end loop;
end $$;

-- Old snapshots and replacement drafts use JSON references outside the live join tables.
create function private.hj_keep_term_history() returns trigger language plpgsql security definer set search_path='' as $$
declare ident text:=old.id::text; category boolean:=tg_table_name='categories';
begin
 if exists(select from public.article_revisions where case when category then
   snapshot->>'category_id'=ident or (snapshot->'categories') ? ident else (snapshot->'tags') ? ident end)
 then raise exception 'Used by article history. Deactivate instead.' using errcode='23503'; end if;
 if to_regclass('public.hj_versions') is not null then
   if exists(select from public.hj_versions where case when category then
     body->>'category_id'=ident or (body->'secondary_categories') ? ident else (body->'tags') ? ident end)
   then raise exception 'Used by an editorial version. Deactivate instead.' using errcode='23503'; end if;
 end if;
 return old;
end $$;
revoke all on function private.hj_keep_term_history() from public,anon,authenticated;
create trigger hj_keep_tag_history before delete on public.tags for each row execute function private.hj_keep_term_history();
create trigger hj_keep_category_history before delete on public.categories for each row execute function private.hj_keep_term_history();

-- One page per request. Move labels between the existing slots, without
-- renumbering other pages unless a tie would prevent a deterministic move.
create function public.hj_reorder_categories(_items jsonb) returns void
language plpgsql security invoker set search_path='' as $$
declare n integer; first_slot bigint; last_slot bigint; matched integer; tied boolean;
begin
 if not private.has_staff_role(array['editor','admin','super_admin']::public.app_role[])
   or (to_regclass('public.hj_desk') is not null and not private.has_staff_role(array['admin','super_admin']::public.app_role[]))
 then raise exception 'Category management required' using errcode='42501';end if;
 n:=jsonb_array_length(_items);
 if n is null or n not between 2 and 20 or (select count(distinct (x->>'id')::uuid) from jsonb_array_elements(_items) x)<>n
 then raise exception 'Invalid reorder list' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('hj:category-order',0));
 perform id from public.categories order by id for update;
 with ordered as (
   select id,updated_at,row_number() over(order by display_order,id) pos from public.categories
 )
 select min(pos),max(pos),count(*) into first_slot,last_slot,matched
 from ordered join jsonb_to_recordset(_items) i(id uuid,version timestamptz) using(id)
 where updated_at=i.version;
 if matched<>n or last_slot-first_slot+1<>n then raise exception 'Stale category order' using errcode='40001';end if;
 select exists(select from public.categories group by display_order having count(*)>1) into tied;
 with ordered as (
   select id,display_order,row_number() over(order by display_order,id) pos from public.categories
 ), moved as (
   select (v->>'id')::uuid id,first_slot+ord-1 pos from jsonb_array_elements(_items) with ordinality as j(v,ord)
 ), target as (
   select coalesce(m.id,o.id) id, case when tied then o.pos::int else o.display_order end new_order
   from ordered o left join moved m using(pos)
 )
 update public.categories c set display_order=t.new_order from target t
 where c.id=t.id and c.display_order is distinct from t.new_order;
end $$;
revoke all on function public.hj_reorder_categories(jsonb) from public,anon;
grant execute on function public.hj_reorder_categories(jsonb) to authenticated;
notify pgrst,'reload schema';
