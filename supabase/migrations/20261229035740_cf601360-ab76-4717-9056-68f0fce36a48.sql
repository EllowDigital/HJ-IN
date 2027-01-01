CREATE OR REPLACE FUNCTION public.sync_legacy_article_location() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$ BEGIN
 IF TG_OP='UPDATE' AND NEW.location_scope IS NOT DISTINCT FROM OLD.location_scope AND NEW.location_state IS NOT DISTINCT FROM OLD.location_state AND NEW.location_city IS NOT DISTINCT FROM OLD.location_city THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' THEN
  DELETE FROM public.article_locations WHERE article_id=NEW.id AND country='India' AND state IS NOT DISTINCT FROM OLD.location_state AND city IS NOT DISTINCT FROM OLD.location_city AND district IS NULL;
 END IF;
 IF NEW.location_scope IN ('state','city') AND NEW.location_state IS NOT NULL THEN
  INSERT INTO public.article_locations(article_id,country,state,city) VALUES(NEW.id,'India',NEW.location_state,NEW.location_city) ON CONFLICT DO NOTHING;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.sync_legacy_article_location() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER articles_legacy_location AFTER INSERT OR UPDATE OF location_scope,location_state,location_city ON public.articles FOR EACH ROW EXECUTE FUNCTION public.sync_legacy_article_location();
INSERT INTO public.article_locations(article_id,country,state,city)
SELECT a.id,'India',a.location_state,a.location_city FROM public.articles a WHERE a.location_scope IN ('state','city') AND a.location_state IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.article_locations l WHERE l.article_id=a.id) ON CONFLICT DO NOTHING;