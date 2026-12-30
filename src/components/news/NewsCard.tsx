import { Link } from "@tanstack/react-router";
import { Play } from "lucide-react";
import { formatShortDate, shortPlace, type Article } from "@/data/news";
import { cn } from "@/lib/utils";
import { articleSharePath, canonicalSlug } from "@/lib/share";
import { CategoryLabel } from "./CategoryLabel";
import { ShareButton } from "./ShareButton";
import { StoryImage } from "./StoryImage";

export function NewsCard({
  article,
  variant = "standard",
  className,
  showExcerpt = false,
  priority = false,
}: {
  article: Article;
  variant?: "standard" | "compact" | "list";
  className?: string;
  showExcerpt?: boolean;
  priority?: boolean;
}) {
  const link = { to: "/news/$slug" as const, params: { slug: canonicalSlug(article) } };
  const brief = variant === "list";
  const sizes = brief
    ? "112px"
    : variant === "standard"
      ? "(min-width:1024px) 56vw, 100vw"
      : "(min-width:1280px) 300px, (min-width:1024px) 25vw, (min-width:640px) 48vw, 95vw";
  return (
    <article className={cn("news-card", variant, className)}>
      {article.image && (
        <Link
          {...link}
          className="card-picture img-zoom relative bg-muted"
          aria-hidden
          tabIndex={-1}
        >
          <StoryImage story={article} sizes={sizes} priority={priority} />
          {article.isVideo && (
            <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded bg-primary px-2 py-1 text-xs font-semibold text-white">
              <Play className="size-3 fill-current" />
              {article.videoDuration}
            </span>
          )}
        </Link>
      )}
      <div className="min-w-0">
        <div className="card-meta">
          <CategoryLabel slug={article.category} />
          <time dateTime={article.publishedAt}>{formatShortDate(article.publishedAt)}</time>
        </div>
        <h3 className="headline">
          <Link {...link} className="headline-link">
            {article.title}
          </Link>
        </h3>
        {!brief && (
          <>
            {(showExcerpt || !article.image) && article.excerpt && (
              <p className="line-clamp-2 text-muted-foreground">{article.excerpt}</p>
            )}
            <div className="card-byline">
              <span>{shortPlace(article.location) || article.author}</span>
              <ShareButton path={articleSharePath(article.articleNumber)} title={article.title} />
            </div>
          </>
        )}
      </div>
    </article>
  );
}
