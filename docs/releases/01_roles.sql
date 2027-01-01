-- Separate transaction. PostgreSQL cannot use newly added enum labels until commit.
alter type public.app_role add value if not exists 'managing_editor';
alter type public.app_role add value if not exists 'senior_journalist';
alter type public.app_role add value if not exists 'contributor';
