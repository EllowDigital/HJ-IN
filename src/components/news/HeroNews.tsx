import { Link } from "@tanstack/react-router";
import { formatShortDate, shortPlace, type Article } from "@/data/news";
import { articleSharePath, canonicalSlug } from "@/lib/share";
import { cn } from "@/lib/utils";
import { CategoryLabel } from "./CategoryLabel";
import { ShareButton } from "./ShareButton";

/** The newspaper's lead, never an image with unreadable text over it. */
export function HeroNews({
  lead,
  wide = false,
  className,
}: {
  lead: Article;
  wide?: boolean;
  className?: string;
}) {
  const link = { to: "/news/$slug" as const, params: { slug: canonicalSlug(lead) } };
  const split = wide && Boolean(lead.image);
  return (
    <article
      lang={lead.language ?? "hi"}
      className={cn("min-w-0", split && "grid gap-6 md:grid-cols-2 md:items-center", className)}
    >
      {lead.image && (
        <Link {...link} className="img-zoom block aspect-[16/10] bg-muted">
          <img
            src={lead.image}
            srcSet={lead.imageSet}
            sizes={
              wide
                ? "(min-width: 1024px) 620px, (min-width: 768px) 46vw, 100vw"
                : "(min-width: 1024px) 650px, 100vw"
            }
            alt={lead.imageAlt || lead.title}
            width={1200}
            height={750}
            fetchPriority="high"
            decoding="async"
            className="h-full w-full object-cover"
          />
        </Link>
      )}
      <div className={cn(lead.image && !split && "mt-5")}>
        <CategoryLabel language={lead.language} slug={lead.category} />
        <h1
          className={cn(
            "headline mt-2 font-extrabold",
            lead.image
              ? "text-[1.55rem] sm:text-[1.85rem] xl:text-[2rem]"
              : "text-[1.7rem] sm:text-4xl",
          )}
        >
          <Link {...link} className="headline-link">
            {lead.title}
          </Link>
        </h1>
        {lead.excerpt && (
          <p className="mt-3 line-clamp-3 text-[1.05rem] leading-relaxed text-muted-foreground sm:text-lg">
            {lead.excerpt}
          </p>
        )}
        <div className="mt-4 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 border-t border-border pt-3">
          <p className="min-w-0 text-[13px] leading-relaxed text-muted-foreground">
            {lead.author && <span className="font-semibold text-foreground">{lead.author} · </span>}
            {shortPlace(lead.location) && <>{shortPlace(lead.location)} · </>}
            <time dateTime={lead.publishedAt}>
              {formatShortDate(lead.publishedAt, lead.language)}
            </time>
          </p>
          <ShareButton
            path={articleSharePath(lead)}
            english={lead.language === "en"}
            title={lead.title}
          />
        </div>
      </div>
    </article>
  );
}
