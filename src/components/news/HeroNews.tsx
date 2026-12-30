import { Link } from "@tanstack/react-router";
import { formatDate, shortPlace, type Article } from "@/data/news";
import { articleSharePath, canonicalSlug } from "@/lib/share";
import { CategoryLabel } from "./CategoryLabel";
import { ShareButton } from "./ShareButton";
import { StoryImage } from "./StoryImage";

export function HeroNews({ lead, wide = false }: { lead: Article; wide?: boolean }) {
  const link = { to: "/news/$slug" as const, params: { slug: canonicalSlug(lead) } };
  return (
    <article className={wide && lead.image ? "cover-story solo" : "cover-story"}>
      {lead.image && (
        <Link {...link} className="img-zoom block aspect-video bg-muted" tabIndex={-1} aria-hidden>
          <StoryImage
            story={lead}
            priority
            sizes="(min-width: 1312px) 625px, (min-width: 760px) 55vw, 100vw"
          />
        </Link>
      )}
      <div>
        <div className="flex flex-wrap items-center gap-3">
          <CategoryLabel slug={lead.category} variant="solid" />
          <time className="text-sm text-muted-foreground" dateTime={lead.publishedAt}>
            {formatDate(lead.publishedAt)}
          </time>
        </div>
        <h1>
          <Link {...link} className="headline-link">
            {lead.title}
          </Link>
        </h1>
        {lead.excerpt && <p className="line-clamp-3">{lead.excerpt}</p>}
        <div className="mt-3 flex items-center justify-between gap-3">
          <span className="font-semibold">
            {[lead.author, shortPlace(lead.location)].filter(Boolean).join(" • ")}
          </span>
          <ShareButton path={articleSharePath(lead.articleNumber)} title={lead.title} />
        </div>
      </div>
    </article>
  );
}
