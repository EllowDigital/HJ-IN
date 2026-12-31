import { canonicalSlug } from "@/lib/share";
import { Link } from "@tanstack/react-router";
import { Newspaper } from "lucide-react";
import { formatShortDate, getByCategory, getVideos, type Article } from "@/data/news";
import { planHomepage } from "@/data/homepage";
import { getSectionLinks } from "@/data/navigation";
import { usePublication } from "@/data/publication";
import { BreakingTicker } from "./BreakingTicker";
import { CategorySection } from "./CategorySection";
import { HeroNews } from "./HeroNews";
import { NewsCard } from "./NewsCard";
import { PhotoGallery } from "./PhotoGallery";
import { SectionHeader } from "./SectionHeader";
import { VideoCard } from "./VideoCard";

function UpdatesRail({ stories, english }: { stories: Article[]; english: boolean }) {
  return (
    <aside className="updates-rail" aria-labelledby="latest-updates">
      <h2 id="latest-updates">{english ? "Latest updates" : "ताज़ा अपडेट"}</h2>
      <ol>
        {stories.map((story) => (
          <li key={story.id}>
            <time dateTime={story.publishedAt}>
              {formatShortDate(story.publishedAt, story.language)}
            </time>
            <h3>
              <Link
                to="/news/$slug"
                params={{ slug: canonicalSlug(story) }}
                className="headline-link"
              >
                {story.title}
              </Link>
            </h3>
          </li>
        ))}
      </ol>
      <Link
        className="updates-link"
        to="/category/$slug"
        params={{ slug: "latest" }}
        search={english ? { lang: "en" } : {}}
      >
        {english ? "All latest news" : "सभी ताज़ा ख़बरें"} <span aria-hidden>→</span>
      </Link>
    </aside>
  );
}

export function HomePage({ english = false }: { english?: boolean } = {}) {
  const { articles, categories } = usePublication(english);
  const { lead, secondary, updates, featuredRow, latest } = planHomepage(articles);
  const assigned = new Set(
    [lead, ...secondary, ...updates, ...featuredRow].map((story) => story?.id),
  );
  const sections = getSectionLinks(
    english ? categories.map((c) => ({ ...c, name_hi: c.name_en || c.name_hi })) : categories,
  )
    .map((section) => {
      const stories = getByCategory(section.slug, undefined, articles)
        .filter((story) => !assigned.has(story.id))
        .slice(0, 5);
      stories.forEach((story) => assigned.add(story.id));
      return { ...section, stories };
    })
    .filter((section) => section.stories.length > 0);
  const additional = latest.filter((story) => !assigned.has(story.id));
  const videos = getVideos(articles);

  return (
    <>
      {!english && <BreakingTicker />}
      <div className="container-news front-page">
        <div className="edition-line">
          <span>{english ? "Today’s headlines" : "आज की सुर्खियाँ"}</span>
          <Link
            to="/category/$slug"
            params={{ slug: "latest" }}
            search={english ? { lang: "en" } : {}}
          >
            {english ? "All latest news" : "सभी ताज़ा ख़बरें"} <span aria-hidden>→</span>
          </Link>
        </div>
        {lead ? (
          <section aria-label={english ? "Top stories" : "मुख्य ख़बरें"} className="front-leads">
            <HeroNews lead={lead} wide={!secondary.length && !updates.length} />
            {secondary.length > 0 && (
              <div className="supporting-stories">
                {secondary.map((story) => (
                  <NewsCard key={story.id} article={story} variant="compact" eager />
                ))}
              </div>
            )}
            {updates.length > 0 && <UpdatesRail stories={updates} english={english} />}
          </section>
        ) : videos.length ? null : (
          <section className="border-y-[3px] border-rule px-4 py-14 text-center sm:py-20">
            <Newspaper className="mx-auto h-10 w-10 text-primary" aria-hidden />
            <h1 className="mt-4 font-display text-2xl font-bold sm:text-3xl">
              {english
                ? "No English stories have been published yet."
                : "अभी कोई ख़बर प्रकाशित नहीं हुई है।"}
            </h1>
            <p className="mx-auto mt-2 max-w-md text-muted-foreground">
              {english ? (
                <Link className="underline text-primary" to="/">
                  Read the Hindi edition
                </Link>
              ) : (
                "जैसे ही न्यूज़रूम ख़बरें प्रकाशित करेगा, वे यहाँ दिखाई देंगी।"
              )}
            </p>
          </section>
        )}

        {featuredRow.length > 0 && (
          <section>
            <SectionHeader title={english ? "Featured stories" : "विशेष ख़बरें"} />
            <div className="grid gap-x-6 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">
              {featuredRow.map((story) => (
                <NewsCard key={story.id} article={story} variant="compact" eager />
              ))}
            </div>
          </section>
        )}

        {additional.length > 0 && (
          <section>
            <SectionHeader
              english={english}
              title={english ? "Latest news" : "ताज़ा ख़बरें"}
              slug="latest"
              share
            />
            <div className="grid gap-x-6 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">
              {additional.map((story) => (
                <NewsCard key={story.id} article={story} variant="compact" showExcerpt />
              ))}
            </div>
          </section>
        )}

        {sections.length > 0 && (
          <div className="section-pairs">
            {sections.map((section) => (
              <CategorySection
                key={section.slug}
                title={section.label}
                slug={section.slug}
                articles={section.stories}
              />
            ))}
          </div>
        )}

        <PhotoGallery english={english} />
      </div>

      {videos.length > 0 && (
        <section className="bg-navy py-12">
          <div className="container-news">
            <h2 className="mb-6 flex items-center gap-2.5 border-t-[3px] border-primary pt-3 text-2xl font-bold text-navy-foreground">
              {english ? "Videos" : "वीडियो"}
            </h2>
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {videos.map((video) => (
                <VideoCard key={video.id} article={video} />
              ))}
            </div>
          </div>
        </section>
      )}
    </>
  );
}
