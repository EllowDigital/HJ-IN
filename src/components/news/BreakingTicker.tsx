import { usePublication } from "@/data/publication";

export function BreakingTicker() {
  const { breaking: items } = usePublication();
  if (!items.length) return null;
  const loop = [...items, ...items];
  return (
    <div className="border-b border-border bg-background">
      <div className="container-news flex items-stretch">
        <div className="flex shrink-0 items-center gap-2 bg-primary px-3 py-2 text-sm font-bold text-primary-foreground">
          <span className="h-2 w-2 animate-pulse rounded-full bg-primary-foreground" aria-hidden />
          {"ब्रेकिंग"}
        </div>
        <div className="relative flex-1 overflow-hidden" aria-label={"ब्रेकिंग"}>
          <ul className="ticker-track py-2">
            {loop.map((a, i) => (
              <li
                key={`${a.id}-${i}`}
                className="flex items-center whitespace-nowrap px-5 text-sm font-medium"
                aria-hidden={i >= items.length}
              >
                <span className="mr-5 h-1.5 w-1.5 bg-primary" aria-hidden />
                <a
                  href={
                    a.link && (/^https:\/\//.test(a.link) || /^\/(?!\/)/.test(a.link))
                      ? a.link
                      : undefined
                  }
                  className="hover:text-primary"
                  tabIndex={i >= items.length ? -1 : 0}
                >
                  {a.text_hi}
                </a>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
