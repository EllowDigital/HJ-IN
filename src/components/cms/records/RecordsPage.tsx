import { AuthorPhotoField } from "../people/AuthorPhotoField";
import { AuthorPhoto } from "@/components/news/AuthorPhoto";
import { notifyPublicationChange } from "@/lib/public-cache";
import { canAdminister } from "@/lib/cms/permissions";
import { changeStories } from "@/lib/cms/records.functions";
import { changeArticleTrash } from "@/lib/cms/articles.functions";
import { getStaffAccess } from "@/lib/cms/access.functions";
import { TrashActions } from "./TrashActions";
import { ShareStory } from "@/components/cms/articles/ShareStory";
import { Eye } from "lucide-react";
import { TableSkeleton } from "@/components/loading/Loaders";
import { useEffect, useState, useRef } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import {
  listRecords,
  listCategoryOptions,
  articleFilterOptions,
  reorderCategories,
  saveRecord,
  deleteRecord,
  updateContact,
  type RecordTable,
} from "@/lib/cms/records.functions";
import {
  articleStatuses,
  articleStatusLabels,
  recordLabel,
  localDateTime,
  type ArticleListFilters,
} from "@/lib/cms/listing";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  FolderTree,
  Tags,
  Megaphone,
  Users,
  Inbox,
  SlidersHorizontal,
  Star,
  Radio,
  Pencil,
  Trash2,
  Plus,
  Copy,
  GripVertical,
  ArrowUp,
  ArrowDown,
  ChevronLeft,
  ChevronRight,
  Search,
  Loader2,
  RefreshCw,
  FileText,
} from "lucide-react";
import { toast } from "sonner";
import { CoverageFilter } from "@/components/news/CoverageFilter";
import { tagSlug, termSlug, validateTermName } from "@/lib/cms/taxonomy";
import { categoryDescendants, categoryPath, cleanGeographicFilter } from "@/lib/cms/classification";
import { useWorkspaceLayout } from "@/hooks/useWorkspacePreference";
import {
  ArticleStatusBadge,
  CMSEmptyState,
  CMSPageHeader,
  LayoutSwitch,
} from "@/components/cms/workspace/WorkspaceUI";

type Editable = "categories" | "tags" | "authors" | "breaking_news";
type Deletable = Editable | "contact_messages";
const recordNames: Record<Editable, string> = {
  categories: "category",
  tags: "tag",
  authors: "author",
  breaking_news: "breaking news",
};
const fields: Record<Editable, string[]> = {
  categories: ["name_hi", "slug", "description_hi", "display_order"],
  tags: ["name_hi", "slug"],
  authors: ["name_hi", "slug", "bio_hi", "designation"],
  breaking_news: ["text_hi", "link", "display_order", "starts_at", "expires_at"],
};
const fieldLabels: Record<string, string> = {
  name_hi: "Name · Hindi",
  slug: "URL slug",
  description_hi: "Description · Hindi",
  bio_hi: "Biography · Hindi",
  display_order: "Display order",
  designation: "Designation",
  text_hi: "Ticker text · Hindi",
  link: "Link (website path or HTTPS)",
  starts_at: "Starts at · local time",
  expires_at: "Expires at · local time (optional)",
};
const recordIcons = {
  articles: FileText,
  authors: Users,
  tags: Tags,
  categories: FolderTree,
  breaking_news: Megaphone,
  contact_messages: Inbox,
};
const descriptions: Partial<Record<RecordTable, string>> = {
  articles: "Find stories by title or article ID and review their status.",
  categories: "Organize sections, subcategories and their display order.",
  tags: "Keep related stories discoverable with consistent topic labels.",
  authors: "Manage the people and bylines behind your reporting.",
  breaking_news: "Manage timely alerts and their start and expiry times.",
  contact_messages: "Review incoming messages and resolve conversations.",
};
export function RecordsPage({
  table,
  title,
  articleFilters,
  onArticleFiltersChange,
}: {
  table: RecordTable;
  title: string;
  articleFilters?: ArticleListFilters;
  onArticleFiltersChange?: (next: Partial<ArticleListFilters>) => void;
}) {
  const taxonomy = table === "categories" || table === "tags";
  const suggestSlug = table === "tags" ? tagSlug : termSlug;
  const reorder = useServerFn(reorderCategories);
  const [termSort, setTermSort] = useState<"manual" | "name" | "used">(
    table === "categories" ? "manual" : "name",
  );
  const [moving, setMoving] = useState<string | null>(null);
  const categoryFn = useServerFn(listCategoryOptions);
  const list = useServerFn(listRecords),
    save = useServerFn(saveRecord),
    remove = useServerFn(deleteRecord),
    update = useServerFn(updateContact);
  const [localQ, setQ] = useState(articleFilters?.q ?? ""),
    [localPage, setPage] = useState(0);
  const routeTerm = articleFilters?.q;
  const q = localQ;
  const requestedQuery = useRef<string | null>(null);
  const changeFilter = useRef(onArticleFiltersChange);
  useEffect(() => {
    changeFilter.current = onArticleFiltersChange;
  });
  useEffect(() => {
    if (routeTerm === undefined) return;
    // An earlier navigation may resolve after the user has continued typing.
    if (requestedQuery.current !== routeTerm) setQ(routeTerm);
    requestedQuery.current = null;
  }, [routeTerm]);
  useEffect(() => {
    if (routeTerm === undefined || q === routeTerm) return;
    const timer = setTimeout(() => {
      requestedQuery.current = q;
      changeFilter.current?.({ q, page: 1 });
    }, 250);
    return () => clearTimeout(timer);
  }, [q, routeTerm]);
  const page = articleFilters ? articleFilters.page - 1 : localPage;
  const status = articleStatuses.find((s) => s === articleFilters?.status) ?? "";
  const extra = {
    ...(articleFilters?.tag ? { tag: articleFilters.tag } : {}),
    ...(articleFilters?.flag ? { flag: articleFilters.flag } : {}),
    ...(articleFilters?.author ? { author: articleFilters.author } : {}),
    ...(articleFilters?.from ? { from: articleFilters.from } : {}),
    ...(articleFilters?.to ? { to: articleFilters.to } : {}),
    ...(articleFilters?.sort ? { sort: articleFilters.sort } : {}),
  };
  const options = useServerFn(articleFilterOptions),
    staff = useServerFn(getStaffAccess),
    modify = useServerFn(changeStories);
  const {
    data: choices,
    error: optionsError,
    refetch: reloadOptions,
  } = useQuery({
    queryKey: ["article-options", "filters"],
    queryFn: () => options(),
    enabled: table === "articles",
  });
  const { data: access } = useQuery({
    queryKey: ["staff-access"],
    queryFn: () => staff(),
  });
  const inTrash = table === "articles" && status === "trash";
  const [layout, setLayout] = useWorkspaceLayout(inTrash ? "trash" : table, "table");
  const canTrash = access && canAdminister(access.role);
  const canEdit = Boolean(
    access &&
    (access.newsroom ? canAdminister(access.role) : access.role !== "journalist") &&
    !inTrash,
  );
  const trash = useServerFn(changeArticleTrash);
  const restore = useMutation({
    mutationFn: (input: Parameters<typeof trash>[0]["data"]) => trash({ data: input }),
    onSuccess: async (_, input) => {
      setSelected([]);
      toast.success(input.restore ? "Restored as a draft." : "Moved to Trash.");
      await refresh();
      await client.invalidateQueries({ queryKey: ["editorial-article"] });
    },
    onError: () =>
      toast.error("Unable to move the article. Reload the list and check your permissions."),
  });
  const [selected, setSelected] = useState<string[]>([]);
  const [quick, setQuick] = useState<{
    id: string;
    version: string;
    title: string;
    is_featured: boolean;
    is_breaking: boolean;
  } | null>(null);
  const mutation = useMutation({
    mutationFn: (input: Parameters<typeof modify>[0]["data"]) => modify({ data: input }),
    onSuccess: async (result, input) => {
      if (input.action === "edit")
        setQuick((previous) => (previous?.id === input.id ? null : previous));
      setSelected([]);
      toast.success(
        input.action === "edit" ? "Article updated." : result.count + " articles updated.",
      );
      await refresh();
      await client.invalidateQueries({ queryKey: ["editorial-article"] });
    },
    onError: () => toast.error("Cannot save changes. Reload the page and check your permissions."),
  });
  const debounced = useDebouncedValue(q);
  const search = routeTerm ?? debounced;
  const client = useQueryClient();
  const [record, setRecord] = useState<Record<string, unknown> | null>(null);
  const [deleting, setDeleting] = useState<{
    id: string;
    label: string;
    version: string;
    usage: number;
    children: number;
  } | null>(null);
  const [error, setError] = useState("");
  const categoryOptions = useQuery({
    queryKey: ["cms-category-options"],
    queryFn: () => categoryFn(),
    enabled: table === "categories" && Boolean(record),
    retry: false,
  });
  const categoryFilter = articleFilters?.category ?? "";
  const geography = cleanGeographicFilter(articleFilters ?? {});
  const rows = useQuery({
    queryKey: [
      "cms-records",
      table,
      page,
      search,
      status,
      extra,
      categoryFilter,
      geography,
      termSort,
    ],
    queryFn: () =>
      list({
        data: {
          table,
          page,
          q: search,
          ...(taxonomy ? { termSort } : {}),
          ...(table === "articles"
            ? {
                status,
                ...extra,
                ...(categoryFilter ? { category: categoryFilter } : {}),
                ...geography,
              }
            : {}),
        },
      }),
    placeholderData: (previous, query) =>
      query?.queryKey[1] === table && (query.queryKey[4] === "trash") === inTrash
        ? previous
        : undefined,
    retry: false,
  });
  async function refresh() {
    if (table !== "contact_messages") notifyPublicationChange();
    const keys: string[][] = [["cms-records", table], ["cms-dashboard"]];
    if (table !== "contact_messages") keys.push(["published-news"], ["published-list"], ["story"]);
    if (["tags", "authors", "categories"].includes(table)) keys.push(["article-options"]);
    if (table === "authors") keys.push(["cms-media"]);
    if (table === "categories") keys.push(["cms-category-options"], ["media-options"]);
    if (table === "articles")
      keys.push(["desk"], ["cms-media"], ["article-history"], ["cms-analytics"], ["cms-cleanup"]);
    await Promise.all(keys.map((queryKey) => client.invalidateQueries({ queryKey })));
  }
  const reorderMutation = useMutation({
    mutationFn: (items: { id: string; version: string }[]) => reorder({ data: { items } }),
    onSuccess: async () => {
      await refresh();
      toast.success("Category order saved.");
    },
    onError: (err) => toast.error(err.message || "Refresh and try moving the category again."),
  });
  const sortable =
    table === "categories" &&
    termSort === "manual" &&
    !q &&
    !search &&
    !rows.isFetching &&
    !rows.isPlaceholderData &&
    !reorderMutation.isPending &&
    canEdit;
  function moveCategory(source: string, target: number) {
    setMoving(null);
    if (!sortable || !rows.data) return;
    const items = rows.data.rows.map((row) => ({
      id: String(row["id"]),
      version: String(row["updated_at"]),
    }));
    const i = items.findIndex((item) => item.id === source);
    if (i < 0 || target === i || target < 0 || target >= items.length) return;
    const [item] = items.splice(i, 1);
    if (item) {
      items.splice(target, 0, item);
      reorderMutation.mutate(items);
    }
  }
  const saveMutation = useMutation({
    mutationFn: (input: Parameters<typeof save>[0]) => save(input),
    onSuccess: async () => {
      setRecord(null);
      toast.success("Record saved.");
      await refresh();
    },
  });
  const deleteMutation = useMutation({
    mutationFn: (input: Parameters<typeof remove>[0]) => remove(input),
    onSuccess: async () => {
      setDeleting(null);
      await refresh();
      toast.success("Record deleted.");
    },
  });
  const contactMutation = useMutation({
    mutationFn: (input: Parameters<typeof update>[0]) => update(input),
    onSuccess: async () => {
      await refresh();
      toast.success("Message updated.");
    },
    onError: (e) =>
      setError(e instanceof Error ? e.message : "Message could not be updated. Please try again."),
  });
  const busy = saveMutation.isPending || deleteMutation.isPending || contactMutation.isPending;
  const editable =
    table === "categories" || table === "tags" || table === "authors" || table === "breaking_news"
      ? table
      : null;
  const canDelete = ["categories", "tags", "authors", "breaking_news", "contact_messages"].includes(
    table,
  );
  function openRecord(value: Record<string, unknown>) {
    setError("");
    saveMutation.reset();
    setRecord(value);
  }
  async function persist() {
    if (!editable || !record || saveMutation.isPending) return;
    setError("");
    try {
      const payload = { ...record };
      if (editable === "authors") delete payload["photo"];
      if (editable === "tags") {
        const problem = validateTermName(String(payload["name_hi"] ?? ""), "tags");
        if (problem) throw new Error(problem);
      } else if (
        !/[ऄ-ह]/.test(String(payload[editable === "breaking_news" ? "text_hi" : "name_hi"] ?? ""))
      )
        throw new Error("Enter the public name or headline in Hindi.");
      if (
        editable !== "breaking_news" &&
        !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(String(payload["slug"] ?? ""))
      )
        throw new Error("Use a lowercase, hyphenated URL slug.");
      if (editable === "categories" || editable === "breaking_news")
        payload["display_order"] = Number(payload["display_order"] ?? 0);
      if (editable === "breaking_news") {
        const start = new Date(String(payload["starts_at"]));
        const end = payload["expires_at"] ? new Date(String(payload["expires_at"])) : null;
        if (Number.isNaN(start.getTime()) || (end && Number.isNaN(end.getTime())))
          throw new Error("Choose valid start and expiry times.");
        payload["starts_at"] = start.toISOString();
        payload["expires_at"] = end?.toISOString() ?? null;
        payload["link"] = payload["link"] || null;
      }
      await saveMutation.mutateAsync({ data: { table: editable, record: payload } });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save. Please try again.");
    }
  }
  function changePage(next: number) {
    if (onArticleFiltersChange) onArticleFiltersChange({ page: next + 1 });
    else setPage(next);
  }
  function changeSearch(value: string) {
    setQ(value);
    if (!onArticleFiltersChange) setPage(0);
  }
  const scope = JSON.stringify([page, q, status, extra, categoryFilter, geography]);
  const [lastScope, setLastScope] = useState(scope);
  if (scope !== lastScope) {
    setLastScope(scope);
    setSelected([]);
  }
  const advancedActive = Boolean(extra.from || extra.to || Object.keys(geography).length);
  const [showAdvanced, setShowAdvanced] = useState(advancedActive);
  const selectedFilterCount = [
    status,
    categoryFilter,
    extra.author,
    extra.flag,
    extra.tag,
    extra.from,
    extra.to,
    extra.sort && extra.sort !== "updated",
    Object.keys(geography).length,
  ].filter(Boolean).length;
  const filtered = Boolean(
    q || status || Object.keys(extra).length || categoryFilter || Object.keys(geography).length,
  );
  return (
    <div className="mx-auto w-full min-w-0">
      <CMSPageHeader
        icon={inTrash ? Trash2 : recordIcons[table as keyof typeof recordIcons]}
        title={inTrash ? "Trash" : title}
        description={
          inTrash
            ? "Restore articles to drafts or permanently delete them. Archived articles stay in the main list."
            : (descriptions[table] ?? "Manage your publication records.")
        }
        actions={
          editable ? (
            <Button
              onClick={() =>
                openRecord({
                  is_active: true,
                  display_order: 0,
                  starts_at: new Date().toISOString(),
                })
              }
            >
              <Plus /> Add {recordNames[editable]}
            </Button>
          ) : table === "articles" ? (
            <div className="flex flex-wrap gap-2">
              {canTrash && (
                <Button asChild variant="outline">
                  <Link
                    to="/admin/articles"
                    search={{ status: inTrash ? "" : "trash", page: 1, q: "" }}
                  >
                    {inTrash ? <FileText /> : <Trash2 />}
                    {inTrash ? "All articles" : "Trash"}
                  </Link>
                </Button>
              )}
              {access?.role !== "contributor" && (
                <Button asChild className="record-compose">
                  <Link to="/admin/articles/new">
                    <Plus /> New article
                  </Link>
                </Button>
              )}
            </div>
          ) : undefined
        }
      />
      <section
        data-table={table}
        data-layout={layout}
        className="cms-panel record-list"
        aria-label={`${title} list`}
      >
        <div
          className="record-filters border-b border-border"
          data-articles={Boolean(articleFilters && onArticleFiltersChange)}
        >
          <div className="relative min-w-0">
            <Search className="pointer-events-none absolute left-3 top-3.5 size-4 text-muted-foreground" />
            <Input
              aria-label={`Search ${title}`}
              placeholder={
                articleFilters ? "Search title or ID…" : `Search ${title.toLowerCase()}…`
              }
              value={q}
              maxLength={120}
              onChange={(e) => changeSearch(e.target.value)}
              className="pl-9"
            />
          </div>
          {articleFilters && onArticleFiltersChange && (
            <Button
              className="record-filter-toggle"
              type="button"
              variant="outline"
              title="Filters and sorting"
              aria-label={
                selectedFilterCount
                  ? `Filters and sorting, ${selectedFilterCount} active`
                  : "Filters and sorting"
              }
              aria-controls="record-selects record-coverage"
              aria-expanded={showAdvanced}
              onClick={() => setShowAdvanced(!showAdvanced)}
            >
              <SlidersHorizontal aria-hidden />
              <span>Filters</span>
              {selectedFilterCount > 0 && <strong>{selectedFilterCount}</strong>}
            </Button>
          )}
          {taxonomy && (
            <select
              aria-label="Sort records"
              className="min-h-11 rounded-sm border bg-background px-3 text-sm"
              value={termSort}
              onChange={(e) => {
                setTermSort(e.target.value as typeof termSort);
                setPage(0);
              }}
            >
              {table === "categories" && <option value="manual">Manual order</option>}
              <option value="name">Alphabetical</option>
              <option value="used">Most used</option>
            </select>
          )}
          <div className="record-selects" id="record-selects">
            {articleFilters && onArticleFiltersChange && (
              <>
                <select
                  aria-label="Article category"
                  className="min-w-0 flex-1 rounded-sm border border-input bg-background px-3 py-2 text-sm"
                  value={categoryFilter}
                  onChange={(e) => onArticleFiltersChange({ category: e.target.value, page: 1 })}
                >
                  <option value="">All categories</option>
                  {categoryFilter && !choices?.categories.some((c) => c.id === categoryFilter) && (
                    <option value={categoryFilter}>Selected category</option>
                  )}
                  {choices?.categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {categoryPath(choices?.categories ?? [], c.id)}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Article status"
                  className="min-w-0 flex-1 rounded-sm border border-input bg-background px-3 py-2 text-sm sm:flex-none"
                  value={status}
                  onChange={(e) => onArticleFiltersChange({ status: e.target.value, page: 1 })}
                >
                  <option value="">All statuses</option>
                  {articleStatuses
                    .filter((s) => s !== "trash" || canTrash)
                    .map((s) => (
                      <option key={s} value={s}>
                        {articleStatusLabels[s]}
                      </option>
                    ))}
                </select>
                <select
                  aria-label="Article tag"
                  className="min-h-11 min-w-0 flex-1 border bg-background px-2"
                  value={extra.tag ?? ""}
                  onChange={(e) => onArticleFiltersChange({ tag: e.target.value, page: 1 })}
                >
                  <option value="">All tags</option>
                  {choices?.tags?.map((t) => (
                    <option key={t.id} value={t.id} lang="hi">
                      {t.name_hi}
                    </option>
                  ))}
                  {extra.tag && !choices?.tags?.some((t) => t.id === extra.tag) && (
                    <option value={extra.tag}>Selected tag</option>
                  )}
                </select>
                <select
                  aria-label="Article highlight"
                  className="min-h-11 min-w-0 flex-1 border bg-background px-2"
                  value={extra.flag ?? ""}
                  onChange={(e) =>
                    onArticleFiltersChange({
                      flag: (e.target.value as ArticleListFilters["flag"]) || undefined,
                      page: 1,
                    })
                  }
                >
                  <option value="">All highlights</option>
                  <option value="featured">Featured</option>
                  <option value="breaking">Breaking News</option>
                </select>
                <select
                  aria-label="Author"
                  className="min-h-11 min-w-0 flex-1 border bg-background px-2"
                  value={extra.author ?? ""}
                  onChange={(e) => onArticleFiltersChange({ author: e.target.value, page: 1 })}
                >
                  <option value="">All primary authors</option>
                  {extra.author && !choices?.authors.some((a) => a.id === extra.author) && (
                    <option value={extra.author}>Selected author</option>
                  )}
                  {choices?.authors.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name_hi}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Sort by"
                  className="min-h-11 min-w-0 flex-1 border bg-background px-2"
                  value={extra.sort ?? "updated"}
                  onChange={(e) =>
                    onArticleFiltersChange({
                      sort: e.target.value as ArticleListFilters["sort"],
                      page: 1,
                    })
                  }
                >
                  <option value="updated">Recently updated</option>
                  <option value="published">Newest publication</option>
                  <option value="oldest">Oldest publication</option>
                  <option value="number">Article ID</option>
                </select>
              </>
            )}
          </div>
          <Button
            variant="outline"
            size="icon"
            aria-label="Refresh records"
            title="Refresh records"
            disabled={rows.isFetching}
            onClick={() => rows.refetch()}
          >
            {rows.isFetching ? (
              <Loader2 className="animate-spin motion-reduce:animate-none" />
            ) : (
              <RefreshCw />
            )}
          </Button>
        </div>
        <div className="record-summary">
          {canEdit && table === "articles" && (
            <div className="record-bulk">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!rows.data?.rows.length || rows.isFetching}
                  checked={Boolean(
                    rows.data?.rows.length &&
                    rows.data.rows.every((row) => selected.includes(String(row["id"]))),
                  )}
                  onChange={(e) =>
                    setSelected(
                      e.target.checked
                        ? (rows.data?.rows.map((row) => String(row["id"])) ?? [])
                        : [],
                    )
                  }
                />{" "}
                Select page
              </label>
              {selected.length > 0 && (
                <>
                  <span>{selected.length} selected</span>
                  {(["archived", "draft"] as const).map((action) => (
                    <Button
                      key={action}
                      variant="outline"
                      disabled={mutation.isPending || rows.isFetching}
                      onClick={() => {
                        if (
                          window.confirm(
                            "Remove selected articles from public pages and move to " +
                              articleStatusLabels[action] +
                              "?",
                          )
                        ) {
                          const note = access?.newsroom
                            ? window.prompt("Reason for this editorial decision")?.trim()
                            : undefined;
                          if (access?.newsroom && !note) return;
                          const changes = rows.data?.rows
                            .filter((r) => selected.includes(String(r["id"])))
                            .map((r) => ({
                              id: String(r["id"]),
                              version: String(r["desk_version"]),
                            }));
                          mutation.mutate({
                            action,
                            ids: selected,
                            ...(note ? { note, changes } : {}),
                          });
                        }
                      }}
                    >
                      Move to {articleStatusLabels[action]}
                    </Button>
                  ))}
                </>
              )}
            </div>
          )}
          <span role="status">
            {rows.isPending
              ? "Loading records…"
              : rows.isFetching || q !== search
                ? "Updating results…"
                : `${rows.data?.count ?? 0} ${filtered ? "matching" : "total"} records`}
          </span>
          {filtered && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                changeSearch("");
                onArticleFiltersChange?.({
                  q: "",
                  status: "",
                  author: "",
                  tag: "",
                  flag: undefined,
                  from: "",
                  to: "",
                  sort: undefined,
                  category: "",
                  coverage: "",
                  country: "",
                  state: "",
                  district: "",
                  city: "",
                  page: 1,
                });
              }}
            >
              Clear filters
            </Button>
          )}
          {articleFilters && onArticleFiltersChange && (
            <Button
              className="more-filters"
              variant="ghost"
              size="sm"
              aria-expanded={showAdvanced}
              aria-controls="record-coverage"
              onClick={() => setShowAdvanced(!showAdvanced)}
            >
              <SlidersHorizontal />
              Date and coverage{advancedActive && " · Active"}
            </Button>
          )}
          <LayoutSwitch
            label={`${inTrash ? "Trash" : title} layout`}
            value={layout}
            onChange={setLayout}
          />
        </div>
        {articleFilters && onArticleFiltersChange && (
          <div id="record-coverage" className="border-b px-4 py-3" hidden={!showAdvanced}>
            <div className="mb-4 grid gap-3 sm:grid-cols-2">
              {(["from", "to"] as const).map((key) => (
                <label className="grid min-w-0 gap-1 text-sm" key={key}>
                  {key === "from" ? "Published from" : "Published through"}
                  <Input
                    type="date"
                    value={extra[key] ?? ""}
                    onChange={(e) => onArticleFiltersChange({ [key]: e.target.value, page: 1 })}
                  />
                </label>
              ))}
            </div>
            <CoverageFilter
              staff
              value={geography}
              onChange={(next) =>
                onArticleFiltersChange({
                  country: "",
                  state: "",
                  district: "",
                  city: "",
                  coverage: "",
                  ...next,
                  page: 1,
                })
              }
            />
          </div>
        )}
        {error && !record && (
          <p role="alert" className="border-b border-destructive/20 p-4 text-sm text-destructive">
            {error}
          </p>
        )}
        {canTrash && inTrash && (
          <TrashActions
            busy={rows.isFetching || restore.isPending || !rows.data?.rows.length}
            selection={(rows.data?.rows ?? [])
              .filter((row) => selected.includes(String(row["id"])))
              .map((row) => ({ id: String(row["id"]), version: String(row["updated_at"]) }))}
            onComplete={async () => {
              setSelected([]);
              client.removeQueries({ queryKey: ["editorial-article"], type: "inactive" });
              await refresh();
            }}
          />
        )}
        <Dialog
          open={Boolean(quick)}
          onOpenChange={(o) => {
            if (!o && !mutation.isPending) {
              setQuick(null);
              mutation.reset();
            }
          }}
        >
          <DialogContent aria-describedby={undefined} className="cms-controls">
            <DialogTitle>Quick edit</DialogTitle>
            {quick && (
              <fieldset disabled={mutation.isPending} className="min-w-0 grid gap-4">
                <Label>
                  Article Title
                  <Input
                    lang="hi"
                    placeholder="समाचार का शीर्षक लिखें"
                    value={quick.title}
                    maxLength={500}
                    onChange={(e) => setQuick({ ...quick, title: e.target.value })}
                  />
                </Label>
                <label>
                  <input
                    type="checkbox"
                    checked={quick.is_featured}
                    onChange={(e) => setQuick({ ...quick, is_featured: e.target.checked })}
                  />{" "}
                  Featured
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={quick.is_breaking}
                    onChange={(e) => setQuick({ ...quick, is_breaking: e.target.checked })}
                  />{" "}
                  Breaking news
                </label>
                {mutation.isError && (
                  <p role="alert" className="text-sm text-destructive">
                    Reload the latest version and check your permissions.
                  </p>
                )}
                <DialogFooter>
                  <Button
                    variant="outline"
                    disabled={mutation.isPending}
                    onClick={() => {
                      setQuick(null);
                      mutation.reset();
                    }}
                  >
                    Close
                  </Button>
                  <Button
                    disabled={mutation.isPending || !/[ऄ-ह]/.test(quick.title)}
                    onClick={() => mutation.mutate({ action: "edit", ...quick })}
                  >
                    {mutation.isPending ? "Saving…" : "Save changes"}
                  </Button>
                </DialogFooter>
              </fieldset>
            )}
          </DialogContent>
        </Dialog>
        {table === "articles" && optionsError && (
          <p role="alert" className="p-3 text-sm text-destructive">
            Filters could not load.{" "}
            <Button variant="link" onClick={() => reloadOptions()}>
              Retry filters
            </Button>
          </p>
        )}
        {rows.error && (
          <div role="alert" className="border-b border-destructive/20 p-4 text-sm text-destructive">
            Records could not be refreshed.{" "}
            {rows.data
              ? "The last loaded results remain visible."
              : "Check your staff access and try again."}
            <Button variant="link" onClick={() => rows.refetch()}>
              Try again
            </Button>
          </div>
        )}
        {rows.isPending ? (
          <div className="px-4">
            <TableSkeleton />
          </div>
        ) : rows.data?.rows.length ? (
          <div className="record-table" aria-busy={rows.isFetching}>
            <table className="w-full text-left text-sm">
              <thead className="record-columns">
                <tr className="border-b border-border text-xs text-muted-foreground">
                  <th className="py-3 font-medium">{table === "articles" ? "Story" : "Record"}</th>
                  <th className="font-medium">Status</th>
                  <th className="text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="record-rows">
                {rows.data.rows.map((raw, index) => {
                  const row = raw as unknown as Record<string, unknown>,
                    id = String(row["id"]),
                    label = recordLabel(row);
                  return (
                    <tr
                      key={id}
                      className="record-row"
                      data-selected={selected.includes(id) || moving === id}
                      onDragOver={(e) => {
                        if (moving && sortable) e.preventDefault();
                      }}
                      onDrop={(e) => {
                        if (moving && sortable) {
                          e.preventDefault();
                          moveCategory(moving, index);
                        }
                      }}
                    >
                      <td>
                        <div className="record-identity">
                          {sortable && (
                            <span
                              aria-hidden
                              className="cursor-grab p-1 text-muted-foreground"
                              title="Drag to reorder"
                              draggable
                              onDragStart={(e) => {
                                e.dataTransfer.setData("text/plain", id);
                                e.dataTransfer.effectAllowed = "move";
                                setMoving(id);
                              }}
                              onDragEnd={() => setMoving(null)}
                            >
                              <GripVertical size={18} />
                            </span>
                          )}
                          {table === "articles" && (
                            <div className="record-identifiers">
                              {(canEdit || (canTrash && inTrash)) && (
                                <input
                                  type="checkbox"
                                  aria-label={label + " Select"}
                                  checked={selected.includes(id)}
                                  disabled={rows.isFetching}
                                  onChange={(e) =>
                                    setSelected(
                                      e.target.checked
                                        ? [...selected, id]
                                        : selected.filter((k) => k !== id),
                                    )
                                  }
                                />
                              )}
                              <button
                                className="story-id"
                                title="Copy article ID"
                                onClick={() =>
                                  navigator.clipboard
                                    .writeText(String(row["article_number"]))
                                    .then(() => toast.success("Article ID copied."))
                                    .catch(() => toast.error("Unable to copy."))
                                }
                              >
                                #{String(row["article_number"])}
                              </button>
                            </div>
                          )}
                          {table === "authors" && (
                            <AuthorPhoto
                              name={label}
                              photo={typeof row["photo"] === "string" ? row["photo"] : null}
                            />
                          )}
                          <div className="min-w-0">
                            {table === "articles" && !inTrash ? (
                              <Link
                                to="/admin/articles/$id/edit"
                                params={{ id }}
                                className="record-headline"
                                title={label}
                                lang={String(row["language"] ?? "hi")}
                              >
                                {label}
                              </Link>
                            ) : (
                              <p
                                className="record-name font-semibold"
                                lang={table === "contact_messages" ? undefined : "hi"}
                              >
                                {label}
                              </p>
                            )}
                            {taxonomy && (
                              <div className="mt-1 flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
                                {table === "categories" && (
                                  <>
                                    <span>Order {Number(row["display_order"] ?? 0)}</span>
                                    {!!row["parent"] && (
                                      <span>Parent · {String(row["parent"])}</span>
                                    )}
                                    {Number(row["children"]) > 0 && (
                                      <span>Subcategories · {Number(row["children"])}</span>
                                    )}
                                  </>
                                )}
                                <Link
                                  to="/admin/articles"
                                  search={table === "tags" ? { tag: id } : { category: id }}
                                  className="font-semibold text-primary hover:underline"
                                >
                                  {Number(row["usage"] ?? 0)} linked articles
                                </Link>
                              </div>
                            )}
                            {table === "articles" && (
                              <div className="record-metadata">
                                {Boolean(row["updated_at"]) && (
                                  <span>
                                    Updated{" "}
                                    {new Date(String(row["updated_at"])).toLocaleDateString(
                                      "en-IN",
                                      {
                                        day: "numeric",
                                        month: "short",
                                        year: "numeric",
                                      },
                                    )}
                                  </span>
                                )}
                                {Boolean(row["is_featured"]) && (
                                  <span>
                                    <Star size={13} aria-hidden />
                                    Featured
                                  </span>
                                )}
                                {Boolean(row["is_breaking"]) && (
                                  <span>
                                    <Radio size={13} aria-hidden />
                                    Breaking
                                  </span>
                                )}
                              </div>
                            )}
                            {Boolean(row["slug"]) && table !== "articles" && (
                              <p className="mt-1 text-xs text-muted-foreground">
                                /{String(row["slug"])}
                              </p>
                            )}
                            {table === "contact_messages" && (
                              <details className="mt-2">
                                <summary className="cursor-pointer text-xs font-medium text-primary">
                                  Read message
                                </summary>
                                <p className="mt-3 text-xs">
                                  {String(row["name"])} · {String(row["email"])}
                                </p>
                                <p className="mt-2 whitespace-pre-wrap text-sm">
                                  {String(row["message"])}
                                </p>
                              </details>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="record-state">
                        {table === "articles" ? (
                          inTrash ? (
                            <Badge variant="outline">Trash</Badge>
                          ) : access?.newsroom && row["desk_stage"] ? (
                            <div className="flex flex-wrap items-center gap-1">
                              <Badge variant="outline" className="capitalize">
                                {String(row["desk_stage"]).replaceAll("_", " ")}
                              </Badge>
                              {row["status"] === "published" &&
                                row["desk_stage"] !== "published" && (
                                  <span className="text-xs text-emerald-800">
                                    Earlier version live
                                  </span>
                                )}
                            </div>
                          ) : (
                            <ArticleStatusBadge status={String(row["status"])} />
                          )
                        ) : (
                          <Badge variant="outline" className="text-xs capitalize">
                            {String(
                              (
                                {
                                  read: "Read",
                                  new: "New",
                                  resolved: "Resolved",
                                  spam: "Spam",
                                } as Record<string, string>
                              )[String(row["status"])] ??
                                (row["is_active"] === false
                                  ? "Inactive"
                                  : (row["view_count"] ?? row["resource_type"] ?? "Active")),
                            )}
                          </Badge>
                        )}
                      </td>
                      <td>
                        <div className="record-actions">
                          {sortable && (
                            <>
                              <Button
                                variant="ghost"
                                size="icon"
                                title="Move up"
                                aria-label={"Move up " + label}
                                disabled={index === 0}
                                onClick={() => moveCategory(id, index - 1)}
                              >
                                <ArrowUp />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                title="Move down"
                                aria-label={"Move down " + label}
                                disabled={index + 1 === rows.data?.rows.length}
                                onClick={() => moveCategory(id, index + 1)}
                              >
                                <ArrowDown />
                              </Button>
                            </>
                          )}
                          {table === "articles" &&
                            !inTrash &&
                            access &&
                            access.role !== "contributor" && (
                              <Button variant="ghost" size="icon" asChild>
                                <Link
                                  to="/admin/articles/new"
                                  search={{ duplicate: id }}
                                  aria-label="Duplicate article"
                                  title="Duplicate as a new draft"
                                >
                                  <Copy />
                                </Link>
                              </Button>
                            )}
                          {table === "articles" && !inTrash && canTrash && (
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label="Move article to Trash"
                              title="Move to Trash"
                              disabled={restore.isPending || rows.isFetching}
                              onClick={() => {
                                if (
                                  window.confirm(
                                    "Move “" +
                                      label +
                                      "” to Trash? It will no longer be publicly available.",
                                  )
                                )
                                  restore.mutate({
                                    id,
                                    version: String(row["updated_at"]),
                                    restore: false,
                                  });
                              }}
                            >
                              <Trash2 />
                            </Button>
                          )}
                          {table === "articles" && (
                            <>
                              {access?.newsroom && !inTrash && (
                                <Link
                                  className="text-primary font-semibold text-xs"
                                  to="/admin/desk"
                                  search={{ story: id }}
                                >
                                  {String(row["language"] ?? "hi").toUpperCase()} · Review
                                </Link>
                              )}
                              {canEdit &&
                                (!access?.newsroom ||
                                  (row["language"] === "hi" &&
                                    row["status"] === "draft" &&
                                    row["desk_stage"] === "draft" &&
                                    Number(row["revision"]) > 0)) && (
                                  <Button
                                    variant="ghost"
                                    className="px-2 text-primary text-xs"
                                    onClick={() =>
                                      setQuick({
                                        id,
                                        title: label,
                                        version: String(row["desk_version"] ?? row["updated_at"]),
                                        is_featured: Boolean(row["is_featured"]),
                                        is_breaking: Boolean(row["is_breaking"]),
                                      })
                                    }
                                  >
                                    Quick edit
                                  </Button>
                                )}
                              {!inTrash && (
                                <Button variant="ghost" size="icon" asChild>
                                  <Link
                                    to="/admin/articles/$id/preview"
                                    params={{ id }}
                                    aria-label="Preview"
                                    title="Preview"
                                  >
                                    <Eye />
                                  </Link>
                                </Button>
                              )}
                              {row["status"] === "published" && (
                                <ShareStory
                                  number={Number(row["article_number"])}
                                  slug={String(row["slug"] ?? "")}
                                  title={String(row["published_title"] ?? row["title"] ?? label)}
                                />
                              )}
                            </>
                          )}
                          {inTrash && canTrash && (
                            <Button
                              variant="outline"
                              disabled={restore.isPending || rows.isFetching}
                              onClick={() =>
                                restore.mutate({
                                  id,
                                  version: String(row["updated_at"]),
                                  restore: true,
                                })
                              }
                            >
                              Restore draft
                            </Button>
                          )}
                          {table === "articles" && !inTrash && (
                            <Button variant="ghost" size="icon" asChild>
                              <Link
                                to="/admin/articles/$id/edit"
                                params={{ id }}
                                aria-label="Edit article"
                                title="Edit article"
                              >
                                <Pencil />
                              </Link>
                            </Button>
                          )}
                          {editable && (
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label="Edit record"
                              title="Edit record"
                              disabled={busy}
                              onClick={() => openRecord(row)}
                            >
                              <Pencil />
                            </Button>
                          )}
                          {table === "contact_messages" && (
                            <>
                              {["read", "resolved"].map((next) => (
                                <Button
                                  key={next}
                                  variant="outline"
                                  size="sm"
                                  disabled={busy || row["status"] === next}
                                  onClick={() => {
                                    setError("");
                                    contactMutation.mutate({
                                      data: {
                                        id,
                                        version: String(row["updated_at"]),
                                        status: next as "read" | "resolved",
                                      },
                                    });
                                  }}
                                >
                                  {contactMutation.isPending &&
                                  contactMutation.variables?.data.id === id ? (
                                    <Loader2 className="size-3 animate-spin motion-reduce:animate-none" />
                                  ) : null}
                                  {next === "read" ? "Mark read" : "Resolve"}
                                </Button>
                              ))}
                            </>
                          )}
                          {canDelete && (
                            <Button
                              variant="ghost"
                              size="icon"
                              className="text-muted-foreground hover:text-destructive"
                              aria-label="Delete record"
                              title="Delete record"
                              disabled={busy || rows.isPlaceholderData}
                              onClick={() => {
                                deleteMutation.reset();
                                setDeleting({
                                  id,
                                  label,
                                  usage: Number(row["usage"] ?? 0),
                                  children: Number(row["children"] ?? 0),
                                  version: String(row["updated_at"]),
                                });
                              }}
                            >
                              <Trash2 />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          !rows.error && (
            <CMSEmptyState
              title={filtered ? "No matching records" : `No ${title.toLowerCase()} yet`}
              description={
                filtered
                  ? "Try a different search or clear the filters to see all records."
                  : "Your saved publication records will appear here."
              }
              {...(table === "articles" ? { icon: FileText } : {})}
            />
          )
        )}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3">
          <span className="text-xs text-muted-foreground">
            Page {page + 1} of {Math.max(1, Math.ceil((rows.data?.count ?? 0) / 20))} · 20 per page
          </span>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="icon"
              aria-label="Previous page"
              disabled={page === 0 || rows.isFetching || q !== search}
              onClick={() => changePage(page - 1)}
            >
              <ChevronLeft />
            </Button>
            <Button
              variant="outline"
              size="icon"
              aria-label="Next page"
              disabled={
                rows.isFetching || q !== search || (page + 1) * 20 >= (rows.data?.count ?? 0)
              }
              onClick={() => changePage(page + 1)}
            >
              <ChevronRight />
            </Button>
          </div>
        </div>
      </section>
      <Dialog
        open={Boolean(record && editable)}
        onOpenChange={(open) => {
          if (!open && !saveMutation.isPending) setRecord(null);
        }}
      >
        <DialogContent className="cms-controls max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {record?.["id"] ? "Edit" : "Add"} {editable && recordNames[editable]}
            </DialogTitle>
            <DialogDescription>
              {editable === "breaking_news"
                ? "Write the alert in Hindi. Start and expiry times use your local time zone."
                : editable === "tags"
                  ? "Use Hindi, English or both. Review the suggested URL slug before saving."
                  : "Write public names and descriptions in Hindi. Use lowercase Roman letters and hyphens for slugs."}
            </DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void persist();
            }}
          >
            <fieldset disabled={saveMutation.isPending} className="min-w-0 space-y-4">
              {editable === "authors" && record && (
                <AuthorPhotoField
                  name={String(record["name_hi"] ?? "")}
                  value={
                    typeof record["avatar_media_id"] === "string" ? record["avatar_media_id"] : null
                  }
                  photo={typeof record["photo"] === "string" ? record["photo"] : null}
                  onChange={(m) =>
                    setRecord({ ...record, avatar_media_id: m?.id ?? null, photo: m?.url ?? null })
                  }
                />
              )}
              {editable &&
                fields[editable].map((field) => (
                  <div key={field} className="space-y-1.5">
                    <Label htmlFor={field}>
                      {editable === "tags" && field === "name_hi"
                        ? "Name · Hindi or English"
                        : (fieldLabels[field] ?? field)}
                    </Label>
                    {/description|bio|text_/.test(field) ? (
                      <Textarea
                        id={field}
                        rows={3}
                        value={String(record?.[field] ?? "")}
                        onChange={(e) => setRecord({ ...record, [field]: e.target.value })}
                      />
                    ) : (
                      <Input
                        id={field}
                        type={
                          field === "display_order"
                            ? "number"
                            : field.endsWith("_at")
                              ? "datetime-local"
                              : "text"
                        }
                        placeholder={
                          field === "name_hi"
                            ? editable === "categories"
                              ? "श्रेणी का नाम लिखें"
                              : editable === "tags"
                                ? "लखनऊ, SBI or SBI डेटा लीक"
                                : "लेखक का नाम लिखें"
                            : field === "text_hi"
                              ? "ताज़ा खबर लिखें"
                              : undefined
                        }
                        required={["name_hi", "slug", "starts_at"].includes(field)}
                        value={
                          field.endsWith("_at")
                            ? localDateTime(record?.[field])
                            : String(record?.[field] ?? "")
                        }
                        onChange={(e) =>
                          setRecord({
                            ...record,
                            ...(record &&
                            taxonomy &&
                            field === "name_hi" &&
                            !record["id"] &&
                            (!record["slug"] ||
                              record["slug"] === suggestSlug(String(record["name_hi"] ?? "")))
                              ? { slug: suggestSlug(e.target.value) }
                              : {}),
                            [field]:
                              field.endsWith("_at") && e.target.value
                                ? new Date(e.target.value).toISOString()
                                : e.target.value,
                          })
                        }
                      />
                    )}
                  </div>
                ))}
              {editable === "categories" && (
                <Label className="grid gap-2">
                  Parent category · optional
                  <select
                    className="w-full min-w-0 border border-input bg-background p-2"
                    value={String(record?.["parent_id"] ?? "")}
                    onChange={(e) => setRecord({ ...record, parent_id: e.target.value || null })}
                  >
                    <option value="">Top-level category</option>
                    {categoryOptions.data
                      ?.filter(
                        (c) =>
                          !categoryDescendants(
                            categoryOptions.data ?? [],
                            String(record?.["id"] ?? ""),
                          ).includes(c.id),
                      )
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {categoryPath(categoryOptions.data ?? [], c.id)}
                        </option>
                      ))}
                  </select>
                </Label>
              )}
              <Label className="flex items-center gap-3">
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={record?.["is_active"] !== false}
                  onChange={(e) => setRecord({ ...record, is_active: e.target.checked })}
                />{" "}
                Active and available
              </Label>
            </fieldset>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={saveMutation.isPending}
                onClick={() => setRecord(null)}
              >
                {record?.["id"] ? "Close" : "Cancel"}
              </Button>
              <Button disabled={saveMutation.isPending}>
                {saveMutation.isPending && (
                  <Loader2 className="animate-spin motion-reduce:animate-none" />
                )}
                {saveMutation.isPending ? "Saving…" : "Save record"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <Dialog
        open={Boolean(deleting)}
        onOpenChange={(open) => {
          if (!open && !deleteMutation.isPending) setDeleting(null);
        }}
      >
        <DialogContent className="cms-controls">
          <DialogHeader>
            <DialogTitle>Permanently delete this record?</DialogTitle>
            <DialogDescription>
              {deleting && (deleting.usage || deleting.children)
                ? `This record is used by ${deleting.usage} articles and ${deleting.children} subcategories. Reassign them or deactivate the record to preserve existing links.`
                : "This cannot be undone. Linked records may prevent deletion."}
            </DialogDescription>
          </DialogHeader>
          <p className="break-words border-l-2 border-destructive pl-3 text-sm font-semibold">
            {deleting?.label}
          </p>
          {deleteMutation.error && (
            <p role="alert" className="text-sm text-destructive">
              {deleteMutation.error instanceof Error
                ? deleteMutation.error.message
                : "Deletion failed. Please try again."}
            </p>
          )}
          <DialogFooter>
            <Button
              variant="outline"
              disabled={deleteMutation.isPending}
              onClick={() => setDeleting(null)}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={deleteMutation.isPending || Boolean(deleting?.usage || deleting?.children)}
              onClick={() => {
                if (deleting && canDelete)
                  deleteMutation.mutate({
                    data: { table: table as Deletable, id: deleting.id, version: deleting.version },
                  });
              }}
            >
              {deleteMutation.isPending ? (
                <Loader2 className="animate-spin motion-reduce:animate-none" />
              ) : (
                <Trash2 />
              )}
              {deleteMutation.isPending ? "Deleting…" : "Delete permanently"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
