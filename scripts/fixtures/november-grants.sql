-- Existing database release 20261113033120 (empty-database fixture only)
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC,anon;
GRANT USAGE ON SCHEMA private TO authenticated,service_role;
ALTER FUNCTION public.has_staff_role(public.app_role[]) SET SCHEMA private;
REVOKE ALL ON FUNCTION private.has_staff_role(public.app_role[]) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.has_staff_role(public.app_role[]) TO authenticated,service_role;
CREATE OR REPLACE FUNCTION public.can_edit_article(_article_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT private.has_staff_role(ARRAY['editor','admin','super_admin']::public.app_role[]) OR EXISTS(SELECT 1 FROM public.articles a WHERE a.id=_article_id AND a.created_by=(SELECT auth.uid()) AND a.status IN ('draft','in_review') AND private.has_staff_role(ARRAY['journalist']::public.app_role[]));
$$;
REVOKE ALL ON FUNCTION public.can_edit_article(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.can_edit_article(uuid) TO authenticated,service_role;
COMMENT ON SCHEMA private IS 'Non-exposed fixed-search-path permission helper only. Application tables and app-facing functions remain public.';
NOTIFY pgrst,'reload schema';
-- Existing database release 20261113033224 (empty-database fixture only)
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['profiles','user_roles','categories','tags','media_assets','authors','article_translation_groups','articles','article_tags','article_media','media_upload_requests','breaking_news','article_view_stats','contact_messages','site_settings','audit_logs'] LOOP
 EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC,anon,authenticated',t);
 END LOOP;
END $$;
GRANT SELECT ON public.profiles TO authenticated;
GRANT UPDATE(full_name,avatar_media_id) ON public.profiles TO authenticated;
GRANT SELECT ON public.user_roles TO authenticated;
GRANT SELECT ON public.categories,public.tags,public.breaking_news,public.article_tags,public.article_media TO anon;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.categories,public.tags,public.authors,public.articles,public.article_tags,public.article_media,public.breaking_news,public.site_settings TO authenticated;
GRANT SELECT(id,name_hi,name_en,slug,bio_hi,bio_en,avatar_media_id,designation,is_active,created_at,updated_at) ON public.authors TO anon;
GRANT SELECT(id,translation_group_id,language,title,subtitle,slug,excerpt,content,featured_media_id,category_id,author_id,status,is_featured,is_breaking,seo_title,seo_description,published_at,scheduled_at,created_at,updated_at) ON public.articles TO anon;
GRANT SELECT(id,cloudinary_public_id,resource_type,delivery_type,secure_url,format,version,width,height,duration,alt_text_hi,alt_text_en,caption_hi,caption_en,credit,status) ON public.media_assets TO anon;
GRANT SELECT ON public.media_assets TO authenticated;
GRANT UPDATE(alt_text_hi,alt_text_en,caption_hi,caption_en,credit) ON public.media_assets TO authenticated;
GRANT SELECT,INSERT ON public.article_translation_groups TO authenticated;
GRANT SELECT ON public.media_upload_requests,public.article_view_stats,public.audit_logs TO authenticated;
GRANT SELECT,DELETE ON public.contact_messages TO authenticated;
GRANT UPDATE(status) ON public.contact_messages TO authenticated;
REVOKE UPDATE,TRUNCATE,REFERENCES,TRIGGER ON public.audit_logs FROM service_role;
NOTIFY pgrst,'reload schema';
