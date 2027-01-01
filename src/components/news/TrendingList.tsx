import { Link } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";
import type { Article } from "@/data/news";
import { canonicalSlug } from "@/lib/share";

export function TrendingList({ articles }: { articles: Article[] }) {
  if (!articles.length) return null;
  return (
    <section className="border-t-2 border-primary bg-paper px-5 pb-2 pt-5">
      <h2 className="mb-1 flex items-center justify-between border-b border-border pb-4 font-sans text-lg font-semibold">
        {articles[0]?.language === "en" ? "Most read" : "सबसे ज़्यादा पढ़ी गई"}{" "}
        <ArrowUpRight className="size-4 text-primary" aria-hidden />
      </h2>
      <ol>
        {articles.map((a, i) => (
          <li
            key={a.id}
            className="grid grid-cols-[2.8rem_minmax(0,1fr)] gap-3 border-b border-border py-4 last:border-b-0"
          >
            <span
              className="whitespace-nowrap font-sans text-[25px] font-semibold leading-relaxed tabular-nums text-primary/50"
              aria-hidden
            >
              {String(i + 1).padStart(2, "0")}
            </span>
            <h3 className="headline text-[14px]">
              <Link to="/news/$slug" params={{ slug: canonicalSlug(a) }} className="headline-link">
                {a.title}
              </Link>
            </h3>
          </li>
        ))}
      </ol>
    </section>
  );
}
