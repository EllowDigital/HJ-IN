import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { canonicalSlug } from "@/lib/share";
import { formatShortDate, type Article } from "@/data/news";
import { CategoryLabel } from "./CategoryLabel";
import { StoryImage } from "./StoryImage";

type Kind = "related" | "latest" | "popular";
const titles = {
  hi: { related: "संबंधित ख़बरें", latest: "ताज़ा ख़बरें", popular: "सबसे ज़्यादा पढ़ी गई" },
  en: { related: "Related stories", latest: "Latest stories", popular: "Most read" },
};
export function StoryPicks({
  kind,
  stories,
  section,
}: {
  kind: Kind;
  stories: Article[];
  section?: string | undefined;
}) {
  const first = stories[0];
  if (!first) return null;
  const language = first.language ?? "hi";
  const ranked = kind === "popular";
  const title = titles[language][kind];
  const slug = kind === "related" ? section : kind === "latest" ? "latest" : undefined;
  return (
    <aside className={"reader-picks picks-" + kind} aria-label={title}>
      <div className="picks-header">
        <h2>{title}</h2>
        {slug && (
          <Link
            to="/category/$slug"
            params={{ slug }}
            search={language === "en" ? { lang: "en" } : {}}
          >
            {language === "en" ? "View all" : "और पढ़ें"} <ArrowRight size={14} aria-hidden />
          </Link>
        )}
      </div>
      <ol>
        {stories.map((story, i) => (
          <li key={story.id}>
            {ranked && (
              <span aria-hidden className="pick-rank">
                {String(i + 1).padStart(2, "0")}
              </span>
            )}
            <div>
              {!ranked && <CategoryLabel slug={story.category} language={language} />}
              <h3 className="headline">
                <Link
                  to="/news/$slug"
                  params={{ slug: canonicalSlug(story) }}
                  className="headline-link pick-link"
                >
                  {!ranked && story.image && (
                    <span className="img-zoom pick-image" aria-hidden>
                      <StoryImage story={story} sizes="100px" />
                    </span>
                  )}
                  <span>{story.title}</span>
                </Link>
              </h3>
              <time dateTime={story.publishedAt}>
                {formatShortDate(story.publishedAt, language)}
              </time>
            </div>
          </li>
        ))}
      </ol>
    </aside>
  );
}
