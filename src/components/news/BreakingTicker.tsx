import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { usePublication } from "@/data/publication";

export function BreakingTicker() {
  const { breaking: items } = usePublication();
  const [index, setIndex] = useState(0);
  const current = items[index % items.length];
  if (!current) return null;
  const url = current.link?.trim();
  const step = (amount: number) => setIndex((i) => (i + items.length + amount) % items.length);
  return (
    <section className="news-flash" aria-label="ब्रेकिंग">
      <div className="container-news">
        <strong>ब्रेकिंग</strong>
        <div aria-live="polite" aria-atomic>
          {url && /^\/(?![\\/])/.test(url) ? (
            <Link to={url}>{current.text_hi}</Link>
          ) : url && /^https:\/\//.test(url) ? (
            <a href={url}>{current.text_hi}</a>
          ) : (
            current.text_hi
          )}
        </div>
        {items.length > 1 && (
          <div className="flex items-center">
            <button aria-label="पिछली ख़बर" onClick={() => step(-1)}>
              <ChevronLeft aria-hidden size={18} />
            </button>
            <button aria-label="अगली ख़बर" onClick={() => step(1)}>
              <ChevronRight aria-hidden size={18} />
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
