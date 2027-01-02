import { Link } from "@tanstack/react-router";
import { Play } from "lucide-react";
import { formatShortDate, shortPlace, type Article } from "@/data/news";
import { cn } from "@/lib/utils";
import { articleSharePath, canonicalSlug } from "@/lib/share";
import { CategoryLabel } from "./CategoryLabel";
import { ShareButton } from "./ShareButton";

type Variant = "standard" | "compact" | "list" | "overlay";

export function NewsCard({
  article,
  variant = "standard",
  className,
  showExcerpt = false,
  eager = false,
  priority = false,
}: {
  article: Article;
  variant?: Variant;
  className?: string;
  showExcerpt?: boolean;
  /** Supporting stories in the initial desktop screen load without boosting their priority. */
  eager?: boolean;
  priority?: boolean;
}) {
  const link = { to: "/news/$slug" as const, params: { slug: canonicalSlug(article) } };
  if (variant === "list") {
    return (
      <article
        lang={article.language ?? "hi"}
        className={cn(
          "grid grid-cols-[minmax(0,1fr)_auto] gap-4 border-b border-border py-4 last:border-b-0",
          className,
        )}
      >
        <div className="min-w-0">
          <CategoryLabel language={article.language} slug={article.category} />
          <h3 className="headline mt-1.5 text-[14px]">
            <Link {...link} className="headline-link">
              {article.title}
            </Link>
          </h3>
          <time dateTime={article.publishedAt} className="mt-2 block text-xs text-muted-foreground">
            {formatShortDate(article.publishedAt, article.language)}
          </time>
        </div>
        {article.image && (
          <Link
            {...link}
            className="img-zoom mt-1 block h-20 w-24 shrink-0 bg-muted"
            tabIndex={-1}
            aria-hidden
          >
            <img
              src={article.image}
              srcSet={article.imageSet}
              sizes="96px"
              alt=""
              loading={eager || priority ? "eager" : "lazy"}
              fetchPriority={priority ? "high" : "auto"}
              decoding="async"
              width={96}
              height={80}
              className="h-full w-full object-cover"
            />
          </Link>
        )}
      </article>
    );
  }
  if (variant === "overlay") {
    return (
      <article className={cn("group relative overflow-hidden bg-navy", className)}>
        <Link {...link} className="img-zoom block aspect-[4/3]">
          {article.image && (
            <img
              src={article.image}
              srcSet={article.imageSet}
              sizes="(min-width: 768px) 33vw, 100vw"
              alt={article.imageAlt || article.title}
              loading="lazy"
              decoding="async"
              width={800}
              height={600}
              className="h-full w-full object-cover opacity-85"
            />
          )}
        </Link>
        <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-linear-to-t from-navy via-navy/70 to-transparent p-4 pt-16">
          <span className="pointer-events-auto">
            <CategoryLabel language={article.language} slug={article.category} variant="solid" />
          </span>
          <h3 className="headline mt-3 text-lg text-navy-foreground">
            <Link {...link} className="headline-link pointer-events-auto">
              {article.title}
            </Link>
          </h3>
        </div>
      </article>
    );
  }
  const compact = variant === "compact";
  return (
    <article className={cn("group flex min-w-0 flex-col", className)}>
      {article.image && (
        <Link {...link} className="img-zoom relative block aspect-[16/10] bg-muted">
          <img
            src={article.image}
            srcSet={article.imageSet}
            sizes={
              compact
                ? "(min-width: 1680px) 512px, (min-width: 1024px) 33vw, (min-width: 640px) 46vw, 96vw"
                : "(min-width: 1680px) 810px, (min-width: 1024px) 52vw, 96vw"
            }
            alt={article.imageAlt || article.title}
            loading={eager || priority ? "eager" : "lazy"}
            fetchPriority={priority ? "high" : "auto"}
            decoding="async"
            width={640}
            height={400}
            className="h-full w-full object-cover"
          />
          {article.isVideo && (
            <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 bg-primary px-2 py-1 text-xs font-semibold text-primary-foreground">
              <Play className="h-3 w-3 fill-current" /> {article.videoDuration}
            </span>
          )}
        </Link>
      )}
      <div
        className={cn(
          "flex flex-1 flex-col",
          article.image ? "mt-3" : "border-t border-border pt-3",
        )}
      >
        <CategoryLabel language={article.language} slug={article.category} className="self-start" />
        <h3 className={cn("headline mt-2", compact ? "text-[15px]" : "text-lg sm:text-xl")}>
          <Link {...link} className="headline-link">
            {article.title}
          </Link>
        </h3>
        {(showExcerpt || !article.image) && article.excerpt && (
          <p className="mt-2 line-clamp-2 text-[15px] leading-relaxed text-muted-foreground">
            {article.excerpt}
          </p>
        )}
        <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
          <p className="min-w-0 text-xs leading-relaxed text-muted-foreground">
            {shortPlace(article.location) && <>{shortPlace(article.location)} · </>}
            <time dateTime={article.publishedAt}>
              {formatShortDate(article.publishedAt, article.language)}
            </time>
          </p>
          <ShareButton
            path={articleSharePath(article)}
            english={article.language === "en"}
            title={article.title}
            className="-my-1.5"
          />
        </div>
      </div>
    </article>
  );
}
