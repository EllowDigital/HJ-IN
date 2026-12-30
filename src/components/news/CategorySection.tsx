import type { Article } from "@/data/news";
import { NewsCard } from "./NewsCard";
import { SectionHeader } from "./SectionHeader";

export function CategorySection({
  title,
  slug,
  articles,
}: {
  title: string;
  slug: string;
  articles: Article[];
}) {
  const [first, ...more] = articles;
  if (!first) return null;
  return (
    <section id={"section-" + slug} className="news-desk">
      <SectionHeader title={title} slug={slug} share />
      <NewsCard article={first} showExcerpt />
      {more.map((article) => (
        <NewsCard key={article.id} article={article} variant="list" />
      ))}
    </section>
  );
}
