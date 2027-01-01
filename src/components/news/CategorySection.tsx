import type { Article } from "@/data/news";
import { NewsCard } from "./NewsCard";
import { SectionHeader } from "./SectionHeader";

/** Small desks get horizontal stories, not an enormous image followed by empty columns. */
export function CategorySection({
  title,
  slug,
  articles,
}: {
  title: string;
  slug?: string;
  articles: Article[];
}) {
  const lead = articles[0];
  if (!lead) return null;
  const rest = articles.slice(1, 7);
  return (
    <section id={slug ? `section-${slug}` : undefined} className="scroll-mt-6">
      <SectionHeader title={title} english={lead.language === "en"} slug={slug} share />
      <div className="grid gap-5">
        <NewsCard
          article={lead}
          showExcerpt
          className="sm:grid sm:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] sm:items-start sm:gap-5 [&>div]:sm:mt-0"
        />
        {rest.length > 0 && (
          <div className="grid">
            {rest.map((a) => (
              <NewsCard key={a.id} article={a} variant="list" />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
