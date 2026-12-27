ALTER TABLE public.categories ADD COLUMN parent_id uuid REFERENCES public.categories(id) ON DELETE RESTRICT;
CREATE INDEX categories_parent_id_idx ON public.categories(parent_id);
GRANT SELECT(parent_id) ON public.categories TO anon,authenticated;
ALTER TABLE public.articles ADD COLUMN coverage_level text NOT NULL DEFAULT 'none' CHECK (coverage_level IN ('none','local','district','state','national','international'));
CREATE INDEX articles_coverage_level_idx ON public.articles(coverage_level);
GRANT SELECT(coverage_level) ON public.articles TO anon,authenticated;

CREATE TABLE public.article_categories (
 article_id uuid NOT NULL REFERENCES public.articles(id) ON DELETE CASCADE,
 category_id uuid NOT NULL REFERENCES public.categories(id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(article_id,category_id)
);
GRANT SELECT ON public.article_categories TO anon;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.article_categories TO authenticated;
GRANT ALL ON public.article_categories TO service_role;
ALTER TABLE public.article_categories ENABLE ROW LEVEL SECURITY;
CREATE POLICY article_categories_public ON public.article_categories FOR SELECT TO anon,authenticated USING (EXISTS(SELECT 1 FROM public.articles a WHERE a.id=article_id AND a.status='published' AND a.published_at<=now() AND (a.scheduled_at IS NULL OR a.scheduled_at<=now())));
CREATE POLICY article_categories_staff_read ON public.article_categories FOR SELECT TO authenticated USING (EXISTS(SELECT 1 FROM public.articles a WHERE a.id=article_id));
CREATE POLICY article_categories_manage ON public.article_categories FOR ALL TO authenticated USING (public.can_edit_article(article_id)) WITH CHECK (public.can_edit_article(article_id));
CREATE INDEX article_categories_category_idx ON public.article_categories(category_id,article_id);
CREATE TRIGGER article_categories_touch BEFORE UPDATE ON public.article_categories FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE public.article_locations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), article_id uuid NOT NULL REFERENCES public.articles(id) ON DELETE CASCADE,
 country text NOT NULL CHECK(length(country) BETWEEN 1 AND 80), state text, district text, city text,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK(state IS NULL OR length(state) BETWEEN 1 AND 80), CHECK(district IS NULL OR length(district) BETWEEN 1 AND 80), CHECK(city IS NULL OR length(city) BETWEEN 1 AND 80),
 UNIQUE NULLS NOT DISTINCT(article_id,country,state,district,city)
);
GRANT SELECT ON public.article_locations TO anon;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.article_locations TO authenticated;
GRANT ALL ON public.article_locations TO service_role;
ALTER TABLE public.article_locations ENABLE ROW LEVEL SECURITY;
CREATE POLICY article_locations_public ON public.article_locations FOR SELECT TO anon,authenticated USING (EXISTS(SELECT 1 FROM public.articles a WHERE a.id=article_id AND a.status='published' AND a.published_at<=now() AND (a.scheduled_at IS NULL OR a.scheduled_at<=now())));
CREATE POLICY article_locations_staff_read ON public.article_locations FOR SELECT TO authenticated USING (EXISTS(SELECT 1 FROM public.articles a WHERE a.id=article_id));
CREATE POLICY article_locations_manage ON public.article_locations FOR ALL TO authenticated USING (public.can_edit_article(article_id)) WITH CHECK (public.can_edit_article(article_id));
CREATE INDEX article_locations_article_idx ON public.article_locations(article_id);
CREATE INDEX article_locations_country_idx ON public.article_locations(country,article_id);
CREATE INDEX article_locations_state_idx ON public.article_locations(state,article_id);
CREATE INDEX article_locations_district_idx ON public.article_locations(district,article_id);
CREATE INDEX article_locations_city_idx ON public.article_locations(city,article_id);
CREATE TRIGGER article_locations_touch BEFORE UPDATE ON public.article_locations FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
INSERT INTO public.article_categories(article_id,category_id) SELECT id,category_id FROM public.articles;
INSERT INTO public.article_locations(article_id,country,state,city) SELECT id,'India',location_state,location_city FROM public.articles WHERE location_scope <> 'none' AND location_state IS NOT NULL;

CREATE OR REPLACE FUNCTION public.validate_category_parent() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$ BEGIN
 PERFORM pg_advisory_xact_lock(610026);
 IF NEW.parent_id IS NOT NULL AND EXISTS(WITH RECURSIVE ancestors AS (SELECT id,parent_id FROM public.categories WHERE id=NEW.parent_id UNION SELECT c.id,c.parent_id FROM public.categories c JOIN ancestors a ON c.id=a.parent_id) SELECT 1 FROM ancestors WHERE id=NEW.id) THEN RAISE EXCEPTION 'A category cannot be its own ancestor.'; END IF;
 IF NEW.parent_id=NEW.id THEN RAISE EXCEPTION 'A category cannot be its own parent.'; END IF;
 RETURN NEW; END $$;
CREATE TRIGGER categories_validate_parent BEFORE INSERT OR UPDATE OF parent_id ON public.categories FOR EACH ROW EXECUTE FUNCTION public.validate_category_parent();

CREATE OR REPLACE FUNCTION public.sync_primary_category() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$ BEGIN
 IF TG_OP='UPDATE' AND OLD.category_id IS DISTINCT FROM NEW.category_id THEN DELETE FROM public.article_categories WHERE article_id=NEW.id AND category_id=OLD.category_id; END IF;
 INSERT INTO public.article_categories(article_id,category_id) VALUES(NEW.id,NEW.category_id) ON CONFLICT DO NOTHING;
 RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.sync_primary_category() FROM PUBLIC;
CREATE TRIGGER articles_primary_category AFTER INSERT OR UPDATE OF category_id ON public.articles FOR EACH ROW EXECUTE FUNCTION public.sync_primary_category();

CREATE OR REPLACE FUNCTION public.save_editorial_article(_article jsonb, _tags uuid[], _media uuid[]) RETURNS uuid LANGUAGE plpgsql SET search_path='' AS $function$
DECLARE a public.articles; target uuid; group_id uuid; old_version timestamptz; selected uuid[]; loc jsonb; coverage text;
BEGIN
 IF NOT private.has_staff_role(ARRAY['journalist','editor','admin','super_admin']::public.app_role[]) THEN RAISE EXCEPTION 'Active staff required' USING ERRCODE='42501'; END IF;
 target=coalesce((_article->>'id')::uuid,gen_random_uuid());
 SELECT updated_at,translation_group_id INTO old_version,group_id FROM public.articles WHERE id=target FOR UPDATE;
 IF FOUND AND (_article->>'expected_updated_at')::timestamptz IS DISTINCT FROM old_version THEN RAISE EXCEPTION 'Article changed elsewhere. Reload before saving.'; END IF;
 IF group_id IS NULL THEN group_id=(_article->>'translation_group_id')::uuid; IF group_id IS NULL THEN INSERT INTO public.article_translation_groups(created_by) VALUES(auth.uid()) RETURNING id INTO group_id; END IF; END IF;
 a=jsonb_populate_record(NULL::public.articles,_article);
 coverage=coalesce(a.coverage_level,CASE a.location_scope WHEN 'state' THEN 'state' WHEN 'city' THEN 'local' ELSE 'none' END);
 IF _article ? 'locations' THEN
  IF jsonb_typeof(_article->'locations') <> 'array' OR jsonb_array_length(_article->'locations')>20 THEN RAISE EXCEPTION 'Choose at most 20 coverage locations.'; END IF;
  IF coverage <> 'none' AND jsonb_array_length(_article->'locations')=0 THEN RAISE EXCEPTION 'Add a coverage location.'; END IF;
  IF coverage='none' AND jsonb_array_length(_article->'locations')>0 THEN RAISE EXCEPTION 'No-specific-coverage articles cannot have locations.'; END IF;
  FOR loc IN SELECT value FROM jsonb_array_elements(_article->'locations') LOOP
   IF coalesce(btrim(loc->>'country'),'')='' OR (coverage IN ('state','district','local') AND coalesce(btrim(loc->>'state'),'')='') OR (coverage='district' AND coalesce(btrim(loc->>'district'),'')='') OR (coverage='local' AND coalesce(btrim(loc->>'city'),'')='') THEN RAISE EXCEPTION 'Complete the required coverage fields.'; END IF;
  END LOOP;
 END IF;
 IF _article ? 'secondary_categories' THEN
  IF jsonb_typeof(_article->'secondary_categories') <> 'array' OR jsonb_array_length(_article->'secondary_categories')>20 THEN RAISE EXCEPTION 'Choose at most 20 secondary categories.'; END IF;
  SELECT array_agg(DISTINCT value::uuid) INTO selected FROM jsonb_array_elements_text(_article->'secondary_categories');
  IF EXISTS(SELECT 1 FROM unnest(coalesce(selected,'{}'::uuid[])) x WHERE NOT EXISTS(SELECT 1 FROM public.categories c WHERE c.id=x AND c.is_active)) THEN RAISE EXCEPTION 'Choose active secondary categories.'; END IF;
 END IF;
 INSERT INTO public.articles(id,translation_group_id,language,title,subtitle,slug,excerpt,content,featured_media_id,social_media_id,category_id,author_id,status,is_featured,is_breaking,seo_title,seo_description,published_at,scheduled_at,location_scope,location_state,location_city,coverage_level,created_by,updated_by)
 VALUES(target,group_id,a.language,a.title,a.subtitle,a.slug,a.excerpt,a.content,a.featured_media_id,a.social_media_id,a.category_id,a.author_id,a.status,coalesce(a.is_featured,false),coalesce(a.is_breaking,false),a.seo_title,a.seo_description,a.published_at,a.scheduled_at,coalesce(a.location_scope,'none'),a.location_state,a.location_city,coverage,auth.uid(),auth.uid())
 ON CONFLICT(id) DO UPDATE SET language=excluded.language,title=excluded.title,subtitle=excluded.subtitle,slug=excluded.slug,excerpt=excluded.excerpt,content=excluded.content,featured_media_id=excluded.featured_media_id,social_media_id=excluded.social_media_id,category_id=excluded.category_id,author_id=excluded.author_id,status=excluded.status,is_featured=excluded.is_featured,is_breaking=excluded.is_breaking,seo_title=excluded.seo_title,seo_description=excluded.seo_description,published_at=excluded.published_at,scheduled_at=excluded.scheduled_at,location_scope=excluded.location_scope,location_state=excluded.location_state,location_city=excluded.location_city,coverage_level=CASE WHEN _article ? 'coverage_level' THEN excluded.coverage_level ELSE public.articles.coverage_level END,updated_by=auth.uid();
 IF _article ? 'secondary_categories' THEN
  DELETE FROM public.article_categories WHERE article_id=target AND category_id<>a.category_id;
  INSERT INTO public.article_categories(article_id,category_id) SELECT target,x FROM unnest(coalesce(selected,'{}'::uuid[])) x WHERE x<>a.category_id ON CONFLICT DO NOTHING;
 END IF;
 IF _article ? 'locations' THEN
  DELETE FROM public.article_locations WHERE article_id=target;
  INSERT INTO public.article_locations(article_id,country,state,district,city) SELECT DISTINCT target,btrim(value->>'country'),nullif(btrim(value->>'state'),''),nullif(btrim(value->>'district'),''),nullif(btrim(value->>'city'),'') FROM jsonb_array_elements(_article->'locations');
 END IF;
 DELETE FROM public.article_tags WHERE article_id=target;
 INSERT INTO public.article_tags(article_id,tag_id) SELECT target,x FROM (SELECT DISTINCT unnest(_tags) x) tags;
 RETURN target;
END; $function$;
NOTIFY pgrst,'reload schema';