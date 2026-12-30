import { canonicalSlug } from "@/lib/share";
import { Link } from "@tanstack/react-router";
import { TrendingUp } from "lucide-react";
import { type Article } from "@/data/news";

export function TrendingList({ articles }: { articles: Article[] }) {
  if (!articles.length) return null;
  return (
    <section className="trending-panel">
      <h2 className="mb-2 flex items-center gap-2 border-b-2 border-rule pb-2 text-xl font-bold">
        <TrendingUp className="h-5 w-5 text-primary" /> {"ट्रेंडिंग"}
      </h2>
      <ol>
        {articles.map((a, i) => {
          const c = a;
          return (
            <li key={a.id} className="flex gap-4 border-b border-border py-3 last:border-b-0">
              <span className="font-serif text-3xl font-bold leading-none text-primary/80">
                {String(i + 1).padStart(2, "0")}
              </span>
              <Link
                to="/news/$slug"
                params={{ slug: canonicalSlug(a) }}
                className="headline-link font-semibold leading-normal"
              >
                {c.title}
              </Link>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
