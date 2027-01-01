import { canonicalSlug } from "@/lib/share";
import { Link } from "@tanstack/react-router";
import { StoryImage } from "./StoryImage";
import { Play } from "lucide-react";
import { type Article } from "@/data/news";
import { articleSharePath } from "@/lib/share";
import { ShareButton } from "./ShareButton";

export function VideoCard({ article }: { article: Article }) {
  const c = article;
  return (
    <article className="group video-card">
      <Link
        to="/news/$slug"
        params={{ slug: canonicalSlug(article) }}
        className="img-zoom relative block aspect-video bg-navy-foreground/10"
        aria-label={article.title}
      >
        <StoryImage
          story={article}
          sizes="(min-width:1024px) 25vw, (min-width:640px) 50vw, 100vw"
          className="h-full w-full object-cover opacity-80"
        />
        <span className="absolute inset-0 flex items-center justify-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-primary text-primary-foreground transition-transform group-hover:scale-110">
            <Play className="ml-1 h-6 w-6 fill-current" />
          </span>
        </span>
        <span className="absolute bottom-2 right-2 bg-navy/85 px-1.5 py-0.5 text-xs font-semibold text-navy-foreground">
          {article.videoDuration}
        </span>
      </Link>
      <h3 className="headline mt-3 text-[15px] text-navy-foreground">
        <Link to="/news/$slug" params={{ slug: canonicalSlug(article) }} className="headline-link">
          {c.title}
        </Link>
      </h3>
      <ShareButton
        path={articleSharePath(article)}
        english={article.language === "en"}
        title={c.title}
        className="mt-2 text-navy-foreground hover:bg-primary hover:text-primary-foreground"
      />
    </article>
  );
}
