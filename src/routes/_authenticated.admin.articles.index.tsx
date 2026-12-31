import { createFileRoute, getRouteApi, type SearchSchemaInput } from "@tanstack/react-router";
import { RecordsPage } from "@/components/cms/records/RecordsPage";
import { adminHead } from "@/lib/cms/metadata";
import { type ArticleListFilters, normalizeArticleFilters } from "@/lib/cms/listing";

type ArticleSearch = SearchSchemaInput &
  Partial<Omit<ArticleListFilters, "q">> & { q?: string | number };
export const Route = createFileRoute("/_authenticated/admin/articles/")({
  ssr: false,
  validateSearch: (input: ArticleSearch) => normalizeArticleFilters(input),
  head: () => adminHead("Articles"),
  component: ArticlesPage,
});

function ArticlesPage() {
  const api = getRouteApi("/_authenticated/admin/articles/");
  const filters = api.useSearch();
  const navigate = api.useNavigate();
  return (
    <RecordsPage
      table="articles"
      title="Articles"
      articleFilters={filters}
      onArticleFiltersChange={(next) => {
        void navigate({
          search: (previous) => ({ ...previous, ...next }),
          replace: true,
          resetScroll: false,
        });
      }}
    />
  );
}
