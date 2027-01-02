import { AuthorPhoto } from "@/components/news/AuthorPhoto";
import { blankEditorial, type Credit, type Editorial, type AuthorOption } from "@/lib/cms/desk";
import { FeedbackPanel } from "./FeedbackPanel";
import { Bylines, StoryExtras } from "./Bylines";
import { notifyPublicationChange } from "@/lib/public-cache";
import { useArticleTaxonomy } from "./ArticleTaxonomy";
import { canAdminister, isReviewer } from "@/lib/cms/permissions";
import { storySlug } from "@/lib/cms/slug";
import { ArticleStatusBadge } from "@/components/cms/workspace/WorkspaceUI";

import { ArticleBody } from "@/components/news/ArticleBody";
import { ShareStory } from "./ShareStory";

import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import { useEffect, useMemo, useRef, useState } from "react";
import type { JSONContent } from "@tiptap/react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useBlocker } from "@tanstack/react-router";
import {
  articleOptions,
  saveArticle,
  getEditorialArticle,
  articleHistory,
  changeArticleTrash,
} from "@/lib/cms/articles.functions";
import { MediaPicker } from "@/components/cms/media/MediaPicker";
import { getStaffAccess } from "@/lib/cms/access.functions";
import { RichEditor } from "./RichEditor";
import { prepareEditorLinks } from "@/lib/cms/article-links";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ComposerSkeleton, FormSkeleton } from "@/components/loading/Loaders";

import { suggestSeo } from "@/lib/cms/seo-ai.functions";
import { Copy, Eye, FilePenLine, SlidersHorizontal, Sparkles } from "lucide-react";
import { ComposerSections } from "./ComposerSections";
import { useComposerPanels } from "@/hooks/useComposerPanels";
import { ArticleClassification, PrimaryCategory } from "./ArticleClassification";
import {
  normalizeLocations,
  emptyLocation,
  type CoverageLevel,
  type CoverageLocation,
} from "@/lib/cms/classification";

import {
  articleInputSchema,
  articleValidationMessage,
  scheduledPublicationTime,
} from "@/lib/cms/article-input";

type Status = "draft" | "in_review" | "scheduled" | "published" | "archived";
export function ArticleEditor({
  articleId,
  duplicate,
}: {
  articleId?: string;
  duplicate?: string | undefined;
}) {
  const sourceId = articleId ?? duplicate;
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [retry, setRetry] = useState<Status | null>(null);
  const [keyword, setKeyword] = useState("");
  const panels = useComposerPanels();
  const client = useQueryClient();
  const trash = useServerFn(changeArticleTrash);
  const [removed, setRemoved] = useState(false);
  const generateSeo = useServerFn(suggestSeo);
  const [summary, setSummary] = useState("");
  const [seoPending, setSeoPending] = useState(false),
    [seoError, setSeoError] = useState(""),
    [suggestions, setSuggestions] = useState<Awaited<ReturnType<typeof suggestSeo>> | null>(null);
  const optionsFn = useServerFn(articleOptions),
    saveFn = useServerFn(saveArticle),
    getFn = useServerFn(getEditorialArticle),
    accessFn = useServerFn(getStaffAccess);
  const options = useQuery({
    queryKey: ["article-options"],
    queryFn: () => optionsFn(),
    retry: false,
  });
  const access = useQuery({ queryKey: ["staff-access"], queryFn: () => accessFn(), retry: false });
  const newsroom = access.data?.newsroom ?? false;
  const assigns = !!access.data && canAdminister(access.data.role);
  const [language, setLanguage] = useState<"hi" | "en">("hi");
  const initialEdition = useRef(false);
  useEffect(() => {
    if (!sourceId && newsroom && !initialEdition.current) {
      initialEdition.current = true;
      if (
        access.data?.choices?.some(
          (c) => c.page === "/admin/profile" && c.choice === "language" && c.value === "en",
        )
      )
        setLanguage("en");
    }
  }, [newsroom, sourceId, access.data]);
  const [translation, setTranslation] = useState("");
  const [picked, setPicked] = useState<AuthorOption[]>([]);
  const [credits, setCredits] = useState<Credit[]>([]);
  const [stage, setStage] = useState<string>("draft");
  const [extra, setExtra] = useState<Editorial>(blankEditorial);
  const [phone, setPhone] = useState(false);
  const [focus, setFocus] = useState(false);
  const own = options.data?.authors.find((a) => a.mine);
  const loaded = useQuery({
    queryKey: ["editorial-article", sourceId],
    queryFn: () => getFn({ data: { id: sourceId ?? "" } }),
    enabled: Boolean(sourceId),
    refetchOnWindowFocus: false,
    refetchOnMount: true,
    retry: false,
  });
  const [title, setTitle] = useState(""),
    [subtitle, setSubtitle] = useState(""),
    [slug, setSlug] = useState(""),
    [savedSlug, setSavedSlug] = useState(""),
    [savedTitle, setSavedTitle] = useState(""),
    [excerpt, setExcerpt] = useState(""),
    [category, setCategory] = useState(""),
    [secondary, setSecondary] = useState<string[]>([]),
    [coverage, setCoverage] = useState<CoverageLevel>("none"),
    [locations, setLocations] = useState<CoverageLocation[]>([]),
    [author, setAuthor] = useState(""),
    [seoTitle, setSeoTitle] = useState(""),
    [seoDescription, setSeoDescription] = useState(""),
    [schedule, setSchedule] = useState(""),
    [featured, setFeatured] = useState(false),
    [breaking, setBreaking] = useState(false),
    [tags, setTags] = useState<string[]>([]),
    [content, setContent] = useState<JSONContent>({
      type: "doc",
      content: [{ type: "paragraph" }],
    }),
    [message, setMessage] = useState(""),
    [pending, setPending] = useState(false),
    [id, setId] = useState<string | null>(articleId ?? null),
    [version, setVersion] = useState<string | null>(null),
    [number, setNumber] = useState<number>(),
    [video, setVideo] = useState<string | null>(null),
    [videoUrl, setVideoUrl] = useState(""),
    [manual, setManual] = useState(false),
    [preview, setPreview] = useState(false),
    [publishedAt, setPublishedAt] = useState<string | null>(null),
    [status, setStatus] = useState<Status>("draft");
  const bylines: Credit[] =
    !id && !assigns ? (own ? [{ id: own.id, kind: "primary", visible: true }] : []) : credits;
  const [featuredMedia, setFeaturedMedia] = useState<string | null>(null),
    [socialMedia, setSocialMedia] = useState<string | null>(null),
    [featuredUrl, setFeaturedUrl] = useState(""),
    [dirty, setDirty] = useState(false);
  const [initialized, setInitialized] = useState(!sourceId);
  const editCount = useRef(0);
  const [change, setChange] = useState(0);
  function changed() {
    editCount.current++;
    setChange(editCount.current);
    setDirty(true);
    setMessage("");
    setFieldErrors({});
    setRetry(null);
  }
  const taxonomy = useArticleTaxonomy(
    options.data,
    !!access.data && isReviewer(access.data.role),
    category,
    secondary,
    tags,
    setCategory,
    setSecondary,
    setTags,
    changed,
  );
  useBlocker({
    shouldBlockFn: () =>
      (dirty || taxonomy.busy || taxonomy.hasInput) && !window.confirm("Discard unsaved changes?"),
    enableBeforeUnload: dirty || taxonomy.busy || taxonomy.hasInput,
  });
  useEffect(() => {
    // Wait for an invalidated record to refresh before accepting its version.
    // Once editing starts, no background response may replace the working copy.
    if (!loaded.data || !access.data || initialized || loaded.isFetching || loaded.error) return;
    setInitialized(true);
    const a = loaded.data.article;
    if (!duplicate) {
      setId(a.id);
      setVersion(a.updated_at);
      setNumber(a.article_number);
    }
    const metadata = a.content as {
      focusKeyword?: string;
      coverAlt?: string;
      coverCaption?: string;
    };
    setKeyword(metadata.focusKeyword ?? "");
    setVideo(loaded.data.videoId ?? null);
    setManual(true);
    setTitle(a.title);
    setSavedTitle(a.title);
    setSubtitle(a.subtitle ?? "");
    setSlug(
      duplicate
        ? a.slug.slice(0, 280).replace(/-+$/, "") + "-copy-" + crypto.randomUUID().slice(0, 8)
        : a.slug,
    );
    setSavedSlug(a.slug);
    setExcerpt(a.excerpt ?? "");
    setSummary((a.content as { summary?: string }).summary ?? "");
    setCategory(a.category_id);
    setSecondary(loaded.data.secondaryCategories ?? []);
    setCoverage(
      (a.coverage_level !== "none"
        ? a.coverage_level
        : a.location_scope === "city"
          ? "local"
          : a.location_scope === "state"
            ? "state"
            : "none") as CoverageLevel,
    );
    setLocations(
      loaded.data.locations ??
        (a.location_state
          ? [{ ...emptyLocation(), state: a.location_state, city: a.location_city ?? "" }]
          : []),
    );
    setAuthor(duplicate && !assigns ? "" : (a.author_id ?? ""));
    setSeoTitle(a.seo_title ?? "");
    setSeoDescription(a.seo_description ?? "");
    setFeatured(!duplicate && a.is_featured);
    setBreaking(!duplicate && a.is_breaking);
    setPublishedAt(duplicate ? null : a.published_at);
    setLanguage(a.language === "en" ? "en" : "hi");
    setCredits(duplicate && !assigns ? [] : (loaded.data.credits ?? []));
    const details = loaded.data.editorial ?? blankEditorial;
    setExtra({
      ...details,
      ...(!newsroom ? { alt: metadata.coverAlt ?? "", caption: metadata.coverCaption ?? "" } : {}),
      ...(duplicate ? { canonical: "", correction: "", labels: [], references: "" } : {}),
    });
    setStage(duplicate ? "draft" : (loaded.data.stage ?? a.status));
    setStatus(duplicate || loaded.data.stage ? "draft" : a.status);
    setFeaturedMedia(a.featured_media_id);
    setSocialMedia(a.social_media_id);
    setDirty(false);
    setSchedule("");
    setFeaturedUrl(loaded.data.featuredUrl ?? "");
    setVideoUrl(loaded.data.videoUrl ?? "");
    setTags(loaded.data.tags);
    const body = a.content as { blocks?: JSONContent[] };
    setContent(prepareEditorLinks({ type: "doc", content: body.blocks ?? [] }));
    if (!duplicate && a.scheduled_at) {
      const date = new Date(a.scheduled_at);
      date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
      setSchedule(date.toISOString().slice(0, 16));
    }
  }, [
    loaded.data,
    loaded.isFetching,
    loaded.error,
    initialized,
    access.data,
    assigns,
    duplicate,
    newsroom,
  ]);

  const saving = useRef(false);
  async function save(next: Status, automatic = false) {
    if (saving.current) return;
    if (taxonomy.busy) return;
    setRetry(null);
    setFieldErrors({});
    if (next !== "draft" && taxonomy.hasPendingTag) {
      setMessage("Add the pending tag or clear the tag field before continuing.");
      setFocus(false);
      panels.reveal("tags");
      return;
    }
    if (newsroom && stage === "scheduled") {
      setMessage("Withdraw the schedule in Review before editing.");
      return;
    }
    if (newsroom && !assigns && !id && !own) {
      setMessage("Ask an administrator to link an active byline before saving.");
      return;
    }
    const at = editCount.current;
    if (
      ((next === "published" && status !== "published") || next === "archived") &&
      !window.confirm(next === "published" ? "Publish these changes now?" : "Archive this article?")
    )
      return;
    saving.current = true;
    setPending(true);
    setMessage("");
    try {
      const normalizedLocations = normalizeLocations(coverage, locations);
      const firstLocation = normalizedLocations[0];
      const parsed = articleInputSchema.safeParse({
        id,
        expected_updated_at: version,
        video_id: video,
        title,
        subtitle,
        slug,
        excerpt,
        content: {
          version: 1,
          summary,
          ...(keyword.trim() ? { focusKeyword: keyword.trim() } : {}),
          ...(!newsroom ? { coverAlt: extra.alt, coverCaption: extra.caption } : {}),
          blocks: (content.content ?? []) as Record<string, unknown>[],
        },
        category_id: category,
        secondary_categories: secondary,
        coverage_level: coverage,
        locations: normalizedLocations,
        location_scope:
          coverage === "local"
            ? "city"
            : ["state", "district"].includes(coverage)
              ? "state"
              : "none",
        location_state: firstLocation?.state || null,
        location_city: coverage === "local" ? firstLocation?.city || null : null,
        author_id: newsroom
          ? (bylines[0]?.id ?? null)
          : !assigns && !id
            ? (own?.id ?? null)
            : author || null,
        ...(newsroom
          ? {
              language,
              credits: bylines,
              editorial: extra,
              translation_of: !id && translation ? translation : null,
            }
          : {}),
        featured_media_id: featuredMedia,
        social_media_id: socialMedia,
        status: next,
        is_featured: featured,
        is_breaking: breaking,
        seo_title: seoTitle || suggestedTitle,
        seo_description: seoDescription || suggestedDescription,
        scheduled_at: next === "scheduled" ? scheduledPublicationTime(schedule) : null,
        published_at:
          next === "published" ? (publishedAt ?? new Date().toISOString()) : publishedAt,
        tags,
        media: [],
      });
      if (!parsed.success) {
        const errors: Record<string, string> = {};
        for (const issue of parsed.error.issues) {
          const key = String(issue.path[0] ?? "");
          errors[key] ??=
            issue.code === "custom"
              ? issue.message
              : key === "category_id"
                ? "Select a primary category."
                : key === "slug"
                  ? "Enter a unique lowercase URL slug."
                  : "Check this field.";
        }
        setFieldErrors(errors);
        setMessage(articleValidationMessage(parsed.error));
        if (!automatic) panels.reveal(String(parsed.error.issues[0]?.path[0] ?? ""));
        return;
      }
      const result = await saveFn({ data: parsed.data });

      setId(result.id);
      setNumber(result.article_number);
      setSavedSlug(parsed.data.slug);
      setSavedTitle(parsed.data.title);
      if (access.data?.profile?.id) {
        try {
          const key = "hj-draft-" + access.data.profile.id;
          if (next === "draft") sessionStorage.setItem(key, result.id);
          else if (sessionStorage.getItem(key) === result.id) sessionStorage.removeItem(key);
        } catch {
          /* Draft is already saved in the CMS. */
        }
      }
      setVersion(result.updated_at);
      setPublishedAt(result.published_at);
      if (newsroom) {
        // An administrator may still be rearranging credits while autosave resolves.
        if (at === editCount.current || (!id && !assigns)) setCredits(bylines);
        setStage("stage" in result ? String(result.stage) : next);
      }
      setStatus(newsroom ? "draft" : next);
      if (at === editCount.current) {
        setDirty(false);
        setMessage(automatic ? "Draft saved automatically." : "Article saved.");
      }
      // Leave the working editor mounted.
      if (status === "published" || next === "published") notifyPublicationChange();
      void client.invalidateQueries({
        queryKey: ["editorial-article", result.id],
        refetchType: "none",
      });
      void Promise.all(
        [
          "desk",
          "editor-feedback",
          "cms-records",
          "cms-dashboard",
          "cms-analytics",
          ...(status === "published" || next === "published"
            ? ["published-news", "published-list", "story"]
            : []),
          "cms-media",
          "article-history",
        ].map((key) => client.invalidateQueries({ queryKey: [key] })),
      );
    } catch (e) {
      const problem = e instanceof Error ? e.message : "";
      if (/url slug/i.test(problem)) {
        setFieldErrors({ slug: problem });
        if (!automatic) panels.reveal("slug");
      } else if (problem === "Choose a future publication time.")
        setFieldErrors({ scheduled_at: problem });
      else if (!/another editor|changed elsewhere/i.test(problem)) setRetry(next);
      if (
        !automatic &&
        next === "scheduled" &&
        e instanceof Error &&
        e.message === "Choose a future publication time."
      )
        panels.reveal("scheduled_at");
      setMessage(
        e instanceof Error && !/[ऀ-ॿ]/.test(e.message)
          ? e.message
          : "Could not save. Check your connection and permissions.",
      );
    } finally {
      saving.current = false;
      setPending(false);
    }
  }
  const saveCurrent = useRef(save);
  useEffect(() => {
    saveCurrent.current = save;
  });
  useEffect(() => {
    if (
      (newsroom && !["draft", "changes_requested"].includes(stage)) ||
      taxonomy.busy ||
      !dirty ||
      status !== "draft" ||
      pending ||
      message ||
      !category ||
      !title ||
      !slug
    )
      return;
    const timer = setTimeout(() => void saveCurrent.current("draft", true), 2500);
    return () => clearTimeout(timer);
  }, [
    change,
    dirty,
    status,
    pending,
    message,
    category,
    title,
    slug,
    newsroom,
    stage,
    taxonomy.busy,
  ]);
  const [recover, setRecover] = useState("");
  useEffect(() => {
    if (!sourceId && access.data?.profile?.id)
      try {
        setRecover(sessionStorage.getItem("hj-draft-" + access.data.profile.id) ?? "");
      } catch {
        /* optional */
      }
  }, [sourceId, access.data]);
  const plain = useMemo(() => bodyText(content.content ?? []), [content]);
  // A quoted English introduction should not make a Hindi draft unsavable.
  const editionText = language === "en" ? /[a-zA-Z]/ : /[ऄ-ह]/;
  const suggestedTitle = editionText.test(title.slice(0, 60)) ? title.trim().slice(0, 60) : "";
  const suggestedDescription =
    [excerpt, summary, plain]
      .map((value) => value.trim().slice(0, 155))
      .find((value) => editionText.test(value)) ?? "";
  const issue = (key: string) =>
    fieldErrors[key] ? (
      <small className="block font-medium text-destructive" data-field-error={key}>
        {fieldErrors[key]}
      </small>
    ) : null;
  const mayPublish = assigns && !newsroom;
  if (removed)
    return (
      <section className="space-y-4 p-4">
        <h1 className="text-2xl">Moved to Trash</h1>
        <p>The story number, media and revision history have been preserved.</p>
        <Link
          className="underline"
          to="/admin/articles"
          search={{ status: "trash", page: 1, q: "" }}
        >
          Open Trash
        </Link>
      </section>
    );
  if (options.isPending || access.isPending || (sourceId && !initialized && !loaded.error))
    return <ComposerSkeleton />;
  if (options.error || access.error || (loaded.error && !initialized) || !options.data)
    return <p role="alert">Article unavailable. Check your permissions.</p>;
  if (newsroom && !id && access.data?.role === "contributor")
    return (
      <Link to="/admin/desk" className="underline">
        Open your assigned stories
      </Link>
    );
  if (newsroom && id && stage === "scheduled")
    return (
      <section className="cms-panel mx-auto max-w-2xl space-y-4 p-6">
        <h1 className="text-xl font-bold">Scheduled for publication · #{number}</h1>
        <p className="font-semibold">{title}</p>
        <p>
          This revision is locked. To edit it, withdraw the schedule in the review desk or ask the
          assigned writer or a manager to do so.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button asChild>
            <Link to="/admin/desk" search={{ story: id }}>
              Open review desk
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link to="/admin/articles/$id/preview" params={{ id }}>
              Preview story
            </Link>
          </Button>
        </div>
      </section>
    );
  const data = options.data;
  const authorOptions = [...picked, ...(loaded.data?.credited ?? []), ...data.authors];
  const selectedAuthor = authorOptions.find(
    (item) => item.id === (assigns || id ? author : own?.id),
  );
  const context = { title, number };
  function field(
    label: string,
    value: string,
    set: (v: string) => void,
    max: number,
    long = false,
    required = false,
  ) {
    const placeholders: Record<string, string> = {
      Subtitle: "समाचार का उपशीर्षक लिखें",
      "Short Description": "खबर का संक्षिप्त विवरण लिखें",
      "Article Summary": "समाचार का सारांश लिखें",
      "SEO Title": "समाचार का SEO शीर्षक लिखें",
      "SEO Description": "समाचार का SEO विवरण लिखें",
      "Focus keyword": "समाचार का मुख्य विषय",
      "Cover alt text": "चित्र में क्या दिख रहा है?",
      "Cover caption": "चित्र का विवरण",
      "Canonical URL (HTTPS)": "https://…",
    };
    const props = {
      value,
      lang: label === "URL Slug" ? "en" : language,
      placeholder: language === "en" ? label : (placeholders[label] ?? "lucknow-samachar"),
      maxLength: max,
      "aria-label": label,
      required,
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        set(e.target.value);
        changed();
      },
    };
    return (
      <label className="grid min-w-0 gap-2 text-sm font-medium">
        <span>
          {label}
          {required ? " *" : " · optional"}{" "}
          <small className="float-right tabular-nums text-muted-foreground">
            {value.length}/{max}
          </small>
        </span>
        {long ? <Textarea {...props} /> : <Input {...props} />}
        {issue(
          (
            {
              "URL Slug": "slug",
              "SEO Title": "seo_title",
              "SEO Description": "seo_description",
              "Short Description": "excerpt",
              "Article Summary": "summary",
            } as Record<string, string>
          )[label] ?? label.toLowerCase(),
        )}
      </label>
    );
  }
  const categoryProps = {
    categories: data.categories,
    onCreate: taxonomy.open,
    primary: category,
    secondary,
    onCategories(primary: string, others: string[]) {
      setCategory(primary);
      setSecondary(others);
      changed();
    },
  };
  const draftLabel =
    status === "draft" ? "Save Draft" : status === "published" ? "Unpublish" : "Return to draft";
  const hint = pending
    ? "Saving…"
    : dirty
      ? "Unsaved changes"
      : !id
        ? "Add a title and category to autosave"
        : "Saved";
  const saveError =
    message && !message.endsWith("saved.") && message !== "Draft saved automatically.";
  return (
    <div className="story-editor" data-focus={focus} data-writing={panels.writing}>
      {taxonomy.dialog}
      <h1 className="sr-only">{id ? "Edit article" : "New article"}</h1>
      <div className="composer-bar">
        <div className="composer-state">
          {newsroom ? (
            <span className="text-xs font-semibold capitalize">{stage.replaceAll("_", " ")}</span>
          ) : (
            <ArticleStatusBadge status={status} />
          )}
          {newsroom && id && (
            <Link
              className="text-primary font-semibold underline"
              to="/admin/desk"
              search={{ story: id }}
            >
              Review
            </Link>
          )}
          {number && (
            <Button
              variant="ghost"
              className="copy-article"
              aria-label={"Copy article ID " + number}
              title="Copy article ID"
              onClick={() =>
                navigator.clipboard
                  .writeText(String(number))
                  .then(() => toast.success("Article ID copied."))
                  .catch(() => toast.error("Unable to copy the article ID."))
              }
            >
              #{number} <Copy />
            </Button>
          )}
          {status === "published" && number && (
            <ShareStory title={savedTitle} number={number} slug={savedSlug} />
          )}
          <span role="status" className="text-xs text-muted-foreground">
            {taxonomy.busy
              ? "Saving selection…"
              : saveError
                ? null
                : taxonomy.hasPendingTag
                  ? "Tag not added yet"
                  : message || hint}
          </span>
        </div>
        <div className="composer-actions">
          <Button
            variant="outline"
            onClick={() => setPreview(true)}
            aria-label="Preview"
            title="Preview"
          >
            <Eye /> <span className="action-long">Preview</span>
          </Button>
          <Button
            variant="outline"
            aria-label={draftLabel}
            disabled={pending || taxonomy.busy}
            onClick={() => {
              if (status === "draft" || window.confirm("Move this article back to drafts?"))
                void save("draft");
            }}
          >
            <span className="action-long">{draftLabel}</span>
            <span className="action-short">
              {status === "draft" ? "Save" : status === "published" ? "Unpublish" : "To draft"}
            </span>
          </Button>
          {status === "draft" &&
            (!newsroom ||
              dirty ||
              [
                "draft",
                "changes_requested",
                "rejected",
                "on_hold",
                "withdrawn",
                "unpublished",
              ].includes(stage)) && (
              <Button
                aria-label="Submit for review"
                variant={mayPublish ? "outline" : "default"}
                disabled={pending || taxonomy.busy}
                onClick={() => save("in_review")}
              >
                <span className="action-long">Submit for review</span>
                <span className="action-short">Review</span>
              </Button>
            )}
          {status === "in_review" && (
            <Button
              disabled={pending || taxonomy.busy}
              variant="outline"
              onClick={() => save("in_review")}
            >
              Save in review
            </Button>
          )}
          {status === "scheduled" && mayPublish && (
            <Button
              disabled={pending || taxonomy.busy || !schedule}
              variant="outline"
              onClick={() => save("scheduled")}
            >
              Save schedule
            </Button>
          )}
          {mayPublish && (
            <Button disabled={pending || taxonomy.busy} onClick={() => save("published")}>
              {status === "published" ? "Update" : "Publish"}
            </Button>
          )}
        </div>
      </div>
      {saveError && (
        <p role="alert" className="composer-error">
          {message}{" "}
          {retry && (
            <button
              type="button"
              className="ml-2 underline"
              disabled={pending || taxonomy.busy}
              onClick={() => void save(retry)}
            >
              Retry {retry === "published" ? "publish" : "save"}
            </button>
          )}
        </p>
      )}
      {loaded.data?.mediaUnavailable && (
        <p role="alert">
          Some media could not be previewed. Check the linked files before publishing.
        </p>
      )}
      {!id && recover && (
        <Link
          className="text-sm text-primary underline"
          to="/admin/articles/$id/edit"
          params={{ id: recover }}
        >
          Reopen the last saved draft
        </Link>
      )}
      <div className="composer-switch" role="group" aria-label="Article workspace">
        <button
          type="button"
          aria-controls="article-story"
          aria-pressed={panels.writing}
          onClick={() => panels.setWriting(true)}
        >
          <FilePenLine size={16} /> Write
        </button>
        <button
          type="button"
          aria-controls="article-settings"
          aria-pressed={!panels.writing}
          onClick={() => panels.setWriting(false)}
        >
          <SlidersHorizontal size={16} /> Settings
          {!category && <span aria-label="Category required" className="required-dot" />}
        </button>
      </div>
      <div className="composer-grid">
        <section className="cms-panel writer" id="article-story" aria-label="Article content">
          <div className="writer-head">
            <label htmlFor="story-title">
              Article title <span className="text-primary">*</span>
            </label>
            <button
              className="hidden lg:inline text-sm font-medium"
              aria-pressed={focus}
              onClick={() => setFocus(!focus)}
            >
              {focus ? "Show settings" : "Focus mode"}
            </button>
            <span className="text-xs text-muted-foreground tabular-nums">{title.length}/500</span>
          </div>
          {issue("title")}
          <textarea
            id="story-title"
            className="story-title"
            lang={language}
            rows={1}
            aria-label="Article Title"
            placeholder={language === "en" ? "Write your headline" : "समाचार का शीर्षक लिखें"}
            value={title}
            required
            maxLength={500}
            onChange={(event) => {
              const next = event.target.value.replace(/[\r\n]+/g, " ");
              setTitle(next);
              if (!manual) setSlug(storySlug(next));
              changed();
            }}
          />
          <div className="writer-modes">
            <div className="writer-switch" role="group" aria-label="Writing mode">
              <button
                type="button"
                aria-pressed={!panels.intro}
                aria-controls="article-body"
                onClick={() => panels.setIntro(false)}
              >
                Body
              </button>
              <button
                type="button"
                aria-pressed={panels.intro}
                aria-controls="article-intro"
                onClick={() => panels.setIntro(true)}
              >
                Intro &amp; summary
              </button>
            </div>
            <small className="text-muted-foreground tabular-nums">
              <span className="character-count">{plain.length} characters · </span>
              {plain.split(/\s+/).filter(Boolean).length} words ·{" "}
              {Math.max(1, Math.ceil(plain.split(/\s+/).filter(Boolean).length / 200))} min
            </small>
          </div>
          <div className="writer-body" id="article-body" hidden={panels.intro}>
            {issue("content")}
            <RichEditor
              uploadContext={{ ...context, kind: "body" }}
              value={content}
              onChange={(value) => {
                setContent(value);
                changed();
              }}
            />
          </div>
          <div id="article-intro" className="writer-intro" hidden={!panels.intro}>
            {field("Subtitle", subtitle, setSubtitle, 500)}
            {field("Short Description", excerpt, setExcerpt, 3000, true)}
            {field("Article Summary", summary, setSummary, 3000, true)}
          </div>
        </section>
        <aside
          id="article-settings"
          className="cms-panel composer-settings"
          aria-label="Article options"
        >
          <ComposerSections active={panels.section} onSelect={panels.setSection} />
          <div id="article-options" className="composer-options">
            {panels.section === "details" && (
              <div id="article-details" className="option-fields">
                {newsroom && (
                  <div className="hj-form">
                    <label>
                      Edition
                      <select
                        disabled={!!id}
                        value={language}
                        onChange={(e) => {
                          setLanguage(e.target.value as "hi" | "en");
                          setTranslation("");
                          changed();
                        }}
                      >
                        <option value="hi">हिन्दी</option>
                        <option value="en">English</option>
                      </select>
                    </label>
                    {!id ? (
                      <label>
                        Translation of · optional
                        <input
                          type="number"
                          min={1}
                          placeholder="Original article number"
                          value={translation}
                          onChange={(e) => {
                            setTranslation(e.target.value);
                            changed();
                          }}
                        />
                      </label>
                    ) : (
                      <small>
                        {!duplicate && loaded.data?.translation
                          ? "Translation #" +
                            loaded.data.translation.article_number +
                            " · " +
                            loaded.data.translation.status.replaceAll("_", " ")
                          : translation
                            ? "Translation of #" + translation
                            : "No linked translation visible"}
                      </small>
                    )}
                  </div>
                )}
                <PrimaryCategory {...categoryProps} />
                {issue("category_id")}
                {publishedAt && (
                  <small>First published · {new Date(publishedAt).toLocaleString("en-IN")}</small>
                )}
                {duplicate && !id && (
                  <small>New copy · Save a draft to assign a new article number.</small>
                )}
                {newsroom ? (
                  <>
                    <Bylines
                      credits={bylines}
                      authors={authorOptions}
                      language={language}
                      onPick={(a) => setPicked((prev) => [a, ...prev.filter((p) => p.id !== a.id)])}
                      editable={assigns}
                      onChange={(v) => {
                        setCredits(v);
                        changed();
                      }}
                    />
                    <StoryExtras
                      value={extra}
                      onChange={(v) => {
                        setExtra(v);
                        changed();
                      }}
                    />
                  </>
                ) : (
                  <Label className="grid gap-2">
                    Author · optional
                    {selectedAuthor && (
                      <span className="flex items-center gap-2">
                        <AuthorPhoto name={selectedAuthor.name_hi} photo={selectedAuthor.photo} />
                        {selectedAuthor.name_hi}
                      </span>
                    )}
                    <select
                      className="min-h-11 w-full border bg-background p-2"
                      name="author_id"
                      disabled={!assigns}
                      value={assigns || id ? author : (own?.id ?? "")}
                      onChange={(e) => {
                        setAuthor(e.target.value);
                        changed();
                      }}
                    >
                      <option value="">Select author</option>
                      {data.authors.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name_hi}
                        </option>
                      ))}
                    </select>
                  </Label>
                )}
                {assigns && (
                  <>
                    <div className="composer-flags">
                      <label>
                        <input
                          type="checkbox"
                          checked={featured}
                          onChange={(e) => {
                            setFeatured(e.target.checked);
                            changed();
                          }}
                        />{" "}
                        Featured
                      </label>
                      <label>
                        <input
                          type="checkbox"
                          checked={breaking}
                          onChange={(e) => {
                            setBreaking(e.target.checked);
                            changed();
                          }}
                        />{" "}
                        Breaking news
                      </label>
                    </div>
                    {mayPublish && (
                      <div className="schedule-fields">
                        <label className="grid min-w-0 gap-2">
                          Publication time (local)
                          <Input
                            type="datetime-local"
                            value={schedule}
                            onChange={(e) => {
                              setSchedule(e.target.value);
                              if (status !== "draft") changed();
                            }}
                          />
                        </label>
                        {issue("scheduled_at")}
                        {status !== "scheduled" && (
                          <Button
                            variant="outline"
                            disabled={pending || !schedule}
                            onClick={() => save("scheduled")}
                          >
                            Schedule
                          </Button>
                        )}
                        <p className="text-xs text-muted-foreground">
                          Scheduled articles publish on the first hourly run after this time.
                        </p>
                      </div>
                    )}
                  </>
                )}
                {id && newsroom && <FeedbackPanel id={id} />}
                {id && <HistoryPanel id={id} />}
                {id && assigns && (
                  <div className="flex flex-wrap gap-2 border-t pt-3">
                    {id && mayPublish && status !== "archived" && (
                      <Button
                        variant="outline"
                        disabled={pending || taxonomy.busy}
                        onClick={() => save("archived")}
                      >
                        Archive
                      </Button>
                    )}
                    {id && version && access.data && canAdminister(access.data.role) && (
                      <Button
                        variant="outline"
                        className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                        disabled={pending || taxonomy.busy}
                        onClick={async () => {
                          if (
                            !window.confirm(
                              "Move this article to Trash? It will leave public pages. An administrator can restore the saved version as a draft." +
                                (dirty ? " Unsaved changes will be discarded." : ""),
                            )
                          )
                            return;
                          setPending(true);
                          try {
                            await trash({ data: { id, version, restore: false } });
                            notifyPublicationChange();
                            setDirty(false);
                            setRemoved(true);
                            try {
                              const key = "hj-draft-" + access.data?.profile?.id;
                              if (sessionStorage.getItem(key) === id)
                                sessionStorage.removeItem(key);
                            } catch {
                              /* Browser storage is optional. */
                            }
                            await Promise.all(
                              [
                                "cms-records",
                                "cms-dashboard",
                                "published-news",
                                "cms-media",
                                "story",
                                "published-list",
                                "editorial-article",
                                "cms-analytics",
                              ].map((key) => client.invalidateQueries({ queryKey: [key] })),
                            );
                          } catch {
                            setMessage(
                              "Could not move the article to Trash. Reload and try again.",
                            );
                          } finally {
                            setPending(false);
                          }
                        }}
                      >
                        Delete
                      </Button>
                    )}
                  </div>
                )}
              </div>
            )}
            {panels.section === "coverage" && (
              <div id="article-coverage" className="option-fields">
                {issue("locations")}
                <ArticleClassification
                  {...categoryProps}
                  level={coverage}
                  locations={locations}
                  onCoverage={(level, places) => {
                    setCoverage(level);
                    setLocations(places);
                    changed();
                  }}
                />
                {issue("tags")}
                {taxonomy.tagInput}
              </div>
            )}
            {panels.section === "media" && (
              <div id="article-media" className="option-fields">
                <MediaPicker
                  label="Featured image · optional"
                  uploadContext={{ ...context, kind: "cover" }}
                  value={featuredMedia}
                  onChange={(asset) => {
                    if (featuredMedia !== asset?.id)
                      setExtra((previous) => ({ ...previous, alt: "", caption: "" }));
                    setFeaturedMedia(asset?.id ?? null);
                    setFeaturedUrl(asset?.url ?? "");
                    changed();
                  }}
                />
                {featuredUrl && (
                  <img
                    src={featuredUrl}
                    alt={extra.alt || title}
                    className="max-h-72 w-full object-contain"
                  />
                )}
                {featuredMedia && (
                  <>
                    {field("Cover alt text", extra.alt, (v) => setExtra({ ...extra, alt: v }), 250)}
                    {field(
                      "Cover caption",
                      extra.caption,
                      (v) => setExtra({ ...extra, caption: v }),
                      500,
                      true,
                    )}
                  </>
                )}
                <MediaPicker
                  label="Video · optional"
                  video
                  uploadContext={{ ...context, kind: "video" }}
                  value={video}
                  onChange={(asset) => {
                    setVideo(asset?.id ?? null);
                    setVideoUrl(asset?.url ?? "");
                    changed();
                  }}
                />
                {videoUrl && (
                  <video src={videoUrl} controls preload="metadata" className="w-full max-h-72" />
                )}
              </div>
            )}
            {panels.section === "seo" && (
              <div id="article-seo" className="option-fields">
                <div className="grid gap-2">
                  {field(
                    "URL Slug",
                    slug,
                    (v) => {
                      setManual(true);
                      setSlug(v);
                    },
                    300,
                    false,
                    true,
                  )}
                  <Button
                    variant="outline"
                    onClick={() => {
                      setSlug(storySlug(title));
                      setManual(false);
                      changed();
                    }}
                  >
                    Generate from title
                  </Button>
                  <small className="break-all text-muted-foreground" dir="ltr">
                    /news/{slug || "…"}-{number ?? "…"}
                  </small>
                </div>
                {field("Focus keyword", keyword, setKeyword, 100)}
                {newsroom &&
                  field(
                    "Canonical URL (HTTPS)",
                    extra.canonical,
                    (v) => setExtra({ ...extra, canonical: v }),
                    500,
                  )}
                {issue("editorial")}
                {field("SEO Title", seoTitle, setSeoTitle, 200)}
                {field("SEO Description", seoDescription, setSeoDescription, 500, true)}
                <MediaPicker
                  label="Social sharing image · optional"
                  uploadContext={{ ...context, kind: "social" }}
                  value={socialMedia}
                  onChange={(asset) => {
                    setSocialMedia(asset?.id ?? null);
                    changed();
                  }}
                />
                <section
                  aria-label="Search result preview"
                  className="min-w-0 space-y-1 rounded-lg border p-3 break-words"
                >
                  <small className="text-muted-foreground">
                    hindustanjanmat.com › news › {slug || "…"}
                  </small>
                  <p className="font-semibold text-blue-800">
                    {seoTitle || suggestedTitle || "Article title"}
                  </p>
                  <p className="text-sm">{seoDescription || suggestedDescription}</p>
                </section>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    disabled={!suggestedTitle || !!(seoTitle && seoDescription)}
                    onClick={() => {
                      if (!seoTitle) setSeoTitle(suggestedTitle);
                      if (!seoDescription) setSeoDescription(suggestedDescription);
                      changed();
                    }}
                  >
                    Apply suggestions
                  </Button>
                  {(mayPublish || access.data?.permissions?.includes("review")) &&
                    language === "hi" && (
                      <Button
                        variant="outline"
                        disabled={seoPending || !title}
                        onClick={async () => {
                          setSeoPending(true);
                          setSeoError("");
                          setSuggestions(null);
                          try {
                            setSuggestions(
                              await generateSeo({
                                data: { title, excerpt, body: plain.slice(0, 12000) },
                              }),
                            );
                          } catch {
                            setSeoError("No suggestions available. Please try again later.");
                          } finally {
                            setSeoPending(false);
                          }
                        }}
                      >
                        <Sparkles />
                        {seoPending ? "Generating…" : "Get AI suggestions"}
                      </Button>
                    )}
                </div>
                {seoError && <p role="alert">{seoError}</p>}
                {suggestions && (
                  <div className="space-y-2">
                    <h3>{suggestions.title}</h3>
                    <p>{suggestions.description}</p>
                    <Button
                      disabled={!!(seoTitle && seoDescription)}
                      onClick={() => {
                        if (!seoTitle) setSeoTitle(suggestions.title);
                        if (!seoDescription) setSeoDescription(suggestions.description);
                        setSuggestions(null);
                        changed();
                      }}
                    >
                      Apply AI suggestions
                    </Button>
                  </div>
                )}
              </div>
            )}
          </div>
        </aside>
      </div>
      <Dialog open={preview} onOpenChange={setPreview}>
        <DialogContent
          aria-describedby={undefined}
          className={
            phone
              ? "max-h-[90dvh] max-w-[390px] overflow-y-auto"
              : "max-h-[90dvh] max-w-3xl overflow-y-auto"
          }
        >
          <button
            className="text-sm mr-8 justify-self-start underline"
            aria-pressed={phone}
            onClick={() => setPhone(!phone)}
          >
            {phone ? "Desktop preview" : "Mobile preview"}
          </button>
          <DialogTitle lang={language} className="pr-8 text-3xl">
            {title || "Preview"}
          </DialogTitle>
          {!newsroom && selectedAuthor && (
            <div className="inline-flex items-center gap-2 text-sm">
              <AuthorPhoto
                name={selectedAuthor.name_hi}
                photo={selectedAuthor.photo}
                size="size-8"
              />
              {selectedAuthor.name_hi}
            </div>
          )}
          {newsroom && (
            <div className="flex flex-wrap gap-3 text-sm">
              {bylines
                .filter((c) => c.visible)
                .map((c) => {
                  const a = authorOptions.find((row) => row.id === c.id);
                  return (
                    <span key={c.id} className="inline-flex gap-2 items-center">
                      <AuthorPhoto
                        name={(language === "en" ? a?.name_en : null) || a?.name_hi || ""}
                        photo={a?.photo}
                        size="size-8"
                      />
                      {language === "en" ? a?.name_en || a?.name_hi : a?.name_hi} · {c.kind}
                    </span>
                  );
                })}
            </div>
          )}
          {subtitle && (
            <p lang={language} className="text-xl">
              {subtitle}
            </p>
          )}
          {excerpt && excerpt !== subtitle && <p lang={language}>{excerpt}</p>}
          {summary && (
            <p lang={language} className="border-l-4 border-primary bg-secondary p-4">
              {summary}
            </p>
          )}
          {videoUrl ? (
            <video
              controls
              preload="metadata"
              poster={featuredUrl || undefined}
              src={videoUrl}
              className="aspect-video w-full"
            />
          ) : (
            featuredUrl && (
              <img
                src={featuredUrl}
                alt={extra.alt || title}
                className="aspect-video w-full object-cover"
              />
            )
          )}
          {featuredUrl && extra.caption && (
            <p className="text-sm text-muted-foreground">{extra.caption}</p>
          )}
          {extra.correction && <p className="border-l-4 border-primary px-3">{extra.correction}</p>}
          <div lang={language} className="story-body space-y-5">
            <ArticleBody
              blocks={(content.content ?? []) as import("@/lib/cms/content").ArticleNode[]}
            />
          </div>
          {!!tags.length && (
            <div lang="hi" className="flex flex-wrap gap-2 border-t pt-4">
              {tags.map((id) => {
                const tag = data.tags.find((t) => t.id === id);
                return tag ? (
                  <span key={id} className="rounded-full border px-3 py-1 text-sm text-primary">
                    {tag.name_hi}
                  </span>
                ) : null;
              })}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
function HistoryPanel({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Revision history</summary>
      {open && <History id={id} />}
    </details>
  );
}
function History({ id }: { id: string }) {
  const [page, setPage] = useState(0);
  const history = useServerFn(articleHistory);
  const query = useQuery({
    queryKey: ["article-history", id, page],
    queryFn: () => history({ data: { id, page } }),
    retry: false,
  });
  if (query.error) return <p role="alert">Revision history unavailable.</p>;
  if (!query.data) return <FormSkeleton fields={2} />;
  return (
    <div className="space-y-2 py-3">
      {!query.data.rows.length && <p>No previous versions yet.</p>}
      {query.data.rows.map((row) => (
        <details key={row.revision}>
          <summary>
            {new Date(row.date).toLocaleString("en-IN")} · {row.title}
          </summary>
          <p>{row.excerpt}</p>
          <p className="whitespace-pre-wrap">{row.body}</p>
        </details>
      ))}
      {page > 0 && <Button onClick={() => setPage(page - 1)}>Newer versions</Button>}
      {query.data.more && <Button onClick={() => setPage(page + 1)}>Older versions</Button>}
    </div>
  );
}
function bodyText(nodes: JSONContent[]): string {
  return nodes
    .map((n) => n.text ?? bodyText(n.content ?? []))
    .join(" ")
    .trim();
}
