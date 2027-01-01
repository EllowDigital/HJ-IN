CREATE OR REPLACE FUNCTION public.create_article_translation(_source uuid) RETURNS uuid LANGUAGE plpgsql SET search_path='' AS $function$
DECLARE a public.articles; result uuid; target_lang text;
BEGIN
 IF NOT private.has_staff_role(ARRAY['journalist','editor','admin','super_admin']::public.app_role[]) THEN RAISE EXCEPTION 'Active staff required'; END IF;
 SELECT * INTO a FROM public.articles WHERE id=_source FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Article unavailable'; END IF;
 target_lang=CASE WHEN a.language='hi' THEN 'en' ELSE 'hi' END;
 IF EXISTS(SELECT 1 FROM public.articles WHERE translation_group_id=a.translation_group_id AND language=target_lang) THEN RAISE EXCEPTION 'Translation already exists'; END IF;
 result=gen_random_uuid();
 INSERT INTO public.articles(id,translation_group_id,language,title,slug,excerpt,content,category_id,author_id,status,location_scope,location_state,location_city,coverage_level,created_by,updated_by)
 VALUES(result,a.translation_group_id,target_lang,'Untitled translation',result::text,'','{"version":1,"blocks":[{"type":"paragraph"}]}'::jsonb,a.category_id,a.author_id,'draft',a.location_scope,a.location_state,a.location_city,a.coverage_level,auth.uid(),auth.uid());
 INSERT INTO public.article_categories(article_id,category_id) SELECT result,category_id FROM public.article_categories WHERE article_id=_source ON CONFLICT DO NOTHING;
 INSERT INTO public.article_locations(article_id,country,state,district,city) SELECT result,country,state,district,city FROM public.article_locations WHERE article_id=_source;
 RETURN result;
END; $function$;
CREATE OR REPLACE FUNCTION public.require_primary_category() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE target uuid; primary_id uuid;
BEGIN target=CASE WHEN TG_OP='DELETE' THEN OLD.article_id ELSE NEW.article_id END;
 SELECT category_id INTO primary_id FROM public.articles WHERE id=target;
 IF primary_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.article_categories WHERE article_id=target AND category_id=primary_id) THEN RAISE EXCEPTION 'An article must retain its primary category.'; END IF;
 RETURN NULL; END $$;
CREATE CONSTRAINT TRIGGER article_categories_primary_required AFTER DELETE OR UPDATE ON public.article_categories DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.require_primary_category();